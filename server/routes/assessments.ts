import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import { requireAssessment } from '../services/tenancy'
import type { AuthenticatedRequest, MembershipRole } from '../types'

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

const createAssessmentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  depth: z.enum(['rapid', 'standard', 'deep']),
  assignedTo: z.string().uuid().nullable().optional(),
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
  currency: currencySchema.optional(),
  annualValue: z.number().finite().min(0).nullable().optional(),
  investmentRequired: z.number().finite().min(0).nullable().optional(),
  annualHoursSaved: z.number().finite().min(0).nullable().optional(),
  paybackMonths: z.number().finite().min(0).nullable().optional(),
  valueConfidence: z.enum(['unvalidated', 'low', 'medium', 'high']).optional(),
  valueAssumptions: stringListSchema.optional(),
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
  opportunity.currency, opportunity.annual_value::float8 AS "annualValue",
  opportunity.investment_required::float8 AS "investmentRequired",
  opportunity.annual_hours_saved::float8 AS "annualHoursSaved",
  opportunity.payback_months::float8 AS "paybackMonths",
  opportunity.value_confidence AS "valueConfidence",
  opportunity.value_assumptions AS "valueAssumptions",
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

const validationSelect = `
  validation.id, validation.knowledge_item_id AS "knowledgeItemId",
  validation.discovery_item_id AS "discoveryItemId",
  validation.opportunity_id AS "opportunityId",
  validation.subject_type AS "subjectType", validation.question,
  validation.response, validation.outcome,
  validation.evidence_type AS "evidenceType",
  validation.source_reference AS "sourceReference",
  validation.confidence, validation.provenance, validation.status,
  validation.observed_on AS "observedOn", validation.version,
  validation.created_by AS "createdBy", validation.updated_by AS "updatedBy",
  validation.created_at AS "createdAt", validation.updated_at AS "updatedAt"`

const roadmapSelect = `
  initiative.id, initiative.opportunity_id AS "opportunityId",
  initiative.owner_user_id AS "ownerUserId", initiative.title,
  initiative.description, initiative.stage, initiative.period,
  initiative.start_date AS "startDate", initiative.target_date AS "targetDate",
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
      `SELECT
         id, organisation_id AS "organisationId", name, depth, status,
         progress, methodology_version AS "methodologyVersion",
         created_by AS "createdBy", assigned_to AS "assignedTo",
         version, created_at AS "createdAt", updated_at AS "updatedAt"
       FROM assessments
       WHERE organisation_id = $1
       ORDER BY updated_at DESC`,
      [organisationId],
    )
    response.json({ assessments: assessments.rows })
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
      const created = await client.query(
        `INSERT INTO assessments
          (organisation_id, name, depth, created_by, assigned_to)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING
           id, organisation_id AS "organisationId", name, depth, status,
           progress, methodology_version AS "methodologyVersion",
           created_by AS "createdBy", assigned_to AS "assignedTo",
           version, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [
          organisationId,
          input.name,
          input.depth,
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
          JSON.stringify({ depth: input.depth }),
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
    const coverage = await client.query<{
      selected_count: number
      opportunity_count: number
      validation_count: number
      value_count: number
      solution_count: number
      score_count: number
      roadmap_count: number
    }>(
      `SELECT
         (
           SELECT count(*)::int
           FROM assessment_discovery_items
           WHERE organisation_id = $1 AND assessment_id = $2
             AND kind = 'use_case' AND status = 'selected'
         ) AS selected_count,
         (
           SELECT count(*)::int
           FROM assessment_opportunities
           WHERE organisation_id = $1 AND assessment_id = $2
             AND status <> 'archived'
         ) AS opportunity_count,
         (
           SELECT count(DISTINCT opportunity_id)::int
           FROM assessment_validation_records
           WHERE organisation_id = $1 AND assessment_id = $2
             AND opportunity_id IS NOT NULL
             AND (status = 'validated' OR outcome IN ('confirmed', 'partial'))
         ) AS validation_count,
         (
           SELECT count(*)::int
           FROM assessment_opportunities
           WHERE organisation_id = $1 AND assessment_id = $2
             AND status <> 'archived'
             AND (
               value_validated
               OR (
                 value_confidence <> 'unvalidated'
                 AND (annual_value IS NOT NULL OR annual_hours_saved IS NOT NULL)
               )
             )
         ) AS value_count,
         (
           SELECT count(*)::int
           FROM assessment_opportunities
           WHERE organisation_id = $1 AND assessment_id = $2
             AND status <> 'archived'
             AND (
               microsoft_solution_area <> ''
               OR cardinality(microsoft_products) > 0
               OR microsoft_capability <> ''
             )
         ) AS solution_count,
         (
           SELECT count(*)::int
           FROM assessment_opportunities
           WHERE organisation_id = $1 AND assessment_id = $2
             AND status <> 'archived' AND weighted_score IS NOT NULL
         ) AS score_count,
         (
           SELECT count(DISTINCT opportunity_id)::int
           FROM roadmap_initiatives
           WHERE organisation_id = $1 AND assessment_id = $2
             AND opportunity_id IS NOT NULL AND status <> 'cancelled'
         ) AS roadmap_count`,
      [organisationId, assessmentId],
    )
    const counts = coverage.rows[0]
    const ratio = (complete: number, total: number) =>
      total ? Math.min(complete / total, 1) : 0
    const breakdown = {
      discovery: counts.selected_count ? 20 : 0,
      opportunities: Math.round(
        ratio(counts.opportunity_count, counts.selected_count) * 20,
      ),
      validation: Math.round(
        ratio(counts.validation_count, counts.opportunity_count) * 20,
      ),
      valueSolutionPriority: Math.round(
        ratio(
          counts.value_count + counts.solution_count + counts.score_count,
          counts.opportunity_count * 3,
        ) * 20,
      ),
      roadmap: Math.round(
        ratio(counts.roadmap_count, counts.opportunity_count) * 20,
      ),
    }
    const progress = Object.values(breakdown).reduce(
      (total, points) => total + points,
      0,
    )
    const updated = await client.query(
      `UPDATE assessments
       SET progress = $1, version = version + 1, updated_at = now()
       WHERE id = $2 AND organisation_id = $3 AND version = $4
       RETURNING
         id, organisation_id AS "organisationId", name, depth, status,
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
    const calculation = { progress, breakdown, counts }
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

router.put(
  '/organisations/:organisationId/assessments/:assessmentId/progress',
  recalculateProgressHandler,
)
router.post(
  '/organisations/:organisationId/assessments/:assessmentId/progress/recalculate',
  recalculateProgressHandler,
)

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
      `SELECT ${opportunitySelect}
       FROM assessment_opportunities opportunity
       WHERE opportunity.organisation_id = $1
         AND opportunity.assessment_id = $2
         AND opportunity.status <> 'archived'
       ORDER BY opportunity.weighted_score DESC NULLS LAST,
         opportunity.updated_at DESC`,
      [organisationId, assessmentId],
    )
    response.json({ opportunities: result.rows })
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
      `SELECT ${opportunitySelect}
       FROM assessment_opportunities opportunity
       WHERE opportunity.id = $1 AND opportunity.organisation_id = $2
         AND opportunity.assessment_id = $3
         AND opportunity.status <> 'archived'`,
      [opportunityId, organisationId, assessmentId],
    )
    if (!result.rowCount) {
      throw new AppError(404, 'opportunity_not_found', 'Opportunity not found')
    }
    response.json({ opportunity: result.rows[0] })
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
      if (input.currency !== undefined) add('currency', input.currency, '::text')
      if (input.annualValue !== undefined) add('annual_value', input.annualValue, '::numeric')
      if (input.investmentRequired !== undefined) add('investment_required', input.investmentRequired, '::numeric')
      if (input.annualHoursSaved !== undefined) add('annual_hours_saved', input.annualHoursSaved, '::numeric')
      if (input.paybackMonths !== undefined) add('payback_months', input.paybackMonths, '::numeric')
      if (input.valueConfidence !== undefined) add('value_confidence', input.valueConfidence, '::text')
      if (input.valueAssumptions !== undefined) add('value_assumptions', JSON.stringify(input.valueAssumptions), '::jsonb')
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
      return created.rows[0]
    })
    response.status(201).json({ opportunity })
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

    const opportunity = await withTransaction(async (client) => {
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
      if (input.currency !== undefined) addUpdate(assignments, values, 'currency', input.currency, '::text')
      if (input.annualValue !== undefined) addUpdate(assignments, values, 'annual_value', input.annualValue, '::numeric')
      if (input.investmentRequired !== undefined) addUpdate(assignments, values, 'investment_required', input.investmentRequired, '::numeric')
      if (input.annualHoursSaved !== undefined) addUpdate(assignments, values, 'annual_hours_saved', input.annualHoursSaved, '::numeric')
      if (input.paybackMonths !== undefined) addUpdate(assignments, values, 'payback_months', input.paybackMonths, '::numeric')
      if (input.valueConfidence !== undefined) addUpdate(assignments, values, 'value_confidence', input.valueConfidence, '::text')
      if (input.valueAssumptions !== undefined) addUpdate(assignments, values, 'value_assumptions', JSON.stringify(input.valueAssumptions), '::jsonb')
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
          }),
        ],
      )
      return updated.rows[0]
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
        `UPDATE assessment_opportunities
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
    requireValidationSubjectReference(input.subjectType, input)
    await requireWorkflowReferences(organisationId, assessmentId, {
      ...input,
      knowledgeKinds:
        input.subjectType === 'process' || input.subjectType === 'activity'
          ? [input.subjectType]
          : undefined,
    })

    const validation = await withTransaction(async (client) => {
      const created = await client.query(
        `INSERT INTO assessment_validation_records AS validation
          (organisation_id, assessment_id, knowledge_item_id, discovery_item_id,
           opportunity_id, subject_type, question, response, outcome,
           evidence_type, source_reference, confidence, provenance, status,
           observed_on, created_by, updated_by)
         VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
           $14, $15, $16, $16)
         RETURNING ${validationSelect}`,
        [
          organisationId,
          assessmentId,
          input.knowledgeItemId ?? null,
          input.discoveryItemId ?? null,
          input.opportunityId ?? null,
          input.subjectType,
          input.question ?? '',
          input.response,
          input.outcome ?? 'review',
          input.evidenceType ?? 'other',
          input.sourceReference ?? '',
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
            opportunityId: input.opportunityId ?? null,
          }),
        ],
      )
      return created.rows[0]
    })
    response.status(201).json({ validation })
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
      created_by: string | null
      subject_type: z.infer<typeof validationFieldsSchema>['subjectType']
    }>(
      `SELECT knowledge_item_id, discovery_item_id, opportunity_id, created_by,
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

export const assessmentRouter = router
