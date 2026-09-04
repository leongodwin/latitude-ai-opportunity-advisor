import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import { requireAssessment } from '../services/tenancy'
import { assertProposalChangesAllowed } from '../services/workflow-policy'
import type { AuthenticatedRequest, MembershipRole } from '../types'
import { evaluateDecisionReadiness } from '../lib/readiness'

const router = Router()
const uuid = z.string().uuid()
const readRoles: MembershipRole[] = ['owner', 'admin', 'consultant', 'participant', 'viewer']
const writeRoles: MembershipRole[] = ['owner', 'admin', 'consultant', 'participant']
const governanceWriteRoles: MembershipRole[] = ['owner', 'admin', 'consultant']
const artifactSchema = z.object({
  kind: z.enum(['document', 'interview', 'workshop', 'system', 'data_extract', 'other']),
  title: z.string().trim().min(1).max(240),
  uri: z.string().trim().max(2000).default(''),
  contentHash: z.string().trim().max(128).default(''),
  capturedAt: z.string().datetime().nullable().optional(),
  contributor: z.string().trim().max(240).default(''),
  excerpt: z.string().trim().max(4000).default(''),
  metadata: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(['active', 'archived']).default('active'),
  expectedVersion: z.number().int().positive().optional(),
})
const proposalSchema = z.object({
  targetType: z.enum(['assessment', 'opportunity', 'validation', 'roadmap', 'organisation']),
  targetId: uuid.nullable().optional(),
  operation: z.enum(['create', 'update', 'delete']),
  proposedChanges: z.record(z.string(), z.unknown()),
  rationale: z.string().trim().max(4000).default(''),
  model: z.string().trim().max(160).default(''),
  provenance: z.array(z.object({
    fieldPath: z.string().trim().min(1).max(240),
    sourceArtifactId: uuid.nullable().optional(),
    sourceQuote: z.string().trim().max(4000).default(''),
    confidence: z.enum(['unverified', 'low', 'medium', 'high']).default('unverified'),
  })).max(200).default([]),
})
const reviewSchema = z.object({ expectedVersion: z.number().int().positive() })
const governanceSchema = z.object({
  opportunityId: uuid.nullable().optional(),
  decision: z.enum(['approve', 'validate', 'defer', 'reject']),
  rationale: z.string().trim().max(4000).default(''),
  expectedVersion: z.number().int().positive().optional(),
})
const preparationTaskSchema = z.object({
  task: z.string().trim().min(1).max(500),
  opportunityId: uuid.nullable().optional(),
  ownerUserId: uuid.nullable().optional(),
  ownerLabel: z.string().trim().max(200).default(''),
  status: z.enum(['open', 'in_progress', 'blocked', 'complete', 'cancelled']).default('open'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  source: z.string().trim().max(120).default('report'),
  expectedVersion: z.number().int().positive().optional(),
})
const decisionAskSchema = z.object({
  ask: z.string().trim().min(1).max(500),
  ownerUserId: uuid.nullable().optional(),
  ownerLabel: z.string().trim().max(200).default(''),
  status: z.enum(['open', 'decided', 'deferred', 'cancelled']).default('open'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  source: z.string().trim().max(120).default('report'),
  expectedVersion: z.number().int().positive().optional(),
})
const numericShape = {
  proposalId: uuid.nullable().optional(), fieldPath: z.string().trim().min(1).max(240),
  claimedValue: z.number().finite(), unit: z.string().trim().max(40).default(''),
  lowerBound: z.number().finite().nullable().optional(), upperBound: z.number().finite().nullable().optional(),
  validationStatus: z.enum(['pending', 'confirmed', 'rejected']).default('pending'),
  notes: z.string().trim().max(2000).default(''),
  expectedVersion: z.number().int().positive().optional(),
}
const numericSchema = z.object(numericShape).refine((value) =>
  value.lowerBound == null || value.upperBound == null || value.lowerBound <= value.upperBound,
  { message: 'Lower bound cannot exceed upper bound' })
const numericUpdateSchema = z.object(numericShape).partial().required({ expectedVersion: true })
const scoringSchema = z.object({
  weights: z.record(z.string(), z.number().finite().min(0)).default({}),
  scale: z.number().finite().positive().max(10000).default(100),
  expectedVersion: z.number().int().positive().optional(),
})

async function access(org: string, assessment: string, user: string, roles: MembershipRole[]) {
  await requireOrganisationRole(org, user, roles)
  await requireAssessment(org, assessment)
}
async function requireMemberReference(org: string, userId: string | null | undefined) {
  if (!userId) return
  const result = await pool.query('SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2', [org, userId])
  if (!result.rowCount) throw new AppError(400, 'invalid_owner', 'The owner must belong to the organisation')
}
async function requireWorkflowReferences(org: string, assessment: string, references: { opportunityId?: string | null }) {
  if (!references.opportunityId) return
  const result = await pool.query(
    `SELECT 1 FROM assessment_opportunities
     WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3 AND status <> 'archived'`,
    [references.opportunityId, org, assessment],
  )
  if (!result.rowCount) throw new AppError(400, 'invalid_opportunity', 'Opportunity not found')
}
function params(request: { params: { organisationId?: unknown; assessmentId?: unknown } }) {
  return { org: uuid.parse(String(request.params.organisationId)), assessment: uuid.parse(String(request.params.assessmentId)) }
}
const artifactSelect = `id, kind, title, uri, content_hash AS "contentHash", captured_at AS "capturedAt",
 contributor, excerpt, metadata, status, version, created_by AS "createdBy", updated_by AS "updatedBy", created_at AS "createdAt", updated_at AS "updatedAt"`
const proposalSelect = `id, target_type AS "targetType", target_id AS "targetId", operation, proposed_changes AS "proposedChanges",
 rationale, model, status, version, reviewed_by AS "reviewedBy", reviewed_at AS "reviewedAt",
 created_by AS "createdBy", created_at AS "createdAt", updated_at AS "updatedAt"`

const proposalFields: Record<string, Record<string, string>> = {
  opportunity: {
    processKnowledgeId: 'process_knowledge_id', ownerUserId: 'owner_user_id', title: 'title',
    description: 'description', desiredOutcome: 'desired_outcome', opportunityType: 'opportunity_type',
    status: 'status', microsoftSolutionArea: 'microsoft_solution_area', microsoftProducts: 'microsoft_products',
    microsoftCapability: 'microsoft_capability', solutionRationale: 'solution_rationale',
    solutionConfidence: 'solution_confidence', solutionArchitecture: 'solution_architecture',
    solutionPrerequisites: 'solution_prerequisites', solutionControls: 'solution_controls',
    licensingConsiderations: 'licensing_considerations', implementationConsiderations: 'implementation_considerations',
    pilotPlan: 'pilot_plan', leadershipRationale: 'leadership_rationale',
    currency: 'currency', annualValue: 'annual_value',
    annualValueLow: 'annual_value_low', annualValueBase: 'annual_value_base', annualValueHigh: 'annual_value_high',
    investmentRequired: 'investment_required',
    investmentRequiredLow: 'investment_required_low', investmentRequiredBase: 'investment_required_base', investmentRequiredHigh: 'investment_required_high',
    annualHoursSaved: 'annual_hours_saved', paybackMonths: 'payback_months',
    valueConfidence: 'value_confidence', valueAssumptions: 'value_assumptions', valueValidated: 'value_validated',
    valueScore: 'value_score', feasibilityScore: 'feasibility_score', readinessScore: 'readiness_score',
    strategicAlignmentScore: 'strategic_alignment_score', riskScore: 'risk_score', weightedScore: 'weighted_score',
    scoringWeights: 'scoring_weights', scoreRationale: 'score_rationale', priorityBand: 'priority_band', nextStep: 'next_step',
    provenance: 'provenance',
  },
  validation: {
    knowledgeItemId: 'knowledge_item_id', discoveryItemId: 'discovery_item_id', opportunityId: 'opportunity_id',
    subjectType: 'subject_type', question: 'question', response: 'response', outcome: 'outcome',
    evidenceType: 'evidence_type', sourceReference: 'source_reference', sourceArtifactId: 'source_artifact_id', confidence: 'confidence',
    provenance: 'provenance', status: 'status', observedOn: 'observed_on',
  },
  roadmap: {
    opportunityId: 'opportunity_id', ownerUserId: 'owner_user_id', title: 'title', description: 'description',
    stage: 'stage', period: 'period', startDate: 'start_date', targetDate: 'target_date', status: 'status',
    sequence: 'sequence', expectedValue: 'expected_value', currency: 'currency', successMeasures: 'success_measures',
    risks: 'risks', notes: 'notes',
  },
  organisation: {
    name: 'name', industry: 'industry', employeeCount: 'employee_count', profileSummary: 'profile_summary',
    operatingModel: 'operating_model', primaryLocation: 'primary_location', annualRevenueBand: 'annual_revenue_band',
    technologyLandscape: 'technology_landscape', strategicPriorities: 'strategic_priorities',
    businessConstraints: 'business_constraints', microsoftContext: 'microsoft_context', aiMaturity: 'ai_maturity',
    dataMaturity: 'data_maturity', automationMaturity: 'automation_maturity', governanceMaturity: 'governance_maturity',
    maturityNotes: 'maturity_notes',
  },
  assessment: { name: 'name', depth: 'depth', status: 'status', progress: 'progress', assignedTo: 'assigned_to' },
}
const jsonProposalFields = new Set([
  'valueAssumptions', 'valueDriverInputs', 'valueSourceMetadata', 'scoringWeights', 'provenance', 'successMeasures', 'risks',
  'strategicPriorities', 'businessConstraints', 'microsoftContext',
])
const textArrayProposalFields = new Set(['microsoftProducts', 'solutionPrerequisites', 'solutionControls'])

async function applyProposal(
  client: { query: <R extends import('pg').QueryResultRow = import('pg').QueryResultRow>(text: string, values?: readonly unknown[]) => Promise<import('pg').QueryResult<R>> },
  org: string,
  assessment: string,
  proposal: { targetType: string; targetId: string | null; operation: string; proposedChanges: Record<string, unknown> },
  userId: string,
) {
  if (proposal.operation === 'create') {
    throw new AppError(400, 'unsupported_proposal', 'Create proposals require an explicit target entity')
  }
  const fields = proposalFields[proposal.targetType]
  if (!fields || !Object.keys(proposal.proposedChanges).length) {
    throw new AppError(400, 'invalid_proposal', 'Proposal contains no applicable changes')
  }
  assertProposalChangesAllowed(proposal.targetType, proposal.proposedChanges)
  const targetId = proposal.targetType === 'organisation' ? org : proposal.targetId
  if (!targetId) throw new AppError(400, 'invalid_proposal', 'Proposal target is required')
  const tables: Record<string, string> = {
    opportunity: 'assessment_opportunities', validation: 'assessment_validation_records',
    roadmap: 'roadmap_initiatives', organisation: 'organisations', assessment: 'assessments',
  }
  const table = tables[proposal.targetType]
  if (!table) throw new AppError(400, 'invalid_proposal', 'Unsupported proposal target')
  const target = await client.query(
    `SELECT id FROM ${table} WHERE id=$1 AND organisation_id=$2${proposal.targetType === 'organisation' ? '' : ' AND assessment_id=$3'} FOR UPDATE`,
    proposal.targetType === 'organisation' ? [targetId, org] : [targetId, org, assessment],
  )
  if (!target.rowCount) throw new AppError(404, 'proposal_target_not_found', 'Proposal target no longer exists')
  if (proposal.operation === 'delete') {
    const deleteStatus: Record<string, string> = { opportunity: 'archived', validation: 'superseded', roadmap: 'cancelled' }
    if (!deleteStatus[proposal.targetType]) throw new AppError(400, 'unsupported_proposal', 'This target cannot be deleted by proposal')
    await client.query(`UPDATE ${table} SET status=$1,updated_at=now() WHERE id=$2`, [deleteStatus[proposal.targetType], targetId])
    return
  }
  const values: unknown[] = []; const assignments: string[] = []
  for (const [key, value] of Object.entries(proposal.proposedChanges)) {
    const column = fields[key]
    if (!column) throw new AppError(400, 'invalid_proposal', `Field ${key} cannot be changed on this target`)
    values.push(jsonProposalFields.has(key) ? JSON.stringify(value) : value)
    assignments.push(`${column}=$${values.length}${textArrayProposalFields.has(key) ? '::text[]' : jsonProposalFields.has(key) ? '::jsonb' : ''}`)
  }
  values.push(userId, targetId)
  const updatedBy = proposal.targetType === 'organisation' ? 'profile_updated_by' : 'updated_by'
  const versionColumn = proposal.targetType === 'organisation' ? 'profile_version' : 'version'
  assignments.push(`${updatedBy}=$${values.length}`)
  await client.query(`UPDATE ${table} SET ${assignments.join(',')},${versionColumn}=${versionColumn}+1,updated_at=now() WHERE id=$${values.length}`, values)
}

router.use(authenticate)

router.get('/organisations/:organisationId/assessments/:assessmentId/source-artifacts', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(`SELECT ${artifactSelect} FROM source_artifacts WHERE organisation_id=$1 AND assessment_id=$2 ORDER BY updated_at DESC`, [org, assessment])
  res.json({ artifacts: result.rows })
}))
router.post('/organisations/:organisationId/assessments/:assessmentId/source-artifacts', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const input = artifactSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  const result = await withTransaction(async (client) => {
    const row = await client.query(`INSERT INTO source_artifacts (organisation_id,assessment_id,kind,title,uri,content_hash,captured_at,contributor,excerpt,metadata,status,created_by,updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$12) RETURNING ${artifactSelect}`, [org, assessment, input.kind, input.title, input.uri, input.contentHash, input.capturedAt ?? null, input.contributor, input.excerpt, JSON.stringify(input.metadata), input.status, auth.user.id])
    await client.query(`INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id) VALUES ($1,$2,'source_artifact.created','source_artifact',$3)`, [org, auth.user.id, row.rows[0].id])
    return row.rows[0]
  })
  res.status(201).json({ artifact: result })
}))
router.patch('/organisations/:organisationId/assessments/:assessmentId/source-artifacts/:artifactId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const id = uuid.parse(req.params.artifactId); const input = artifactSchema.partial().required({ expectedVersion: true }).parse(req.body); const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  const result = await withTransaction(async (client) => {
    const current = await client.query(`SELECT version FROM source_artifacts WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3 FOR UPDATE`, [id, org, assessment])
    if (!current.rowCount) throw new AppError(404, 'source_artifact_not_found', 'Source artifact not found')
    if (current.rows[0].version !== input.expectedVersion) throw new AppError(409, 'version_conflict', 'Source artifact changed elsewhere')
    const fields: Record<string, string> = { kind: 'kind', title: 'title', uri: 'uri', contentHash: 'content_hash', capturedAt: 'captured_at', contributor: 'contributor', excerpt: 'excerpt', metadata: 'metadata', status: 'status' }
    const values: unknown[] = []; const sets: string[] = []
    for (const [key, column] of Object.entries(fields)) if (input[key as keyof typeof input] !== undefined) { values.push(key === 'metadata' ? JSON.stringify(input[key as keyof typeof input]) : input[key as keyof typeof input]); sets.push(`${column}=$${values.length}${key === 'metadata' ? '::jsonb' : ''}`) }
    values.push(auth.user.id, id, input.expectedVersion); sets.push(`updated_by=$${values.length}`)
    const row = await client.query(`UPDATE source_artifacts SET ${sets.join(',')},version=version+1,updated_at=now() WHERE id=$${values.length-1} AND version=$${values.length} RETURNING ${artifactSelect}`, values)
    await client.query(`UPDATE assessment_staleness_dependencies SET stale_since=COALESCE(stale_since, now()) WHERE assessment_id=$1 AND depends_on_type='source_artifact' AND depends_on_id=$2`, [assessment, id])
    return row.rows[0]
  })
  res.json({ artifact: result })
}))
router.delete('/organisations/:organisationId/assessments/:assessmentId/source-artifacts/:artifactId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const id = uuid.parse(req.params.artifactId); const input = reviewSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  const result = await pool.query(`UPDATE source_artifacts SET status='archived',version=version+1,updated_by=$1,updated_at=now() WHERE id=$2 AND organisation_id=$3 AND assessment_id=$4 AND version=$5 RETURNING id`, [auth.user.id, id, org, assessment, input.expectedVersion])
  if (!result.rowCount) throw new AppError(409, 'version_conflict', 'Source artifact changed elsewhere')
  res.status(204).send()
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/proposals', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(`SELECT ${proposalSelect}, COALESCE((SELECT jsonb_agg(jsonb_build_object('fieldPath',p.field_path,'sourceArtifactId',p.source_artifact_id,'sourceQuote',p.source_quote,'confidence',p.confidence)) FROM proposal_field_provenance p WHERE p.proposal_id=generated_proposals.id),'[]'::jsonb) AS provenance FROM generated_proposals WHERE organisation_id=$1 AND assessment_id=$2 ORDER BY created_at DESC`, [org, assessment])
  res.json({ proposals: result.rows })
}))
router.post('/organisations/:organisationId/assessments/:assessmentId/proposals', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const input = proposalSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
  const proposal = await withTransaction(async (client) => {
    const row = await client.query(`INSERT INTO generated_proposals (organisation_id,assessment_id,target_type,target_id,operation,proposed_changes,rationale,model,created_by) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) RETURNING ${proposalSelect}`, [org, assessment, input.targetType, input.targetId ?? null, input.operation, JSON.stringify(input.proposedChanges), input.rationale, input.model, auth.user.id])
    for (const provenance of input.provenance) await client.query(`INSERT INTO proposal_field_provenance (proposal_id,field_path,source_artifact_id,source_quote,confidence) VALUES ($1,$2,$3,$4,$5)`, [row.rows[0].id, provenance.fieldPath, provenance.sourceArtifactId ?? null, provenance.sourceQuote, provenance.confidence])
    await client.query(`INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,$2,'proposal.created','generated_proposal',$3,$4::jsonb)`, [org, auth.user.id, row.rows[0].id, JSON.stringify({ reviewOnly: true, model: input.model })])
    return row.rows[0]
  })
  res.status(201).json({ proposal })
}))

for (const [action, status] of [['accept', 'accepted'], ['reject', 'rejected']] as const) {
  router.post(`/organisations/:organisationId/assessments/:assessmentId/proposals/:proposalId/${action}`, asyncHandler(async (req, res) => {
    const { org, assessment } = params(req); const id = uuid.parse(req.params.proposalId); const input = reviewSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
    const result = await withTransaction(async (client) => {
      const pending = await client.query(`SELECT target_type AS "targetType",target_id AS "targetId",operation,proposed_changes AS "proposedChanges",version FROM generated_proposals WHERE id=$1 AND organisation_id=$2 AND assessment_id=$3 AND status='pending' FOR UPDATE`, [id, org, assessment])
      if (!pending.rowCount || pending.rows[0].version !== input.expectedVersion) throw new AppError(409, 'version_conflict', 'Proposal is no longer pending or changed elsewhere')
      if (status === 'accepted') {
        await applyProposal(client, org, assessment, pending.rows[0], auth.user.id)
        await client.query(`INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,$2,'proposal.applied','generated_proposal',$3,$4::jsonb)`, [org, auth.user.id, id, JSON.stringify({ targetType: pending.rows[0].targetType, targetId: pending.rows[0].targetId, operation: pending.rows[0].operation })])
      }
      const updated = await client.query(`UPDATE generated_proposals SET status=$1,reviewed_by=$2,reviewed_at=now(),version=version+1,updated_at=now() WHERE id=$3 RETURNING ${proposalSelect}`, [status, auth.user.id, id])
      await client.query(`INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id) VALUES ($1,$2,$3,'generated_proposal',$4)`, [org, auth.user.id, `proposal.${action}`, id])
      return updated.rows[0]
    })
    res.json({ proposal: result })
  }))
}
router.post('/organisations/:organisationId/assessments/:assessmentId/proposals/:proposalId/supersede', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const id = uuid.parse(req.params.proposalId); const input = proposalSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
  const result = await withTransaction(async (client) => {
    const old = await client.query(`UPDATE generated_proposals SET status='superseded',reviewed_by=$1,reviewed_at=now(),version=version+1 WHERE id=$2 AND organisation_id=$3 AND assessment_id=$4 AND status='pending' RETURNING id`, [auth.user.id, id, org, assessment])
    if (!old.rowCount) throw new AppError(409, 'proposal_conflict', 'Only a pending proposal can be superseded')
    const created = await client.query(`INSERT INTO generated_proposals (organisation_id,assessment_id,target_type,target_id,operation,proposed_changes,rationale,model,created_by,superseded_by) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,NULL) RETURNING ${proposalSelect}`, [org, assessment, input.targetType, input.targetId ?? null, input.operation, JSON.stringify(input.proposedChanges), input.rationale, input.model, auth.user.id])
    await client.query(`UPDATE generated_proposals SET superseded_by=$1 WHERE id=$2`, [created.rows[0].id, id])
    return created.rows[0]
  })
  res.status(201).json({ proposal: result })
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/numeric-claims', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(`SELECT id,proposal_id AS "proposalId",field_path AS "fieldPath",claimed_value::float8 AS "claimedValue",unit,lower_bound::float8 AS "lowerBound",upper_bound::float8 AS "upperBound",validation_status AS "validationStatus",notes,version,validated_by AS "validatedBy",created_at AS "createdAt",updated_at AS "updatedAt" FROM numeric_claim_validations WHERE organisation_id=$1 AND assessment_id=$2 ORDER BY updated_at DESC`, [org, assessment])
  res.json({ claims: result.rows })
}))
router.post('/organisations/:organisationId/assessments/:assessmentId/numeric-claims', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const input = numericSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
  const row = await pool.query(`INSERT INTO numeric_claim_validations (organisation_id,assessment_id,proposal_id,field_path,claimed_value,unit,lower_bound,upper_bound,validation_status,notes,validated_by,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING id`, [org, assessment, input.proposalId ?? null, input.fieldPath, input.claimedValue, input.unit, input.lowerBound ?? null, input.upperBound ?? null, input.validationStatus, input.notes, input.validationStatus === 'pending' ? null : auth.user.id, auth.user.id])
  res.status(201).json({ claim: row.rows[0] })
}))
router.patch('/organisations/:organisationId/assessments/:assessmentId/numeric-claims/:claimId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const id = uuid.parse(req.params.claimId); const input = numericUpdateSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
  if (!input.expectedVersion) throw new AppError(400, 'invalid_request', 'expectedVersion is required')
  const row = await pool.query(`UPDATE numeric_claim_validations SET
    validation_status=COALESCE($1, validation_status),
    notes=COALESCE($2, notes),
    claimed_value=COALESCE($3, claimed_value),
    lower_bound=COALESCE($4, lower_bound),
    upper_bound=COALESCE($5, upper_bound),
    validated_by=CASE WHEN COALESCE($1, validation_status) = 'pending' THEN NULL ELSE $6 END,
    version=version+1,updated_at=now()
    WHERE id=$7 AND organisation_id=$8 AND assessment_id=$9 AND version=$10
    RETURNING id,proposal_id AS "proposalId",field_path AS "fieldPath",claimed_value::float8 AS "claimedValue",unit,lower_bound::float8 AS "lowerBound",upper_bound::float8 AS "upperBound",validation_status AS "validationStatus",notes,version,validated_by AS "validatedBy",updated_at AS "updatedAt"`,
    [input.validationStatus ?? null, input.notes ?? null, input.claimedValue ?? null,
      input.lowerBound ?? null, input.upperBound ?? null, auth.user.id, id, org, assessment, input.expectedVersion])
  if (!row.rowCount) throw new AppError(409, 'version_conflict', 'Numeric claim changed elsewhere')
  res.json({ claim: row.rows[0] })
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/dependencies', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(`SELECT dependent_type AS "dependentType",dependent_id AS "dependentId",depends_on_type AS "dependsOnType",depends_on_id AS "dependsOnId",stale_since AS "staleSince",created_at AS "createdAt" FROM assessment_staleness_dependencies WHERE assessment_id=$1 ORDER BY stale_since DESC NULLS LAST`, [assessment])
  res.json({ dependencies: result.rows })
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/readiness', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const [opportunities, validations, roadmap] = await Promise.all([
    pool.query(`SELECT id, title, owner_user_id AS "ownerUserId", value_validated AS "valueValidated",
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
      FROM assessment_opportunities WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'archived'`,
      [org, assessment]),
    pool.query(`SELECT opportunity_id AS "opportunityId", status, outcome,
      source_artifact_id AS "sourceArtifactId", source_reference AS "sourceReference",
      (source_artifact_id IS NULL OR EXISTS (
        SELECT 1 FROM source_artifacts artifact
        WHERE artifact.id = validation.source_artifact_id AND artifact.status = 'active'
      )) AS "sourceArtifactActive"
      FROM assessment_validation_records validation WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'superseded'`,
      [org, assessment]),
    pool.query(`SELECT opportunity_id AS "opportunityId", owner_user_id AS "ownerUserId",
      target_date AS "targetDate", success_measures AS "successMeasures", status
      FROM roadmap_initiatives WHERE organisation_id=$1 AND assessment_id=$2`,
      [org, assessment]),
  ])
  res.json(evaluateDecisionReadiness({
    opportunities: opportunities.rows,
    validations: validations.rows,
    roadmap: roadmap.rows,
  }))
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/governance-decisions', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const result = await pool.query(`SELECT decision.id, decision.opportunity_id AS "opportunityId",
    decision.decision, decision.rationale, decision.gate_snapshot AS "gateSnapshot",
    decision.decided_by AS "decidedBy", COALESCE(user_record.display_name, 'Former member') AS "decidedByName",
    decision.created_at AS "createdAt"
    FROM assessment_governance_decisions decision
    LEFT JOIN users user_record ON user_record.id = decision.decided_by
    WHERE decision.organisation_id=$1 AND decision.assessment_id=$2
    ORDER BY decision.created_at DESC LIMIT 100`, [org, assessment])
  res.json({ decisions: result.rows })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/governance-decisions', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const input = governanceSchema.parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, governanceWriteRoles)
  await requireWorkflowReferences(org, assessment, { opportunityId: input.opportunityId })
  const readiness = await (async () => {
    const [opportunities, validations, roadmap] = await Promise.all([
      pool.query(`SELECT id, title, owner_user_id AS "ownerUserId", value_validated AS "valueValidated",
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
        FROM assessment_opportunities WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'archived'`,
        [org, assessment]),
      pool.query(`SELECT opportunity_id AS "opportunityId", status, outcome,
        source_artifact_id AS "sourceArtifactId", source_reference AS "sourceReference",
        (source_artifact_id IS NULL OR EXISTS (
          SELECT 1 FROM source_artifacts artifact
          WHERE artifact.id = validation.source_artifact_id AND artifact.status = 'active'
        )) AS "sourceArtifactActive"
        FROM assessment_validation_records validation WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'superseded'`,
        [org, assessment]),
      pool.query(`SELECT opportunity_id AS "opportunityId", owner_user_id AS "ownerUserId",
        target_date AS "targetDate", success_measures AS "successMeasures", status
        FROM roadmap_initiatives WHERE organisation_id=$1 AND assessment_id=$2`, [org, assessment]),
    ])
    return evaluateDecisionReadiness({ opportunities: opportunities.rows, validations: validations.rows, roadmap: roadmap.rows })
  })()
  if (input.decision === 'approve' && !readiness.ready) {
    throw new AppError(409, 'approval_gates_incomplete', `Approval is blocked by: ${readiness.blockers.join(', ')}`)
  }
  const decision = await withTransaction(async (client) => {
    const row = await client.query(`INSERT INTO assessment_governance_decisions
      (organisation_id, assessment_id, opportunity_id, decision, rationale, gate_snapshot, decided_by)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
      RETURNING id, opportunity_id AS "opportunityId", decision, rationale,
        gate_snapshot AS "gateSnapshot", decided_by AS "decidedBy", created_at AS "createdAt"`,
      [org, assessment, input.opportunityId ?? null, input.decision, input.rationale, JSON.stringify(readiness), auth.user.id])
    if (input.opportunityId && ['approve', 'reject'].includes(input.decision)) {
      if (!input.expectedVersion) {
        throw new AppError(400, 'expected_version_required', 'Approving or rejecting an opportunity requires its expected version.')
      }
      const updated = await client.query(`UPDATE assessment_opportunities SET status=$1, version=version+1, updated_by=$2, updated_at=now()
        WHERE id=$3 AND organisation_id=$4 AND assessment_id=$5 AND version=$6`,
        [input.decision === 'approve' ? 'approved' : 'rejected', auth.user.id, input.opportunityId, org, assessment, input.expectedVersion])
      if (!updated.rowCount) {
        throw new AppError(409, 'version_conflict', 'This opportunity changed elsewhere. Refresh before recording the governance decision.')
      }
    }
    await client.query(`INSERT INTO audit_events
      (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
      VALUES ($1,$2,'governance.decision_recorded','governance_decision',$3,$4::jsonb)`,
      [org, auth.user.id, row.rows[0].id, JSON.stringify({ assessmentId: assessment, decision: input.decision, blockers: readiness.blockers })])
    return row.rows[0]
  })
  res.status(201).json({ decision, readiness })
}))
router.post('/organisations/:organisationId/assessments/:assessmentId/dependencies', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
  const input = z.object({ dependentType: z.enum(['source_artifact', 'proposal', 'opportunity', 'validation', 'roadmap']), dependentId: uuid, dependsOnType: z.enum(['source_artifact', 'proposal', 'opportunity', 'validation', 'roadmap']), dependsOnId: uuid }).parse(req.body)
  if (input.dependentId === input.dependsOnId) throw new AppError(400, 'invalid_dependency', 'An item cannot depend on itself')
  const row = await pool.query(`INSERT INTO assessment_staleness_dependencies (assessment_id,dependent_type,dependent_id,depends_on_type,depends_on_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING dependent_type AS "dependentType",dependent_id AS "dependentId",depends_on_type AS "dependsOnType",depends_on_id AS "dependsOnId",stale_since AS "staleSince"`, [assessment, input.dependentType, input.dependentId, input.dependsOnType, input.dependsOnId])
  res.status(201).json({ dependency: row.rows[0] ?? null })
}))

router.get('/organisations/:organisationId/assessments/:assessmentId/scoring-config', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, readRoles)
  const row = await pool.query(`SELECT assessment_id AS "assessmentId",weights,scale::float8,version,updated_by AS "updatedBy",updated_at AS "updatedAt" FROM assessment_scoring_configs WHERE organisation_id=$1 AND assessment_id=$2`, [org, assessment])
  res.json({ config: row.rows[0] ?? null })
}))
router.put('/organisations/:organisationId/assessments/:assessmentId/scoring-config', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req); const input = scoringSchema.parse(req.body); const auth = (req as AuthenticatedRequest).auth; await access(org, assessment, auth.user.id, writeRoles)
  const row = await pool.query(`INSERT INTO assessment_scoring_configs (assessment_id,organisation_id,weights,scale,version,updated_by) VALUES ($1,$2,$3::jsonb,$4,1,$5) ON CONFLICT (assessment_id) DO UPDATE SET weights=EXCLUDED.weights,scale=EXCLUDED.scale,version=assessment_scoring_configs.version+1,updated_by=EXCLUDED.updated_by,updated_at=now() WHERE assessment_scoring_configs.version=$6 RETURNING assessment_id AS "assessmentId",weights,scale::float8,version,updated_by AS "updatedBy",updated_at AS "updatedAt"`, [assessment, org, JSON.stringify(input.weights), input.scale, auth.user.id, input.expectedVersion ?? 1])
  if (!row.rowCount) throw new AppError(409, 'version_conflict', 'Scoring configuration changed elsewhere')
  res.json({ config: row.rows[0] })
}))

const preparationTaskSelect = `id, opportunity_id AS "opportunityId", task,
 owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
 due_date AS "dueDate", source, version, created_by AS "createdBy",
 updated_by AS "updatedBy", created_at AS "createdAt", updated_at AS "updatedAt"`
const decisionAskSelect = `id, ask, owner_user_id AS "ownerUserId",
 owner_label AS "ownerLabel", status, due_date AS "dueDate", source, version,
 created_by AS "createdBy", updated_by AS "updatedBy",
 created_at AS "createdAt", updated_at AS "updatedAt"`

router.get('/organisations/:organisationId/assessments/:assessmentId/preparation', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, readRoles)
  const [tasks, asks] = await Promise.all([
    pool.query(`SELECT ${preparationTaskSelect} FROM assessment_preparation_tasks WHERE organisation_id=$1 AND assessment_id=$2 ORDER BY status, due_date NULLS LAST, created_at`, [org, assessment]),
    pool.query(`SELECT ${decisionAskSelect} FROM assessment_decision_asks WHERE organisation_id=$1 AND assessment_id=$2 ORDER BY status, due_date NULLS LAST, created_at`, [org, assessment]),
  ])
  res.json({ tasks: tasks.rows, decisionAsks: asks.rows })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/preparation-tasks', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const input = preparationTaskSchema.parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  await requireMemberReference(org, input.ownerUserId)
  await requireWorkflowReferences(org, assessment, { opportunityId: input.opportunityId })
  const row = await pool.query(`INSERT INTO assessment_preparation_tasks (organisation_id,assessment_id,opportunity_id,task,owner_user_id,owner_label,status,due_date,source,created_by,updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING ${preparationTaskSelect}`, [org, assessment, input.opportunityId ?? null, input.task, input.ownerUserId ?? null, input.ownerLabel, input.status, input.dueDate ?? null, input.source, auth.user.id])
  await pool.query(`INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,$2,'preparation_task.created','preparation_task',$3,$4::jsonb)`, [org, auth.user.id, row.rows[0].id, JSON.stringify({ assessmentId: assessment, source: input.source })])
  res.status(201).json({ task: row.rows[0] })
}))

router.patch('/organisations/:organisationId/assessments/:assessmentId/preparation-tasks/:taskId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const id = uuid.parse(req.params.taskId)
  const input = preparationTaskSchema.partial().required({ expectedVersion: true }).parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  await requireMemberReference(org, input.ownerUserId)
  await requireWorkflowReferences(org, assessment, { opportunityId: input.opportunityId })
  const fields: Record<string, string> = { task: 'task', opportunityId: 'opportunity_id', ownerUserId: 'owner_user_id', ownerLabel: 'owner_label', status: 'status', dueDate: 'due_date', source: 'source' }
  const values: unknown[] = []; const sets: string[] = []
  for (const [key, column] of Object.entries(fields)) if (input[key as keyof typeof input] !== undefined) {
    values.push(input[key as keyof typeof input]); sets.push(`${column}=$${values.length}${['opportunityId', 'ownerUserId'].includes(key) ? '::uuid' : ''}`)
  }
  values.push(auth.user.id, id, org, assessment, input.expectedVersion)
  sets.push(`updated_by=$${values.length}`)
  const row = await pool.query(`UPDATE assessment_preparation_tasks SET ${sets.join(',')},version=version+1,updated_at=now() WHERE id=$${values.length-3} AND organisation_id=$${values.length-2} AND assessment_id=$${values.length-1} AND version=$${values.length} RETURNING ${preparationTaskSelect}`, values)
  if (!row.rowCount) throw new AppError(409, 'version_conflict', 'Preparation task changed elsewhere')
  res.json({ task: row.rows[0] })
}))

router.post('/organisations/:organisationId/assessments/:assessmentId/decision-asks', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const input = decisionAskSchema.parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  await requireMemberReference(org, input.ownerUserId)
  const row = await pool.query(`INSERT INTO assessment_decision_asks (organisation_id,assessment_id,ask,owner_user_id,owner_label,status,due_date,source,created_by,updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING ${decisionAskSelect}`, [org, assessment, input.ask, input.ownerUserId ?? null, input.ownerLabel, input.status, input.dueDate ?? null, input.source, auth.user.id])
  await pool.query(`INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,$2,'decision_ask.created','decision_ask',$3,$4::jsonb)`, [org, auth.user.id, row.rows[0].id, JSON.stringify({ assessmentId: assessment, source: input.source })])
  res.status(201).json({ decisionAsk: row.rows[0] })
}))

router.patch('/organisations/:organisationId/assessments/:assessmentId/decision-asks/:askId', asyncHandler(async (req, res) => {
  const { org, assessment } = params(req)
  const id = uuid.parse(req.params.askId)
  const input = decisionAskSchema.partial().required({ expectedVersion: true }).parse(req.body)
  const auth = (req as AuthenticatedRequest).auth
  await access(org, assessment, auth.user.id, writeRoles)
  await requireMemberReference(org, input.ownerUserId)
  const fields: Record<string, string> = { ask: 'ask', ownerUserId: 'owner_user_id', ownerLabel: 'owner_label', status: 'status', dueDate: 'due_date', source: 'source' }
  const values: unknown[] = []; const sets: string[] = []
  for (const [key, column] of Object.entries(fields)) if (input[key as keyof typeof input] !== undefined) {
    values.push(input[key as keyof typeof input]); sets.push(`${column}=$${values.length}${key === 'ownerUserId' ? '::uuid' : ''}`)
  }
  values.push(auth.user.id, id, org, assessment, input.expectedVersion)
  sets.push(`updated_by=$${values.length}`)
  const row = await pool.query(`UPDATE assessment_decision_asks SET ${sets.join(',')},version=version+1,updated_at=now() WHERE id=$${values.length-3} AND organisation_id=$${values.length-2} AND assessment_id=$${values.length-1} AND version=$${values.length} RETURNING ${decisionAskSelect}`, values)
  if (!row.rowCount) throw new AppError(409, 'version_conflict', 'Decision ask changed elsewhere')
  res.json({ decisionAsk: row.rows[0] })
}))

export const trustRouter = router
