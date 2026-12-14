import { currentQuarter } from '../lib/realisation-chart.ts'
import { businessFunction } from '../services/chart-queries.ts'
import { chartPlanUpdate } from '../lib/chart-validation.ts'
import { evidenceReference } from '../lib/evidence-trail.ts'
import { findFinancialDisputes, financialRevisionPatch } from '../lib/financial-disputes.ts'
import { latestDecisionSql, readinessOpportunitiesSql, readinessValidationsSql } from '../services/readiness-queries.ts'
import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import { requireAssessment } from '../services/tenancy.ts'
import type { AuthenticatedRequest, MembershipRole } from '../types.ts'
import { calculateOpportunityValue, hasAttestedFinancialModel, operationalValueMatches, sharedBenefitPool, summariseBenefitPools } from '../lib/opportunity-value.ts'
import {
  calculateAssessmentProgress,
  type AssessmentProgressCounts,
} from '../lib/assessment-progress.ts'
import { evaluateDecisionReadiness } from '../lib/readiness.ts'
import { buildAssessmentCockpit } from '../lib/cockpit.ts'
import { composeDecisionAskDrafts, composeRoadmapDrafts } from '../lib/roadmap-composer.ts'
import {
  assertGenericOpportunityMutationAllowed,
  assertHumanEvidenceAttestation,
  assertReviewedEvidenceDefaults,
  assertTrustedSharedSource,
  beginIdempotentOperation,
  completeIdempotentOperation,
  stableInputHash,
  type OpportunityLinkCandidate,
} from '../services/workflow-policy.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const readRoles: MembershipRole[] = [
  'owner',
  'admin',
  'consultant',
  'participant',
  'viewer',
]
const workflowWriteRoles: MembershipRole[] = ['owner', 'admin', 'consultant']
const evidenceWriteRoles: MembershipRole[] = [
  'owner',
  'admin',
  'consultant',
  'participant',
]
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === value
}, { message: 'Date must be a valid calendar date' })
const currencySchema = z.string().trim().regex(/^[A-Za-z]{3}$/).transform(
  (value) => value.toUpperCase(),
)
const stringListSchema = z.array(
  z.string().trim().min(1).max(500),
).max(100)
const jsonRecordSchema = z.record(z.string(), z.unknown())
const financialModelSchema = z.object({
  annualRecurringCost: z.number().finite().min(0).nullable(),
  adoptionRate: z.number().finite().min(0).max(1).nullable(),
  benefitAllocation: z.number().finite().min(0).max(1).nullable(),
  monthsBeforeBenefits: z.number().finite().min(0).max(120).nullable(),
})
const operatingMetric = z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().optional()
const fraction = z.number().finite().min(0).max(1).nullable().optional()
const operationalDriversSchema = z.object({
  annualVolume: operatingMetric,
  minutesPerItem: operatingMetric,
  hourlyRate: operatingMetric,
  automationRate: fraction,
  exceptionRate: fraction,
  cashableShare: fraction,
})
const driverInputsSchema = jsonRecordSchema.superRefine((value, context) => {
  if (value.strategicJustification !== undefined && (typeof value.strategicJustification !== 'string' || value.strategicJustification.length > 2000)) {
    context.addIssue({ code: 'custom', message: 'Use up to 2,000 characters for the strategic justification.' })
  }
  if (value.benefitPool !== undefined && (typeof value.benefitPool !== 'string' || value.benefitPool.length > 120)) {
    context.addIssue({ code: 'custom', message: 'Choose a shared benefit pool name up to 120 characters.' })
  }
  if (value.useOperationalValue !== undefined && typeof value.useOperationalValue !== 'boolean') {
    context.addIssue({ code: 'custom', message: 'The calculation link must be true or false.' })
  }
  if ((value.operationalDrivers !== undefined || value.useOperationalValue) && !operationalDriversSchema.safeParse(value.operationalDrivers).success) {
    context.addIssue({ code: 'custom', message: 'Operational inputs require nonnegative volumes, times and rates. Enter fractions from 0 to 1 or leave unknown.' })
  }
  if (value.useOperationalValue && value.financialModel === undefined) {
    context.addIssue({ code: 'custom', message: 'Include a realisation model when linking cash savings. Leave unknown inputs null.' })
  }
  if (value.financialModel === undefined) return
  const parsed = financialModelSchema.safeParse(value.financialModel)
  if (!parsed.success) {
    context.addIssue({ code: 'custom', message: 'Financial inputs require a nonnegative cost, adoption and allocation between 0 and 1, and a benefit delay between 0 and 120 months. Unknown inputs must be null.' })
  }
})

const createAssessmentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  depth: z.enum(['rapid', 'standard', 'deep']),
  assignedTo: z.string().uuid().nullable().optional(),
  brief: z.string().trim().max(4000).optional(),
  intendedDecision: z.string().trim().max(1000).optional(),
  targetOutcomes: stringListSchema.optional(),
  scopeExclusions: stringListSchema.optional(),
  processGranularity: z.enum(['rapid', 'standard', 'deep']).optional(),
})

const updateAssessmentSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    depth: z.enum(['rapid', 'standard', 'deep']).optional(),
    status: z.enum(['draft', 'active', 'review', 'complete', 'archived']).optional(),
    progress: z.number().int().min(0).max(100).optional(),
    assignedTo: z.string().uuid().nullable().optional(),
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.depth !== undefined ||
      value.status !== undefined ||
      value.progress !== undefined ||
      value.assignedTo !== undefined,
    { message: 'At least one assessment field must be updated' },
  )

const opportunityFieldsSchema = z.object({
  processKnowledgeId: uuidSchema.nullable().optional(),
  ownerUserId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(4000).optional(),
  desiredOutcome: z.string().trim().max(2000).optional(),
  opportunityType: z.enum(['AI', 'Automation', 'AI + Automation']).nullable().optional(),
  status: z.enum([
    'candidate',
    'review',
    'validated',
    'modelled',
    'prioritised',
    'approved',
    'rejected',
  ]).optional(),
  microsoftSolutionArea: z.string().trim().max(160).optional(),
  microsoftProducts: stringListSchema.optional(),
  microsoftCapability: z.string().trim().max(500).optional(),
  solutionRationale: z.string().trim().max(3000).optional(),
  solutionConfidence: z.enum(['unvalidated', 'low', 'medium', 'high']).optional(),
  solutionArchitecture: z.string().trim().max(3000).optional(),
  solutionPrerequisites: stringListSchema.optional(),
  solutionControls: stringListSchema.optional(),
  licensingConsiderations: z.string().trim().max(2000).optional(),
  implementationConsiderations: z.string().trim().max(2000).optional(),
  pilotPlan: z.string().trim().max(2000).optional(),
  leadershipRationale: z.string().trim().max(2000).optional(),
  currency: currencySchema.optional(),
  annualValue: z.number().finite().min(0).nullable().optional(),
  annualValueLow: z.number().finite().min(0).nullable().optional(),
  annualValueBase: z.number().finite().min(0).nullable().optional(),
  annualValueHigh: z.number().finite().min(0).nullable().optional(),
  investmentRequired: z.number().finite().min(0).nullable().optional(),
  investmentRequiredLow: z.number().finite().min(0).nullable().optional(),
  investmentRequiredBase: z.number().finite().min(0).nullable().optional(),
  investmentRequiredHigh: z.number().finite().min(0).nullable().optional(),
  annualHoursSaved: z.number().finite().min(0).nullable().optional(),
  paybackMonths: z.number().finite().min(0).nullable().optional(),
  valueConfidence: z.enum(['unvalidated', 'low', 'medium', 'high']).optional(),
  valueAssumptions: stringListSchema.optional(),
  valueDriverInputs: driverInputsSchema.optional(),
  valueFormula: z.string().trim().max(2000).optional(),
  valueSource: z.string().trim().max(1000).optional(),
  valueSourceMetadata: jsonRecordSchema.optional(),
  valueValidated: z.boolean().optional(),
  valueScore: z.number().int().min(1).max(5).nullable().optional(),
  feasibilityScore: z.number().int().min(1).max(5).nullable().optional(),
  readinessScore: z.number().int().min(1).max(5).nullable().optional(),
  strategicAlignmentScore: z.number().int().min(1).max(5).nullable().optional(),
  riskScore: z.number().int().min(1).max(5).nullable().optional(),
  weightedScore: z.number().finite().min(0).max(100).nullable().optional(),
  scoringWeights: jsonRecordSchema.optional(),
  scoreRationale: z.string().trim().max(3000).optional(),
  priorityBand: z.enum(['unscored', 'now', 'next', 'later', 'do_not_pursue']).optional(),
  nextStep: z.string().trim().max(1000).optional(),
  provenance: jsonRecordSchema.optional(),
})
const createOpportunitySchema = opportunityFieldsSchema.extend({
  discoveryItemId: uuidSchema,
})
const updateOpportunitySchema = opportunityFieldsSchema.extend({
  financialReview: z.object({
    validationId: uuidSchema,
    validationVersion: z.number().int().positive(),
    reason: z.string().trim().min(8).max(2000),
  }).optional(),
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => Object.keys(value).some((key) => key !== 'expectedVersion'),
  { message: 'At least one opportunity field must be updated' },
)

const validationFieldsSchema = z.object({
  knowledgeItemId: uuidSchema.nullable().optional(),
  discoveryItemId: uuidSchema.nullable().optional(),
  opportunityId: uuidSchema.nullable().optional(),
  subjectType: z.enum([
    'process',
    'activity',
    'opportunity',
    'evidence',
    'assumption',
    'decision',
  ]).optional(),
  question: z.string().trim().max(2000).optional(),
  response: z.string().trim().min(2).max(6000).optional(),
  outcome: z.enum(['confirmed', 'partial', 'review', 'rejected', 'not_applicable']).optional(),
  evidenceType: z.enum([
    'interview',
    'document',
    'system_observation',
    'data_extract',
    'workshop',
    'assumption',
    'other',
  ]).optional(),
  sourceReference: z.string().trim().max(1000).optional(),
  sourceArtifactId: uuidSchema.nullable().optional(),
  confidence: z.enum(['unverified', 'low', 'medium', 'high']).optional(),
  provenance: z.enum([
    'organisation',
    'consultant',
    'ai_assisted',
    'benchmark',
    'assumption',
  ]).optional(),
  status: z.enum(['open', 'validated', 'superseded']).optional(),
  observedOn: dateSchema.nullable().optional(),
})
const createValidationSchema = validationFieldsSchema.extend({
  subjectType: z.enum([
    'process',
    'activity',
    'opportunity',
    'evidence',
    'assumption',
    'decision',
  ]),
  response: z.string().trim().min(2).max(6000),
}).refine(
  (value) =>
    Boolean(value.knowledgeItemId || value.discoveryItemId || value.opportunityId),
  { message: 'A validation record must reference assessment evidence or work' },
)
const updateValidationSchema = validationFieldsSchema.extend({
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => Object.keys(value).some((key) => key !== 'expectedVersion'),
  { message: 'At least one validation field must be updated' },
)

const validationAttestationSchema = z.object({
  expectedVersion: z.number().int().positive(),
  outcome: z.enum(['confirmed', 'partial', 'rejected', 'not_applicable']),
  status: z.enum(['open', 'validated', 'superseded']).optional(),
  confidence: z.enum(['unverified', 'low', 'medium', 'high']).optional(),
  rationale: z.string().trim().min(2).max(4000),
  sourceReference: z.string().trim().max(1000).optional(),
  sourceArtifactId: uuidSchema.nullable().optional(),
  observedOn: dateSchema.nullable().optional(),
})

const valueAttestationSchema = opportunityFieldsSchema.pick({
  annualValue: true,
  annualValueLow: true,
  annualValueBase: true,
  annualValueHigh: true,
  investmentRequired: true,
  investmentRequiredLow: true,
  investmentRequiredBase: true,
  investmentRequiredHigh: true,
  annualHoursSaved: true,
  paybackMonths: true,
  valueConfidence: true,
  valueAssumptions: true,
  valueDriverInputs: true,
  valueFormula: true,
  valueSource: true,
  valueSourceMetadata: true,
}).extend({
  expectedVersion: z.number().int().positive(),
  rationale: z.string().trim().min(2).max(4000),
  benefitKind: z.enum([
    'cashable_savings',
    'incremental_contribution',
    'capacity_released',
    'risk_reduction',
    'other',
  ]).optional(),
  allocation: jsonRecordSchema.optional(),
  sourceValidationIds: z.array(uuidSchema).max(50).default([]),
  sourceArtifactIds: z.array(uuidSchema).max(50).default([]),
})

const opportunityValidationSchema = z.object({
  expectedVersion: z.number().int().positive(),
  rationale: z.string().trim().min(2).max(4000),
  evidenceValidationIds: z.array(uuidSchema).min(1).max(50),
  targetStatus: z.enum(['validated']).default('validated'),
})

const scoringAttestationSchema = opportunityFieldsSchema.pick({
  valueScore: true,
  feasibilityScore: true,
  readinessScore: true,
  strategicAlignmentScore: true,
  riskScore: true,
  weightedScore: true,
  scoringWeights: true,
  scoreRationale: true,
  priorityBand: true,
  nextStep: true,
}).extend({
  expectedVersion: z.number().int().positive(),
  rationale: z.string().trim().min(2).max(4000),
})

const roadmapFieldsSchema = z.object({
  opportunityId: uuidSchema.nullable().optional(),
  ownerUserId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(4000).optional(),
  stage: z.enum(['quick_win', 'near_term', 'strategic', 'monitor']).optional(),
  period: z.string().trim().max(120).optional(),
  startDate: dateSchema.nullable().optional(),
  targetDate: dateSchema.nullable().optional(),
  status: z.enum([
    'draft',
    'validate',
    'ready',
    'in_progress',
    'blocked',
    'complete',
    'cancelled',
  ]).optional(),
  sequence: z.number().int().min(-10000).max(10000).optional(),
  expectedValue: z.number().finite().min(0).nullable().optional(),
  currency: currencySchema.optional(),
  successMeasures: stringListSchema.optional(),
  risks: stringListSchema.optional(),
  notes: z.string().trim().max(3000).optional(),
  dependencyIds: z.array(uuidSchema).max(50).transform(
    (values) => [...new Set(values)],
  ).optional(),
})
const createRoadmapSchema = roadmapFieldsSchema.extend({
  title: z.string().trim().min(2).max(180),
  stage: z.enum(['quick_win', 'near_term', 'strategic', 'monitor']),
})
const updateRoadmapSchema = roadmapFieldsSchema.extend({
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => Object.keys(value).some((key) => key !== 'expectedVersion'),
  { message: 'At least one roadmap field must be updated' },
)
const expectedVersionSchema = z.object({
  expectedVersion: z.coerce.number().int().positive(),
})

function requireConsistentOperationalValue(input: Parameters<typeof operationalValueMatches>[0]) {
  if (!operationalValueMatches(input)) {
    throw new AppError(400, 'operational_value_mismatch', 'Refresh linked hours, annual benefit and formula from the current operational inputs or unlink the model before editing them.')
  }
}

function requireCompleteValueModel(input: {
  valueValidated?: boolean
  annualValueLow?: number | null
  annualValueBase?: number | null
  annualValueHigh?: number | null
  investmentRequiredLow?: number | null
  investmentRequiredBase?: number | null
  investmentRequiredHigh?: number | null
  valueFormula?: string
  valueSource?: string
  valueAssumptions?: string[]
  valueDriverInputs?: Record<string, unknown>
}) {
  if (input.valueValidated !== true) return
  const complete = hasAttestedFinancialModel(input)
    && Boolean(input.valueFormula?.trim())
    && Boolean(input.valueSource?.trim())
    && Boolean(input.valueAssumptions?.length)
  if (!complete) {
    throw new AppError(
      400,
      'incomplete_value_model',
      'Complete ordered ranges, running costs, adoption, allocation, delay, formula, source and assumptions before attestation.',
    )
  }
}

const opportunitySelect = `
  opportunity.id, opportunity.discovery_item_id AS "discoveryItemId",
  opportunity.process_knowledge_id AS "processKnowledgeId",
  opportunity.owner_user_id AS "ownerUserId", opportunity.title,
  opportunity.description, opportunity.desired_outcome AS "desiredOutcome",
  opportunity.opportunity_type AS "opportunityType", opportunity.status,
  opportunity.microsoft_solution_area AS "microsoftSolutionArea",
  opportunity.microsoft_products AS "microsoftProducts",
  opportunity.microsoft_capability AS "microsoftCapability",
  opportunity.solution_rationale AS "solutionRationale",
  opportunity.solution_confidence AS "solutionConfidence",
  opportunity.solution_architecture AS "solutionArchitecture",
  opportunity.solution_prerequisites AS "solutionPrerequisites",
  opportunity.solution_controls AS "solutionControls",
  opportunity.licensing_considerations AS "licensingConsiderations",
  opportunity.implementation_considerations AS "implementationConsiderations",
  opportunity.pilot_plan AS "pilotPlan",
  opportunity.leadership_rationale AS "leadershipRationale",
  opportunity.currency, opportunity.annual_value::float8 AS "annualValue",
  opportunity.annual_value_low::float8 AS "annualValueLow",
  opportunity.annual_value_base::float8 AS "annualValueBase",
  opportunity.annual_value_high::float8 AS "annualValueHigh",
  opportunity.investment_required::float8 AS "investmentRequired",
  opportunity.investment_required_low::float8 AS "investmentRequiredLow",
  opportunity.investment_required_base::float8 AS "investmentRequiredBase",
  opportunity.investment_required_high::float8 AS "investmentRequiredHigh",
  opportunity.annual_hours_saved::float8 AS "annualHoursSaved",
  opportunity.payback_months::float8 AS "paybackMonths",
  opportunity.value_confidence AS "valueConfidence",
  opportunity.value_assumptions AS "valueAssumptions",
  opportunity.value_driver_inputs AS "valueDriverInputs",
  opportunity.value_formula AS "valueFormula",
  opportunity.value_source AS "valueSource",
  opportunity.value_source_metadata AS "valueSourceMetadata",
  opportunity.value_validated AS "valueValidated",
  opportunity.value_score AS "valueScore",
  opportunity.feasibility_score AS "feasibilityScore",
  opportunity.readiness_score AS "readinessScore",
  opportunity.strategic_alignment_score AS "strategicAlignmentScore",
  opportunity.risk_score AS "riskScore",
  opportunity.weighted_score::float8 AS "weightedScore",
  opportunity.scoring_weights AS "scoringWeights",
  opportunity.score_rationale AS "scoreRationale",
  opportunity.priority_band AS "priorityBand",
  opportunity.next_step AS "nextStep", opportunity.provenance,
  opportunity.version, opportunity.created_by AS "createdBy",
  opportunity.updated_by AS "updatedBy",
  opportunity.created_at AS "createdAt", opportunity.updated_at AS "updatedAt"`

function decorateOpportunity<T extends Record<string, unknown>>(opportunity: T) {
  return {
    ...opportunity,
    ...calculateOpportunityValue({
      annualValue: opportunity.annualValue as number | null,
      annualValueLow: opportunity.annualValueLow as number | null,
      annualValueBase: opportunity.annualValueBase as number | null,
      annualValueHigh: opportunity.annualValueHigh as number | null,
      investmentRequired: opportunity.investmentRequired as number | null,
      investmentRequiredLow: opportunity.investmentRequiredLow as number | null,
      investmentRequiredBase: opportunity.investmentRequiredBase as number | null,
      investmentRequiredHigh: opportunity.investmentRequiredHigh as number | null,
      valueConfidence: opportunity.valueConfidence as 'unvalidated' | 'low' | 'medium' | 'high',
      valueDriverInputs: opportunity.valueDriverInputs as Record<string, unknown> | undefined,
    }),
  }
}

const validationSelect = `
  validation.id, validation.knowledge_item_id AS "knowledgeItemId",
  validation.discovery_item_id AS "discoveryItemId",
  validation.opportunity_id AS "opportunityId",
  validation.subject_type AS "subjectType", validation.question,
  validation.response, validation.outcome,
  validation.evidence_type AS "evidenceType",
  validation.source_reference AS "sourceReference",
  validation.source_artifact_id AS "sourceArtifactId",
  validation.confidence, validation.provenance, validation.status,
  validation.observed_on AS "observedOn", validation.version,
  validation.created_by AS "createdBy", validation.updated_by AS "updatedBy",
  validation.created_at AS "createdAt", validation.updated_at AS "updatedAt"`

const roadmapSelect = `
  initiative.id, initiative.opportunity_id AS "opportunityId",
  initiative.owner_user_id AS "ownerUserId", initiative.title,
  initiative.description, initiative.stage, initiative.period,
  initiative.start_date::text AS "startDate", initiative.target_date::text AS "targetDate",
  initiative.status, initiative.sequence,
  initiative.expected_value::float8 AS "expectedValue", initiative.currency,
  initiative.success_measures AS "successMeasures", initiative.risks,
  initiative.notes, initiative.version,
  initiative.created_by AS "createdBy", initiative.updated_by AS "updatedBy",
  initiative.created_at AS "createdAt", initiative.updated_at AS "updatedAt",
  ARRAY(
    SELECT dependency.depends_on_id
    FROM roadmap_initiative_dependencies dependency
    WHERE dependency.initiative_id = initiative.id
    ORDER BY dependency.depends_on_id
  ) AS "dependencyIds"`

async function requireAssessmentAccess(
  organisationId: string,
  assessmentId: string,
  userId: string,
  roles: MembershipRole[],
) {
  const role = await requireOrganisationRole(organisationId, userId, roles)
  await requireAssessment(organisationId, assessmentId)
  return role
}

async function requireMemberReference(
  organisationId: string,
  userId: string | null | undefined,
) {
  if (!userId) return
  const member = await pool.query(
    `SELECT 1 FROM memberships
     WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  )
  if (!member.rowCount) {
    throw new AppError(400, 'invalid_owner', 'The owner must belong to the organisation')
  }
}

async function requireWorkflowReferences(
  organisationId: string,
  assessmentId: string,
  references: {
    knowledgeItemId?: string | null
    discoveryItemId?: string | null
    opportunityId?: string | null
    knowledgeKinds?: Array<'process' | 'activity'>
  },
) {
  const checks: Promise<unknown>[] = []
  if (references.knowledgeItemId) {
    checks.push(pool.query(
      `SELECT 1 FROM knowledge_items
       WHERE id = $1 AND organisation_id = $2 AND status = 'active'
         AND ($3::text[] IS NULL OR kind = ANY($3::text[]))`,
      [
        references.knowledgeItemId,
        organisationId,
        references.knowledgeKinds ?? null,
      ],
    ).then((result) => {
      if (!result.rowCount) {
        throw new AppError(400, 'invalid_knowledge_item', 'Knowledge item not found')
      }
    }))
  }
  if (references.discoveryItemId) {
    checks.push(pool.query(
      `SELECT 1 FROM assessment_discovery_items
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
      [references.discoveryItemId, organisationId, assessmentId],
    ).then((result) => {
      if (!result.rowCount) {
        throw new AppError(400, 'invalid_discovery_item', 'Discovery item not found')
      }
    }))
  }
  if (references.opportunityId) {
    checks.push(pool.query(
      `SELECT 1 FROM assessment_opportunities
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
         AND status <> 'archived'`,
      [references.opportunityId, organisationId, assessmentId],
    ).then((result) => {
      if (!result.rowCount) {
        throw new AppError(400, 'invalid_opportunity', 'Opportunity not found')
      }
    }))
  }
  await Promise.all(checks)
}

async function requireSourceArtifactReference(
  organisationId: string,
  assessmentId: string,
  sourceArtifactId: string | null | undefined,
) {
  if (!sourceArtifactId) return
  const result = await pool.query(
    `SELECT 1 FROM source_artifacts
     WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
       AND status = 'active'`,
    [sourceArtifactId, organisationId, assessmentId],
  )
  if (!result.rowCount) {
    throw new AppError(400, 'invalid_source_artifact', 'Source artifact not found')
  }
}

async function inferOpportunityReference(
  organisationId: string,
  assessmentId: string,
  input: {
    opportunityId?: string | null
    discoveryItemId?: string | null
    knowledgeItemId?: string | null
  },
) {
  if (input.opportunityId) return input.opportunityId

  const directMatch = await pool.query<OpportunityLinkCandidate>(
    `SELECT DISTINCT opp.id, opp.title,
      CASE
        WHEN $3::uuid IS NOT NULL AND opp.discovery_item_id = $3::uuid THEN 'discovery'
        WHEN $4::uuid IS NOT NULL AND opp.process_knowledge_id = $4::uuid THEN 'process'
        ELSE 'parent_process'
      END AS "matchType"
     FROM assessment_opportunities opp
     LEFT JOIN knowledge_items knowledge ON knowledge.id = $4::uuid
     WHERE opp.organisation_id = $1 AND opp.assessment_id = $2
      AND opp.status <> 'archived'
      AND (
        ($3::uuid IS NOT NULL AND opp.discovery_item_id = $3::uuid)
        OR ($4::uuid IS NOT NULL AND (
           opp.process_knowledge_id = $4::uuid
           OR opp.process_knowledge_id = knowledge.parent_id
         ))
       )
     ORDER BY opp.title, opp.id`,
    [organisationId, assessmentId, input.discoveryItemId ?? null, input.knowledgeItemId ?? null],
  )
  if (directMatch.rows.length > 1) {
    throw new AppError(
     409,
     'ambiguous_opportunity_reference',
     `Evidence matches multiple opportunities: ${directMatch.rows.map((row) => `${row.title} (${row.id})`).join(', ')}`,
    )
  }
  return directMatch.rows[0]?.id ?? null
}

function requireValidationSubjectReference(
  subjectType: z.infer<typeof validationFieldsSchema>['subjectType'],
  references: {
    knowledgeItemId?: string | null
    opportunityId?: string | null
  },
) {
  if (
    (subjectType === 'process' || subjectType === 'activity') &&
    !references.knowledgeItemId
  ) {
    throw new AppError(
      400,
      'invalid_validation_subject',
      `${subjectType === 'process' ? 'Process' : 'Activity'} validation requires a matching knowledge item`,
    )
  }
  if (subjectType === 'opportunity' && !references.opportunityId) {
    throw new AppError(
      400,
      'invalid_validation_subject',
      'Opportunity validation requires an opportunity',
    )
  }
}

function addUpdate(
  assignments: string[],
  values: unknown[],
  column: string,
  value: unknown,
  cast = '',
) {
  values.push(value)
  assignments.push(`${column} = $${values.length}${cast}`)
}

async function requireRoadmapDependencies(
  organisationId: string,
  assessmentId: string,
  dependencyIds: string[] | undefined,
  initiativeId?: string,
) {
  if (dependencyIds === undefined) return
  if (initiativeId && dependencyIds.includes(initiativeId)) {
    throw new AppError(
      400,
      'invalid_dependency',
      'A roadmap initiative cannot depend on itself',
    )
  }
  if (dependencyIds.length) {
    const matches = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM roadmap_initiatives
       WHERE organisation_id = $1 AND assessment_id = $2
         AND id = ANY($3::uuid[])`,
      [organisationId, assessmentId, dependencyIds],
    )
    if (matches.rows[0].count !== dependencyIds.length) {
      throw new AppError(
        400,
        'invalid_dependency',
        'Every dependency must belong to this assessment roadmap',
      )
    }
  }
  if (initiativeId && dependencyIds.length) {
    const cycle = await pool.query(
      `WITH RECURSIVE dependency_chain(id) AS (
         SELECT unnest($1::uuid[])
         UNION
         SELECT dependency.depends_on_id
         FROM roadmap_initiative_dependencies dependency
         JOIN dependency_chain chain ON dependency.initiative_id = chain.id
       )
       SELECT 1 FROM dependency_chain WHERE id = $2 LIMIT 1`,
      [dependencyIds, initiativeId],
    )
    if (cycle.rowCount) {
      throw new AppError(
        400,
        'dependency_cycle',
        'Roadmap dependencies cannot form a cycle',
      )
    }
  }
}

function requireValidDateRange(
  startDate: string | null | undefined,
  targetDate: string | null | undefined,
) {
  if (startDate && targetDate && targetDate < startDate) {
    throw new AppError(
      400,
      'invalid_date_range',
      'The target date cannot be before the start date',
    )
  }
}

// Expressions are fixed SQL identifiers or bind parameters from the two call sites.
// Compute each register row using the same scoped counts as the open assessment.
function progressQuery(org: string, assessment: string) {
  return `WITH opportunities AS (
       SELECT id, discovery_item_id, process_knowledge_id, title, description,
              desired_outcome, owner_user_id, next_step, annual_value,
              annual_value_low, annual_value_base, annual_value_high,
              microsoft_solution_area, microsoft_products, microsoft_capability
       FROM assessment_opportunities
       WHERE organisation_id = ${org} AND assessment_id = ${assessment} AND status <> 'archived'
     ),
     validations AS (
       SELECT v.*,
              (
                SELECT o.id FROM opportunities o
                WHERE o.id = v.opportunity_id
                   OR (v.opportunity_id IS NULL AND o.discovery_item_id = v.discovery_item_id)
                   OR (v.opportunity_id IS NULL AND o.process_knowledge_id = v.knowledge_item_id)
                ORDER BY o.id
                LIMIT 1
              ) AS linked
       FROM assessment_validation_records v
       WHERE v.organisation_id = ${org} AND v.assessment_id = ${assessment} AND v.status <> 'superseded'
     ),
     roadmap AS (
       SELECT DISTINCT r.opportunity_id
       FROM roadmap_initiatives r
       WHERE r.organisation_id = ${org} AND r.assessment_id = ${assessment}
         AND r.opportunity_id IS NOT NULL AND r.status <> 'cancelled'
         AND r.owner_user_id IS NOT NULL AND r.target_date IS NOT NULL
         AND jsonb_array_length(r.success_measures) > 0
     )
     SELECT
       (SELECT count(*)::int FROM assessment_discovery_items
        WHERE organisation_id = ${org} AND assessment_id = ${assessment}
          AND kind = 'use_case' AND status = 'selected') AS "selectedDiscovery",
       (SELECT count(*)::int FROM opportunities) AS opportunities,
       (SELECT count(*)::int FROM opportunities
        WHERE title <> '' AND description <> '' AND desired_outcome <> ''
          AND owner_user_id IS NOT NULL AND next_step <> '') AS "completeOpportunities",
       (SELECT count(DISTINCT linked)::int FROM validations WHERE linked IS NOT NULL) AS evidence,
       (SELECT count(DISTINCT linked)::int FROM validations
        WHERE linked IS NOT NULL AND status = 'validated' AND outcome = 'confirmed'
          AND source_artifact_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM source_artifacts artifact
            WHERE artifact.id = validations.source_artifact_id
              AND artifact.organisation_id = validations.organisation_id
              AND artifact.assessment_id = validations.assessment_id
              AND artifact.status = 'active'
          )) AS "confirmedEvidence",
       (SELECT count(DISTINCT subject_type || ':' || knowledge_item_id::text)::int FROM validations
        WHERE subject_type IN ('process', 'activity') AND knowledge_item_id IS NOT NULL) AS "processValidations",
       (SELECT count(DISTINCT subject_type || ':' || knowledge_item_id::text)::int FROM validations
        WHERE subject_type IN ('process', 'activity')
          AND knowledge_item_id IS NOT NULL
          AND status = 'validated' AND outcome = 'confirmed'
          AND source_artifact_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM source_artifacts artifact
            WHERE artifact.id = validations.source_artifact_id
              AND artifact.organisation_id = validations.organisation_id
              AND artifact.assessment_id = validations.assessment_id
              AND artifact.status = 'active'
          )) AS "confirmedProcessValidations",
       (SELECT count(*)::int FROM opportunities
        WHERE annual_value IS NOT NULL OR annual_value_low IS NOT NULL
           OR annual_value_base IS NOT NULL OR annual_value_high IS NOT NULL) AS value,
       (SELECT count(*)::int FROM opportunities
        WHERE microsoft_solution_area <> '' OR cardinality(microsoft_products) > 0
           OR microsoft_capability <> '') AS solution,
       (SELECT count(*)::int FROM roadmap) AS roadmap,
       (SELECT count(*)::int FROM roadmap
        WHERE opportunity_id IN (SELECT id FROM opportunities)) AS "roadmapReady",
       (SELECT count(DISTINCT linked)::int FROM validations
        WHERE linked IS NOT NULL AND subject_type = 'decision') AS decisions,
       (SELECT count(DISTINCT linked)::int FROM validations
        WHERE linked IS NOT NULL AND subject_type = 'decision'
          AND status = 'validated' AND outcome = 'confirmed'
          AND source_artifact_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM source_artifacts artifact
            WHERE artifact.id = validations.source_artifact_id
              AND artifact.organisation_id = validations.organisation_id
              AND artifact.assessment_id = validations.assessment_id
              AND artifact.status = 'active'
          )) AS "confirmedDecisions"`
}

async function loadAssessmentProgress(
  client: { query: <R extends import('pg').QueryResultRow = import('pg').QueryResultRow>(text: string, values?: readonly unknown[]) => Promise<import('pg').QueryResult<R>> },
  organisationId: string,
  assessmentId: string,
) {
  const result = await client.query<AssessmentProgressCounts>(
    progressQuery('$1','$2'),
    [organisationId, assessmentId],
  )
  const counts = result.rows[0] ?? {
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
  }
  return calculateAssessmentProgress(counts)
}

router.use(authenticate)

router.get(
  '/organisations',
  asyncHandler(async (request, response) => {
    response.json({
      organisations: (request as AuthenticatedRequest).auth.organisations,
    })
  }),
)

router.get(
  '/organisations/:organisationId/assessments',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
      'participant',
      'viewer',
    ])

    const assessments = await pool.query(
      `SELECT a.id, a.organisation_id AS "organisationId", a.name, a.depth, a.status,
         a.process_granularity AS "processGranularity", a.launch_config AS "launchConfig",
         a.methodology_version AS "methodologyVersion", a.created_by AS "createdBy",
         a.assigned_to AS "assignedTo", a.version, a.created_at AS "createdAt", a.updated_at AS "updatedAt",
         row_to_json(tallies) AS counts
       FROM assessments a
       CROSS JOIN LATERAL (${progressQuery('a.organisation_id','a.id')}) tallies
       WHERE a.organisation_id = $1 ORDER BY a.updated_at DESC`,
      [organisationId],
    )
    const enriched = assessments.rows.map(({counts, ...assessment}) => {
      const {progress,readiness,breakdown}=calculateAssessmentProgress(counts)
      return {...assessment,progress,readiness,progressBreakdown:breakdown}
    })
    response.json({ assessments: enriched })
  }),
)

router.post(
  '/organisations/:organisationId/assessments',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = createAssessmentSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
    ])

    const assessment = await withTransaction(async (client) => {
      const launchConfig = {
        brief: input.brief ?? '',
        intendedDecision: input.intendedDecision ?? '',
        targetOutcomes: input.targetOutcomes ?? [],
        scopeExclusions: input.scopeExclusions ?? [],
        processGranularity: input.processGranularity ?? input.depth,
      }
      const created = await client.query(
        `INSERT INTO assessments
          (organisation_id, name, depth, process_granularity, launch_config,
           created_by, assigned_to)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
         RETURNING
           id, organisation_id AS "organisationId", name, depth, status,
           process_granularity AS "processGranularity",
           launch_config AS "launchConfig",
           progress, methodology_version AS "methodologyVersion",
           created_by AS "createdBy", assigned_to AS "assignedTo",
           version, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [
          organisationId,
          input.name,
          input.depth,
          input.processGranularity ?? input.depth,
          JSON.stringify(launchConfig),
          auth.user.id,
          input.assignedTo ?? auth.user.id,
        ],
      )
      const row = created.rows[0]

      await client.query(
        `INSERT INTO assessment_participants
          (assessment_id, user_id, participant_role)
         VALUES ($1, $2, 'facilitator')`,
        [row.id, auth.user.id],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'assessment.created', 'assessment', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          row.id,
          JSON.stringify({
            depth: input.depth,
            launchConfig,
            starterPack: null,
          }),
        ],
      )
      return row
    })

    response.status(201).json({ assessment })
  }),
)

router.patch(
  '/organisations/:organisationId/assessments/:assessmentId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = updateAssessmentSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
    ])

    const assessment = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE assessments
         SET
           name = COALESCE($1, name),
           depth = COALESCE($2, depth),
           status = COALESCE($3, status),
           progress = COALESCE($4, progress),
           assigned_to = CASE WHEN $5::boolean THEN $6::uuid ELSE assigned_to END,
           version = version + 1,
           updated_at = now()
         WHERE id = $7
           AND organisation_id = $8
           AND version = $9
         RETURNING
           id, organisation_id AS "organisationId", name, depth, status,
           process_granularity AS "processGranularity",
           launch_config AS "launchConfig",
           progress, methodology_version AS "methodologyVersion",
           created_by AS "createdBy", assigned_to AS "assignedTo",
           version, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [
          input.name ?? null,
          input.depth ?? null,
          input.status ?? null,
          input.progress ?? null,
          input.assignedTo !== undefined,
          input.assignedTo ?? null,
          assessmentId,
          organisationId,
          input.expectedVersion,
        ],
      )

      if (!updated.rowCount) {
        const exists = await client.query(
          `SELECT version FROM assessments
           WHERE id = $1 AND organisation_id = $2`,
          [assessmentId, organisationId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'assessment_not_found', 'Assessment not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This assessment changed elsewhere. Refresh before saving again.',
        )
      }

      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'assessment.updated', 'assessment', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          assessmentId,
          JSON.stringify({
            fields: Object.keys(input).filter((key) => key !== 'expectedVersion'),
            fromVersion: input.expectedVersion,
          }),
        ],
      )
      return updated.rows[0]
    })

    response.json({ assessment })
  }),
)

const recalculateProgressHandler = asyncHandler(async (request, response) => {
  const organisationId = uuidSchema.parse(request.params.organisationId)
  const assessmentId = uuidSchema.parse(request.params.assessmentId)
  const { expectedVersion } = expectedVersionSchema.parse(request.body)
  const auth = (request as AuthenticatedRequest).auth
  await requireAssessmentAccess(
    organisationId,
    assessmentId,
    auth.user.id,
    workflowWriteRoles,
  )

  const result = await withTransaction(async (client) => {
    const calculation = await loadAssessmentProgress(
      client,
      organisationId,
      assessmentId,
    )
    const { progress } = calculation
    const updated = await client.query(
      `UPDATE assessments
       SET progress = $1, version = version + 1, updated_at = now()
       WHERE id = $2 AND organisation_id = $3 AND version = $4
       RETURNING
         id, organisation_id AS "organisationId", name, depth, status,
         process_granularity AS "processGranularity",
         launch_config AS "launchConfig",
         progress, methodology_version AS "methodologyVersion",
         created_by AS "createdBy", assigned_to AS "assignedTo",
         version, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [progress, assessmentId, organisationId, expectedVersion],
    )
    if (!updated.rowCount) {
      const exists = await client.query(
        `SELECT 1 FROM assessments WHERE id = $1 AND organisation_id = $2`,
        [assessmentId, organisationId],
      )
      if (!exists.rowCount) {
        throw new AppError(404, 'assessment_not_found', 'Assessment not found')
      }
      throw new AppError(
        409,
        'version_conflict',
        'This assessment changed elsewhere. Refresh before recalculating progress.',
      )
    }
    await client.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'assessment.progress_recalculated', 'assessment', $3, $4::jsonb)`,
      [
        organisationId,
        auth.user.id,
        assessmentId,
        JSON.stringify({
          assessmentId,
          fromVersion: expectedVersion,
          calculation,
        }),
      ],
    )
    return { assessment: updated.rows[0], calculation }
  })
  response.json(result)
})

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/progress',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(organisationId, assessmentId, auth.user.id, readRoles)
    response.json(await loadAssessmentProgress(pool, organisationId, assessmentId))
  }),
)

router.put(
  '/organisations/:organisationId/assessments/:assessmentId/progress',
  recalculateProgressHandler,
)
router.post(
  '/organisations/:organisationId/assessments/:assessmentId/progress/recalculate',
  recalculateProgressHandler,
)

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/cockpit',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      readRoles,
    )
    const [progress, opportunities, validations, roadmap, preparationTasks, decisionAsks] = await Promise.all([
      loadAssessmentProgress(pool, organisationId, assessmentId),
      pool.query(
        readinessOpportunitiesSql,
        [organisationId, assessmentId],
      ),
      pool.query(
        readinessValidationsSql,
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
        `SELECT status, due_date::text AS "dueDate"
         FROM assessment_preparation_tasks
         WHERE organisation_id = $1 AND assessment_id = $2`,
        [organisationId, assessmentId],
      ),
      pool.query(
        `SELECT status, due_date::text AS "dueDate"
         FROM assessment_decision_asks
         WHERE organisation_id = $1 AND assessment_id = $2`,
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
    response.json({ cockpit, readiness, progress })
  }),
)

const chartPlanPath = '/organisations/:organisationId/assessments/:assessmentId/chart-plan'
router.get(chartPlanPath, asyncHandler(async (request, response) => {
  const organisationId = uuidSchema.parse(request.params.organisationId)
  const assessmentId = uuidSchema.parse(request.params.assessmentId)
  const { auth } = request as AuthenticatedRequest
  await requireAssessmentAccess(organisationId, assessmentId, auth.user.id, readRoles)
  const result = await pool.query(
    `SELECT a.launch_config->'chartPlan' AS saved,
        o.ai_maturity::float8 AS "aiMaturity", o.data_maturity::float8 AS "dataMaturity",
        o.automation_maturity::float8 AS "automationMaturity", o.governance_maturity::float8 AS "governanceMaturity",
        o.maturity_notes AS "maturityNotes"
     FROM assessments a JOIN organisations o ON o.id=a.organisation_id
     WHERE a.organisation_id=$1 AND a.id=$2`, [organisationId, assessmentId],
  )
  const { saved, ...profile } = result.rows[0]
  response.json({ ...(saved ?? { version: 0, plan: {} }), profile })
}))

router.put(chartPlanPath, asyncHandler(async (request, response) => {
  const organisationId = uuidSchema.parse(request.params.organisationId)
  const assessmentId = uuidSchema.parse(request.params.assessmentId)
  const { auth } = request as AuthenticatedRequest
  await requireAssessmentAccess(organisationId, assessmentId, auth.user.id, workflowWriteRoles)
  const { expectedVersion, plan } = chartPlanUpdate.parse(request.body)
  const saved = { version: expectedVersion + 1, plan }
  await withTransaction(async client => {
    // Only changed observations need revalidation. A retired source should
    // suppress its previous figures without blocking unrelated planning edits.
    if (plan.realised || plan.composition) {
      const existing = await client.query(
        `SELECT launch_config#>'{chartPlan,plan}' AS previous FROM assessments
         WHERE organisation_id=$1 AND id=$2`, [organisationId, assessmentId])
      const previous = existing.rows[0]?.previous ?? {}
      const sourceIds = new Set<string>()
      for (const [key,record] of Object.entries(plan.realised ?? {})) {
        if (record.sourceId === previous.realised?.[key]?.sourceId && record.benefit === previous.realised?.[key]?.benefit) continue
        if (key.slice(4)>currentQuarter()) throw new AppError(400,'future_actual','Reported benefits require a current or past quarter.')
        sourceIds.add(record.sourceId)
      }
      for (const [id, split] of Object.entries(plan.composition ?? {})) {
        if (split.sourceId && split.sourceId !== previous.composition?.[id]?.sourceId) sourceIds.add(split.sourceId)
      }
      if (sourceIds.size) {
        const valid = await client.query(
          `SELECT id FROM source_artifacts WHERE organisation_id=$1 AND assessment_id=$2 AND status='active'
           AND id=ANY($3::uuid[]) FOR SHARE`, [organisationId,assessmentId,[...sourceIds]])
        if (valid.rowCount!==sourceIds.size) throw new AppError(400,'invalid_chart_source','Select active evidence for each reported benefit.')
      }
    }
    const assignments = Object.keys(plan.capacity?.assignments ?? {})
    if (assignments.length) {
      const found = await client.query(
        `SELECT id FROM roadmap_initiatives WHERE organisation_id=$1 AND assessment_id=$2 AND id=ANY($3::uuid[])`,
        [organisationId, assessmentId, assignments],
      )
      if (found.rowCount !== assignments.length) throw new AppError(400, 'invalid_chart_work', 'Review the workstreams in this assessment.')
    }
    const ids = [...new Set([...Object.keys(plan.effort ?? {}), ...Object.keys(plan.composition ?? {})])]
    if (ids.length) {
      const found = await client.query(
        `SELECT id FROM assessment_opportunities WHERE organisation_id=$1 AND assessment_id=$2 AND id=ANY($3::uuid[])`,
        [organisationId, assessmentId, ids],
      )
      if (found.rowCount !== ids.length) throw new AppError(400, 'invalid_chart_case', 'Check the opportunities in this assessment.')
    }
    // An independent version protects collaborative planning edits. The existing
    // assessment trigger also advances the report revision, including for the first save.
    const updated = await client.query(
      `UPDATE assessments SET launch_config=jsonb_set(launch_config,'{chartPlan}',$3::jsonb),updated_at=now()
       WHERE organisation_id=$1 AND id=$2 AND COALESCE((launch_config#>>'{chartPlan,version}')::int,0)=$4`,
      [organisationId, assessmentId, JSON.stringify(saved), expectedVersion],
    )
    if (!updated.rowCount) throw new AppError(409, 'version_conflict', 'Another reviewer saved chart inputs. Review your draft against the latest version.')
    await client.query(
      `INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
       VALUES ($1,$2,'assessment.chart_plan_updated','assessment',$3,$4::jsonb)`,
      [organisationId, auth.user.id, assessmentId, JSON.stringify({ fields: Object.keys(plan), expectedVersion })],
    )
  })
  response.json(saved)
}))

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      readRoles,
    )
    const result = await pool.query(
      `SELECT ${opportunitySelect}, ${businessFunction('opportunity')}, ${latestDecisionSql} AS "latestDecision"
       FROM assessment_opportunities opportunity
       WHERE opportunity.organisation_id = $1
         AND opportunity.assessment_id = $2
         AND opportunity.status <> 'archived'
       ORDER BY opportunity.weighted_score DESC NULLS LAST,
         opportunity.updated_at DESC`,
      [organisationId, assessmentId],
    )
    response.json({ opportunities: result.rows.map(decorateOpportunity) })
  }),
)

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const opportunityId = uuidSchema.parse(request.params.opportunityId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      readRoles,
    )
    const result = await pool.query(
      `SELECT ${opportunitySelect}, ${latestDecisionSql} AS "latestDecision"
       FROM assessment_opportunities opportunity
       WHERE opportunity.id = $1 AND opportunity.organisation_id = $2
         AND opportunity.assessment_id = $3
         AND opportunity.status <> 'archived'`,
      [opportunityId, organisationId, assessmentId],
    )
    if (!result.rowCount) {
      throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
    }
    response.json({ opportunity: decorateOpportunity(result.rows[0]) })
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = createOpportunitySchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    await Promise.all([
      requireMemberReference(organisationId, input.ownerUserId),
      requireWorkflowReferences(organisationId, assessmentId, {
        knowledgeItemId: input.processKnowledgeId,
        knowledgeKinds: ['process'],
      }),
    ])
    assertGenericOpportunityMutationAllowed(input, {
      userId: auth.user.id,
      role: 'consultant',
      source: 'human',
    })
    requireCompleteValueModel(input)
    requireConsistentOperationalValue(input)
    const discovery = await pool.query<{
      name: string
      description: string
      opportunity_type: 'AI' | 'Automation' | 'AI + Automation' | null
    }>(
      `SELECT name, description, opportunity_type
       FROM assessment_discovery_items
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
         AND kind = 'use_case' AND status = 'selected'`,
      [input.discoveryItemId, organisationId, assessmentId],
    )
    if (!discovery.rowCount) {
      throw new AppError(
        400,
        'invalid_discovery_item',
        'A selected discovery use case is required',
      )
    }

    const opportunity = await withTransaction(async (client) => {
      const source = discovery.rows[0]
      const columns = [
        'organisation_id',
        'assessment_id',
        'discovery_item_id',
        'title',
        'description',
        'opportunity_type',
        'created_by',
        'updated_by',
      ]
      const values: unknown[] = [
        organisationId,
        assessmentId,
        input.discoveryItemId,
        input.title ?? source.name,
        input.description ?? source.description,
        input.opportunityType !== undefined
          ? input.opportunityType
          : source.opportunity_type,
        auth.user.id,
        auth.user.id,
      ]
      const placeholders = [
        '$1::uuid',
        '$2::uuid',
        '$3::uuid',
        '$4::text',
        '$5::text',
        '$6::text',
        '$7::uuid',
        '$8::uuid',
      ]
      const add = (column: string, value: unknown, cast = '') => {
        columns.push(column)
        values.push(value)
        placeholders.push(`$${values.length}${cast}`)
      }
      if (input.processKnowledgeId !== undefined) add('process_knowledge_id', input.processKnowledgeId, '::uuid')
      if (input.ownerUserId !== undefined) add('owner_user_id', input.ownerUserId, '::uuid')
      if (input.desiredOutcome !== undefined) add('desired_outcome', input.desiredOutcome, '::text')
      if (input.status !== undefined) add('status', input.status, '::text')
      if (input.microsoftSolutionArea !== undefined) add('microsoft_solution_area', input.microsoftSolutionArea, '::text')
      if (input.microsoftProducts !== undefined) add('microsoft_products', input.microsoftProducts, '::text[]')
      if (input.microsoftCapability !== undefined) add('microsoft_capability', input.microsoftCapability, '::text')
      if (input.solutionRationale !== undefined) add('solution_rationale', input.solutionRationale, '::text')
      if (input.solutionConfidence !== undefined) add('solution_confidence', input.solutionConfidence, '::text')
      if (input.solutionArchitecture !== undefined) add('solution_architecture', input.solutionArchitecture, '::text')
      if (input.solutionPrerequisites !== undefined) add('solution_prerequisites', input.solutionPrerequisites, '::text[]')
      if (input.solutionControls !== undefined) add('solution_controls', input.solutionControls, '::text[]')
      if (input.licensingConsiderations !== undefined) add('licensing_considerations', input.licensingConsiderations, '::text')
      if (input.implementationConsiderations !== undefined) add('implementation_considerations', input.implementationConsiderations, '::text')
      if (input.pilotPlan !== undefined) add('pilot_plan', input.pilotPlan, '::text')
      if (input.leadershipRationale !== undefined) add('leadership_rationale', input.leadershipRationale, '::text')
      if (input.currency !== undefined) add('currency', input.currency, '::text')
      if (input.annualValue !== undefined) add('annual_value', input.annualValue, '::numeric')
      if (input.annualValueLow !== undefined) add('annual_value_low', input.annualValueLow, '::numeric')
      if (input.annualValueBase !== undefined) add('annual_value_base', input.annualValueBase, '::numeric')
      if (input.annualValueHigh !== undefined) add('annual_value_high', input.annualValueHigh, '::numeric')
      if (input.investmentRequired !== undefined) add('investment_required', input.investmentRequired, '::numeric')
      if (input.investmentRequiredLow !== undefined) add('investment_required_low', input.investmentRequiredLow, '::numeric')
      if (input.investmentRequiredBase !== undefined) add('investment_required_base', input.investmentRequiredBase, '::numeric')
      if (input.investmentRequiredHigh !== undefined) add('investment_required_high', input.investmentRequiredHigh, '::numeric')
      if (input.annualHoursSaved !== undefined) add('annual_hours_saved', input.annualHoursSaved, '::numeric')
      if (input.paybackMonths !== undefined) add('payback_months', input.paybackMonths, '::numeric')
      if (input.valueConfidence !== undefined) add('value_confidence', input.valueConfidence, '::text')
      if (input.valueAssumptions !== undefined) add('value_assumptions', JSON.stringify(input.valueAssumptions), '::jsonb')
      if (input.valueDriverInputs !== undefined) add('value_driver_inputs', JSON.stringify(input.valueDriverInputs), '::jsonb')
      if (input.valueFormula !== undefined) add('value_formula', input.valueFormula, '::text')
      if (input.valueSource !== undefined) add('value_source', input.valueSource, '::text')
      if (input.valueSourceMetadata !== undefined) add('value_source_metadata', JSON.stringify(input.valueSourceMetadata), '::jsonb')
      if (input.valueValidated !== undefined) add('value_validated', input.valueValidated, '::boolean')
      if (input.valueScore !== undefined) add('value_score', input.valueScore, '::smallint')
      if (input.feasibilityScore !== undefined) add('feasibility_score', input.feasibilityScore, '::smallint')
      if (input.readinessScore !== undefined) add('readiness_score', input.readinessScore, '::smallint')
      if (input.strategicAlignmentScore !== undefined) add('strategic_alignment_score', input.strategicAlignmentScore, '::smallint')
      if (input.riskScore !== undefined) add('risk_score', input.riskScore, '::smallint')
      if (input.weightedScore !== undefined) add('weighted_score', input.weightedScore, '::numeric')
      if (input.scoringWeights !== undefined) add('scoring_weights', JSON.stringify(input.scoringWeights), '::jsonb')
      if (input.scoreRationale !== undefined) add('score_rationale', input.scoreRationale, '::text')
      if (input.priorityBand !== undefined) add('priority_band', input.priorityBand, '::text')
      if (input.nextStep !== undefined) add('next_step', input.nextStep, '::text')
      if (input.provenance !== undefined) add('provenance', JSON.stringify(input.provenance), '::jsonb')

      const created = await client.query(
        `INSERT INTO assessment_opportunities AS opportunity
          (${columns.join(', ')})
         VALUES (${placeholders.join(', ')})
         ON CONFLICT (assessment_id, discovery_item_id) DO NOTHING
         RETURNING ${opportunitySelect}`,
        values,
      )
      if (!created.rowCount) {
        throw new AppError(
          409,
          'opportunity_exists',
          'This discovery item is already an assessment opportunity',
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'opportunity.created', 'assessment_opportunity', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({ assessmentId, discoveryItemId: input.discoveryItemId }),
        ],
      )
      return decorateOpportunity(created.rows[0])
    })
    response.status(201).json({ opportunity })
  }),
)

const bulkOpportunityItemSchema = opportunityFieldsSchema.extend({
  discoveryItemId: uuidSchema,
})
const bulkCreateOpportunitySchema = z.object({
  items: z.array(bulkOpportunityItemSchema).min(1).max(25),
})

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/bulk',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = bulkCreateOpportunitySchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )

    const created: unknown[] = []
    const skipped: Array<{ discoveryItemId: string; reason: string }> = []

    await withTransaction(async (client) => {
      for (const item of input.items) {
        await client.query('SAVEPOINT bulk_opportunity')
        try {
          assertGenericOpportunityMutationAllowed(item, {
            userId: auth.user.id,
            role: 'consultant',
            source: 'human',
          })
          requireCompleteValueModel(item)
          requireConsistentOperationalValue(item)
          await Promise.all([
            requireMemberReference(organisationId, item.ownerUserId),
            requireWorkflowReferences(organisationId, assessmentId, {
              knowledgeItemId: item.processKnowledgeId,
              knowledgeKinds: ['process'],
            }),
          ])
          const discovery = await client.query<{
            name: string
            description: string
            opportunity_type: 'AI' | 'Automation' | 'AI + Automation' | null
          }>(
            `SELECT name, description, opportunity_type
             FROM assessment_discovery_items
             WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
               AND kind = 'use_case' AND status = 'selected'`,
            [item.discoveryItemId, organisationId, assessmentId],
          )
          if (!discovery.rowCount) {
            throw new AppError(
              400,
              'invalid_discovery_item',
              'A selected discovery use case is required',
            )
          }
          const source = discovery.rows[0]
          const columns = [
            'organisation_id',
            'assessment_id',
            'discovery_item_id',
            'title',
            'description',
            'opportunity_type',
            'created_by',
            'updated_by',
          ]
          const values: unknown[] = [
            organisationId,
            assessmentId,
            item.discoveryItemId,
            item.title ?? source.name,
            item.description ?? source.description,
            item.opportunityType !== undefined ? item.opportunityType : source.opportunity_type,
            auth.user.id,
            auth.user.id,
          ]
          const placeholders = [
            '$1::uuid', '$2::uuid', '$3::uuid', '$4::text', '$5::text', '$6::text', '$7::uuid', '$8::uuid',
          ]
          const add = (column: string, value: unknown, cast = '') => {
            columns.push(column)
            values.push(value)
            placeholders.push(`$${values.length}${cast}`)
          }
          if (item.processKnowledgeId !== undefined) add('process_knowledge_id', item.processKnowledgeId, '::uuid')
          if (item.ownerUserId !== undefined) add('owner_user_id', item.ownerUserId, '::uuid')
          if (item.desiredOutcome !== undefined) add('desired_outcome', item.desiredOutcome, '::text')
          if (item.status !== undefined) add('status', item.status, '::text')
          if (item.microsoftSolutionArea !== undefined) add('microsoft_solution_area', item.microsoftSolutionArea, '::text')
          if (item.microsoftProducts !== undefined) add('microsoft_products', item.microsoftProducts, '::text[]')
          if (item.microsoftCapability !== undefined) add('microsoft_capability', item.microsoftCapability, '::text')
          if (item.solutionRationale !== undefined) add('solution_rationale', item.solutionRationale, '::text')
          if (item.solutionConfidence !== undefined) add('solution_confidence', item.solutionConfidence, '::text')
          if (item.solutionArchitecture !== undefined) add('solution_architecture', item.solutionArchitecture, '::text')
          if (item.solutionPrerequisites !== undefined) add('solution_prerequisites', item.solutionPrerequisites, '::text[]')
          if (item.solutionControls !== undefined) add('solution_controls', item.solutionControls, '::text[]')
          if (item.licensingConsiderations !== undefined) add('licensing_considerations', item.licensingConsiderations, '::text')
          if (item.implementationConsiderations !== undefined) add('implementation_considerations', item.implementationConsiderations, '::text')
          if (item.pilotPlan !== undefined) add('pilot_plan', item.pilotPlan, '::text')
          if (item.leadershipRationale !== undefined) add('leadership_rationale', item.leadershipRationale, '::text')
          if (item.currency !== undefined) add('currency', item.currency, '::text')
          if (item.annualValue !== undefined) add('annual_value', item.annualValue, '::numeric')
          if (item.annualValueLow !== undefined) add('annual_value_low', item.annualValueLow, '::numeric')
          if (item.annualValueBase !== undefined) add('annual_value_base', item.annualValueBase, '::numeric')
          if (item.annualValueHigh !== undefined) add('annual_value_high', item.annualValueHigh, '::numeric')
          if (item.investmentRequired !== undefined) add('investment_required', item.investmentRequired, '::numeric')
          if (item.investmentRequiredLow !== undefined) add('investment_required_low', item.investmentRequiredLow, '::numeric')
          if (item.investmentRequiredBase !== undefined) add('investment_required_base', item.investmentRequiredBase, '::numeric')
          if (item.investmentRequiredHigh !== undefined) add('investment_required_high', item.investmentRequiredHigh, '::numeric')
          if (item.annualHoursSaved !== undefined) add('annual_hours_saved', item.annualHoursSaved, '::numeric')
          if (item.paybackMonths !== undefined) add('payback_months', item.paybackMonths, '::numeric')
          if (item.valueConfidence !== undefined) add('value_confidence', item.valueConfidence, '::text')
          if (item.valueAssumptions !== undefined) add('value_assumptions', JSON.stringify(item.valueAssumptions), '::jsonb')
          if (item.valueDriverInputs !== undefined) add('value_driver_inputs', JSON.stringify(item.valueDriverInputs), '::jsonb')
          if (item.valueFormula !== undefined) add('value_formula', item.valueFormula, '::text')
          if (item.valueSource !== undefined) add('value_source', item.valueSource, '::text')
          if (item.valueSourceMetadata !== undefined) add('value_source_metadata', JSON.stringify(item.valueSourceMetadata), '::jsonb')
          if (item.valueValidated !== undefined) add('value_validated', item.valueValidated, '::boolean')
          if (item.valueScore !== undefined) add('value_score', item.valueScore, '::smallint')
          if (item.feasibilityScore !== undefined) add('feasibility_score', item.feasibilityScore, '::smallint')
          if (item.readinessScore !== undefined) add('readiness_score', item.readinessScore, '::smallint')
          if (item.strategicAlignmentScore !== undefined) add('strategic_alignment_score', item.strategicAlignmentScore, '::smallint')
          if (item.riskScore !== undefined) add('risk_score', item.riskScore, '::smallint')
          if (item.weightedScore !== undefined) add('weighted_score', item.weightedScore, '::numeric')
          if (item.scoringWeights !== undefined) add('scoring_weights', JSON.stringify(item.scoringWeights), '::jsonb')
          if (item.scoreRationale !== undefined) add('score_rationale', item.scoreRationale, '::text')
          if (item.priorityBand !== undefined) add('priority_band', item.priorityBand, '::text')
          if (item.nextStep !== undefined) add('next_step', item.nextStep, '::text')
          if (item.provenance !== undefined) add('provenance', JSON.stringify(item.provenance), '::jsonb')

          const insertResult = await client.query(
            `INSERT INTO assessment_opportunities AS opportunity
              (${columns.join(', ')})
             VALUES (${placeholders.join(', ')})
             ON CONFLICT (assessment_id, discovery_item_id) DO NOTHING
             RETURNING ${opportunitySelect}`,
            values,
          )
          if (!insertResult.rowCount) {
            await client.query('ROLLBACK TO SAVEPOINT bulk_opportunity')
            skipped.push({ discoveryItemId: item.discoveryItemId, reason: 'opportunity_exists' })
            continue
          }
          await client.query(
            `INSERT INTO audit_events
              (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
             VALUES ($1, $2, 'opportunity.created', 'assessment_opportunity', $3, $4::jsonb)`,
            [
              organisationId,
              auth.user.id,
              insertResult.rows[0].id,
              JSON.stringify({ assessmentId, discoveryItemId: item.discoveryItemId, bulk: true }),
            ],
          )
          await client.query('RELEASE SAVEPOINT bulk_opportunity')
          created.push(decorateOpportunity(insertResult.rows[0]))
        } catch (itemError) {
          await client.query('ROLLBACK TO SAVEPOINT bulk_opportunity')
          skipped.push({
            discoveryItemId: item.discoveryItemId,
            reason: itemError instanceof AppError ? itemError.message : 'Could not create this opportunity',
          })
        }
      }
    })

    response.status(created.length ? 201 : 200).json({ opportunities: created, skipped })
  }),
)

const updateOpportunityHandler = asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const opportunityId = uuidSchema.parse(request.params.opportunityId)
    const input = updateOpportunitySchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    await Promise.all([
      requireMemberReference(organisationId, input.ownerUserId),
      requireWorkflowReferences(organisationId, assessmentId, {
        knowledgeItemId: input.processKnowledgeId,
        knowledgeKinds: ['process'],
      }),
    ])
    assertGenericOpportunityMutationAllowed(input, {
      userId: auth.user.id,
      role: 'consultant',
      source: 'human',
    })
    if (input.valueValidated === true) {
      const currentValue = await pool.query<{
        annual_value_low: number | null
        annual_value_base: number | null
        annual_value_high: number | null
        investment_required_low: number | null
        investment_required_base: number | null
        investment_required_high: number | null
        value_formula: string
        value_source: string
        value_assumptions: string[]
      }>(
        `SELECT annual_value_low, annual_value_base, annual_value_high,
                investment_required_low, investment_required_base, investment_required_high,
                value_formula, value_source, value_assumptions
         FROM assessment_opportunities
         WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
        [opportunityId, organisationId, assessmentId],
      )
      if (!currentValue.rowCount) {
        throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
      }
      const current = currentValue.rows[0]
      requireCompleteValueModel({
        valueValidated: true,
        annualValueLow: input.annualValueLow ?? current.annual_value_low,
        annualValueBase: input.annualValueBase ?? current.annual_value_base,
        annualValueHigh: input.annualValueHigh ?? current.annual_value_high,
        investmentRequiredLow: input.investmentRequiredLow ?? current.investment_required_low,
        investmentRequiredBase: input.investmentRequiredBase ?? current.investment_required_base,
        investmentRequiredHigh: input.investmentRequiredHigh ?? current.investment_required_high,
        valueFormula: input.valueFormula ?? current.value_formula,
        valueSource: input.valueSource ?? current.value_source,
        valueAssumptions: input.valueAssumptions ?? current.value_assumptions,
      })
    }

    const opportunity = await withTransaction(async (client) => {
      // A reviewer can apply only the specific source and case versions they compared.
      // Recalculate from locked rows, never from values posted by the browser.
      const review = input.financialReview
      if (review) {
        if (Object.keys(input).some(key=>!['expectedVersion','financialReview'].includes(key))) {
          throw new AppError(400,'invalid_revision','Review a financial revision separately from other edits.')
        }
        const snapshot = await client.query(
          `SELECT ${opportunitySelect} FROM assessment_opportunities opportunity
           WHERE opportunity.id=$1 AND opportunity.organisation_id=$2 AND opportunity.assessment_id=$3
           AND opportunity.version=$4 AND opportunity.status<>'archived' FOR UPDATE`,
          [opportunityId,organisationId,assessmentId,input.expectedVersion],
        )
        const evidence = await client.query(
          `SELECT ${validationSelect} FROM assessment_validation_records validation
           JOIN source_artifacts artifact ON artifact.id=validation.source_artifact_id
             AND artifact.organisation_id=validation.organisation_id AND artifact.assessment_id=validation.assessment_id
           WHERE validation.id=$1 AND validation.organisation_id=$2 AND validation.assessment_id=$3
             AND validation.opportunity_id=$4 AND validation.version=$5 AND artifact.status='active'
           FOR SHARE OF validation,artifact`,
          [review.validationId,organisationId,assessmentId,opportunityId,review.validationVersion],
        )
        const current = snapshot.rows[0]
        const record = evidence.rows[0]
        const dispute = current && record && findFinancialDisputes([current],[record])[0]
        const patch = dispute && financialRevisionPatch(current,dispute)
        if (!patch || !dispute) throw new AppError(409,'stale_revision','The source or case changed. Refresh and compare the figures again.')
        const history = current.valueSourceMetadata?.revisions
        const revision = {...review,sourceArtifactId:record.sourceArtifactId,changes:dispute.changes,
          previousVersion:current.version,previousSource:current.valueSource,reviewedBy:auth.user.id,reviewedAt:new Date().toISOString()}
        Object.assign(input,patch,{
          valueSource:(evidenceReference(record.id,1)+' · '+dispute.sourceReference).slice(0,1000),
          valueSourceMetadata:{...current.valueSourceMetadata,revisions:[...(Array.isArray(history)?history:[]),revision]},
        })
      }
      if (input.valueDriverInputs !== undefined || input.annualValueBase !== undefined || input.annualValue !== undefined
        || input.annualHoursSaved !== undefined || input.valueFormula !== undefined) {
        const saved = await client.query(
          `SELECT annual_value::float8 AS "annualValue", annual_value_base::float8 AS "annualValueBase",
                  annual_hours_saved::float8 AS "annualHoursSaved", value_formula AS "valueFormula",
                  value_driver_inputs AS "valueDriverInputs"
           FROM assessment_opportunities
           WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3 AND version = $4 FOR UPDATE`,
          [opportunityId, organisationId, assessmentId, input.expectedVersion],
        )
        if (saved.rowCount) {
          if (input.valueDriverInputs) {
            input.valueDriverInputs = { ...saved.rows[0].valueDriverInputs, ...input.valueDriverInputs }
          }
          requireConsistentOperationalValue({ ...saved.rows[0], ...input })
        }
      }
      const assignments: string[] = []
      const values: unknown[] = []
      if (input.processKnowledgeId !== undefined) addUpdate(assignments, values, 'process_knowledge_id', input.processKnowledgeId, '::uuid')
      if (input.ownerUserId !== undefined) addUpdate(assignments, values, 'owner_user_id', input.ownerUserId, '::uuid')
      if (input.title !== undefined) addUpdate(assignments, values, 'title', input.title, '::text')
      if (input.description !== undefined) addUpdate(assignments, values, 'description', input.description, '::text')
      if (input.desiredOutcome !== undefined) addUpdate(assignments, values, 'desired_outcome', input.desiredOutcome, '::text')
      if (input.opportunityType !== undefined) addUpdate(assignments, values, 'opportunity_type', input.opportunityType, '::text')
      if (input.status !== undefined) addUpdate(assignments, values, 'status', input.status, '::text')
      if (input.microsoftSolutionArea !== undefined) addUpdate(assignments, values, 'microsoft_solution_area', input.microsoftSolutionArea, '::text')
      if (input.microsoftProducts !== undefined) addUpdate(assignments, values, 'microsoft_products', input.microsoftProducts, '::text[]')
      if (input.microsoftCapability !== undefined) addUpdate(assignments, values, 'microsoft_capability', input.microsoftCapability, '::text')
      if (input.solutionRationale !== undefined) addUpdate(assignments, values, 'solution_rationale', input.solutionRationale, '::text')
      if (input.solutionConfidence !== undefined) addUpdate(assignments, values, 'solution_confidence', input.solutionConfidence, '::text')
      if (input.solutionArchitecture !== undefined) addUpdate(assignments, values, 'solution_architecture', input.solutionArchitecture, '::text')
      if (input.solutionPrerequisites !== undefined) addUpdate(assignments, values, 'solution_prerequisites', input.solutionPrerequisites, '::text[]')
      if (input.solutionControls !== undefined) addUpdate(assignments, values, 'solution_controls', input.solutionControls, '::text[]')
      if (input.licensingConsiderations !== undefined) addUpdate(assignments, values, 'licensing_considerations', input.licensingConsiderations, '::text')
      if (input.implementationConsiderations !== undefined) addUpdate(assignments, values, 'implementation_considerations', input.implementationConsiderations, '::text')
      if (input.pilotPlan !== undefined) addUpdate(assignments, values, 'pilot_plan', input.pilotPlan, '::text')
      if (input.leadershipRationale !== undefined) addUpdate(assignments, values, 'leadership_rationale', input.leadershipRationale, '::text')
      if (input.currency !== undefined) addUpdate(assignments, values, 'currency', input.currency, '::text')
      if (input.annualValue !== undefined) addUpdate(assignments, values, 'annual_value', input.annualValue, '::numeric')
      if (input.annualValueLow !== undefined) addUpdate(assignments, values, 'annual_value_low', input.annualValueLow, '::numeric')
      if (input.annualValueBase !== undefined) addUpdate(assignments, values, 'annual_value_base', input.annualValueBase, '::numeric')
      if (input.annualValueHigh !== undefined) addUpdate(assignments, values, 'annual_value_high', input.annualValueHigh, '::numeric')
      if (input.investmentRequired !== undefined) addUpdate(assignments, values, 'investment_required', input.investmentRequired, '::numeric')
      if (input.investmentRequiredLow !== undefined) addUpdate(assignments, values, 'investment_required_low', input.investmentRequiredLow, '::numeric')
      if (input.investmentRequiredBase !== undefined) addUpdate(assignments, values, 'investment_required_base', input.investmentRequiredBase, '::numeric')
      if (input.investmentRequiredHigh !== undefined) addUpdate(assignments, values, 'investment_required_high', input.investmentRequiredHigh, '::numeric')
      if (input.annualHoursSaved !== undefined) addUpdate(assignments, values, 'annual_hours_saved', input.annualHoursSaved, '::numeric')
      if (input.paybackMonths !== undefined) addUpdate(assignments, values, 'payback_months', input.paybackMonths, '::numeric')
      if (input.valueConfidence !== undefined) addUpdate(assignments, values, 'value_confidence', input.valueConfidence, '::text')
      if (input.valueAssumptions !== undefined) addUpdate(assignments, values, 'value_assumptions', JSON.stringify(input.valueAssumptions), '::jsonb')
      if (input.valueDriverInputs !== undefined) addUpdate(assignments, values, 'value_driver_inputs', JSON.stringify(input.valueDriverInputs), '::jsonb')
      if (input.valueFormula !== undefined) addUpdate(assignments, values, 'value_formula', input.valueFormula, '::text')
      if (input.valueSource !== undefined) addUpdate(assignments, values, 'value_source', input.valueSource, '::text')
      if (input.valueSourceMetadata !== undefined) addUpdate(assignments, values, 'value_source_metadata', JSON.stringify(input.valueSourceMetadata), '::jsonb')
      if (input.valueValidated !== undefined) addUpdate(assignments, values, 'value_validated', input.valueValidated, '::boolean')
      if (input.valueScore !== undefined) addUpdate(assignments, values, 'value_score', input.valueScore, '::smallint')
      if (input.feasibilityScore !== undefined) addUpdate(assignments, values, 'feasibility_score', input.feasibilityScore, '::smallint')
      if (input.readinessScore !== undefined) addUpdate(assignments, values, 'readiness_score', input.readinessScore, '::smallint')
      if (input.strategicAlignmentScore !== undefined) addUpdate(assignments, values, 'strategic_alignment_score', input.strategicAlignmentScore, '::smallint')
      if (input.riskScore !== undefined) addUpdate(assignments, values, 'risk_score', input.riskScore, '::smallint')
      if (input.weightedScore !== undefined) addUpdate(assignments, values, 'weighted_score', input.weightedScore, '::numeric')
      if (input.scoringWeights !== undefined) addUpdate(assignments, values, 'scoring_weights', JSON.stringify(input.scoringWeights), '::jsonb')
      if (input.scoreRationale !== undefined) addUpdate(assignments, values, 'score_rationale', input.scoreRationale, '::text')
      if (input.priorityBand !== undefined) addUpdate(assignments, values, 'priority_band', input.priorityBand, '::text')
      if (input.nextStep !== undefined) addUpdate(assignments, values, 'next_step', input.nextStep, '::text')
      if (input.provenance !== undefined) addUpdate(assignments, values, 'provenance', JSON.stringify(input.provenance), '::jsonb')
      addUpdate(assignments, values, 'updated_by', auth.user.id, '::uuid')

      values.push(opportunityId, organisationId, assessmentId, input.expectedVersion)
      const offset = values.length - 3
      const updated = await client.query(
        `UPDATE assessment_opportunities AS opportunity
         SET ${assignments.join(', ')}, version = version + 1, updated_at = now()
         WHERE opportunity.id = $${offset}::uuid
           AND opportunity.organisation_id = $${offset + 1}::uuid
           AND opportunity.assessment_id = $${offset + 2}::uuid
           AND opportunity.version = $${offset + 3}::integer
           AND opportunity.status <> 'archived'
         RETURNING ${opportunitySelect}`,
        values,
      )
      if (!updated.rowCount) {
        const exists = await client.query(
          `SELECT version FROM assessment_opportunities
           WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
             AND status <> 'archived'`,
          [opportunityId, organisationId, assessmentId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This opportunity changed elsewhere. Refresh before saving again.',
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'opportunity.updated', 'assessment_opportunity', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          opportunityId,
          JSON.stringify({
            assessmentId,
            fields: Object.keys(input).filter((key) => key !== 'expectedVersion'),
            fromVersion: input.expectedVersion,
            ...(review && {financialReview: review}),
          }),
        ],
      )
      return decorateOpportunity(updated.rows[0])
    })
    response.json({ opportunity })
})

router.patch(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId',
  updateOpportunityHandler,
)
router.put(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId',
  updateOpportunityHandler,
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId/validate',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const opportunityId = uuidSchema.parse(request.params.opportunityId)
    const input = opportunityValidationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    const evidence = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM assessment_validation_records validation
       WHERE validation.organisation_id = $1 AND validation.assessment_id = $2
         AND validation.opportunity_id = $3
         AND validation.id = ANY($4::uuid[])
         AND validation.status = 'validated'
         AND validation.outcome = 'confirmed' AND validation.subject_type <> 'decision' AND validation.confidence <> 'unverified'
         AND validation.source_artifact_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM source_artifacts artifact
           WHERE artifact.id = validation.source_artifact_id
             AND artifact.organisation_id = validation.organisation_id
             AND artifact.assessment_id = validation.assessment_id
             AND artifact.status = 'active'
         )`,
      [organisationId, assessmentId, opportunityId, input.evidenceValidationIds],
    )
    if (evidence.rows[0].count !== input.evidenceValidationIds.length) {
      throw new AppError(
        400,
        'validated_evidence_required',
        'Opportunity validation requires confirmed evidence records with active registered source artifacts.',
      )
    }
    const result = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE assessment_opportunities AS opportunity
         SET status = $1, version = version + 1,
           updated_by = $2, updated_at = now()
         WHERE id = $3 AND organisation_id = $4 AND assessment_id = $5
           AND version = $6 AND status <> 'archived'
         RETURNING ${opportunitySelect}`,
        [
          input.targetStatus,
          auth.user.id,
          opportunityId,
          organisationId,
          assessmentId,
          input.expectedVersion,
        ],
      )
      if (!updated.rowCount) {
        throw new AppError(
          409,
          'version_conflict',
          'This opportunity changed elsewhere. Refresh before validating again.',
        )
      }
      const attestation = await client.query(
        `INSERT INTO assessment_opportunity_attestations
          (organisation_id, assessment_id, opportunity_id, command, target_status,
           rationale, evidence_validation_ids, attested_by)
         VALUES ($1, $2, $3, 'validate', $4, $5, $6::jsonb, $7)
         RETURNING id, opportunity_id AS "opportunityId", command,
           target_status AS "targetStatus", rationale,
           evidence_validation_ids AS "evidenceValidationIds",
           attested_by AS "attestedBy", created_at AS "createdAt"`,
        [
          organisationId,
          assessmentId,
          opportunityId,
          input.targetStatus,
          input.rationale,
          JSON.stringify(input.evidenceValidationIds),
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'opportunity.validated', 'assessment_opportunity', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          opportunityId,
          JSON.stringify({
            assessmentId,
            fromVersion: input.expectedVersion,
            evidenceValidationIds: input.evidenceValidationIds,
          }),
        ],
      )
      return {
        opportunity: decorateOpportunity(updated.rows[0]),
        attestation: attestation.rows[0],
      }
    })
    response.json(result)
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId/value-attestations',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const opportunityId = uuidSchema.parse(request.params.opportunityId)
    const input = valueAttestationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    const currentValue = await pool.query<{
      currency: string
      annual_value: number | null
      annual_hours_saved: number | null
      annual_value_low: number | null
      annual_value_base: number | null
      annual_value_high: number | null
      investment_required_low: number | null
      investment_required_base: number | null
      investment_required_high: number | null
      value_formula: string
      value_source: string
      value_assumptions: string[]
      value_source_metadata: Record<string, unknown>
      value_driver_inputs: Record<string, unknown>
      provenance: Record<string, unknown>
    }>(
      `SELECT currency, annual_value::float8, annual_hours_saved::float8, annual_value_low::float8, annual_value_base::float8, annual_value_high::float8,
              investment_required_low::float8, investment_required_base::float8, investment_required_high::float8,
              value_formula, value_source, value_assumptions, value_source_metadata,
              value_driver_inputs, provenance
       FROM assessment_opportunities
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
         AND status <> 'archived'`,
      [opportunityId, organisationId, assessmentId],
    )
    if (!currentValue.rowCount) {
      throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
    }
    if (!input.sourceArtifactIds.length && !input.sourceValidationIds.length) {
      throw new AppError(
        400,
        'attestation_source_required',
        'Value attestation requires source artifact or confirmed validation links.',
      )
    }
    if (input.sourceArtifactIds.length) {
      const artifacts = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM source_artifacts
         WHERE organisation_id = $1 AND assessment_id = $2
           AND status = 'active' AND id = ANY($3::uuid[])`,
        [organisationId, assessmentId, input.sourceArtifactIds],
      )
      if (artifacts.rows[0].count !== input.sourceArtifactIds.length) {
        throw new AppError(400, 'invalid_source_artifact', 'Every value source artifact must be active')
      }
    }
    if (input.sourceValidationIds.length) {
      const validations = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM assessment_validation_records validation
         WHERE validation.organisation_id = $1 AND validation.assessment_id = $2
           AND validation.opportunity_id = $3 AND validation.id = ANY($4::uuid[])
           AND validation.outcome = 'confirmed' AND validation.status = 'validated'
           AND validation.subject_type <> 'decision' AND validation.confidence <> 'unverified'
           AND EXISTS (SELECT 1 FROM source_artifacts a WHERE a.id=validation.source_artifact_id
             AND a.status='active' AND a.organisation_id=validation.organisation_id AND a.assessment_id=validation.assessment_id)`,
        [organisationId, assessmentId, opportunityId, input.sourceValidationIds],
      )
      if (validations.rows[0].count !== input.sourceValidationIds.length) {
        throw new AppError(
          400,
          'validated_value_evidence_required',
          'Value attestation source validations must be confirmed, validated and linked to this opportunity.',
        )
      }
    }
    const current = currentValue.rows[0]
    const mergedInputs = { ...current.value_driver_inputs, ...input.valueDriverInputs }
    driverInputsSchema.parse(mergedInputs)
    requireConsistentOperationalValue({
      annualValue: input.annualValue ?? current.annual_value,
      annualValueBase: input.annualValueBase ?? current.annual_value_base,
      annualHoursSaved: input.annualHoursSaved ?? current.annual_hours_saved,
      valueFormula: input.valueFormula ?? current.value_formula,
      valueDriverInputs: mergedInputs,
    })
    requireCompleteValueModel({
      valueValidated: true,
      annualValueLow: input.annualValueLow ?? current.annual_value_low,
      annualValueBase: input.annualValueBase ?? current.annual_value_base,
      annualValueHigh: input.annualValueHigh ?? current.annual_value_high,
      investmentRequiredLow: input.investmentRequiredLow ?? current.investment_required_low,
      investmentRequiredBase: input.investmentRequiredBase ?? current.investment_required_base,
      investmentRequiredHigh: input.investmentRequiredHigh ?? current.investment_required_high,
      valueFormula: input.valueFormula ?? current.value_formula,
      valueSource: input.valueSource ?? current.value_source,
      valueAssumptions: input.valueAssumptions ?? current.value_assumptions,
      valueDriverInputs: mergedInputs,
    })

    const result = await withTransaction(async (client) => {
      const metadata = {
        ...current.value_source_metadata,
        attestation: {
          rationale: input.rationale,
          sourceValidationIds: input.sourceValidationIds,
          sourceArtifactIds: input.sourceArtifactIds,
          benefitKind: input.benefitKind ?? null,
          allocation: input.allocation ?? null,
          attestedBy: auth.user.id,
        },
      }
      const linked = await client.query(readinessValidationsSql + ' AND validation.opportunity_id=$3', [organisationId,assessmentId,opportunityId])
      const issues = findFinancialDisputes([{
        id: opportunityId, currency: current.currency, valueDriverInputs: mergedInputs,
        annualValueBase: input.annualValueBase ?? current.annual_value_base,
        investmentRequiredBase: input.investmentRequiredBase ?? current.investment_required_base,
      }], linked.rows)
      if (issues.length) throw new AppError(409,'financial_dispute_unresolved','Resolve the conflicting financial evidence in Decision Room before attesting these figures.')
      const driverInputs = {
        ...current.value_driver_inputs,
        ...input.valueDriverInputs,
        benefitKind: input.benefitKind ?? current.value_driver_inputs.benefitKind,
        allocation: input.allocation ?? current.value_driver_inputs.allocation,
      }
      const poolName = sharedBenefitPool(mergedInputs)
      if (poolName) {
        if (!mergedInputs.financialModel) {
          throw new AppError(400, 'missing_allocation', 'Record the share of this benefit before attesting a pooled case.')
        }
        // Serialise approvals of different cases drawing on the same benefit.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [assessmentId + ':' + poolName])
        const siblings = await client.query(
          `SELECT currency, value_driver_inputs AS "valueDriverInputs", value_validated AS "valueValidated"
           FROM assessment_opportunities opportunity
           WHERE organisation_id = $1 AND assessment_id = $2 AND id <> $3
             AND COALESCE(${latestDecisionSql},'') NOT IN ('defer','reject')
             AND value_validated AND status NOT IN ('archived', 'rejected') AND priority_band<>'do_not_pursue'`,
          [organisationId, assessmentId, opportunityId],
        )
        const group = summariseBenefitPools([
          { currency: current.currency, valueDriverInputs: mergedInputs, valueValidated: true },
          ...siblings.rows,
        ]).find(item => item.label === poolName)
        if (group && (group.overAllocated || group.currencyMismatch || group.missing)) {
          throw new AppError(409, 'benefit_pool_conflict', 'Check the shared benefit pool. Attested cases must use a single currency and total at most 100% of the available benefit.')
        }
      }
      const provenance = {
        ...current.provenance,
        valueAttestation: {
          sourceValidationIds: input.sourceValidationIds,
          sourceArtifactIds: input.sourceArtifactIds,
          attestedBy: auth.user.id,
        },
      }
      await client.query("SELECT set_config('latitude.value_attestation', 'true', true)")
      const updated = await client.query(
        `UPDATE assessment_opportunities AS opportunity
         SET annual_value = COALESCE($1, annual_value),
             annual_value_low = COALESCE($2, annual_value_low),
             annual_value_base = COALESCE($3, annual_value_base),
             annual_value_high = COALESCE($4, annual_value_high),
             investment_required = COALESCE($5, investment_required),
             investment_required_low = COALESCE($6, investment_required_low),
             investment_required_base = COALESCE($7, investment_required_base),
             investment_required_high = COALESCE($8, investment_required_high),
             annual_hours_saved = COALESCE($9, annual_hours_saved),
             payback_months = COALESCE($10, payback_months),
             value_confidence = COALESCE($11, value_confidence),
             value_assumptions = COALESCE($12::jsonb, value_assumptions),
             value_driver_inputs = $13::jsonb,
             value_formula = COALESCE($14, value_formula),
             value_source = COALESCE($15, value_source),
             value_source_metadata = $16::jsonb,
             provenance = $17::jsonb,
             value_validated = true,
             version = version + 1,
             updated_by = $18,
             updated_at = now()
         WHERE id = $19 AND organisation_id = $20 AND assessment_id = $21
           AND version = $22 AND status <> 'archived'
         RETURNING ${opportunitySelect}`,
        [
          input.annualValue ?? null,
          input.annualValueLow ?? null,
          input.annualValueBase ?? null,
          input.annualValueHigh ?? null,
          input.investmentRequired ?? null,
          input.investmentRequiredLow ?? null,
          input.investmentRequiredBase ?? null,
          input.investmentRequiredHigh ?? null,
          input.annualHoursSaved ?? null,
          input.paybackMonths ?? null,
          input.valueConfidence ?? null,
          input.valueAssumptions === undefined ? null : JSON.stringify(input.valueAssumptions),
          JSON.stringify(driverInputs),
          input.valueFormula ?? null,
          input.valueSource ?? null,
          JSON.stringify(metadata),
          JSON.stringify(provenance),
          auth.user.id,
          opportunityId,
          organisationId,
          assessmentId,
          input.expectedVersion,
        ],
      )
      if (!updated.rowCount) {
        throw new AppError(
          409,
          'version_conflict',
          'This opportunity changed elsewhere. Refresh before value attestation.',
        )
      }
      const attestation = await client.query(
        `INSERT INTO assessment_value_attestations
          (organisation_id, assessment_id, opportunity_id, rationale,
           source_validation_ids, source_artifact_ids, benefit_kind, allocation,
           attested_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb, $9)
         RETURNING id, opportunity_id AS "opportunityId", rationale,
           source_validation_ids AS "sourceValidationIds",
           source_artifact_ids AS "sourceArtifactIds", benefit_kind AS "benefitKind",
           allocation, attested_by AS "attestedBy", created_at AS "createdAt"`,
        [
          organisationId,
          assessmentId,
          opportunityId,
          input.rationale,
          JSON.stringify(input.sourceValidationIds),
          JSON.stringify(input.sourceArtifactIds),
          input.benefitKind ?? null,
          JSON.stringify(input.allocation ?? {}),
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'opportunity.value_attested', 'assessment_opportunity', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          opportunityId,
          JSON.stringify({
            assessmentId,
            fromVersion: input.expectedVersion,
            sourceValidationIds: input.sourceValidationIds,
            sourceArtifactIds: input.sourceArtifactIds,
            benefitKind: input.benefitKind ?? null,
          }),
        ],
      )
      return {
        opportunity: decorateOpportunity(updated.rows[0]),
        attestation: attestation.rows[0],
      }
    })
    response.json(result)
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId/scoring-attestations',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const opportunityId = uuidSchema.parse(request.params.opportunityId)
    const input = scoringAttestationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    const fields = Object.keys(input).filter((key) => !['expectedVersion', 'rationale'].includes(key))
    if (![input.valueScore, input.feasibilityScore, input.readinessScore, input.strategicAlignmentScore,
      input.riskScore, input.weightedScore].some(score => score != null)) {
      throw new AppError(400, 'scoring_field_required', 'Scoring attestation requires at least one numeric score.')
    }
    const result = await withTransaction(async (client) => {
      const assignments: string[] = []
      const values: unknown[] = []
      if (input.valueScore !== undefined) addUpdate(assignments, values, 'value_score', input.valueScore, '::smallint')
      if (input.feasibilityScore !== undefined) addUpdate(assignments, values, 'feasibility_score', input.feasibilityScore, '::smallint')
      if (input.readinessScore !== undefined) addUpdate(assignments, values, 'readiness_score', input.readinessScore, '::smallint')
      if (input.strategicAlignmentScore !== undefined) addUpdate(assignments, values, 'strategic_alignment_score', input.strategicAlignmentScore, '::smallint')
      if (input.riskScore !== undefined) addUpdate(assignments, values, 'risk_score', input.riskScore, '::smallint')
      if (input.weightedScore !== undefined) addUpdate(assignments, values, 'weighted_score', input.weightedScore, '::numeric')
      if (input.scoringWeights !== undefined) addUpdate(assignments, values, 'scoring_weights', JSON.stringify(input.scoringWeights), '::jsonb')
      if (input.scoreRationale !== undefined) addUpdate(assignments, values, 'score_rationale', input.scoreRationale, '::text')
      if (input.priorityBand !== undefined) addUpdate(assignments, values, 'priority_band', input.priorityBand, '::text')
      if (input.nextStep !== undefined) addUpdate(assignments, values, 'next_step', input.nextStep, '::text')
      addUpdate(assignments, values, 'updated_by', auth.user.id, '::uuid')
      values.push(opportunityId, organisationId, assessmentId, input.expectedVersion)
      const offset = values.length - 3
      const updated = await client.query(
        `UPDATE assessment_opportunities AS opportunity
         SET ${assignments.join(', ')}, version = version + 1, updated_at = now()
         WHERE id = $${offset} AND organisation_id = $${offset + 1}
           AND assessment_id = $${offset + 2} AND version = $${offset + 3}
           AND status <> 'archived'
         RETURNING ${opportunitySelect}`,
        values,
      )
      if (!updated.rowCount) {
        throw new AppError(
          409,
          'version_conflict',
          'This opportunity changed elsewhere. Refresh before scoring attestation.',
        )
      }
      const attestation = await client.query(
        `INSERT INTO assessment_scoring_attestations
          (organisation_id, assessment_id, opportunity_id, rationale, fields, attested_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         RETURNING id, opportunity_id AS "opportunityId", rationale, fields,
           attested_by AS "attestedBy", created_at AS "createdAt"`,
        [
          organisationId,
          assessmentId,
          opportunityId,
          input.rationale,
          JSON.stringify(fields),
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'opportunity.scoring_attested', 'assessment_opportunity', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          opportunityId,
          JSON.stringify({ assessmentId, fromVersion: input.expectedVersion, fields }),
        ],
      )
      return {
        opportunity: decorateOpportunity(updated.rows[0]),
        attestation: attestation.rows[0],
      }
    })
    response.json(result)
  }),
)

router.delete(
  '/organisations/:organisationId/assessments/:assessmentId/opportunities/:opportunityId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const opportunityId = uuidSchema.parse(request.params.opportunityId)
    const { expectedVersion } = expectedVersionSchema.parse(request.query)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    await withTransaction(async (client) => {
      const archived = await client.query(
        `UPDATE assessment_opportunities AS opportunity
         SET status = 'archived', version = version + 1,
           updated_by = $1, updated_at = now()
         WHERE id = $2 AND organisation_id = $3 AND assessment_id = $4
           AND version = $5 AND status <> 'archived'
         RETURNING id`,
        [auth.user.id, opportunityId, organisationId, assessmentId, expectedVersion],
      )
      if (!archived.rowCount) {
        const exists = await client.query(
          `SELECT version FROM assessment_opportunities
           WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
             AND status <> 'archived'`,
          [opportunityId, organisationId, assessmentId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This opportunity changed elsewhere. Refresh before deleting it.',
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'opportunity.archived', 'assessment_opportunity', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          opportunityId,
          JSON.stringify({ assessmentId, fromVersion: expectedVersion }),
        ],
      )
    })
    response.status(204).send()
  }),
)

router.get(
  [
    '/organisations/:organisationId/assessments/:assessmentId/validations',
    '/organisations/:organisationId/assessments/:assessmentId/validation-records',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      readRoles,
    )
    const result = await pool.query(
      `SELECT ${validationSelect}
       FROM assessment_validation_records validation
       WHERE validation.organisation_id = $1
         AND validation.assessment_id = $2
       ORDER BY validation.updated_at DESC
       LIMIT 500`,
      [organisationId, assessmentId],
    )
    response.json({ validations: result.rows })
  }),
)

router.post(
  [
    '/organisations/:organisationId/assessments/:assessmentId/validations',
    '/organisations/:organisationId/assessments/:assessmentId/validation-records',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = createValidationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      evidenceWriteRoles,
    )
    assertReviewedEvidenceDefaults(input)
    requireValidationSubjectReference(input.subjectType, input)
    await requireWorkflowReferences(organisationId, assessmentId, {
      ...input,
      knowledgeKinds:
        input.subjectType === 'process' || input.subjectType === 'activity'
          ? [input.subjectType]
          : undefined,
    })
    await requireSourceArtifactReference(
          organisationId,
          assessmentId,
          input.sourceArtifactId,
    )
    const linkedOpportunityId = await inferOpportunityReference(
      organisationId,
      assessmentId,
      input,
    )

    const validation = await withTransaction(async (client) => {
      const created = await client.query(
        `INSERT INTO assessment_validation_records AS validation
          (organisation_id, assessment_id, knowledge_item_id, discovery_item_id,
           opportunity_id, subject_type, question, response, outcome,
          evidence_type, source_reference, source_artifact_id, confidence, provenance, status,
           observed_on, created_by, updated_by)
         VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
           $14, $15, $16, $17, $17)
         RETURNING ${validationSelect}`,
        [
          organisationId,
          assessmentId,
          input.knowledgeItemId ?? null,
          input.discoveryItemId ?? null,
          linkedOpportunityId,
          input.subjectType,
          input.question ?? '',
          input.response,
          input.outcome ?? 'review',
          input.evidenceType ?? 'other',
          input.sourceReference ?? '',
          input.sourceArtifactId ?? null,
          input.confidence ?? 'unverified',
          input.provenance ?? 'organisation',
          input.status ?? 'open',
          input.observedOn ?? null,
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'validation.created', 'assessment_validation', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({
            assessmentId,
            subjectType: input.subjectType,
            opportunityId: linkedOpportunityId,
          }),
        ],
      )
      return created.rows[0]
    })
    response.status(201).json({ validation })
  }),
)

const bulkValidationSharedSchema = validationFieldsSchema.omit({
  knowledgeItemId: true,
  discoveryItemId: true,
  opportunityId: true,
}).extend({
  subjectType: z.enum([
    'process',
    'activity',
    'opportunity',
    'evidence',
    'assumption',
    'decision',
  ]),
  response: z.string().trim().min(2).max(6000),
})
const bulkValidationSubjectSchema = z.object({
  knowledgeItemId: uuidSchema.nullable().optional(),
  discoveryItemId: uuidSchema.nullable().optional(),
  opportunityId: uuidSchema.nullable().optional(),
  subjectType: bulkValidationSharedSchema.shape.subjectType.optional(),
  question: z.string().trim().max(2000).optional(),
  response: z.string().trim().min(2).max(6000).optional(),
  outcome: bulkValidationSharedSchema.shape.outcome.optional(),
  evidenceType: bulkValidationSharedSchema.shape.evidenceType.optional(),
  sourceReference: bulkValidationSharedSchema.shape.sourceReference.optional(),
  sourceArtifactId: bulkValidationSharedSchema.shape.sourceArtifactId.optional(),
  confidence: bulkValidationSharedSchema.shape.confidence.optional(),
  provenance: bulkValidationSharedSchema.shape.provenance.optional(),
  status: bulkValidationSharedSchema.shape.status.optional(),
  observedOn: bulkValidationSharedSchema.shape.observedOn.optional(),
}).refine(
  (value) => Boolean(value.knowledgeItemId || value.discoveryItemId || value.opportunityId),
  { message: 'A validation record must reference assessment evidence or work' },
)
const bulkValidationSchema = z.object({
  operationId: z.string().trim().min(8).max(120).optional(),
  shared: bulkValidationSharedSchema,
  subjects: z.array(bulkValidationSubjectSchema).min(1).max(50),
})

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/validations/bulk',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = bulkValidationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      evidenceWriteRoles,
    )
    assertTrustedSharedSource(input)

    const created: unknown[] = []
    const failed: Array<{ index: number; code: string; reason: string }> = []

    const result = await withTransaction(async (client) => {
      if (input.operationId) {
        const idempotency = await beginIdempotentOperation<{
          operationId: string
          validations: unknown[]
          failed: Array<{ index: number; code: string; reason: string }>
        }>(client, {
          organisationId,
          assessmentId,
          operationId: input.operationId,
          operationType: 'validation.bulk_create',
          inputHash: stableInputHash(input),
        })
        if (idempotency.status === 'replayed' && idempotency.result) {
          return { ...idempotency.result, replayed: true }
        }
      }
      for (const [index, subject] of input.subjects.entries()) {
        await client.query('SAVEPOINT bulk_validation')
        try {
          const record = {
            ...input.shared,
            ...subject,
            subjectType: subject.subjectType ?? input.shared.subjectType,
            response: subject.response ?? input.shared.response,
          }
          assertReviewedEvidenceDefaults(record)
          requireValidationSubjectReference(record.subjectType, record)
          await requireWorkflowReferences(organisationId, assessmentId, {
            ...record,
            knowledgeKinds:
              record.subjectType === 'process' || record.subjectType === 'activity'
                ? [record.subjectType]
                : undefined,
          })
          await requireSourceArtifactReference(
            organisationId,
            assessmentId,
            record.sourceArtifactId,
          )
          const linkedOpportunityId = await inferOpportunityReference(
            organisationId,
            assessmentId,
            record,
          )
          const insertResult = await client.query(
            `INSERT INTO assessment_validation_records AS validation
              (organisation_id, assessment_id, knowledge_item_id, discovery_item_id,
               opportunity_id, subject_type, question, response, outcome,
              evidence_type, source_reference, source_artifact_id, confidence, provenance, status,
               observed_on, created_by, updated_by)
             VALUES
              ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
               $14, $15, $16, $17, $17)
             RETURNING ${validationSelect}`,
            [
              organisationId,
              assessmentId,
              record.knowledgeItemId ?? null,
              record.discoveryItemId ?? null,
              linkedOpportunityId,
              record.subjectType,
              record.question ?? '',
              record.response,
              record.outcome ?? 'review',
              record.evidenceType ?? 'other',
              record.sourceReference ?? '',
              record.sourceArtifactId ?? null,
              record.confidence ?? 'unverified',
              record.provenance ?? 'organisation',
              record.status ?? 'open',
              record.observedOn ?? null,
              auth.user.id,
            ],
          )
          await client.query(
            `INSERT INTO audit_events
              (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
             VALUES ($1, $2, 'validation.created', 'assessment_validation', $3, $4::jsonb)`,
            [
              organisationId,
              auth.user.id,
              insertResult.rows[0].id,
              JSON.stringify({
                assessmentId,
                subjectType: record.subjectType,
                opportunityId: linkedOpportunityId,
                bulk: true,
              }),
            ],
          )
          await client.query('RELEASE SAVEPOINT bulk_validation')
          created.push(insertResult.rows[0])
        } catch (itemError) {
          await client.query('ROLLBACK TO SAVEPOINT bulk_validation')
          failed.push({
            index,
            code: itemError instanceof AppError ? itemError.code : 'validation_create_failed',
            reason: itemError instanceof AppError ? itemError.message : 'Could not create this validation record',
          })
        }
      }
      const payload = { operationId: input.operationId, validations: created, failed }
      if (input.operationId) {
        await completeIdempotentOperation(client, {
          organisationId,
          assessmentId,
          operationId: input.operationId,
          operationType: 'validation.bulk_create',
          responsePayload: payload,
        })
      }
      return payload
    })

    response.status(created.length ? 201 : 200).json(result)
  }),
)

const updateValidationHandler = asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const validationId = uuidSchema.parse(request.params.validationId)
    const input = updateValidationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    const role = await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      evidenceWriteRoles,
    )
    const current = await pool.query<{
      knowledge_item_id: string | null
      discovery_item_id: string | null
      opportunity_id: string | null
      source_artifact_id: string | null
      created_by: string | null
      subject_type: z.infer<typeof validationFieldsSchema>['subjectType']
    }>(
      `SELECT knowledge_item_id, discovery_item_id, opportunity_id, source_artifact_id, created_by,
         subject_type
       FROM assessment_validation_records
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
      [validationId, organisationId, assessmentId],
    )
    if (!current.rowCount) {
      throw new AppError(404, 'validation_not_found', 'Validation record not found')
    }
    if (role === 'participant' && current.rows[0].created_by !== auth.user.id) {
      throw new AppError(
        403,
        'insufficient_permission',
        'Participants can only update validation records they created',
      )
    }
    assertReviewedEvidenceDefaults(input)
    const references = {
      knowledgeItemId: input.knowledgeItemId !== undefined
        ? input.knowledgeItemId
        : current.rows[0].knowledge_item_id,
      discoveryItemId: input.discoveryItemId !== undefined
        ? input.discoveryItemId
        : current.rows[0].discovery_item_id,
      opportunityId: input.opportunityId !== undefined
        ? input.opportunityId
        : current.rows[0].opportunity_id,
    }
    await requireSourceArtifactReference(
      organisationId,
      assessmentId,
      input.sourceArtifactId !== undefined
        ? input.sourceArtifactId
        : current.rows[0].source_artifact_id,
    )
    const inferredOpportunityId = await inferOpportunityReference(
      organisationId,
      assessmentId,
      references,
    )
    if (references.opportunityId === null && inferredOpportunityId) {
      references.opportunityId = inferredOpportunityId
    }
    const subjectType = input.subjectType ?? current.rows[0].subject_type
    if (
      !references.knowledgeItemId &&
      !references.discoveryItemId &&
      !references.opportunityId
    ) {
      throw new AppError(
        400,
        'validation_reference_required',
        'A validation record must reference assessment evidence or work',
      )
    }
    requireValidationSubjectReference(subjectType, references)
    await requireWorkflowReferences(organisationId, assessmentId, {
      ...references,
      knowledgeKinds:
        subjectType === 'process' || subjectType === 'activity'
          ? [subjectType]
          : undefined,
    })

    const validation = await withTransaction(async (client) => {
      const assignments: string[] = []
      const values: unknown[] = []
      if (input.knowledgeItemId !== undefined) addUpdate(assignments, values, 'knowledge_item_id', input.knowledgeItemId, '::uuid')
      if (input.discoveryItemId !== undefined) addUpdate(assignments, values, 'discovery_item_id', input.discoveryItemId, '::uuid')
      if (input.opportunityId !== undefined) addUpdate(assignments, values, 'opportunity_id', input.opportunityId, '::uuid')
      else if (current.rows[0].opportunity_id === null && inferredOpportunityId) addUpdate(assignments, values, 'opportunity_id', inferredOpportunityId, '::uuid')
      if (input.sourceArtifactId !== undefined) addUpdate(assignments, values, 'source_artifact_id', input.sourceArtifactId, '::uuid')
      if (input.subjectType !== undefined) addUpdate(assignments, values, 'subject_type', input.subjectType, '::text')
      if (input.question !== undefined) addUpdate(assignments, values, 'question', input.question, '::text')
      if (input.response !== undefined) addUpdate(assignments, values, 'response', input.response, '::text')
      if (input.outcome !== undefined) addUpdate(assignments, values, 'outcome', input.outcome, '::text')
      if (input.evidenceType !== undefined) addUpdate(assignments, values, 'evidence_type', input.evidenceType, '::text')
      if (input.sourceReference !== undefined) addUpdate(assignments, values, 'source_reference', input.sourceReference, '::text')
      if (input.confidence !== undefined) addUpdate(assignments, values, 'confidence', input.confidence, '::text')
      if (input.provenance !== undefined) addUpdate(assignments, values, 'provenance', input.provenance, '::text')
      if (input.status !== undefined) addUpdate(assignments, values, 'status', input.status, '::text')
      if (input.observedOn !== undefined) addUpdate(assignments, values, 'observed_on', input.observedOn, '::date')
      addUpdate(assignments, values, 'updated_by', auth.user.id, '::uuid')
      values.push(validationId, organisationId, assessmentId, input.expectedVersion)
      const offset = values.length - 3
      const updated = await client.query(
        `UPDATE assessment_validation_records AS validation
         SET ${assignments.join(', ')}, version = version + 1, updated_at = now()
         WHERE validation.id = $${offset}::uuid
           AND validation.organisation_id = $${offset + 1}::uuid
           AND validation.assessment_id = $${offset + 2}::uuid
           AND validation.version = $${offset + 3}::integer
         RETURNING ${validationSelect}`,
        values,
      )
      if (!updated.rowCount) {
        const exists = await client.query(
          `SELECT 1 FROM assessment_validation_records
           WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
          [validationId, organisationId, assessmentId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'validation_not_found', 'Validation record not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This validation record changed elsewhere. Refresh before saving again.',
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'validation.updated', 'assessment_validation', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          validationId,
          JSON.stringify({
            assessmentId,
            fields: Object.keys(input).filter((key) => key !== 'expectedVersion'),
            fromVersion: input.expectedVersion,
          }),
        ],
      )
      return updated.rows[0]
    })
    response.json({ validation })
})

router.patch(
  [
    '/organisations/:organisationId/assessments/:assessmentId/validations/:validationId',
    '/organisations/:organisationId/assessments/:assessmentId/validation-records/:validationId',
  ],
  updateValidationHandler,
)
router.put(
  [
    '/organisations/:organisationId/assessments/:assessmentId/validations/:validationId',
    '/organisations/:organisationId/assessments/:assessmentId/validation-records/:validationId',
  ],
  updateValidationHandler,
)

router.post(
  [
    '/organisations/:organisationId/assessments/:assessmentId/validations/:validationId/attest',
    '/organisations/:organisationId/assessments/:assessmentId/validation-records/:validationId/attest',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const validationId = uuidSchema.parse(request.params.validationId)
    const input = validationAttestationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    const role = await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    const current = await pool.query<{
      version: number
      source_artifact_id: string | null
      source_reference: string
      evidence_type: string
      provenance: string
    }>(
      `SELECT version, source_artifact_id, source_reference, evidence_type, provenance
       FROM assessment_validation_records
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
         AND status <> 'superseded'`,
      [validationId, organisationId, assessmentId],
    )
    if (!current.rowCount) {
      throw new AppError(404, 'validation_not_found', 'Validation record not found')
    }
    if (current.rows[0].version !== input.expectedVersion) {
      throw new AppError(
        409,
        'version_conflict',
        'This validation record changed elsewhere. Refresh before attesting again.',
      )
    }
    const nextSourceArtifactId = input.sourceArtifactId !== undefined
      ? input.sourceArtifactId
      : current.rows[0].source_artifact_id
    const nextSourceReference = input.sourceReference !== undefined
      ? input.sourceReference
      : current.rows[0].source_reference
    await requireSourceArtifactReference(organisationId, assessmentId, nextSourceArtifactId)
    const nextStatus = input.status ?? (input.outcome === 'confirmed' ? 'validated' : 'open')
    assertHumanEvidenceAttestation({
      outcome: input.outcome,
      status: nextStatus,
      confidence: input.confidence,
      provenance: current.rows[0].provenance,
      evidenceType: current.rows[0].evidence_type,
      sourceArtifactId: nextSourceArtifactId,
      sourceReference: nextSourceReference,
      rationale: input.rationale,
    }, { userId: auth.user.id, role, source: 'human' })

    const result = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE assessment_validation_records AS validation
         SET outcome = $1, status = $2, confidence = COALESCE($3, confidence),
             source_artifact_id = $4, source_reference = $5,
             observed_on = COALESCE($6, observed_on),
             version = version + 1, updated_by = $7, updated_at = now()
         WHERE id = $8 AND organisation_id = $9 AND assessment_id = $10
           AND version = $11
         RETURNING ${validationSelect}`,
        [
          input.outcome,
          nextStatus,
          input.confidence ?? null,
          nextSourceArtifactId,
          nextSourceReference,
          input.observedOn ?? null,
          auth.user.id,
          validationId,
          organisationId,
          assessmentId,
          input.expectedVersion,
        ],
      )
      if (!updated.rowCount) {
        throw new AppError(
          409,
          'version_conflict',
          'This validation record changed elsewhere. Refresh before attesting again.',
        )
      }
      const attestation = await client.query(
        `INSERT INTO assessment_evidence_attestations
          (organisation_id, assessment_id, validation_id, outcome, status,
           rationale, source_artifact_id, source_reference, attested_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, validation_id AS "validationId", outcome, status, rationale,
           source_artifact_id AS "sourceArtifactId", source_reference AS "sourceReference",
           attested_by AS "attestedBy", created_at AS "createdAt"`,
        [
          organisationId,
          assessmentId,
          validationId,
          input.outcome,
          nextStatus,
          input.rationale,
          nextSourceArtifactId,
          nextSourceReference,
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'validation.attested', 'assessment_validation', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          validationId,
          JSON.stringify({
            assessmentId,
            outcome: input.outcome,
            status: nextStatus,
            sourceArtifactId: nextSourceArtifactId,
            fromVersion: input.expectedVersion,
          }),
        ],
      )
      return { validation: updated.rows[0], attestation: attestation.rows[0] }
    })
    response.json(result)
  }),
)

router.delete(
  [
    '/organisations/:organisationId/assessments/:assessmentId/validations/:validationId',
    '/organisations/:organisationId/assessments/:assessmentId/validation-records/:validationId',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const validationId = uuidSchema.parse(request.params.validationId)
    const { expectedVersion } = expectedVersionSchema.parse(request.query)
    const auth = (request as AuthenticatedRequest).auth
    const role = await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      evidenceWriteRoles,
    )
    await withTransaction(async (client) => {
      const current = await client.query<{ created_by: string | null; version: number }>(
        `SELECT created_by, version FROM assessment_validation_records
         WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
         FOR UPDATE`,
        [validationId, organisationId, assessmentId],
      )
      if (!current.rowCount) {
        throw new AppError(404, 'validation_not_found', 'Validation record not found')
      }
      if (role === 'participant' && current.rows[0].created_by !== auth.user.id) {
        throw new AppError(
          403,
          'insufficient_permission',
          'Participants can only delete validation records they created',
        )
      }
      if (current.rows[0].version !== expectedVersion) {
        throw new AppError(
          409,
          'version_conflict',
          'This validation record changed elsewhere. Refresh before deleting it.',
        )
      }
      await client.query(
        'DELETE FROM assessment_validation_records WHERE id = $1',
        [validationId],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'validation.deleted', 'assessment_validation', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          validationId,
          JSON.stringify({ assessmentId, fromVersion: expectedVersion }),
        ],
      )
    })
    response.status(204).send()
  }),
)

router.get(
  [
    '/organisations/:organisationId/assessments/:assessmentId/roadmap',
    '/organisations/:organisationId/assessments/:assessmentId/roadmap-initiatives',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      readRoles,
    )
    const result = await pool.query(
      `SELECT ${roadmapSelect}
       FROM roadmap_initiatives initiative
       WHERE initiative.organisation_id = $1
         AND initiative.assessment_id = $2
       ORDER BY initiative.sequence, initiative.target_date NULLS LAST,
         initiative.updated_at DESC`,
      [organisationId, assessmentId],
    )
    response.json({ initiatives: result.rows })
  }),
)

router.post(
  [
    '/organisations/:organisationId/assessments/:assessmentId/roadmap',
    '/organisations/:organisationId/assessments/:assessmentId/roadmap-initiatives',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = createRoadmapSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    requireValidDateRange(input.startDate, input.targetDate)
    await Promise.all([
      requireMemberReference(organisationId, input.ownerUserId),
      requireWorkflowReferences(organisationId, assessmentId, {
        opportunityId: input.opportunityId,
      }),
      requireRoadmapDependencies(
        organisationId,
        assessmentId,
        input.dependencyIds,
      ),
    ])

    const initiative = await withTransaction(async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO roadmap_initiatives
          (organisation_id, assessment_id, opportunity_id, owner_user_id,
           title, description, stage, period, start_date, target_date, status,
           sequence, expected_value, currency, success_measures, risks, notes,
           created_by, updated_by)
         VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
           $14, $15::jsonb, $16::jsonb, $17, $18, $18)
         RETURNING id`,
        [
          organisationId,
          assessmentId,
          input.opportunityId ?? null,
          input.ownerUserId ?? null,
          input.title,
          input.description ?? '',
          input.stage,
          input.period ?? '',
          input.startDate ?? null,
          input.targetDate ?? null,
          input.status ?? 'draft',
          input.sequence ?? 0,
          input.expectedValue ?? null,
          input.currency ?? 'GBP',
          JSON.stringify(input.successMeasures ?? []),
          JSON.stringify(input.risks ?? []),
          input.notes ?? '',
          auth.user.id,
        ],
      )
      if (input.dependencyIds?.length) {
        await client.query(
          `INSERT INTO roadmap_initiative_dependencies
            (initiative_id, depends_on_id)
           SELECT $1::uuid, unnest($2::uuid[])`,
          [created.rows[0].id, input.dependencyIds],
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'roadmap.created', 'roadmap_initiative', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({
            assessmentId,
            opportunityId: input.opportunityId ?? null,
            stage: input.stage,
          }),
        ],
      )
      const selected = await client.query(
        `SELECT ${roadmapSelect}
         FROM roadmap_initiatives initiative
         WHERE initiative.id = $1`,
        [created.rows[0].id],
      )
      return selected.rows[0]
    })
    response.status(201).json({ initiative })
  }),
)

const updateRoadmapHandler = asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const initiativeId = uuidSchema.parse(request.params.initiativeId)
    const input = updateRoadmapSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    const current = await pool.query<{
      start_date: string | null
      target_date: string | null
    }>(
      `SELECT start_date::text, target_date::text
       FROM roadmap_initiatives
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
      [initiativeId, organisationId, assessmentId],
    )
    if (!current.rowCount) {
      throw new AppError(404, 'roadmap_not_found', 'Roadmap initiative not found')
    }
    requireValidDateRange(
      input.startDate !== undefined ? input.startDate : current.rows[0].start_date,
      input.targetDate !== undefined ? input.targetDate : current.rows[0].target_date,
    )
    await Promise.all([
      requireMemberReference(organisationId, input.ownerUserId),
      requireWorkflowReferences(organisationId, assessmentId, {
        opportunityId: input.opportunityId,
      }),
      requireRoadmapDependencies(
        organisationId,
        assessmentId,
        input.dependencyIds,
        initiativeId,
      ),
    ])

    const initiative = await withTransaction(async (client) => {
      const assignments: string[] = []
      const values: unknown[] = []
      if (input.opportunityId !== undefined) addUpdate(assignments, values, 'opportunity_id', input.opportunityId, '::uuid')
      if (input.ownerUserId !== undefined) addUpdate(assignments, values, 'owner_user_id', input.ownerUserId, '::uuid')
      if (input.title !== undefined) addUpdate(assignments, values, 'title', input.title, '::text')
      if (input.description !== undefined) addUpdate(assignments, values, 'description', input.description, '::text')
      if (input.stage !== undefined) addUpdate(assignments, values, 'stage', input.stage, '::text')
      if (input.period !== undefined) addUpdate(assignments, values, 'period', input.period, '::text')
      if (input.startDate !== undefined) addUpdate(assignments, values, 'start_date', input.startDate, '::date')
      if (input.targetDate !== undefined) addUpdate(assignments, values, 'target_date', input.targetDate, '::date')
      if (input.status !== undefined) addUpdate(assignments, values, 'status', input.status, '::text')
      if (input.sequence !== undefined) addUpdate(assignments, values, 'sequence', input.sequence, '::integer')
      if (input.expectedValue !== undefined) addUpdate(assignments, values, 'expected_value', input.expectedValue, '::numeric')
      if (input.currency !== undefined) addUpdate(assignments, values, 'currency', input.currency, '::text')
      if (input.successMeasures !== undefined) addUpdate(assignments, values, 'success_measures', JSON.stringify(input.successMeasures), '::jsonb')
      if (input.risks !== undefined) addUpdate(assignments, values, 'risks', JSON.stringify(input.risks), '::jsonb')
      if (input.notes !== undefined) addUpdate(assignments, values, 'notes', input.notes, '::text')
      addUpdate(assignments, values, 'updated_by', auth.user.id, '::uuid')
      values.push(initiativeId, organisationId, assessmentId, input.expectedVersion)
      const offset = values.length - 3
      const updated = await client.query<{ id: string }>(
        `UPDATE roadmap_initiatives
         SET ${assignments.join(', ')}, version = version + 1, updated_at = now()
         WHERE id = $${offset}::uuid
           AND organisation_id = $${offset + 1}::uuid
           AND assessment_id = $${offset + 2}::uuid
           AND version = $${offset + 3}::integer
         RETURNING id`,
        values,
      )
      if (!updated.rowCount) {
        const exists = await client.query(
          `SELECT 1 FROM roadmap_initiatives
           WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
          [initiativeId, organisationId, assessmentId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'roadmap_not_found', 'Roadmap initiative not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This roadmap initiative changed elsewhere. Refresh before saving again.',
        )
      }
      if (input.dependencyIds !== undefined) {
        await client.query(
          'DELETE FROM roadmap_initiative_dependencies WHERE initiative_id = $1',
          [initiativeId],
        )
        if (input.dependencyIds.length) {
          await client.query(
            `INSERT INTO roadmap_initiative_dependencies
              (initiative_id, depends_on_id)
             SELECT $1::uuid, unnest($2::uuid[])`,
            [initiativeId, input.dependencyIds],
          )
        }
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'roadmap.updated', 'roadmap_initiative', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          initiativeId,
          JSON.stringify({
            assessmentId,
            fields: Object.keys(input).filter((key) => key !== 'expectedVersion'),
            fromVersion: input.expectedVersion,
          }),
        ],
      )
      const selected = await client.query(
        `SELECT ${roadmapSelect}
         FROM roadmap_initiatives initiative
         WHERE initiative.id = $1`,
        [initiativeId],
      )
      return selected.rows[0]
    })
    response.json({ initiative })
})

router.patch(
  [
    '/organisations/:organisationId/assessments/:assessmentId/roadmap/:initiativeId',
    '/organisations/:organisationId/assessments/:assessmentId/roadmap-initiatives/:initiativeId',
  ],
  updateRoadmapHandler,
)
router.put(
  [
    '/organisations/:organisationId/assessments/:assessmentId/roadmap/:initiativeId',
    '/organisations/:organisationId/assessments/:assessmentId/roadmap-initiatives/:initiativeId',
  ],
  updateRoadmapHandler,
)

router.delete(
  [
    '/organisations/:organisationId/assessments/:assessmentId/roadmap/:initiativeId',
    '/organisations/:organisationId/assessments/:assessmentId/roadmap-initiatives/:initiativeId',
  ],
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const initiativeId = uuidSchema.parse(request.params.initiativeId)
    const { expectedVersion } = expectedVersionSchema.parse(request.query)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )
    await withTransaction(async (client) => {
      const deleted = await client.query(
        `DELETE FROM roadmap_initiatives
         WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
           AND version = $4
         RETURNING id`,
        [initiativeId, organisationId, assessmentId, expectedVersion],
      )
      if (!deleted.rowCount) {
        const exists = await client.query(
          `SELECT 1 FROM roadmap_initiatives
           WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3`,
          [initiativeId, organisationId, assessmentId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'roadmap_not_found', 'Roadmap initiative not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This roadmap initiative changed elsewhere. Refresh before deleting it.',
        )
      }
      // A deleted workstream cannot keep a hidden assignment in the shared plan.
      await client.query(
        `UPDATE assessments SET launch_config=jsonb_set(
           launch_config #- ARRAY['chartPlan','plan','capacity','assignments',$3::text],
           '{chartPlan,version}',to_jsonb((launch_config#>>'{chartPlan,version}')::int + 1))
         WHERE organisation_id=$1 AND id=$2 AND (launch_config#>'{chartPlan,plan,capacity,assignments}') ? $3::text`,
        [organisationId,assessmentId,initiativeId],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'roadmap.deleted', 'roadmap_initiative', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          initiativeId,
          JSON.stringify({ assessmentId, fromVersion: expectedVersion }),
        ],
      )
    })
    response.status(204).send()
  }),
)

async function loadOpportunitiesForComposer(
  organisationId: string,
  assessmentId: string,
) {
  const opportunities = await pool.query(
    `SELECT id, title, description, desired_outcome AS "desiredOutcome",
       priority_band AS "priorityBand", status, owner_user_id AS "ownerUserId",
       annual_value::float8 AS "annualValue", currency, value_assumptions AS "valueAssumptions"
     FROM assessment_opportunities
     WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'archived'`,
    [organisationId, assessmentId],
  )
  const covered = await pool.query<{ opportunityId: string }>(
    `SELECT DISTINCT opportunity_id AS "opportunityId"
     FROM roadmap_initiatives
     WHERE organisation_id = $1 AND assessment_id = $2 AND opportunity_id IS NOT NULL`,
    [organisationId, assessmentId],
  )
  return { opportunities: opportunities.rows, coveredOpportunityIds: covered.rows.map((row) => row.opportunityId) }
}

async function loadReadinessForComposer(organisationId: string, assessmentId: string) {
  const [opportunities, validations, roadmap] = await Promise.all([
    pool.query(
      readinessOpportunitiesSql,
      [organisationId, assessmentId],
    ),
    pool.query(
      readinessValidationsSql,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT opportunity_id AS "opportunityId", owner_user_id AS "ownerUserId",
         target_date AS "targetDate", success_measures AS "successMeasures", status
       FROM roadmap_initiatives WHERE organisation_id = $1 AND assessment_id = $2`,
      [organisationId, assessmentId],
    ),
  ])
  return evaluateDecisionReadiness({
    opportunities: opportunities.rows,
    validations: validations.rows,
    roadmap: roadmap.rows,
  })
}

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/roadmap-composer/preview',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      readRoles,
    )
    const [{ opportunities, coveredOpportunityIds }, readiness, existingAsks] = await Promise.all([
      loadOpportunitiesForComposer(organisationId, assessmentId),
      loadReadinessForComposer(organisationId, assessmentId),
      pool.query<{ ask: string }>(
        `SELECT ask FROM assessment_decision_asks
         WHERE organisation_id = $1 AND assessment_id = $2 AND status = 'open'`,
        [organisationId, assessmentId],
      ),
    ])
    const roadmapDrafts = composeRoadmapDrafts(opportunities, coveredOpportunityIds)
    const decisionAskDrafts = composeDecisionAskDrafts(
      readiness.gates,
      existingAsks.rows.map((row) => row.ask),
    )
    response.json({ roadmapDrafts, decisionAskDrafts })
  }),
)

const composeApplySchema = z.object({
  opportunityIds: z.array(uuidSchema).max(50).default([]),
  decisionAsks: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
})

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/roadmap-composer/apply',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = composeApplySchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      workflowWriteRoles,
    )

    const { opportunities, coveredOpportunityIds } = await loadOpportunitiesForComposer(
      organisationId,
      assessmentId,
    )
    const roadmapDrafts = composeRoadmapDrafts(opportunities, coveredOpportunityIds)
      .filter((draft) => input.opportunityIds.includes(draft.opportunityId))

    const createdInitiatives: unknown[] = []
    const createdDecisionAsks: unknown[] = []
    const failed: Array<{ opportunityId: string; reason: string }> = []

    await withTransaction(async (client) => {
      for (const draft of roadmapDrafts) {
        await client.query('SAVEPOINT compose_initiative')
        try {
          const created = await client.query<{ id: string }>(
            `INSERT INTO roadmap_initiatives
              (organisation_id, assessment_id, opportunity_id, owner_user_id,
               title, description, stage, period, status, expected_value, currency,
               success_measures, risks, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $15)
             RETURNING id`,
            [
              organisationId,
              assessmentId,
              draft.opportunityId,
              draft.ownerUserId,
              draft.title,
              draft.description,
              draft.stage,
              draft.period,
              draft.status,
              draft.expectedValue,
              draft.currency,
              JSON.stringify(draft.successMeasures),
              JSON.stringify(draft.risks),
              draft.notes,
              auth.user.id,
            ],
          )
          await client.query(
            `INSERT INTO audit_events
              (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
             VALUES ($1, $2, 'roadmap.created', 'roadmap_initiative', $3, $4::jsonb)`,
            [organisationId, auth.user.id, created.rows[0].id, JSON.stringify({ assessmentId, opportunityId: draft.opportunityId, composed: true })],
          )
          const selected = await client.query(
            `SELECT ${roadmapSelect} FROM roadmap_initiatives initiative WHERE initiative.id = $1`,
            [created.rows[0].id],
          )
          await client.query('RELEASE SAVEPOINT compose_initiative')
          createdInitiatives.push(selected.rows[0])
        } catch (itemError) {
          await client.query('ROLLBACK TO SAVEPOINT compose_initiative')
          failed.push({
            opportunityId: draft.opportunityId,
            reason: itemError instanceof AppError ? itemError.message : 'Could not create this roadmap initiative',
          })
        }
      }

      for (const ask of input.decisionAsks) {
        await client.query('SAVEPOINT compose_ask')
        try {
          const created = await client.query(
            `INSERT INTO assessment_decision_asks
              (organisation_id, assessment_id, ask, owner_label, status, source, created_by, updated_by)
             SELECT $1, $2, $3, '', 'open', 'gate_composer', $4, $4
             WHERE NOT EXISTS (
               SELECT 1 FROM assessment_decision_asks
               WHERE assessment_id = $2 AND ask = $3 AND status <> 'cancelled'
             )
             RETURNING id, ask, owner_user_id AS "ownerUserId", owner_label AS "ownerLabel",
               status, due_date AS "dueDate", source, version, created_at AS "createdAt", updated_at AS "updatedAt"`,
            [organisationId, assessmentId, ask, auth.user.id],
          )
          if (created.rowCount) {
            await client.query(
              `INSERT INTO audit_events
                (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
               VALUES ($1, $2, 'decision_ask.created', 'decision_ask', $3, $4::jsonb)`,
              [organisationId, auth.user.id, created.rows[0].id, JSON.stringify({ assessmentId, source: 'gate_composer' })],
            )
            createdDecisionAsks.push(created.rows[0])
          }
          await client.query('RELEASE SAVEPOINT compose_ask')
        } catch (itemError) {
          await client.query('ROLLBACK TO SAVEPOINT compose_ask')
          failed.push({
            opportunityId: ask,
            reason: itemError instanceof AppError ? itemError.message : 'Could not create this decision ask',
          })
        }
      }
    })

    response.status(createdInitiatives.length || createdDecisionAsks.length ? 201 : 200).json({
      initiatives: createdInitiatives,
      decisionAsks: createdDecisionAsks,
      failed,
    })
  }),
)

export const assessmentRouter = router
