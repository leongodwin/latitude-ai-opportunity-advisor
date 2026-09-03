import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool } from '../db'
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
const advisorSchema = z.object({
  question: z.string().trim().min(3).max(2000),
  evidence: z.record(z.string(), z.unknown()).default({}),
})

const advisorLimiter = rateLimit({
  windowMs: 60_000,
  limit: 12,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: {
      code: 'ai_rate_limited',
      message: 'The advisor request limit has been reached. Try again shortly.',
    },
  },
})

router.use(authenticate)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/advisor',
  advisorLimiter,
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = advisorSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant',
    ])
    const assessment = await requireAssessment(organisationId, assessmentId)
    await requireOpenRouterEnabled(organisationId)

    const [organisation, knowledge, comments, opportunities, validations, roadmap] = await Promise.all([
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
        `SELECT kind, name, description
         FROM knowledge_items
         WHERE organisation_id = $1 AND status = 'active'
         ORDER BY sort_order, name
         LIMIT 120`,
        [organisationId],
      ),
      pool.query(
        `SELECT body, status
         FROM assessment_comments
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY created_at DESC
         LIMIT 30`,
        [organisationId, assessmentId],
      ),
      pool.query(
        `SELECT title, description, desired_outcome AS "desiredOutcome",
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
        [organisationId, assessmentId],
      ),
      pool.query(
        `SELECT subject_type AS "subjectType", question, response, outcome,
                evidence_type AS "evidenceType",
                source_reference AS "sourceReference",
                source_artifact_id AS "sourceArtifactId", confidence, provenance,
                observed_on AS "observedOn", status
         FROM assessment_validation_records
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY updated_at DESC
         LIMIT 100`,
        [organisationId, assessmentId],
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
        [organisationId, assessmentId],
      ),
    ])

    const advisor = await requestAdvisor(input.question, {
      assessment,
      organisationProfile: organisation.rows[0] ?? null,
      organisationKnowledge: knowledge.rows,
      collaborationNotes: comments.rows,
      opportunities: opportunities.rows,
      validationRecords: validations.rows,
      roadmapInitiatives: roadmap.rows,
      suppliedEvidence: input.evidence,
    })

    await pool.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'advisor.generated', 'assessment', $3, $4::jsonb)`,
      [
        organisationId,
        auth.user.id,
        assessmentId,
        JSON.stringify({ model: advisor.model }),
      ],
    )
    response.json(advisor)
  }),
)

export const advisorRouter = router
