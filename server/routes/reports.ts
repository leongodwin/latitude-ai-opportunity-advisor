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
import { buildReportContext } from '../services/report-context'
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
  sections: z.record(z.string(), z.unknown()).optional(),
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => value.title !== undefined || value.status !== undefined || value.sections !== undefined,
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
         report.profile_version AS "profileVersion",
         report.source_updated_at AS "sourceUpdatedAt",
         report.model, report.version, report.created_at AS "createdAt",
         report.updated_at AS "updatedAt",
         organisation.profile_version AS "currentProfileVersion",
         GREATEST(assessment.updated_at, organisation.updated_at) AS "currentSourceUpdatedAt",
         (report.source_version = assessment.version
           AND report.profile_version = organisation.profile_version
           AND report.source_updated_at >= GREATEST(assessment.updated_at, organisation.updated_at) - INTERVAL '1 millisecond') AS "isFresh",
         COALESCE(author.display_name, 'Former member') AS "generatedBy"
       FROM report_snapshots report
       JOIN assessments assessment ON assessment.id = report.assessment_id
       JOIN organisations organisation ON organisation.id = report.organisation_id
       LEFT JOIN users author ON author.id = report.generated_by
       WHERE report.organisation_id = $1
       ORDER BY report.created_at DESC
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
    const [organisation, knowledge, comments, members, opportunities, validations, roadmap, numericClaims, staleDependencies, sourceArtifacts] = await Promise.all([
      pool.query(
        `SELECT id, name, industry, employee_count AS "employeeCount",
                profile_version AS "profileVersion", updated_at AS "updatedAt",
                profile_summary AS "profileSummary",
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
        `SELECT id, discovery_item_id AS "discoveryItemId",
                  process_knowledge_id AS "processKnowledgeId",
                  owner_user_id AS "ownerUserId",
                  title, description, desired_outcome AS "desiredOutcome",
                opportunity_type AS "opportunityType", status,
                microsoft_solution_area AS "microsoftSolutionArea",
                microsoft_products AS "microsoftProducts",
                microsoft_capability AS "microsoftCapability",
                solution_rationale AS "solutionRationale",
                solution_confidence AS "solutionConfidence",
                solution_architecture AS "solutionArchitecture",
                solution_prerequisites AS "solutionPrerequisites",
                solution_controls AS "solutionControls",
                licensing_considerations AS "licensingConsiderations",
                implementation_considerations AS "implementationConsiderations",
                pilot_plan AS "pilotPlan",
                leadership_rationale AS "leadershipRationale",
                currency, annual_value AS "annualValue",
                annual_value_low AS "annualValueLow",
                annual_value_base AS "annualValueBase",
                annual_value_high AS "annualValueHigh",
                investment_required AS "investmentRequired",
                investment_required_low AS "investmentRequiredLow",
                investment_required_base AS "investmentRequiredBase",
                investment_required_high AS "investmentRequiredHigh",
                annual_hours_saved AS "annualHoursSaved",
                payback_months AS "paybackMonths",
                value_confidence AS "valueConfidence",
                value_assumptions AS "valueAssumptions",
                value_driver_inputs AS "valueDriverInputs",
                value_formula AS "valueFormula",
                value_source AS "valueSource",
                value_source_metadata AS "valueSourceMetadata",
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
        `SELECT subject_type AS "subjectType", opportunity_id AS "opportunityId",
                  discovery_item_id AS "discoveryItemId",
                  knowledge_item_id AS "knowledgeItemId",
                question, response, outcome,
                evidence_type AS "evidenceType",
                source_reference AS "sourceReference",
                source_artifact_id AS "sourceArtifactId",
                (source_artifact_id IS NULL OR EXISTS (
                  SELECT 1 FROM source_artifacts artifact
                  WHERE artifact.id = validation.source_artifact_id
                    AND artifact.status = 'active'
                )) AS "sourceArtifactActive", confidence, provenance,
                observed_on AS "observedOn", status
         FROM assessment_validation_records validation
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY updated_at DESC
         LIMIT 5000`,
        [organisationId, input.assessmentId],
      ),
      pool.query(
        `SELECT id, opportunity_id AS "opportunityId", title, description, stage, period, sequence, start_date AS "startDate",
                target_date AS "targetDate", status, expected_value AS "expectedValue",
                owner_user_id AS "ownerUserId",
                currency, success_measures AS "successMeasures",
                risks, notes,
                ARRAY(SELECT depends_on_id FROM roadmap_initiative_dependencies dependency
                      WHERE dependency.initiative_id = roadmap_initiatives.id
                      ORDER BY depends_on_id) AS "dependencyIds"
         FROM roadmap_initiatives
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY sequence, target_date NULLS LAST, updated_at DESC
         LIMIT 80`,
        [organisationId, input.assessmentId],
      ),
      pool.query(
        `SELECT field_path AS "fieldPath", claimed_value::float8 AS "claimedValue",
                unit, lower_bound::float8 AS "lowerBound",
                upper_bound::float8 AS "upperBound", validation_status AS "validationStatus"
         FROM numeric_claim_validations
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY field_path, updated_at DESC`,
        [organisationId, input.assessmentId],
      ),
      pool.query(
        `SELECT dependent_type AS "dependentType", dependent_id AS "dependentId",
                depends_on_type AS "dependsOnType", depends_on_id AS "dependsOnId",
                stale_since AS "staleSince"
         FROM assessment_staleness_dependencies
         WHERE assessment_id = $1 AND stale_since IS NOT NULL
         ORDER BY stale_since, dependent_id`,
        [input.assessmentId],
      ),
      pool.query(
        `SELECT id, kind, title, uri, status, version, captured_at AS "capturedAt"
         FROM source_artifacts
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY updated_at DESC
         LIMIT 5000`,
        [organisationId, input.assessmentId],
      ),
    ])

    const reportContext = buildReportContext({
      organisationProfile: organisation.rows[0] ?? null,
      opportunities: opportunities.rows,
      validations: validations.rows,
      roadmap: roadmap.rows,
      numericClaims: numericClaims.rows,
      staleDependencies: staleDependencies.rows,
      sourceArtifacts: sourceArtifacts.rows,
      collaborationNotes: comments.rows,
    })
    const generated = await requestAdvisor(input.focus, {
      assessment,
      organisationProfile: organisation.rows[0] ?? null,
      knowledgeCoverage: knowledge.rows,
      collaborationNotes: comments.rows,
      participantCount: members.rows[0]?.count ?? 0,
      opportunities: opportunities.rows,
      validationRecords: validations.rows,
      roadmapInitiatives: roadmap.rows,
      reportContext,
      instruction:
        'Write only from these records. Call out missing evidence and do not estimate financial value unless it is explicitly present. For every recommended opportunity, preserve its Microsoft solution mapping, value confidence, priority band, provenance and next step. Clearly distinguish validated findings from hypotheses. Return a reviewable decisionPack with approve/validate/defer recommendation, copied low/base/high outcomes and investment, preparation tasks with owner/status/dueDate (blank when absent), solution pathway, risksControls, nextActions, and explicit decisionAsks. Never silently assert missing facts.',
    })

    const report = await withTransaction(async (client) => {
      const decisionPack = generated.result.decisionPack
      // Materialise the generated preparation plan as reviewable work. The
      // unique text check makes regeneration idempotent without asserting that
      // an owner or date exists when the source record did not provide one.
      if (decisionPack) {
        for (const task of decisionPack.preparationTasks) {
          const ownerUserId = uuidSchema.safeParse(task.owner).success ? task.owner : null
          const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) ? task.dueDate : null
          const status = ['open', 'in_progress', 'blocked', 'complete', 'cancelled'].includes(task.status)
            ? task.status
            : 'open'
          await client.query(
            `INSERT INTO assessment_preparation_tasks
              (organisation_id, assessment_id, task, owner_user_id, owner_label,
               status, due_date, source, created_by, updated_by)
             SELECT $1, $2, $3, $4, $5, $6, $7::date, 'report', $8, $8
             WHERE NOT EXISTS (
               SELECT 1 FROM assessment_preparation_tasks
               WHERE assessment_id = $2 AND task = $3
             )`,
            [organisationId, input.assessmentId, task.task, ownerUserId, ownerUserId ? '' : task.owner, status, dueDate, auth.user.id],
          )
        }
        for (const ask of decisionPack.decisionAsks) {
          await client.query(
            `INSERT INTO assessment_decision_asks
              (organisation_id, assessment_id, ask, owner_label, status, due_date,
               source, created_by, updated_by)
             SELECT $1, $2, $3, '', 'open', NULL, 'report', $4, $4
             WHERE NOT EXISTS (
               SELECT 1 FROM assessment_decision_asks
               WHERE assessment_id = $2 AND ask = $3
             )`,
            [organisationId, input.assessmentId, ask, auth.user.id],
          )
        }
      }
      const created = await client.query(
        `INSERT INTO report_snapshots
          (organisation_id, assessment_id, title, sections, source_version,
           profile_version, source_updated_at, model, generated_by)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
         RETURNING
           id, assessment_id AS "assessmentId", title, status, sections,
           source_version AS "sourceVersion", profile_version AS "profileVersion",
           source_updated_at AS "sourceUpdatedAt", model, version,
           created_at AS "createdAt", updated_at AS "updatedAt"`,
        [
          organisationId,
          input.assessmentId,
          input.title,
          JSON.stringify({
            ...generated.result,
            reportContext,
            generatedWithFallback: generated.fallback ?? false,
            modelAttempts: generated.attempts ?? [],
          }),
          assessment.version,
          organisation.rows[0]?.profileVersion ?? 1,
          organisation.rows[0]?.updatedAt && assessment.updatedAt
            ? new Date(organisation.rows[0].updatedAt) > new Date(assessment.updatedAt)
              ? organisation.rows[0].updatedAt
              : assessment.updatedAt
            : new Date(),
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
            fallback: generated.fallback ?? false,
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
    const freshness = await pool.query<{
      source_version: number
      profile_version: number
      source_updated_at: Date
      assessment_version: number
      assessment_updated_at: Date
      organisation_updated_at: Date
      current_profile_version: number
    }>(
      `SELECT report.source_version, report.profile_version, report.source_updated_at,
              assessment.version AS assessment_version, assessment.updated_at AS assessment_updated_at,
              organisation.updated_at AS organisation_updated_at,
              organisation.profile_version AS current_profile_version
       FROM report_snapshots report
       JOIN assessments assessment ON assessment.id = report.assessment_id
       JOIN organisations organisation ON organisation.id = report.organisation_id
       WHERE report.id = $1 AND report.organisation_id = $2`,
      [reportId, organisationId],
    )
    if (!freshness.rowCount) {
      throw new AppError(404, 'report_not_found', 'Report not found')
    }
    if (
      input.status === 'final'
      && (
        freshness.rows[0].source_version !== freshness.rows[0].assessment_version
        || freshness.rows[0].profile_version !== freshness.rows[0].current_profile_version
        ||         freshness.rows[0].source_updated_at.getTime() < (
          Math.max(
            freshness.rows[0].assessment_updated_at.getTime(),
            freshness.rows[0].organisation_updated_at.getTime(),
          ) - 1
        )
      )
    ) {
      throw new AppError(
        409,
        'report_stale',
        'Generate a new report before marking this snapshot final; the assessment or organisation profile has changed.',
      )
    }
    const updated = await pool.query(
      `UPDATE report_snapshots
       SET title = COALESCE($1, title),
           status = COALESCE($2, status),
           sections = CASE WHEN $3::text IS NOT NULL THEN $3::jsonb ELSE sections END,
           version = version + 1, updated_at = now()
       WHERE id = $4 AND organisation_id = $5 AND version = $6
       RETURNING
         id, assessment_id AS "assessmentId", title, status, sections,
         source_version AS "sourceVersion", profile_version AS "profileVersion",
         source_updated_at AS "sourceUpdatedAt", model, version,
         created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        input.title ?? null,
        input.status ?? null,
        input.sections ? JSON.stringify(input.sections) : null,
        reportId,
        organisationId,
        input.expectedVersion,
      ],
    )
    if (!updated.rowCount) {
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
