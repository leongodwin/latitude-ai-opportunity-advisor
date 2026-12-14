import { validObservationDate } from '../lib/programme.ts'
import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { deliveryPlan, type ProgrammeCase } from '../lib/delivery-plan.ts'
import { hashAcceleratorInput } from '../services/accelerators.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import { requireAssessment } from '../services/tenancy.ts'
import type { AuthenticatedRequest, MembershipRole } from '../types.ts'

const router = Router()
const uuid = z.string().uuid()
const readRoles: MembershipRole[] = ['owner', 'admin', 'consultant', 'participant', 'viewer']
const writeRoles: MembershipRole[] = ['owner', 'admin', 'consultant']
const dateSchema = z.string().date()
const stringListSchema = z.array(z.string().trim().min(1).max(500)).max(100)
const measuredOutcomeSchema = z.array(z.object({
  measure: z.string().trim().min(1).max(240),
  baseline: z.string().trim().max(500).default(''),
  target: z.string().trim().max(500).default(''),
  observed: z.string().trim().max(500).default(''),
  unit: z.string().trim().max(40).default(''),
  direction: z.enum(['higher','lower','exact']).optional(),
  baselineOn:dateSchema.nullable().optional(),
  targetOn:dateSchema.nullable().optional(),
  observedOn: dateSchema.nullable().optional(),
  evidenceValidationId: uuid.nullable().optional(),
  sourceArtifactId: uuid.nullable().optional(),
})).max(100)

const pilotFieldsSchema = z.object({
  opportunityId: uuid.nullable().optional(),
  roadmapInitiativeId: uuid.nullable().optional(),
  title: z.string().trim().min(2).max(240).optional(),
  objective: z.string().trim().max(3000).optional(),
  ownerUserId: uuid.nullable().optional(),
  status: z.enum(['draft', 'review', 'ready', 'in_progress', 'complete', 'cancelled']).optional(),
  startDate: dateSchema.nullable().optional(),
  targetDate: dateSchema.nullable().optional(),
  successMeasures: stringListSchema.optional(),
  measurementTargets: stringListSchema.optional(),
  measuredOutcomes: measuredOutcomeSchema.optional(),
  notes: z.string().trim().max(3000).optional(),
  provenance: z.record(z.string(), z.unknown()).optional(),
})
const createPilotSchema = pilotFieldsSchema.extend({
  title: z.string().trim().min(2).max(240),
})
const updatePilotSchema = pilotFieldsSchema.extend({
  expectedVersion: z.number().int().positive(),
}).refine((value) => Object.keys(value).some((key) => key !== 'expectedVersion'), {
  message: 'At least one pilot field must be updated',
})

const pilotDecisionSchema = z.object({
  decision: z.enum(['continue', 'change', 'stop', 'approve', 'defer', 'reject']),
  rationale: z.string().trim().min(2).max(4000),
  evidenceValidationIds: z.array(uuid).max(50).default([]),
  evidenceArtifactIds: z.array(uuid).max(50).default([]),
  observedOn: dateSchema.nullable().optional(),
})

const controlFieldsSchema = z.object({
  opportunityId: uuid.nullable().optional(),
  pilotPlanId: uuid.nullable().optional(),
  title: z.string().trim().min(2).max(240).optional(),
  controlText: z.string().trim().max(3000).optional(),
  ownerUserId: uuid.nullable().optional(),
  reviewCadence: z.string().trim().max(160).optional(),
  status: z.enum(['draft', 'review', 'active', 'retired']).optional(),
  notes: z.string().trim().max(3000).optional(),
  evidenceValidationIds: z.array(uuid).max(50).optional(),
  sourceArtifactIds: z.array(uuid).max(50).optional(),
  provenance: z.record(z.string(), z.unknown()).optional(),
})
const createControlSchema = controlFieldsSchema.extend({
  title: z.string().trim().min(2).max(240),
})
const updateControlSchema = controlFieldsSchema.extend({
  expectedVersion: z.number().int().positive(),
}).refine((value) => Object.keys(value).some((key) => key !== 'expectedVersion'), {
  message: 'At least one governance control field must be updated',
})
const expectedVersionSchema = z.object({ expectedVersion: z.coerce.number().int().positive() })

function params(request: { params: { organisationId?: unknown; assessmentId?: unknown } }) {
  return {
    org: uuid.parse(String(request.params.organisationId)),
    assessment: uuid.parse(String(request.params.assessmentId)),
  }
}

async function access(org: string, assessment: string, userId: string, roles: MembershipRole[]) {
  await requireOrganisationRole(org, userId, roles)
  await requireAssessment(org, assessment)
}

async function requireMemberReference(org: string, userId: string | null | undefined) {
  if (!userId) return
  const result = await pool.query('SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2', [org, userId])
  if (!result.rowCount) throw new AppError(400, 'invalid_owner', 'The owner must belong to the organisation')
}

async function requireOpportunityReference(org: string, assessment: string, opportunityId: string | null | undefined) {
  if (!opportunityId) return
  const result = await pool.query(
    `SELECT 1 FROM assessment_opportunities
     WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3 AND status <> 'archived'`,
    [opportunityId, org, assessment],
  )
  if (!result.rowCount) throw new AppError(400, 'invalid_opportunity', 'Opportunity not found')
}

async function requireSourceArtifacts(org: string, assessment: string, ids: string[] | undefined) {
  if (!ids?.length) return
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM source_artifacts
     WHERE organisation_id=$1 AND assessment_id=$2 AND status='active'
       AND id = ANY($3::uuid[])`,
    [org, assessment, ids],
  )
  if (result.rows[0].count !== ids.length) {
    throw new AppError(400, 'invalid_source_artifact', 'Every source artifact must be active and in scope')
  }
}

async function requireValidationRecords(org: string, assessment: string, ids: string[] | undefined) {
  if (!ids?.length) return
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM assessment_validation_records
     WHERE organisation_id=$1 AND assessment_id=$2 AND status='validated'
       AND outcome='confirmed' AND source_artifact_id IS NOT NULL
       AND id = ANY($3::uuid[])`,
    [org, assessment, ids],
  )
  if (result.rows[0].count !== ids.length) {
    throw new AppError(400, 'invalid_validation_evidence', 'Every evidence validation must be confirmed and source-backed')
  }
}

function requireValidDateRange(startDate: string | null | undefined, targetDate: string | null | undefined) {
  if (startDate && targetDate && targetDate < startDate) {
    throw new AppError(400, 'invalid_date_range', 'The target date cannot be before the start date')
  }
}

function requirePilotLifecycle(input: {
  opportunityId?: string | null
  ownerUserId?: string | null
  startDate?: string | null
  targetDate?: string | null
  successMeasures?: string[]
  measurementTargets?: string[]
  measuredOutcomes?: unknown[]
  status?: string
}) {
  if (input.status === 'ready' || input.status === 'in_progress') {
    if (!input.opportunityId || !input.ownerUserId || !input.startDate || !input.targetDate) {
      throw new AppError(400, 'pilot_prerequisites_required', 'Ready or in-progress pilots require opportunity, owner, start date and target date')
    }
    if (!input.successMeasures?.length && !input.measurementTargets?.length) {
      throw new AppError(400, 'pilot_measures_required', 'Ready or in-progress pilots require success measures or measurement targets')
    }
  }
  if (input.status === 'complete' && !input.measuredOutcomes?.some(item=>Boolean((item as {observed?:string})?.observed?.trim()))) {
    throw new AppError(400, 'measured_outcomes_required', 'Completing a pilot requires measured outcomes')
  }
}

function requireControlLifecycle(input: {
  ownerUserId?: string | null
  controlText?: string
  reviewCadence?: string
  status?: string
}) {
  if (input.status === 'active' && (!input.ownerUserId || !input.controlText?.trim() || !input.reviewCadence?.trim())) {
    throw new AppError(400, 'control_prerequisites_required', 'Active controls require owner, control text and review cadence')
  }
}

const pilotSelect = `id, opportunity_id AS "opportunityId", roadmap_initiative_id AS "roadmapInitiativeId",
 title, objective, owner_user_id AS "ownerUserId", status, start_date AS "startDate",
 target_date AS "targetDate", success_measures AS "successMeasures",
 measurement_targets AS "measurementTargets", measured_outcomes AS "measuredOutcomes",
 notes, provenance, version, created_by AS "createdBy", updated_by AS "updatedBy",
 created_at AS "createdAt", updated_at AS "updatedAt"`

const controlSelect = `id, opportunity_id AS "opportunityId", pilot_plan_id AS "pilotPlanId",
 title, control_text AS "controlText", owner_user_id AS "ownerUserId",
 review_cadence AS "reviewCadence", status, notes, evidence_validation_ids AS "evidenceValidationIds",
 source_artifact_ids AS "sourceArtifactIds", provenance, version,
 created_by AS "createdBy", updated_by AS "updatedBy",
 created_at AS "createdAt", updated_at AS "updatedAt"`

router.use(authenticate)

async function checkMeasures(org:string,assessment:string,measures:z.infer<typeof measuredOutcomeSchema> = []) {
  await requireSourceArtifacts(org,assessment,[...new Set(measures.flatMap(m=>m.sourceArtifactId?[m.sourceArtifactId]:[]))])
  await requireValidationRecords(org,assessment,[...new Set(measures.flatMap(m=>m.evidenceValidationId?[m.evidenceValidationId]:[]))])
  for(const m of measures){
    if(m.observed && !m.observedOn)throw new AppError(400,'missing_date','Add a measurement date for the observed result.')
    if (m.observed && !validObservationDate(m)) throw new AppError(400,'invalid_observation_date','Use an actual measurement date from the baseline through today.')
    requireValidDateRange(m.baselineOn,m.targetOn)
  }
}

router.get('/organisations/:organisationId/assessments/:assessmentId/delivery/pilots', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(
    `SELECT ${pilotSelect} FROM assessment_pilot_plans
     WHERE organisation_id=$1 AND assessment_id=$2
     ORDER BY target_date NULLS LAST, updated_at DESC`,
    [org, assessment],
  )
  res.json({ pilots: result.rows })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/delivery/pilots', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  const input = createPilotSchema.parse(req.body)
  await access(org, assessment, auth.user.id, writeRoles)
  await checkMeasures(org,assessment,input.measuredOutcomes)
  await Promise.all([
    requireMemberReference(org, input.ownerUserId),
    requireOpportunityReference(org, assessment, input.opportunityId),
  ])
  requireValidDateRange(input.startDate, input.targetDate)
  requirePilotLifecycle(input)
  const result = await pool.query(
    `INSERT INTO assessment_pilot_plans
      (organisation_id, assessment_id, opportunity_id, roadmap_initiative_id,
       title, objective, owner_user_id, status, start_date, target_date,
       success_measures, measurement_targets, measured_outcomes, notes,
       provenance, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15::jsonb,$16,$16)
     RETURNING ${pilotSelect}`,
    [
      org, assessment, input.opportunityId ?? null, input.roadmapInitiativeId ?? null,
      input.title, input.objective ?? '', input.ownerUserId ?? null,
      input.status ?? 'draft', input.startDate ?? null, input.targetDate ?? null,
      JSON.stringify(input.successMeasures ?? []), JSON.stringify(input.measurementTargets ?? []),
      JSON.stringify(input.measuredOutcomes ?? []), input.notes ?? '',
      JSON.stringify(input.provenance ?? {}), auth.user.id,
    ],
  )
  res.status(201).json({ pilot: result.rows[0] })
}))

const updatePilotHandler = asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const pilotId = uuid.parse(req.params.pilotId)
  const input = updatePilotSchema.parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  await checkMeasures(org,assessment,input.measuredOutcomes)
  const current = await pool.query<{
    opportunity_id: string | null
    owner_user_id: string | null
    start_date: string | null
    target_date: string | null
    success_measures: string[]
    measurement_targets: string[]
    measured_outcomes: unknown[]
    status: string
  }>(
    `SELECT opportunity_id, owner_user_id, start_date::text, target_date::text,
       success_measures, measurement_targets, measured_outcomes, status
     FROM assessment_pilot_plans
     WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3`,
    [pilotId, org, assessment],
  )
  if (!current.rowCount) throw new AppError(404, 'pilot_not_found', 'Pilot plan not found')
  await Promise.all([
    requireMemberReference(org, input.ownerUserId),
    requireOpportunityReference(org, assessment, input.opportunityId),
  ])
  const next = {
    opportunityId: input.opportunityId !== undefined ? input.opportunityId : current.rows[0].opportunity_id,
    ownerUserId: input.ownerUserId !== undefined ? input.ownerUserId : current.rows[0].owner_user_id,
    startDate: input.startDate !== undefined ? input.startDate : current.rows[0].start_date,
    targetDate: input.targetDate !== undefined ? input.targetDate : current.rows[0].target_date,
    successMeasures: input.successMeasures ?? current.rows[0].success_measures,
    measurementTargets: input.measurementTargets ?? current.rows[0].measurement_targets,
    measuredOutcomes: input.measuredOutcomes ?? current.rows[0].measured_outcomes,
    status: input.status ?? current.rows[0].status,
  }
  requireValidDateRange(next.startDate, next.targetDate)
  requirePilotLifecycle(next)
  const values: unknown[] = []
  const sets: string[] = []
  const add = (column: string, value: unknown, cast = '') => {
    values.push(value)
    sets.push(`${column}=$${values.length}${cast}`)
  }
  if (input.opportunityId !== undefined) add('opportunity_id', input.opportunityId, '::uuid')
  if (input.roadmapInitiativeId !== undefined) add('roadmap_initiative_id', input.roadmapInitiativeId, '::uuid')
  if (input.title !== undefined) add('title', input.title)
  if (input.objective !== undefined) add('objective', input.objective)
  if (input.ownerUserId !== undefined) add('owner_user_id', input.ownerUserId, '::uuid')
  if (input.status !== undefined) add('status', input.status)
  if (input.startDate !== undefined) add('start_date', input.startDate, '::date')
  if (input.targetDate !== undefined) add('target_date', input.targetDate, '::date')
  if (input.successMeasures !== undefined) add('success_measures', JSON.stringify(input.successMeasures), '::jsonb')
  if (input.measurementTargets !== undefined) add('measurement_targets', JSON.stringify(input.measurementTargets), '::jsonb')
  if (input.measuredOutcomes !== undefined) add('measured_outcomes', JSON.stringify(input.measuredOutcomes), '::jsonb')
  if (input.notes !== undefined) add('notes', input.notes)
  if (input.provenance !== undefined) add('provenance', JSON.stringify(input.provenance), '::jsonb')
  add('updated_by', auth.user.id, '::uuid')
  values.push(pilotId, org, assessment, input.expectedVersion)
  const offset = values.length - 3
  const result = await pool.query(
    `UPDATE assessment_pilot_plans
     SET ${sets.join(', ')}, version=version+1, updated_at=now()
     WHERE id=$${offset} AND organisation_id=$${offset + 1}
       AND assessment_id=$${offset + 2} AND version=$${offset + 3}
     RETURNING ${pilotSelect}`,
    values,
  )
  if (!result.rowCount) throw new AppError(409, 'version_conflict', 'Pilot plan changed elsewhere')
  res.json({ pilot: result.rows[0] })
})

router.patch('/organisations/:organisationId/assessments/:assessmentId/delivery/pilots/:pilotId', updatePilotHandler)
router.put('/organisations/:organisationId/assessments/:assessmentId/delivery/pilots/:pilotId', updatePilotHandler)

router.delete('/organisations/:organisationId/assessments/:assessmentId/delivery/pilots/:pilotId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const pilotId = uuid.parse(req.params.pilotId)
  const input = expectedVersionSchema.parse(req.query)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  const result = await pool.query(
    `UPDATE assessment_pilot_plans SET status='cancelled', version=version+1,
       updated_by=$1, updated_at=now()
     WHERE id=$2 AND organisation_id=$3 AND assessment_id=$4 AND version=$5
     RETURNING id`,
    [auth.user.id, pilotId, org, assessment, input.expectedVersion],
  )
  if (!result.rowCount) throw new AppError(409, 'version_conflict', 'Pilot plan changed elsewhere')
  res.status(204).send()
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/delivery/pilots/:pilotId/decisions', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const pilotId = uuid.parse(req.params.pilotId)
  const input = pilotDecisionSchema.parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  await Promise.all([
    requireValidationRecords(org, assessment, input.evidenceValidationIds),
    requireSourceArtifacts(org, assessment, input.evidenceArtifactIds),
  ])
  const pilot = await pool.query('SELECT id FROM assessment_pilot_plans WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3', [pilotId, org, assessment])
  if (!pilot.rowCount) throw new AppError(404, 'pilot_not_found', 'Pilot plan not found')
  const result = await pool.query(
    `INSERT INTO assessment_pilot_decisions
      (organisation_id, assessment_id, pilot_plan_id, decision, rationale,
       evidence_validation_ids, evidence_artifact_ids, observed_on, decided_by)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9)
     RETURNING id, pilot_plan_id AS "pilotPlanId", decision, rationale,
       evidence_validation_ids AS "evidenceValidationIds",
       evidence_artifact_ids AS "evidenceArtifactIds", observed_on AS "observedOn",
       decided_by AS "decidedBy", created_at AS "createdAt"`,
    [org, assessment, pilotId, input.decision, input.rationale, JSON.stringify(input.evidenceValidationIds), JSON.stringify(input.evidenceArtifactIds), input.observedOn ?? null, auth.user.id],
  )
  res.status(201).json({ decision: result.rows[0] })
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/delivery/governance-controls', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(
    `SELECT ${controlSelect} FROM assessment_governance_register_items
     WHERE organisation_id=$1 AND assessment_id=$2
     ORDER BY status, updated_at DESC`,
    [org, assessment],
  )
  res.json({ controls: result.rows })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/delivery/governance-controls', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  const input = createControlSchema.parse(req.body)
  await access(org, assessment, auth.user.id, writeRoles)
  await Promise.all([
    requireMemberReference(org, input.ownerUserId),
    requireOpportunityReference(org, assessment, input.opportunityId),
    requireValidationRecords(org, assessment, input.evidenceValidationIds),
    requireSourceArtifacts(org, assessment, input.sourceArtifactIds),
  ])
  requireControlLifecycle(input)
  const result = await pool.query(
    `INSERT INTO assessment_governance_register_items
      (organisation_id, assessment_id, opportunity_id, pilot_plan_id, title,
       control_text, owner_user_id, review_cadence, status, notes,
       evidence_validation_ids, source_artifact_ids, provenance, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14,$14)
     RETURNING ${controlSelect}`,
    [
      org, assessment, input.opportunityId ?? null, input.pilotPlanId ?? null,
      input.title, input.controlText ?? '', input.ownerUserId ?? null,
      input.reviewCadence ?? '', input.status ?? 'draft', input.notes ?? '',
      JSON.stringify(input.evidenceValidationIds ?? []), JSON.stringify(input.sourceArtifactIds ?? []),
      JSON.stringify(input.provenance ?? {}), auth.user.id,
    ],
  )
  res.status(201).json({ control: result.rows[0] })
}))

const updateControlHandler = asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const controlId = uuid.parse(req.params.controlId)
  const auth = (req as AuthenticatedRequest).auth
  const input = updateControlSchema.parse(req.body)
  await access(org, assessment, auth.user.id, writeRoles)
  const current = await pool.query<{ owner_user_id: string | null; control_text: string; review_cadence: string; status: string }>(
    `SELECT owner_user_id, control_text, review_cadence, status
     FROM assessment_governance_register_items
     WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3`,
    [controlId, org, assessment],
  )
  if (!current.rowCount) throw new AppError(404, 'control_not_found', 'Governance control not found')
  await Promise.all([
    requireMemberReference(org, input.ownerUserId),
    requireOpportunityReference(org, assessment, input.opportunityId),
    requireValidationRecords(org, assessment, input.evidenceValidationIds),
    requireSourceArtifacts(org, assessment, input.sourceArtifactIds),
  ])
  requireControlLifecycle({
    ownerUserId: input.ownerUserId !== undefined ? input.ownerUserId : current.rows[0].owner_user_id,
    controlText: input.controlText ?? current.rows[0].control_text,
    reviewCadence: input.reviewCadence ?? current.rows[0].review_cadence,
    status: input.status ?? current.rows[0].status,
  })
  const values: unknown[] = []
  const sets: string[] = []
  const add = (column: string, value: unknown, cast = '') => {
    values.push(value)
    sets.push(`${column}=$${values.length}${cast}`)
  }
  if (input.opportunityId !== undefined) add('opportunity_id', input.opportunityId, '::uuid')
  if (input.pilotPlanId !== undefined) add('pilot_plan_id', input.pilotPlanId, '::uuid')
  if (input.title !== undefined) add('title', input.title)
  if (input.controlText !== undefined) add('control_text', input.controlText)
  if (input.ownerUserId !== undefined) add('owner_user_id', input.ownerUserId, '::uuid')
  if (input.reviewCadence !== undefined) add('review_cadence', input.reviewCadence)
  if (input.status !== undefined) add('status', input.status)
  if (input.notes !== undefined) add('notes', input.notes)
  if (input.evidenceValidationIds !== undefined) add('evidence_validation_ids', JSON.stringify(input.evidenceValidationIds), '::jsonb')
  if (input.sourceArtifactIds !== undefined) add('source_artifact_ids', JSON.stringify(input.sourceArtifactIds), '::jsonb')
  if (input.provenance !== undefined) add('provenance', JSON.stringify(input.provenance), '::jsonb')
  add('updated_by', auth.user.id, '::uuid')
  values.push(controlId, org, assessment, input.expectedVersion)
  const offset = values.length - 3
  const result = await pool.query(
    `UPDATE assessment_governance_register_items
     SET ${sets.join(', ')}, version=version+1, updated_at=now()
     WHERE id=$${offset} AND organisation_id=$${offset + 1}
       AND assessment_id=$${offset + 2} AND version=$${offset + 3}
     RETURNING ${controlSelect}`,
    values,
  )
  if (!result.rowCount) throw new AppError(409, 'version_conflict', 'Governance control changed elsewhere')
  res.json({ control: result.rows[0] })
})

router.patch('/organisations/:organisationId/assessments/:assessmentId/delivery/governance-controls/:controlId', updateControlHandler)
router.put('/organisations/:organisationId/assessments/:assessmentId/delivery/governance-controls/:controlId', updateControlHandler)

router.delete('/organisations/:organisationId/assessments/:assessmentId/delivery/governance-controls/:controlId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const controlId = uuid.parse(req.params.controlId)
  const input = expectedVersionSchema.parse(req.query)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  const result = await pool.query(
    `UPDATE assessment_governance_register_items SET status='retired', version=version+1,
       updated_by=$1, updated_at=now()
     WHERE id=$2 AND organisation_id=$3 AND assessment_id=$4 AND version=$5
     RETURNING id`,
    [auth.user.id, controlId, org, assessment, input.expectedVersion],
  )
  if (!result.rowCount) throw new AppError(409, 'version_conflict', 'Governance control changed elsewhere')
  res.status(204).send()
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/delivery/validate-roadmap', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const initiatives = await pool.query<{
    id: string
    owner_user_id: string | null
    start_date: string | null
    target_date: string | null
    success_measures: string[]
    status: string
  }>(
    `SELECT id, owner_user_id, start_date::text, target_date::text, success_measures, status
     FROM roadmap_initiatives
     WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'cancelled'`,
    [org, assessment],
  )
  const dependencies = await pool.query<{ initiative_id: string; depends_on_id: string }>(
    `SELECT dependency.initiative_id, dependency.depends_on_id
     FROM roadmap_initiative_dependencies dependency
     JOIN roadmap_initiatives initiative ON initiative.id = dependency.initiative_id
     WHERE initiative.organisation_id=$1 AND initiative.assessment_id=$2`,
    [org, assessment],
  )
  const findings: Array<{ code: string; initiativeId?: string; message: string }> = []
  const existingIds = new Set(initiatives.rows.map((initiative) => initiative.id))
  for (const initiative of initiatives.rows) {
    if (['ready', 'in_progress'].includes(initiative.status)) {
      if (!initiative.owner_user_id) findings.push({ code: 'owner_required', initiativeId: initiative.id, message: 'Ready initiatives require an owner' })
      if (!initiative.target_date) findings.push({ code: 'target_date_required', initiativeId: initiative.id, message: 'Ready initiatives require a target date' })
      if (!initiative.success_measures.length) findings.push({ code: 'success_measure_required', initiativeId: initiative.id, message: 'Ready initiatives require success measures' })
    }
    if (initiative.start_date && initiative.target_date && initiative.target_date < initiative.start_date) {
      findings.push({ code: 'invalid_date_range', initiativeId: initiative.id, message: 'Target date cannot be before start date' })
    }
  }
  for (const dependency of dependencies.rows) {
    if (!existingIds.has(dependency.depends_on_id)) {
      findings.push({ code: 'missing_dependency', initiativeId: dependency.initiative_id, message: 'Dependency is missing from this roadmap' })
    }
  }
  const graph = new Map<string, string[]>()
  for (const dependency of dependencies.rows) {
    graph.set(dependency.initiative_id, [...(graph.get(dependency.initiative_id) ?? []), dependency.depends_on_id])
  }
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true
    if (visited.has(id)) return false
    visiting.add(id)
    for (const next of graph.get(id) ?? []) {
      if (visit(next)) return true
    }
    visiting.delete(id)
    visited.add(id)
    return false
  }
  for (const id of existingIds) {
    if (visit(id)) {
      findings.push({ code: 'dependency_cycle', initiativeId: id, message: 'Roadmap dependencies cannot form a cycle' })
      break
    }
  }
  res.json({ valid: findings.length === 0, findings })
}))

const programmeInput=z.object({
  start:dateSchema,days:z.number().int().min(7).max(365),parallel:z.number().int().min(1).max(20),
  ids:z.array(uuid).min(1).max(100),reviewedHash:z.string().length(64).optional(),
})
router.post('/organisations/:organisationId/assessments/:assessmentId/delivery/programme',asyncHandler(async(req,res)=>{
  const {org,assessment}=params(req)
  const user=(req as AuthenticatedRequest).auth.user.id
  const input=programmeInput.parse(req.body)
  await access(org,assessment,user,writeRoles)
  const result=await withTransaction(async db=>{
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[assessment])
    const cases=(await db.query<ProgrammeCase>(`SELECT o.id,o.title,o.owner_user_id AS "ownerUserId",o.desired_outcome AS "desiredOutcome",
      o.solution_prerequisites AS "solutionPrerequisites",o.solution_controls AS "solutionControls",o.microsoft_products AS "microsoftProducts",
      o.priority_band AS "priorityBand",o.status,o.pilot_plan AS "pilotPlan",o.process_knowledge_id AS "processKnowledgeId",
      o.currency,o.value_validated AS "valueValidated",COALESCE(o.annual_value_base,o.annual_value)::float8 AS "annualValueBase",
      o.solution_rationale AS "solutionRationale",o.version FROM assessment_opportunities o
      WHERE o.organisation_id=$1 AND o.assessment_id=$2 AND o.id=ANY($3::uuid[])
      AND COALESCE((SELECT decision FROM assessment_governance_decisions d
        WHERE d.organisation_id=$1 AND d.assessment_id=$2 AND d.opportunity_id=o.id
        ORDER BY d.created_at DESC, d.id LIMIT 1),'') NOT IN ('defer','reject')
      AND NOT EXISTS (SELECT 1 FROM roadmap_initiatives r WHERE r.assessment_id=$2 AND r.opportunity_id=o.id AND r.status<>'cancelled')
      AND NOT EXISTS (SELECT 1 FROM assessment_pilot_plans p WHERE p.assessment_id=$2 AND p.opportunity_id=o.id AND p.status<>'cancelled')
      AND NOT EXISTS (SELECT 1 FROM assessment_governance_register_items g WHERE g.assessment_id=$2 AND g.opportunity_id=o.id AND g.status<>'retired')
      ORDER BY o.id FOR UPDATE`,[org,assessment,input.ids])).rows
    const plan=deliveryPlan(cases,input.start,input.days,input.parallel)
    const hash=hashAcceleratorInput({cases,plan})
    if(!input.reviewedHash)return {plan,hash,skipped:input.ids.length-plan.length}
    if(input.reviewedHash!==hash||!plan.length)throw new AppError(409,'changed_programme','The draft has changed. Preview the current plan before saving.')
    const links=new Map<string,string>()
    for(const row of plan){
      const item=cases.find(c=>c.id===row.opportunityId)!
      const notes=[row.scope,...row.prerequisites,row.roles.join(', '),row.training,...row.milestones.map(m=>m.date+' · '+m.label),'Benefits review · '+row.review].join('\n')
      const record=(await db.query(`INSERT INTO roadmap_initiatives(organisation_id,assessment_id,opportunity_id,owner_user_id,title,description,stage,
        period,start_date,target_date,sequence,currency,success_measures,risks,notes,created_by,updated_by,expected_value)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16,$17) RETURNING id`,
        [org,assessment,row.opportunityId,row.ownerUserId,row.title,row.description,row.stage,input.days+' day pilot',row.startDate,row.targetDate,
          row.sequence,item.currency,JSON.stringify(row.measures),JSON.stringify(row.prerequisites),notes.slice(0,3000),user,item.valueValidated?item.annualValueBase:null])).rows[0]
      for(const previous of row.dependencies)await db.query('INSERT INTO roadmap_initiative_dependencies(initiative_id,depends_on_id) VALUES ($1,$2)',[record.id,links.get(previous)])
      links.set(row.opportunityId,record.id)
      const pilot=(await db.query(`INSERT INTO assessment_pilot_plans(organisation_id,assessment_id,opportunity_id,owner_user_id,roadmap_initiative_id,title,objective,
        start_date,target_date,success_measures,notes,provenance,created_by,updated_by,origin_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$14) RETURNING id`,
        [org,assessment,row.opportunityId,row.ownerUserId,record.id,row.title,row.scope,row.startDate,row.targetDate,JSON.stringify(row.measures),
          row.training,{source:'delivery_programme',plan:row,version:item.version},user,'programme:'+row.opportunityId])).rows[0]
      await db.query(`INSERT INTO assessment_governance_register_items(organisation_id,assessment_id,opportunity_id,owner_user_id,pilot_plan_id,title,control_text,
        review_cadence,notes,created_by,updated_by,origin_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'Start, pilot close and benefits review',$8,$9,$9,$10)`,[org,assessment,row.opportunityId,row.ownerUserId,pilot.id,
        'Review · '+item.title,row.controls.join('\n').slice(0,3000),'Proposed benefits review · '+row.review,user,'programme:'+row.opportunityId])
    }
    await db.query('UPDATE assessments SET version=version+1,updated_at=now() WHERE id=$1',[assessment])
    await db.query(`INSERT INTO audit_events(organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
      VALUES($1,$2,'delivery.programme_drafted','assessment',$3,$4)`,[org,user,assessment,{hash,links:Object.fromEntries(links)}])
    return {created:plan.length}
  })
  res.json(result)
}))

export const deliveryRouter = router
