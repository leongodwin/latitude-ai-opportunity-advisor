import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import {
  requestAdvisor,
  requireOpenRouterEnabled,
} from '../services/openrouter'
import { requireAssessment } from '../services/tenancy'
import type { AuthenticatedRequest } from '../types'

const router = Router()
const uuidSchema = z.string().uuid()
const generateSchema = z.object({
  assessmentId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  focus: z.string().trim().max(1000).default(
    'Create an executive assessment summary with priorities, risks, and material next questions.',
  ),
})
const updateSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  status: z.enum(['draft', 'final']).optional(),
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => value.title !== undefined || value.status !== undefined,
  { message: 'At least one report field must be updated' },
)

const reportLimiter = rateLimit({
  windowMs: 60_000,
  limit: 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})

router.use(authenticate)

router.get(
  '/organisations/:organisationId/reports',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant', 'viewer',
    ])
    const reports = await pool.query(
      `SELECT
         report.id, report.assessment_id AS "assessmentId",
         assessment.name AS "assessmentName", report.title, report.status,
         report.sections, report.source_version AS "sourceVersion",
         report.model, report.version, report.created_at AS "createdAt",
         report.updated_at AS "updatedAt",
         COALESCE(author.display_name, 'Former member') AS "generatedBy"
       FROM report_snapshots report
       JOIN assessments assessment ON assessment.id = report.assessment_id
       LEFT JOIN users author ON author.id = report.generated_by
       WHERE report.organisation_id = $1
       ORDER BY report.updated_at DESC
       LIMIT 100`,
      [organisationId],
    )
    response.json({ reports: reports.rows })
  }),
)

router.post(
  '/organisations/:organisationId/reports',
  reportLimiter,
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = generateSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant',
    ])
    const assessment = await requireAssessment(
      organisationId,
      input.assessmentId,
    )
    await requireOpenRouterEnabled(organisationId)
    const [organisation, knowledge, comments, members, opportunities, validations, roadmap] = await Promise.all([
      pool.query(
        `SELECT profile_summary AS "profileSummary",
                operating_model AS "operatingModel",
                primary_location AS "primaryLocation",
                annual_revenue_band AS "annualRevenueBand",
                technology_landscape AS "technologyLandscape",
                strategic_priorities AS "strategicPriorities",
                business_constraints AS "businessConstraints",
                microsoft_context AS "microsoftContext",
                ai_maturity AS "aiMaturity",
                data_maturity AS "dataMaturity",
                automation_maturity AS "automationMaturity",
                governance_maturity AS "governanceMaturity",
                maturity_notes AS "maturityNotes"
         FROM organisations
         WHERE id = $1`,
        [organisationId],
      ),
      pool.query(
        `SELECT kind, count(*)::int AS count
         FROM knowledge_items
         WHERE organisation_id = $1 AND status = 'active'
         GROUP BY kind`,
        [organisationId],
      ),
      pool.query(
        `SELECT body, status
         FROM assessment_comments
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY created_at DESC
         LIMIT 40`,
        [organisationId, input.assessmentId],
      ),
      pool.query(
        `SELECT count(*)::int AS count
         FROM assessment_participants
         WHERE assessment_id = $1`,
        [input.assessmentId],
      ),
      pool.query(
        `SELECT title, description, desired_outcome AS "desiredOutcome",
                opportunity_type AS "opportunityType", status,
                microsoft_solution_area AS "microsoftSolutionArea",
                microsoft_products AS "microsoftProducts",
                microsoft_capability AS "microsoftCapability",
                solution_rationale AS "solutionRationale",
                solution_confidence AS "solutionConfidence",
                currency, annual_value AS "annualValue",
                investment_required AS "investmentRequired",
                annual_hours_saved AS "annualHoursSaved",
                payback_months AS "paybackMonths",
                value_confidence AS "valueConfidence",
                value_assumptions AS "valueAssumptions",
                value_validated AS "valueValidated",
                value_score AS "valueScore",
                feasibility_score AS "feasibilityScore",
                readiness_score AS "readinessScore",
                strategic_alignment_score AS "strategicAlignmentScore",
                risk_score AS "riskScore",
                weighted_score AS "weightedScore",
                priority_band AS "priorityBand",
                next_step AS "nextStep",
                provenance
         FROM assessment_opportunities
         WHERE organisation_id = $1 AND assessment_id = $2
           AND status <> 'archived'
         ORDER BY weighted_score DESC NULLS LAST, updated_at DESC
         LIMIT 80`,
        [organisationId, input.assessmentId],
      ),
      pool.query(
        `SELECT subject_type AS "subjectType", question, response, outcome,
                evidence_type AS "evidenceType",
                source_reference AS "sourceReference", confidence, provenance,
                observed_on AS "observedOn", status
         FROM assessment_validation_records
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY updated_at DESC
         LIMIT 100`,
        [organisationId, input.assessmentId],
      ),
      pool.query(
        `SELECT title, description, stage, period, start_date AS "startDate",
                target_date AS "targetDate", status, expected_value AS "expectedValue",
                currency, success_measures AS "successMeasures",
                risks, notes
         FROM roadmap_initiatives
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY sequence, target_date NULLS LAST, updated_at DESC
         LIMIT 80`,
        [organisationId, input.assessmentId],
      ),
    ])

    const generated = await requestAdvisor(input.focus, {
      assessment,
      organisationProfile: organisation.rows[0] ?? null,
      knowledgeCoverage: knowledge.rows,
      collaborationNotes: comments.rows,
      participantCount: members.rows[0]?.count ?? 0,
      opportunities: opportunities.rows,
      validationRecords: validations.rows,
      roadmapInitiatives: roadmap.rows,
      instruction:
        'Write only from these records. Call out missing evidence and do not estimate financial value unless it is explicitly present. For every recommended opportunity, preserve its Microsoft solution mapping, value confidence, priority band, provenance and next step. Clearly distinguish validated findings from hypotheses.',
    })

    const report = await withTransaction(async (client) => {
      const created = await client.query(
        `INSERT INTO report_snapshots
          (organisation_id, assessment_id, title, sections, source_version,
           model, generated_by)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
         RETURNING
           id, assessment_id AS "assessmentId", title, status, sections,
           source_version AS "sourceVersion", model, version,
           created_at AS "createdAt", updated_at AS "updatedAt"`,
        [
          organisationId,
          input.assessmentId,
          input.title,
          JSON.stringify(generated.result),
          assessment.version,
          generated.model,
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'report.generated', 'report', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({
            assessmentId: input.assessmentId,
            sourceVersion: assessment.version,
            model: generated.model,
          }),
        ],
      )
      return created.rows[0]
    })
    response.status(201).json({ report })
  }),
)

router.patch(
  '/organisations/:organisationId/reports/:reportId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const reportId = uuidSchema.parse(request.params.reportId)
    const input = updateSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant',
    ])
    const updated = await pool.query(
      `UPDATE report_snapshots
       SET title = COALESCE($1, title), status = COALESCE($2, status),
         version = version + 1, updated_at = now()
       WHERE id = $3 AND organisation_id = $4 AND version = $5
       RETURNING
         id, assessment_id AS "assessmentId", title, status, sections,
         source_version AS "sourceVersion", model, version,
         created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        input.title ?? null,
        input.status ?? null,
        reportId,
        organisationId,
        input.expectedVersion,
      ],
    )
    if (!updated.rowCount) {
      const exists = await pool.query(
        'SELECT 1 FROM report_snapshots WHERE id = $1 AND organisation_id = $2',
        [reportId, organisationId],
      )
      if (!exists.rowCount) {
        throw new AppError(404, 'report_not_found', 'Report not found')
      }
      throw new AppError(
        409,
        'version_conflict',
        'This report changed elsewhere. Refresh before saving again.',
      )
    }
    response.json({ report: updated.rows[0] })
  }),
)

export const reportRouter = router
