import type { QueryResult, QueryResultRow } from 'pg'
import { Router } from 'express'
import { z } from 'zod'
import { calculateAssessmentProgress, type AssessmentProgressCounts } from '../lib/assessment-progress'
import { buildAssessmentCockpit } from '../lib/cockpit'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { evaluateDecisionReadiness } from '../lib/readiness'
import { pool, withTransaction } from '../db'
import { authenticate } from '../middleware/auth'
import {
  acceleratorProposalSelect,
  createOrLoadAcceleratorRun,
  insertAcceleratorProposals,
  listAcceleratorProposals,
  listAcceleratorRuns,
  processBatchItems,
  refreshAcceleratorRunTelemetry,
  type AcceleratorProposalFieldRecord,
  type AcceleratorProposalInput,
  type AcceleratorProposalRecord,
  type AcceleratorRunRecord,
  updateAcceleratorRunState,
} from '../services/accelerators'
import { requireOrganisationRole } from '../services/authorisation'
import {
  buildDeterministicEvidenceSuggestions,
  buildEvidenceProposalItems,
  type EvidenceProposalExistingRecord,
  type EvidenceProposalTarget,
} from '../services/evidence-proposals'
import {
  applyDiscoveryBlueprintItem,
  applyProcessPackBlueprintItem,
  buildLaunchBlueprint,
} from '../services/launch-blueprints'
import { requestEvidenceLinkSuggestions } from '../services/openrouter'
import { compilePortfolioFieldProposals } from '../services/portfolio-compiler'
import { buildRoadmapBundleProposals } from '../services/roadmap-bundle'
import { requireAssessment } from '../services/tenancy'
import type { AuthenticatedRequest, MembershipRole } from '../types'

const router = Router()
const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const readRoles: MembershipRole[] = ['owner', 'admin', 'consultant', 'participant', 'viewer']
const consultantWriteRoles: MembershipRole[] = ['owner', 'admin', 'consultant']
const proposalFieldSelect = `id,
  proposal_id AS "proposalId",
  field_path AS "fieldPath",
  proposed_value AS "proposedValue",
  confidence,
  source_artifact_id AS "sourceArtifactId",
  source_validation_id AS "sourceValidationId",
  source_quote AS "sourceQuote",
  provenance,
  created_at AS "createdAt"`
const opportunityProposalFields: Record<string, string> = {
  processKnowledgeId: 'process_knowledge_id',
  ownerUserId: 'owner_user_id',
  title: 'title',
  description: 'description',
  desiredOutcome: 'desired_outcome',
  opportunityType: 'opportunity_type',
  status: 'status',
  microsoftSolutionArea: 'microsoft_solution_area',
  microsoftProducts: 'microsoft_products',
  microsoftCapability: 'microsoft_capability',
  solutionRationale: 'solution_rationale',
  solutionConfidence: 'solution_confidence',
  solutionArchitecture: 'solution_architecture',
  solutionPrerequisites: 'solution_prerequisites',
  solutionControls: 'solution_controls',
  licensingConsiderations: 'licensing_considerations',
  implementationConsiderations: 'implementation_considerations',
  pilotPlan: 'pilot_plan',
  leadershipRationale: 'leadership_rationale',
  currency: 'currency',
  annualValue: 'annual_value',
  annualValueLow: 'annual_value_low',
  annualValueBase: 'annual_value_base',
  annualValueHigh: 'annual_value_high',
  investmentRequired: 'investment_required',
  investmentRequiredLow: 'investment_required_low',
  investmentRequiredBase: 'investment_required_base',
  investmentRequiredHigh: 'investment_required_high',
  annualHoursSaved: 'annual_hours_saved',
  paybackMonths: 'payback_months',
  valueConfidence: 'value_confidence',
  valueAssumptions: 'value_assumptions',
  valueDriverInputs: 'value_driver_inputs',
  valueFormula: 'value_formula',
  valueSource: 'value_source',
  valueSourceMetadata: 'value_source_metadata',
  valueScore: 'value_score',
  feasibilityScore: 'feasibility_score',
  readinessScore: 'readiness_score',
  strategicAlignmentScore: 'strategic_alignment_score',
  riskScore: 'risk_score',
  weightedScore: 'weighted_score',
  scoringWeights: 'scoring_weights',
  scoreRationale: 'score_rationale',
  priorityBand: 'priority_band',
  nextStep: 'next_step',
  provenance: 'provenance',
}
const opportunityJsonFields = new Set([
  'valueAssumptions',
  'valueDriverInputs',
  'valueSourceMetadata',
  'scoringWeights',
  'provenance',
])
const opportunityTextArrayFields = new Set([
  'microsoftProducts',
  'solutionPrerequisites',
  'solutionControls',
])

const runSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(240),
})
const launchBlueprintSchema = runSchema.extend({
  selectedTemplateIds: z.array(z.string().trim().min(1).max(120)).max(60).default([]),
})
const evidenceSchema = runSchema.extend({
  notes: z.string().trim().min(20).max(20_000),
  sourceReference: z.string().trim().max(1000).default('Workshop notes'),
  sourceArtifactId: uuid.nullable().optional(),
  observedOn: isoDate.nullable().optional(),
})
const portfolioSchema = runSchema.extend({
  opportunityIds: z.array(uuid).max(200).default([]),
})
const reviewActionSchema = z.object({
  proposalId: uuid,
  expectedVersion: z.number().int().positive(),
  action: z.enum(['accepted', 'rejected']),
})
const reviewSchema = z.object({
  items: z.array(reviewActionSchema).min(1).max(200),
})
const applySchema = z.object({
  proposalIds: z.array(uuid).min(1).max(200),
})
const remediationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('close_preparation_task'),
    taskId: uuid,
    expectedVersion: z.number().int().positive(),
    status: z.enum(['complete', 'cancelled', 'in_progress', 'blocked']),
  }),
  z.object({
    action: z.literal('resolve_decision_ask'),
    askId: uuid,
    expectedVersion: z.number().int().positive(),
    status: z.enum(['decided', 'deferred', 'cancelled']),
  }),
  z.object({
    action: z.literal('review_proposal'),
    proposalId: uuid,
    expectedVersion: z.number().int().positive(),
    reviewStatus: z.enum(['accepted', 'rejected']),
  }),
  z.object({
    action: z.literal('accept_and_apply_proposal'),
    proposalId: uuid,
    expectedVersion: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('apply_proposal'),
    proposalId: uuid,
  }),
])

interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]): Promise<QueryResult<R>>
}

async function access(organisationId: string, assessmentId: string, userId: string, roles: MembershipRole[]) {
  await requireOrganisationRole(organisationId, userId, roles)
  await requireAssessment(organisationId, assessmentId)
}

function params(request: { params: { organisationId?: unknown; assessmentId?: unknown } }) {
  return {
    organisationId: uuid.parse(String(request.params.organisationId)),
    assessmentId: uuid.parse(String(request.params.assessmentId)),
  }
}

async function loadAssessmentProgress(
  db: Queryable,
  organisationId: string,
  assessmentId: string,
) {
  const result = await db.query<AssessmentProgressCounts>(
    `WITH opportunities AS (
       SELECT id, discovery_item_id, process_knowledge_id, title, description,
              desired_outcome, owner_user_id, next_step, annual_value,
              annual_value_low, annual_value_base, annual_value_high,
              microsoft_solution_area, microsoft_products, microsoft_capability
       FROM assessment_opportunities
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'archived'
     ),
     validations AS (
       SELECT validation.*,
              EXISTS (
                SELECT 1 FROM opportunities opportunity
                WHERE opportunity.id = validation.opportunity_id
                   OR (validation.opportunity_id IS NULL AND opportunity.discovery_item_id = validation.discovery_item_id)
                   OR (validation.opportunity_id IS NULL AND opportunity.process_knowledge_id = validation.knowledge_item_id)
              ) AS linked
       FROM assessment_validation_records validation
       WHERE validation.organisation_id = $1 AND validation.assessment_id = $2 AND validation.status <> 'superseded'
     ),
     roadmap AS (
       SELECT DISTINCT initiative.opportunity_id
       FROM roadmap_initiatives initiative
       WHERE initiative.organisation_id = $1 AND initiative.assessment_id = $2
         AND initiative.opportunity_id IS NOT NULL AND initiative.status <> 'cancelled'
         AND initiative.owner_user_id IS NOT NULL AND initiative.target_date IS NOT NULL
         AND jsonb_array_length(initiative.success_measures) > 0
     )
     SELECT
       (SELECT count(*)::int FROM assessment_discovery_items
        WHERE organisation_id = $1 AND assessment_id = $2
          AND kind = 'use_case' AND status = 'selected') AS "selectedDiscovery",
       (SELECT count(*)::int FROM opportunities) AS opportunities,
       (SELECT count(*)::int FROM opportunities
        WHERE title <> '' AND description <> '' AND desired_outcome <> ''
          AND owner_user_id IS NOT NULL AND next_step <> '') AS "completeOpportunities",
       (SELECT count(*)::int FROM validations WHERE linked) AS evidence,
       (SELECT count(*)::int FROM validations
        WHERE linked AND (status = 'validated' OR outcome = 'confirmed')) AS "confirmedEvidence",
       (SELECT count(*)::int FROM validations
        WHERE subject_type IN ('process', 'activity')) AS "processValidations",
       (SELECT count(*)::int FROM validations
        WHERE subject_type IN ('process', 'activity')
          AND (status = 'validated' OR outcome = 'confirmed')) AS "confirmedProcessValidations",
       (SELECT count(*)::int FROM opportunities
        WHERE annual_value IS NOT NULL OR annual_value_low IS NOT NULL
           OR annual_value_base IS NOT NULL OR annual_value_high IS NOT NULL) AS value,
       (SELECT count(*)::int FROM opportunities
        WHERE microsoft_solution_area <> '' OR cardinality(microsoft_products) > 0
           OR microsoft_capability <> '') AS solution,
       (SELECT count(*)::int FROM roadmap) AS roadmap,
       (SELECT count(*)::int FROM roadmap
        WHERE opportunity_id IN (SELECT id FROM opportunities)) AS "roadmapReady",
       (SELECT count(*)::int FROM validations
        WHERE linked AND subject_type = 'decision') AS decisions,
       (SELECT count(*)::int FROM validations
        WHERE linked AND subject_type = 'decision'
          AND (status = 'validated' OR outcome = 'confirmed')) AS "confirmedDecisions"`,
    [organisationId, assessmentId],
  )
  return calculateAssessmentProgress(result.rows[0] ?? {
    selectedDiscovery: 0,
    opportunities: 0,
    completeOpportunities: 0,
    evidence: 0,
    confirmedEvidence: 0,
    processValidations: 0,
    confirmedProcessValidations: 0,
    value: 0,
    solution: 0,
    roadmap: 0,
    roadmapReady: 0,
    decisions: 0,
    confirmedDecisions: 0,
  })
}

async function loadProposal(
  db: Queryable,
  proposalId: string,
  organisationId: string,
  assessmentId: string,
  lock = false,
) {
  const proposal = await db.query<AcceleratorProposalRecord>(
    `SELECT ${acceleratorProposalSelect}
     FROM accelerator_proposals
     WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3${lock ? ' FOR UPDATE' : ''}`,
    [proposalId, organisationId, assessmentId],
  )
  if (!proposal.rowCount) {
    throw new AppError(404, 'proposal_not_found', 'Proposal not found')
  }
  const fields = await db.query<AcceleratorProposalFieldRecord>(
    `SELECT ${proposalFieldSelect}
     FROM accelerator_proposal_fields
     WHERE proposal_id = $1
     ORDER BY field_path`,
    [proposalId],
  )
  return {
    ...proposal.rows[0],
    fields: fields.rows,
  }
}

async function recordAudit(
  db: Queryable,
  organisationId: string,
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) {
  await db.query(
    `INSERT INTO audit_events
      (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [organisationId, userId, action, entityType, entityId, JSON.stringify(metadata)],
  )
}

async function ensureMemberReference(organisationId: string, userId: string | null | undefined) {
  if (!userId) return
  const member = await pool.query(
    `SELECT 1
     FROM memberships
     WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  )
  if (!member.rowCount) {
    throw new AppError(400, 'invalid_owner', 'The owner must belong to the organisation')
  }
}

async function ensureArtifactReference(organisationId: string, assessmentId: string, sourceArtifactId: string | null | undefined) {
  if (!sourceArtifactId) return
  const artifact = await pool.query(
    `SELECT 1
     FROM source_artifacts
     WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3 AND status = 'active'`,
    [sourceArtifactId, organisationId, assessmentId],
  )
  if (!artifact.rowCount) {
    throw new AppError(400, 'invalid_source_artifact', 'Source artifact not found')
  }
}

async function setProposalReviewStatus(args: {
  organisationId: string
  assessmentId: string
  proposalId: string
  expectedVersion: number
  reviewStatus: 'accepted' | 'rejected'
  userId: string
}) {
  return withTransaction(async (client) => {
    const current = await loadProposal(client, args.proposalId, args.organisationId, args.assessmentId, true)
    if (current.reviewStatus === args.reviewStatus) {
      return current
    }
    if (current.version !== args.expectedVersion) {
      throw new AppError(409, 'version_conflict', 'This proposal changed elsewhere. Refresh before reviewing it.')
    }
    const updated = await client.query<AcceleratorProposalRecord>(
      `UPDATE accelerator_proposals
       SET review_status = $1,
           reviewed_by = $2,
           reviewed_at = now(),
           version = version + 1,
           updated_at = now()
       WHERE id = $3
       RETURNING ${acceleratorProposalSelect}`,
      [args.reviewStatus, args.userId, args.proposalId],
    )
    await refreshAcceleratorRunTelemetry(current.runId, client)
    await recordAudit(client, args.organisationId, args.userId, 'accelerator.proposal_reviewed', 'accelerator_proposal', args.proposalId, {
      assessmentId: args.assessmentId,
      runId: current.runId,
      reviewStatus: args.reviewStatus,
    })
    return {
      ...updated.rows[0],
      fields: current.fields,
    }
  })
}

async function applyEvidenceProposal(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  const changes = proposal.proposedChanges
  await ensureArtifactReference(organisationId, assessmentId, typeof changes.sourceArtifactId === 'string' ? changes.sourceArtifactId : null)
  const created = await client.query<{ id: string }>(
    `WITH existing AS (
       SELECT id
       FROM assessment_validation_records
       WHERE organisation_id = $1
         AND assessment_id = $2
         AND knowledge_item_id IS NOT DISTINCT FROM $3::uuid
         AND opportunity_id IS NOT DISTINCT FROM $4::uuid
         AND subject_type = $5
         AND question = $6
         AND response = $7
         AND source_reference = $8
         AND status <> 'superseded'
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO assessment_validation_records
         (organisation_id, assessment_id, knowledge_item_id, opportunity_id,
          subject_type, question, response, outcome, evidence_type,
          source_reference, source_artifact_id, confidence, provenance,
          status, observed_on, created_by, updated_by)
       SELECT $1, $2, $3::uuid, $4::uuid, $5, $6, $7, $9, $10, $8, $11::uuid, $12, $13, $14, $15::date, $16, $16
       WHERE NOT EXISTS (SELECT 1 FROM existing)
       RETURNING id
     )
     SELECT id FROM inserted
     UNION ALL
     SELECT id FROM existing
     LIMIT 1`,
    [
      organisationId,
      assessmentId,
      typeof changes.knowledgeItemId === 'string' ? changes.knowledgeItemId : null,
      typeof changes.opportunityId === 'string' ? changes.opportunityId : null,
      String(changes.subjectType ?? 'opportunity'),
      String(changes.question ?? ''),
      String(changes.response ?? ''),
      String(changes.sourceReference ?? ''),
      String(changes.outcome ?? 'review'),
      String(changes.evidenceType ?? 'workshop'),
      typeof changes.sourceArtifactId === 'string' ? changes.sourceArtifactId : null,
      String(changes.confidence ?? 'unverified'),
      String(changes.provenance ?? 'ai_assisted'),
      String(changes.status ?? 'open'),
      typeof changes.observedOn === 'string' ? changes.observedOn : null,
      userId,
    ],
  )
  return { entityType: 'validation', entityId: created.rows[0].id }
}

async function applyOpportunityProposal(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  if (!proposal.targetId) {
    throw new AppError(400, 'invalid_proposal', 'Opportunity proposal target is required')
  }
  const current = await client.query<{
    id: string
    version: number
    provenance: Record<string, unknown>
    valueSourceMetadata: Record<string, unknown>
  }>(
    `SELECT id,
            version,
            provenance,
            value_source_metadata AS "valueSourceMetadata"
     FROM assessment_opportunities
     WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3 AND status <> 'archived'
     FOR UPDATE`,
    [proposal.targetId, organisationId, assessmentId],
  )
  if (!current.rowCount) {
    throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
  }
  if (proposal.targetVersion !== null && current.rows[0].version !== proposal.targetVersion) {
    throw new AppError(409, 'version_conflict', 'This opportunity changed since the proposal was generated. Regenerate the proposal before applying it.')
  }
  const assignments: string[] = []
  const values: unknown[] = []
  for (const [key, value] of Object.entries(proposal.proposedChanges)) {
    const column = opportunityProposalFields[key]
    if (!column) {
      throw new AppError(400, 'invalid_proposal', `Field ${key} cannot be applied to an opportunity`)
    }
    values.push(
      opportunityJsonFields.has(key)
        ? JSON.stringify(value)
        : value,
    )
    assignments.push(
      `${column} = $${values.length}${opportunityTextArrayFields.has(key) ? '::text[]' : opportunityJsonFields.has(key) ? '::jsonb' : ''}`,
    )
  }
  const fieldProvenance = Object.fromEntries((proposal.fields ?? []).map((field) => [
    field.fieldPath,
    {
      confidence: field.confidence,
      sourceArtifactId: field.sourceArtifactId,
      sourceValidationId: field.sourceValidationId,
      sourceQuote: field.sourceQuote,
      provenance: field.provenance,
    },
  ]))
  values.push(JSON.stringify({
    accelerator: {
      lastProposalId: proposal.id,
      lastRunId: proposal.runId,
      appliedAt: new Date().toISOString(),
      fields: fieldProvenance,
    },
  }))
  assignments.push(`provenance = COALESCE(provenance, '{}'::jsonb) || $${values.length}::jsonb`)
  values.push(JSON.stringify({
    acceleratorProposalId: proposal.id,
    acceleratorRunId: proposal.runId,
    fields: fieldProvenance,
  }))
  assignments.push(`value_source_metadata = COALESCE(value_source_metadata, '{}'::jsonb) || $${values.length}::jsonb`)
  values.push(userId, proposal.targetId)
  assignments.push(`updated_by = $${values.length - 1}`)
  await client.query(
    `UPDATE assessment_opportunities
     SET ${assignments.join(', ')},
         version = version + 1,
         updated_at = now()
     WHERE id = $${values.length}`,
    values,
  )
  return { entityType: 'opportunity', entityId: proposal.targetId }
}

async function insertRoadmapInitiative(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  const changes = proposal.proposedChanges
  await ensureMemberReference(organisationId, typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null)
  const created = await client.query<{ id: string }>(
    `WITH existing AS (
       SELECT id
       FROM roadmap_initiatives
       WHERE organisation_id = $1
         AND assessment_id = $2
         AND opportunity_id IS NOT DISTINCT FROM $3::uuid
         AND lower(title) = lower($4)
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO roadmap_initiatives
         (organisation_id, assessment_id, opportunity_id, owner_user_id, title,
          description, stage, period, status, start_date, target_date,
          sequence, expected_value, currency, success_measures, risks, notes,
          created_by, updated_by)
       SELECT $1, $2, $3::uuid, $5::uuid, $4, $6, $7, $8, $9, $10::date, $11::date,
              COALESCE((SELECT max(sequence) + 1 FROM roadmap_initiatives WHERE assessment_id = $2), 1),
              $12, $13, $14::jsonb, $15::jsonb, $16, $17, $17
       WHERE NOT EXISTS (SELECT 1 FROM existing)
       RETURNING id
     )
     SELECT id FROM inserted
     UNION ALL
     SELECT id FROM existing
     LIMIT 1`,
    [
      organisationId,
      assessmentId,
      typeof changes.opportunityId === 'string' ? changes.opportunityId : null,
      String(changes.title ?? ''),
      typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null,
      String(changes.description ?? ''),
      String(changes.stage ?? 'near_term'),
      String(changes.period ?? ''),
      String(changes.status ?? 'draft'),
      typeof changes.startDate === 'string' ? changes.startDate : null,
      typeof changes.targetDate === 'string' ? changes.targetDate : null,
      typeof changes.expectedValue === 'number' ? changes.expectedValue : null,
      String(changes.currency ?? 'GBP'),
      JSON.stringify(Array.isArray(changes.successMeasures) ? changes.successMeasures : []),
      JSON.stringify(Array.isArray(changes.risks) ? changes.risks : []),
      String(changes.notes ?? ''),
      userId,
    ],
  )
  return { entityType: 'roadmap', entityId: created.rows[0].id }
}

async function insertPilotPlan(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  const changes = proposal.proposedChanges
  await ensureMemberReference(organisationId, typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null)
  const created = await client.query<{ id: string }>(
    `WITH existing AS (
       SELECT id
       FROM assessment_pilot_plans
       WHERE organisation_id = $1
         AND assessment_id = $2
         AND opportunity_id IS NOT DISTINCT FROM $3::uuid
         AND lower(title) = lower($4)
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO assessment_pilot_plans
         (organisation_id, assessment_id, opportunity_id, title, objective,
          owner_user_id, status, start_date, target_date, success_measures,
          notes, provenance, created_by, updated_by)
       SELECT $1, $2, $3::uuid, $4, $5, $6::uuid, $7, $8::date, $9::date, $10::jsonb,
              $11, $12::jsonb, $13, $13
       WHERE NOT EXISTS (SELECT 1 FROM existing)
       RETURNING id
     )
     SELECT id FROM inserted
     UNION ALL
     SELECT id FROM existing
     LIMIT 1`,
    [
      organisationId,
      assessmentId,
      typeof changes.opportunityId === 'string' ? changes.opportunityId : null,
      String(changes.title ?? ''),
      String(changes.objective ?? ''),
      typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null,
      String(changes.status ?? 'draft'),
      typeof changes.startDate === 'string' ? changes.startDate : null,
      typeof changes.targetDate === 'string' ? changes.targetDate : null,
      JSON.stringify(Array.isArray(changes.successMeasures) ? changes.successMeasures : []),
      String(changes.notes ?? ''),
      JSON.stringify(typeof changes.provenance === 'object' && changes.provenance ? changes.provenance : {}),
      userId,
    ],
  )
  return { entityType: 'pilot_plan', entityId: created.rows[0].id }
}

async function insertGovernanceItem(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  const changes = proposal.proposedChanges
  await ensureMemberReference(organisationId, typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null)
  const pilot = typeof changes.opportunityId === 'string'
    ? await client.query<{ id: string }>(
      `SELECT id
       FROM assessment_pilot_plans
       WHERE organisation_id = $1 AND assessment_id = $2 AND opportunity_id = $3
       ORDER BY created_at DESC
       LIMIT 1`,
      [organisationId, assessmentId, changes.opportunityId],
    )
    : { rows: [] as Array<{ id: string }> }
  const created = await client.query<{ id: string }>(
    `WITH existing AS (
       SELECT id
       FROM assessment_governance_register_items
       WHERE organisation_id = $1
         AND assessment_id = $2
         AND opportunity_id IS NOT DISTINCT FROM $3::uuid
         AND lower(title) = lower($4)
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO assessment_governance_register_items
         (organisation_id, assessment_id, opportunity_id, pilot_plan_id, title,
          control_text, owner_user_id, review_cadence, status, notes, provenance,
          created_by, updated_by)
       SELECT $1, $2, $3::uuid, $5::uuid, $4, $6, $7::uuid, $8, $9, $10, $11::jsonb, $12, $12
       WHERE NOT EXISTS (SELECT 1 FROM existing)
       RETURNING id
     )
     SELECT id FROM inserted
     UNION ALL
     SELECT id FROM existing
     LIMIT 1`,
    [
      organisationId,
      assessmentId,
      typeof changes.opportunityId === 'string' ? changes.opportunityId : null,
      String(changes.title ?? ''),
      pilot.rows[0]?.id ?? null,
      String(changes.controlText ?? ''),
      typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null,
      String(changes.reviewCadence ?? ''),
      String(changes.status ?? 'draft'),
      String(changes.notes ?? ''),
      JSON.stringify(typeof changes.provenance === 'object' && changes.provenance ? changes.provenance : {}),
      userId,
    ],
  )
  return { entityType: 'governance_register', entityId: created.rows[0].id }
}

async function insertPreparationTask(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  const changes = proposal.proposedChanges
  const ownerUserId = typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null
  await ensureMemberReference(organisationId, ownerUserId)
  const created = await client.query<{ id: string }>(
    `WITH existing AS (
       SELECT id
       FROM assessment_preparation_tasks
       WHERE organisation_id = $1
         AND assessment_id = $2
         AND task = $3
         AND source = $4
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO assessment_preparation_tasks
         (organisation_id, assessment_id, opportunity_id, task, owner_user_id,
          owner_label, status, due_date, source, created_by, updated_by)
       SELECT $1, $2, $5::uuid, $3, $6::uuid, $7, $8, $9::date, $4, $10, $10
       WHERE NOT EXISTS (SELECT 1 FROM existing)
       RETURNING id
     )
     SELECT id FROM inserted
     UNION ALL
     SELECT id FROM existing
     LIMIT 1`,
    [
      organisationId,
      assessmentId,
      String(changes.task ?? ''),
      String(changes.source ?? 'report_job'),
      typeof changes.opportunityId === 'string' ? changes.opportunityId : null,
      ownerUserId,
      String(changes.ownerLabel ?? ''),
      String(changes.status ?? 'open'),
      typeof changes.dueDate === 'string' ? changes.dueDate : null,
      userId,
    ],
  )
  return { entityType: 'preparation_task', entityId: created.rows[0].id }
}

async function insertDecisionAsk(
  client: Queryable,
  organisationId: string,
  assessmentId: string,
  proposal: AcceleratorProposalRecord,
  userId: string,
) {
  const changes = proposal.proposedChanges
  const ownerUserId = typeof changes.ownerUserId === 'string' ? changes.ownerUserId : null
  await ensureMemberReference(organisationId, ownerUserId)
  const created = await client.query<{ id: string }>(
    `WITH existing AS (
       SELECT id
       FROM assessment_decision_asks
       WHERE organisation_id = $1
         AND assessment_id = $2
         AND ask = $3
         AND source = $4
       LIMIT 1
     ),
     inserted AS (
       INSERT INTO assessment_decision_asks
         (organisation_id, assessment_id, ask, owner_user_id, owner_label,
          status, due_date, source, created_by, updated_by)
       SELECT $1, $2, $3, $5::uuid, $6, $7, $8::date, $4, $9, $9
       WHERE NOT EXISTS (SELECT 1 FROM existing)
       RETURNING id
     )
     SELECT id FROM inserted
     UNION ALL
     SELECT id FROM existing
     LIMIT 1`,
    [
      organisationId,
      assessmentId,
      String(changes.ask ?? ''),
      String(changes.source ?? 'report_job'),
      ownerUserId,
      String(changes.ownerLabel ?? ''),
      String(changes.status ?? 'open'),
      typeof changes.dueDate === 'string' ? changes.dueDate : null,
      userId,
    ],
  )
  return { entityType: 'decision_ask', entityId: created.rows[0].id }
}

async function applyAcceptedProposal(
  organisationId: string,
  assessmentId: string,
  proposalId: string,
  userId: string,
) {
  let existingRunId: string | null = null
<<<<<<< HEAD
  let applicationStarted = false
=======
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
  try {
    const applied = await withTransaction(async (client) => {
      const proposal = await loadProposal(client, proposalId, organisationId, assessmentId, true)
      existingRunId = proposal.runId
      if (proposal.applicationStatus === 'applied') {
        return proposal
      }
      if (proposal.reviewStatus !== 'accepted') {
        throw new AppError(409, 'proposal_not_accepted', 'Only accepted proposals can be applied.')
      }
<<<<<<< HEAD
      const supportedKinds = new Set([
        'launch_blueprint_discovery',
        'launch_blueprint_process_pack',
        'evidence_link',
        'portfolio_field',
        'roadmap_initiative',
        'pilot_plan',
        'governance_register',
        'report_preparation_task',
        'report_decision_ask',
        'opportunity_pack',
      ])
      if (!supportedKinds.has(proposal.kind)) {
        throw new AppError(400, 'unsupported_proposal', `Unsupported accelerator proposal kind: ${proposal.kind}`)
      }
      applicationStarted = true
=======
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
      const appliedEntity =
        proposal.kind === 'launch_blueprint_discovery'
          ? {
              entityType: 'discovery_item',
              entityId: await applyDiscoveryBlueprintItem(client, {
                organisationId,
                assessmentId,
                userId,
                proposal,
              }),
            }
          : proposal.kind === 'launch_blueprint_process_pack'
            ? {
                entityType: 'process_pack',
                entityId: await applyProcessPackBlueprintItem(client, {
                  organisationId,
                  assessmentId,
                  userId,
                  proposal,
                }),
              }
            : proposal.kind === 'evidence_link'
              ? await applyEvidenceProposal(client, organisationId, assessmentId, proposal, userId)
              : proposal.kind === 'portfolio_field'
                ? await applyOpportunityProposal(client, organisationId, assessmentId, proposal, userId)
                : proposal.kind === 'roadmap_initiative'
                  ? await insertRoadmapInitiative(client, organisationId, assessmentId, proposal, userId)
                  : proposal.kind === 'pilot_plan'
                    ? await insertPilotPlan(client, organisationId, assessmentId, proposal, userId)
                    : proposal.kind === 'governance_register'
                      ? await insertGovernanceItem(client, organisationId, assessmentId, proposal, userId)
                      : proposal.kind === 'report_preparation_task'
                        ? await insertPreparationTask(client, organisationId, assessmentId, proposal, userId)
                        : proposal.kind === 'report_decision_ask'
                          ? await insertDecisionAsk(client, organisationId, assessmentId, proposal, userId)
                          : proposal.kind === 'opportunity_pack'
                            ? await applyOpportunityProposal(client, organisationId, assessmentId, proposal, userId)
                            : null
<<<<<<< HEAD
      if (!appliedEntity) throw new AppError(500, 'proposal_application_failed', 'Proposal application produced no target record.')
=======
      if (!appliedEntity) {
        throw new AppError(400, 'unsupported_proposal', `Unsupported accelerator proposal kind: ${proposal.kind}`)
      }
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
      await client.query(
        `UPDATE accelerator_proposals
         SET application_status = 'applied',
             applied_by = $1,
             applied_at = COALESCE(applied_at, now()),
             error_message = '',
             metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
             version = version + 1,
             updated_at = now()
         WHERE id = $3`,
        [
          userId,
          JSON.stringify({
            appliedEntityType: appliedEntity.entityType,
            appliedEntityId: appliedEntity.entityId,
          }),
          proposalId,
        ],
      )
      await refreshAcceleratorRunTelemetry(proposal.runId, client)
      await recordAudit(client, organisationId, userId, 'accelerator.proposal_applied', 'accelerator_proposal', proposalId, {
        assessmentId,
        runId: proposal.runId,
        proposalKind: proposal.kind,
        appliedEntity,
      })
      return loadProposal(client, proposalId, organisationId, assessmentId)
    })
    return applied
  } catch (error) {
    const runId = existingRunId
<<<<<<< HEAD
    if (runId && applicationStarted) {
=======
    if (runId) {
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE accelerator_proposals
           SET application_status = 'failed',
               error_message = $1,
               version = version + 1,
               updated_at = now()
           WHERE id = $2 AND application_status <> 'applied'`,
          [error instanceof Error ? error.message : 'Proposal application failed.', proposalId],
        )
        await refreshAcceleratorRunTelemetry(runId, client)
      })
    }
    throw error
  }
}

async function materialiseAcceleratorRun(args: {
  run: AcceleratorRunRecord
  organisationId: string
  assessmentId: string
  userId: string
  metadata?: Record<string, unknown>
  build: () => Promise<{
    proposals: AcceleratorProposalInput[]
    metadata?: Record<string, unknown>
  }>
}) {
  try {
    await updateAcceleratorRunState(args.run.id, {
      status: 'running',
      progress: 10,
      lastError: '',
      incrementRetryCount: args.run.status === 'failed' || args.run.status === 'cancelled',
      startedAt: 'now',
      metadata: {
        ...args.run.metadata,
        ...args.metadata,
      },
    })
    const built = await args.build()
    const completed = await withTransaction(async (client) => {
      await insertAcceleratorProposals(client, {
        runId: args.run.id,
        organisationId: args.organisationId,
        assessmentId: args.assessmentId,
        createdBy: args.userId,
        proposals: built.proposals,
      })
      await refreshAcceleratorRunTelemetry(args.run.id, client)
      await recordAudit(client, args.organisationId, args.userId, 'accelerator.run_materialised', 'accelerator_run', args.run.id, {
        assessmentId: args.assessmentId,
        kind: args.run.kind,
        proposalCount: built.proposals.length,
      })
      return updateAcceleratorRunState(args.run.id, {
        status: 'completed',
        progress: 100,
        completedAt: 'now',
        lastError: '',
        metadata: {
          ...args.run.metadata,
          ...args.metadata,
          ...(built.metadata ?? {}),
        },
      }, client)
    })
    const proposals = (await listAcceleratorProposals(args.organisationId, args.assessmentId))
      .filter((proposal) => proposal.runId === args.run.id)
    return { run: completed ?? args.run, proposals }
  } catch (error) {
    await updateAcceleratorRunState(args.run.id, {
      status: 'failed',
      progress: 100,
      completedAt: 'now',
      lastError: error instanceof Error ? error.message : 'Accelerator run failed.',
    })
    throw error
  }
}

async function buildDecisionState(organisationId: string, assessmentId: string) {
  const [progress, opportunities, validations, roadmap, preparationTasks, decisionAsks, runs, proposals, pilotPlans, governanceItems] = await Promise.all([
    loadAssessmentProgress(pool, organisationId, assessmentId),
    pool.query(
      `SELECT id, title, owner_user_id AS "ownerUserId", value_validated AS "valueValidated",
              annual_value_low::float8 AS "annualValueLow", annual_value_base::float8 AS "annualValueBase",
              annual_value_high::float8 AS "annualValueHigh", investment_required_low::float8 AS "investmentRequiredLow",
              investment_required_base::float8 AS "investmentRequiredBase", investment_required_high::float8 AS "investmentRequiredHigh",
              value_formula AS "valueFormula", value_source AS "valueSource", value_assumptions AS "valueAssumptions",
              microsoft_solution_area AS "microsoftSolutionArea", microsoft_products AS "microsoftProducts",
              microsoft_capability AS "microsoftCapability", solution_rationale AS "solutionRationale",
              solution_architecture AS "solutionArchitecture", solution_prerequisites AS "solutionPrerequisites",
              solution_controls AS "solutionControls", licensing_considerations AS "licensingConsiderations",
              implementation_considerations AS "implementationConsiderations", pilot_plan AS "pilotPlan",
              leadership_rationale AS "leadershipRationale"
       FROM assessment_opportunities
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'archived'`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT opportunity_id AS "opportunityId", status, outcome,
              source_artifact_id AS "sourceArtifactId", source_reference AS "sourceReference",
              (source_artifact_id IS NULL OR EXISTS (
                SELECT 1 FROM source_artifacts artifact
                WHERE artifact.id = validation.source_artifact_id AND artifact.status = 'active'
              )) AS "sourceArtifactActive"
       FROM assessment_validation_records validation
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'superseded'`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT opportunity_id AS "opportunityId", owner_user_id AS "ownerUserId",
              target_date AS "targetDate", success_measures AS "successMeasures", status
       FROM roadmap_initiatives
       WHERE organisation_id = $1 AND assessment_id = $2`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT id, task, status, due_date::text AS "dueDate", owner_user_id AS "ownerUserId",
              owner_label AS "ownerLabel", source, version
       FROM assessment_preparation_tasks
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY status, due_date NULLS LAST, created_at`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT id, ask, status, due_date::text AS "dueDate", owner_user_id AS "ownerUserId",
              owner_label AS "ownerLabel", source, version
       FROM assessment_decision_asks
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY status, due_date NULLS LAST, created_at`,
      [organisationId, assessmentId],
    ),
    listAcceleratorRuns(organisationId, assessmentId),
    listAcceleratorProposals(organisationId, assessmentId),
    pool.query(
      `SELECT id, opportunity_id AS "opportunityId", title, status
       FROM assessment_pilot_plans
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY created_at DESC`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT id, opportunity_id AS "opportunityId", title, status
       FROM assessment_governance_register_items
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY created_at DESC`,
      [organisationId, assessmentId],
    ),
  ])
  const readiness = evaluateDecisionReadiness({
    opportunities: opportunities.rows,
    validations: validations.rows,
    roadmap: roadmap.rows,
  })
  const cockpit = buildAssessmentCockpit({
    progress,
    readiness,
    opportunityCount: opportunities.rowCount ?? 0,
    preparationTasks: preparationTasks.rows,
    decisionAsks: decisionAsks.rows,
  })
  return {
    progress,
    readiness,
    cockpit,
    openGates: readiness.gates.filter((gate) => !gate.passed),
    preparationTasks: preparationTasks.rows,
    decisionAsks: decisionAsks.rows,
    pendingProposals: proposals.filter((proposal) =>
      proposal.reviewStatus === 'pending'
      || (proposal.reviewStatus === 'accepted' && proposal.applicationStatus !== 'applied')
      || proposal.applicationStatus === 'failed'),
    acceleratorRuns: runs,
    reportJobs: runs.filter((run) => run.kind === 'executive_report'),
    pilotPlans: pilotPlans.rows,
    governanceItems: governanceItems.rows,
  }
}

router.use(authenticate)

router.get('/organisations/:organisationId/assessments/:assessmentId/accelerators', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, readRoles)
  const [runs, proposals] = await Promise.all([
    listAcceleratorRuns(organisationId, assessmentId),
    listAcceleratorProposals(organisationId, assessmentId),
  ])
  response.json({ runs, proposals })
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/decision-state', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, readRoles)
  response.json({ decisionState: await buildDecisionState(organisationId, assessmentId) })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/decision-state/remediate', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = remediationSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  if (input.action === 'close_preparation_task') {
    const current = await pool.query<{ status: string; version: number }>(
      `SELECT status, version
       FROM assessment_preparation_tasks
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
      [input.taskId, organisationId, assessmentId],
    )
    if (!current.rowCount) throw new AppError(404, 'preparation_task_not_found', 'Preparation task not found')
    if (current.rows[0].status !== input.status) {
      if (current.rows[0].version !== input.expectedVersion) throw new AppError(409, 'version_conflict', 'Preparation task changed elsewhere.')
      await pool.query(
        `UPDATE assessment_preparation_tasks
         SET status = $1, version = version + 1, updated_by = $2, updated_at = now()
         WHERE id = $3 AND organisation_id = $4 AND assessment_id = $5 AND version = $6`,
        [input.status, auth.user.id, input.taskId, organisationId, assessmentId, input.expectedVersion],
      )
      await recordAudit(pool, organisationId, auth.user.id, 'decision_state.preparation_task_updated', 'preparation_task', input.taskId, {
        assessmentId,
        status: input.status,
      })
    }
  }
  if (input.action === 'resolve_decision_ask') {
    const current = await pool.query<{ status: string; version: number }>(
      `SELECT status, version
       FROM assessment_decision_asks
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
      [input.askId, organisationId, assessmentId],
    )
    if (!current.rowCount) throw new AppError(404, 'decision_ask_not_found', 'Decision ask not found')
    if (current.rows[0].status !== input.status) {
      if (current.rows[0].version !== input.expectedVersion) throw new AppError(409, 'version_conflict', 'Decision ask changed elsewhere.')
      await pool.query(
        `UPDATE assessment_decision_asks
         SET status = $1, version = version + 1, updated_by = $2, updated_at = now()
         WHERE id = $3 AND organisation_id = $4 AND assessment_id = $5 AND version = $6`,
        [input.status, auth.user.id, input.askId, organisationId, assessmentId, input.expectedVersion],
      )
      await recordAudit(pool, organisationId, auth.user.id, 'decision_state.decision_ask_updated', 'decision_ask', input.askId, {
        assessmentId,
        status: input.status,
      })
    }
  }
  if (input.action === 'review_proposal') {
    await setProposalReviewStatus({
      organisationId,
      assessmentId,
      proposalId: input.proposalId,
      expectedVersion: input.expectedVersion,
      reviewStatus: input.reviewStatus,
      userId: auth.user.id,
    })
  }
  if (input.action === 'accept_and_apply_proposal') {
    await setProposalReviewStatus({
      organisationId,
      assessmentId,
      proposalId: input.proposalId,
      expectedVersion: input.expectedVersion,
      reviewStatus: 'accepted',
      userId: auth.user.id,
    })
    await applyAcceptedProposal(organisationId, assessmentId, input.proposalId, auth.user.id)
  }
  if (input.action === 'apply_proposal') {
    await applyAcceptedProposal(organisationId, assessmentId, input.proposalId, auth.user.id)
  }
  response.json({ decisionState: await buildDecisionState(organisationId, assessmentId) })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/launch-blueprint', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = launchBlueprintSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const assessment = await pool.query<{ depth: 'rapid' | 'standard' | 'deep' }>(
    `SELECT depth
     FROM assessments
     WHERE id = $1 AND organisation_id = $2`,
    [assessmentId, organisationId],
  )
  const depth = assessment.rows[0]?.depth ?? 'standard'
  const { run, reused } = await createOrLoadAcceleratorRun({
    organisationId,
    assessmentId,
    kind: 'launch_blueprint',
    idempotencyKey: input.idempotencyKey,
    inputPayload: {
      depth,
      selectedTemplateIds: input.selectedTemplateIds,
    },
    metadata: { depth },
    requestedBy: auth.user.id,
  })
  if (reused && ['completed', 'running', 'pending'].includes(run.status)) {
    const proposals = (await listAcceleratorProposals(organisationId, assessmentId))
      .filter((proposal) => proposal.runId === run.id)
    response.status(200).json({ run, proposals, reused: true })
    return
  }
  const existing = await Promise.all([
    pool.query<{ templateId: string }>(
      `SELECT template_id AS "templateId"
       FROM assessment_discovery_items
       WHERE organisation_id = $1 AND assessment_id = $2`,
      [organisationId, assessmentId],
    ),
    pool.query<{ name: string }>(
      `SELECT knowledge.name
       FROM assessment_knowledge_items assessment_knowledge
       JOIN knowledge_items knowledge ON knowledge.id = assessment_knowledge.knowledge_item_id
       WHERE assessment_knowledge.organisation_id = $1
         AND assessment_knowledge.assessment_id = $2
         AND knowledge.kind = 'process'
         AND knowledge.status = 'active'`,
      [organisationId, assessmentId],
    ),
  ])
  const built = await materialiseAcceleratorRun({
    run,
    organisationId,
    assessmentId,
    userId: auth.user.id,
    metadata: { depth },
    build: async () => ({
      proposals: buildLaunchBlueprint({
        depth,
        selectedTemplateIds: [...existing[0].rows.map((row) => row.templateId), ...input.selectedTemplateIds],
        existingProcessNames: existing[1].rows.map((row) => row.name),
      }),
      metadata: { depth },
    }),
  })
  response.status(reused ? 200 : 201).json(built)
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/evidence-links', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = evidenceSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  await ensureArtifactReference(organisationId, assessmentId, input.sourceArtifactId ?? null)
  const { run, reused } = await createOrLoadAcceleratorRun({
    organisationId,
    assessmentId,
    kind: 'evidence_link',
    idempotencyKey: input.idempotencyKey,
    inputPayload: input,
    metadata: {},
    requestedBy: auth.user.id,
  })
  if (reused && ['completed', 'running', 'pending'].includes(run.status)) {
    const proposals = (await listAcceleratorProposals(organisationId, assessmentId))
      .filter((proposal) => proposal.runId === run.id)
    response.status(200).json({ run, proposals, reused: true })
    return
  }
  const [knowledge, opportunities, existingRecords] = await Promise.all([
    pool.query<EvidenceProposalTarget>(
      `SELECT CASE WHEN knowledge.kind = 'activity' THEN 'activity' ELSE 'process' END AS "targetType",
              knowledge.id AS "targetId",
              knowledge.name AS title
       FROM assessment_knowledge_items assessment_knowledge
       JOIN knowledge_items knowledge ON knowledge.id = assessment_knowledge.knowledge_item_id
       WHERE assessment_knowledge.organisation_id = $1
         AND assessment_knowledge.assessment_id = $2
         AND knowledge.status = 'active'
         AND knowledge.kind IN ('process', 'activity')`,
      [organisationId, assessmentId],
    ),
    pool.query<EvidenceProposalTarget>(
      `SELECT 'opportunity' AS "targetType", id AS "targetId", title
       FROM assessment_opportunities
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'archived'`,
      [organisationId, assessmentId],
    ),
    pool.query<EvidenceProposalExistingRecord>(
      `SELECT id,
              CASE
                WHEN opportunity_id IS NOT NULL THEN 'opportunity'
                WHEN subject_type = 'activity' THEN 'activity'
                ELSE 'process'
              END AS "targetType",
              COALESCE(opportunity_id, knowledge_item_id) AS "targetId",
              response, outcome, status
       FROM assessment_validation_records
       WHERE organisation_id = $1 AND assessment_id = $2
         AND (status = 'validated' OR outcome = 'confirmed')`,
      [organisationId, assessmentId],
    ),
  ])
  const targets = [...knowledge.rows, ...opportunities.rows]
  let aiMode: 'ai_assisted' | 'deterministic_fallback' = 'ai_assisted'
  let suggestionSource = { model: 'deterministic-fallback', attempts: [] as Array<{ model: string; ok: boolean; error?: string }> }
  let suggestions = buildDeterministicEvidenceSuggestions({ notes: input.notes, targets })
  try {
    const requested = await requestEvidenceLinkSuggestions(
      'Link workshop notes to the best matching process, activity, or opportunity while preserving review-only status.',
      {
        assessmentId,
        notes: input.notes,
        sourceReference: input.sourceReference,
        targets,
      },
    )
    suggestionSource = { model: requested.model, attempts: requested.attempts }
    if (requested.result.suggestions.length) {
      suggestions = requested.result.suggestions
    } else {
      aiMode = 'deterministic_fallback'
    }
  } catch (error) {
    aiMode = 'deterministic_fallback'
    suggestionSource = {
      model: 'deterministic-fallback',
      attempts: error && typeof error === 'object' && 'attempts' in error
        ? (error as { attempts: Array<{ model: string; ok: boolean; error?: string }> }).attempts
        : [],
    }
  }
  const built = await materialiseAcceleratorRun({
    run,
    organisationId,
    assessmentId,
    userId: auth.user.id,
    metadata: { generationMode: aiMode, model: suggestionSource.model, attempts: suggestionSource.attempts },
    build: async () => ({
      proposals: buildEvidenceProposalItems({
        suggestions,
        targets,
        existingRecords: existingRecords.rows,
        sourceReference: input.sourceReference,
        sourceArtifactId: input.sourceArtifactId ?? null,
        observedOn: input.observedOn ?? null,
      }),
      metadata: {
        generationMode: aiMode,
        model: suggestionSource.model,
        attempts: suggestionSource.attempts,
      },
    }),
  })
  response.status(reused ? 200 : 201).json(built)
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/portfolio-compiler', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = portfolioSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const { run, reused } = await createOrLoadAcceleratorRun({
    organisationId,
    assessmentId,
    kind: 'portfolio_compiler',
    idempotencyKey: input.idempotencyKey,
    inputPayload: { opportunityIds: input.opportunityIds },
    metadata: {},
    requestedBy: auth.user.id,
  })
  if (reused && ['completed', 'running', 'pending'].includes(run.status)) {
    const proposals = (await listAcceleratorProposals(organisationId, assessmentId))
      .filter((proposal) => proposal.runId === run.id)
    response.status(200).json({ run, proposals, reused: true })
    return
  }
  const opportunityIds = new Set(input.opportunityIds)
  const [opportunities, validations, numericClaims] = await Promise.all([
    pool.query(
      `SELECT id, title, status,
              value_confidence AS "valueConfidence",
              solution_confidence AS "solutionConfidence",
              value_assumptions AS "valueAssumptions",
              value_source AS "valueSource",
              annual_value_low::float8 AS "annualValueLow",
              annual_value_base::float8 AS "annualValueBase",
              annual_value_high::float8 AS "annualValueHigh",
              investment_required_low::float8 AS "investmentRequiredLow",
              investment_required_base::float8 AS "investmentRequiredBase",
              investment_required_high::float8 AS "investmentRequiredHigh",
              annual_hours_saved::float8 AS "annualHoursSaved",
              payback_months::float8 AS "paybackMonths",
              next_step AS "nextStep",
              version
       FROM assessment_opportunities
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'archived'`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT id, opportunity_id AS "opportunityId", response, question,
              source_reference AS "sourceReference", source_artifact_id AS "sourceArtifactId",
              confidence, outcome, status
       FROM assessment_validation_records
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'superseded'`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT id, opportunity_id AS "opportunityId", field_path AS "fieldPath",
              claimed_value::float8 AS "claimedValue", lower_bound::float8 AS "lowerBound",
              upper_bound::float8 AS "upperBound", unit, validation_status AS "validationStatus"
       FROM numeric_claim_validations
       WHERE organisation_id = $1 AND assessment_id = $2`,
      [organisationId, assessmentId],
    ),
  ])
  const built = await materialiseAcceleratorRun({
    run,
    organisationId,
    assessmentId,
    userId: auth.user.id,
    build: async () => ({
      proposals: compilePortfolioFieldProposals({
        opportunities: opportunities.rows.filter((item) => !opportunityIds.size || opportunityIds.has(item.id)),
        validations: validations.rows,
        numericClaims: numericClaims.rows,
      }),
    }),
  })
  response.status(reused ? 200 : 201).json(built)
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/roadmap-bundle', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = runSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const assessment = await pool.query<{ depth: 'rapid' | 'standard' | 'deep' }>(
    `SELECT depth
     FROM assessments
     WHERE id = $1 AND organisation_id = $2`,
    [assessmentId, organisationId],
  )
  const depth = assessment.rows[0]?.depth ?? 'standard'
  const { run, reused } = await createOrLoadAcceleratorRun({
    organisationId,
    assessmentId,
    kind: 'roadmap_bundle',
    idempotencyKey: input.idempotencyKey,
    inputPayload: { depth },
    metadata: { depth },
    requestedBy: auth.user.id,
  })
  if (reused && ['completed', 'running', 'pending'].includes(run.status)) {
    const proposals = (await listAcceleratorProposals(organisationId, assessmentId))
      .filter((proposal) => proposal.runId === run.id)
    response.status(200).json({ run, proposals, reused: true })
    return
  }
  const [opportunities, roadmapCovered, pilotCovered, governanceCovered] = await Promise.all([
    pool.query(
      `SELECT id, title, description, desired_outcome AS "desiredOutcome",
              owner_user_id AS "ownerUserId", priority_band AS "priorityBand",
              status, currency, annual_value_base::float8 AS "annualValueBase",
              solution_controls AS "solutionControls", value_assumptions AS "valueAssumptions"
       FROM assessment_opportunities
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'archived'`,
      [organisationId, assessmentId],
    ),
    pool.query<{ opportunityId: string }>(
      `SELECT DISTINCT opportunity_id AS "opportunityId"
       FROM roadmap_initiatives
       WHERE organisation_id = $1 AND assessment_id = $2 AND opportunity_id IS NOT NULL`,
      [organisationId, assessmentId],
    ),
    pool.query<{ opportunityId: string }>(
      `SELECT DISTINCT opportunity_id AS "opportunityId"
       FROM assessment_pilot_plans
       WHERE organisation_id = $1 AND assessment_id = $2 AND opportunity_id IS NOT NULL`,
      [organisationId, assessmentId],
    ),
    pool.query<{ opportunityId: string }>(
      `SELECT DISTINCT opportunity_id AS "opportunityId"
       FROM assessment_governance_register_items
       WHERE organisation_id = $1 AND assessment_id = $2 AND opportunity_id IS NOT NULL`,
      [organisationId, assessmentId],
    ),
  ])
  const built = await materialiseAcceleratorRun({
    run,
    organisationId,
    assessmentId,
    userId: auth.user.id,
    metadata: { depth },
    build: async () => ({
      proposals: buildRoadmapBundleProposals({
        depth,
        opportunities: opportunities.rows,
        roadmapCoveredOpportunityIds: roadmapCovered.rows.map((row) => row.opportunityId),
        pilotCoveredOpportunityIds: pilotCovered.rows.map((row) => row.opportunityId),
        governanceCoveredOpportunityIds: governanceCovered.rows.map((row) => row.opportunityId),
      }),
      metadata: { depth },
    }),
  })
  response.status(reused ? 200 : 201).json(built)
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/proposals/review', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = reviewSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const result = await processBatchItems(input.items, async (item) =>
    setProposalReviewStatus({
      organisationId,
      assessmentId,
      proposalId: item.proposalId,
      expectedVersion: item.expectedVersion,
      reviewStatus: item.action,
      userId: auth.user.id,
    }))
  response.json(result)
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/proposals/apply', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const input = applySchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const result = await processBatchItems(input.proposalIds, async (proposalId) =>
    applyAcceptedProposal(organisationId, assessmentId, proposalId, auth.user.id))
  response.json(result)
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/proposals/:proposalId/review', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const proposalId = uuid.parse(request.params.proposalId)
  const input = z.object({
    expectedVersion: z.number().int().positive(),
    action: z.enum(['accepted', 'rejected']),
  }).parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const proposal = await setProposalReviewStatus({
    organisationId,
    assessmentId,
    proposalId,
    expectedVersion: input.expectedVersion,
    reviewStatus: input.action,
    userId: auth.user.id,
  })
  response.json({ proposal })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/accelerators/proposals/:proposalId/apply', asyncHandler(async (request, response) => {
  const { organisationId, assessmentId } = params(request)
  const proposalId = uuid.parse(request.params.proposalId)
  const auth = (request as AuthenticatedRequest).auth
  await access(organisationId, assessmentId, auth.user.id, consultantWriteRoles)
  const proposal = await applyAcceptedProposal(organisationId, assessmentId, proposalId, auth.user.id)
  response.json({ proposal })
}))

export const acceleratorRouter = router
