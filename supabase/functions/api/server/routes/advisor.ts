import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { loadReportEvidence } from '../services/report-jobs.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import {
  requestAdvisor,
  requireOpenRouterEnabled,
} from '../services/openrouter.ts'
import { requireAssessment } from '../services/tenancy.ts'
import type { AuthenticatedRequest } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const advisorSchema = z.object({
  question: z.string().trim().min(3).max(2000),
  evidence: z.record(z.string(), z.unknown()).default({}),
})

// The shared report snapshot also contains internal IDs, activities, system
// names and owner names. Keep the existing advisor disclosure scope.
const advisorOpportunityFields = [
  'title', 'description', 'desiredOutcome', 'opportunityType', 'status', 'microsoftSolutionArea',
  'microsoftProducts', 'microsoftCapability', 'solutionRationale', 'solutionConfidence',
  'solutionArchitecture', 'solutionPrerequisites', 'solutionControls', 'licensingConsiderations',
  'implementationConsiderations', 'pilotPlan', 'leadershipRationale', 'currency',
  'annualValue', 'annualValueLow', 'annualValueBase', 'annualValueHigh', 'investmentRequired',
  'investmentRequiredLow', 'investmentRequiredBase', 'investmentRequiredHigh', 'annualHoursSaved',
  'paybackMonths', 'valueConfidence', 'valueAssumptions', 'valueDriverInputs', 'valueFormula',
  'valueSource', 'valueSourceMetadata', 'valueValidated', 'valueScore', 'feasibilityScore',
  'readinessScore', 'strategicAlignmentScore', 'riskScore', 'weightedScore', 'priorityBand', 'nextStep', 'provenance',
]
const advisorRoadmapFields = [
  'title', 'description', 'stage', 'period', 'startDate', 'targetDate', 'status', 'expectedValue',
  'currency', 'successMeasures', 'risks', 'notes',
]
const selectFields = (fields: string[]) => (row: Record<string, unknown>) =>
  Object.fromEntries(fields.map(field => [field, row[field]]))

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

    // Evaluate the same complete snapshot used for reports. Keep the bounded
    // advisor prompt separate so private source passages and decisions stay local.
    const [knowledge, evidence] = await Promise.all([
      pool.query(
        `SELECT kind, name, description
         FROM knowledge_items
         WHERE organisation_id = $1 AND status = 'active'
         ORDER BY sort_order, name
         LIMIT 120`,
        [organisationId],
      ),
      withTransaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
        return loadReportEvidence(organisationId, assessmentId, client)
      }),
    ])

    const advisor = await requestAdvisor(input.question, {
      assessment,
      organisationProfile: evidence.organisation,
      organisationKnowledge: knowledge.rows,
      collaborationNotes: evidence.comments.slice(0, 30),
      opportunities: evidence.opportunities.slice(0, 80).map(selectFields(advisorOpportunityFields)),
      validationRecords: evidence.validations.slice(0, 100).map(record => ({
        subjectType: record.subjectType, question: record.question, response: record.response,
        outcome: record.outcome, evidenceType: record.evidenceType, sourceReference: record.sourceReference,
        sourceArtifactId: record.sourceArtifactId, confidence: record.confidence, provenance: record.provenance,
        observedOn: record.observedOn, status: record.status,
      })),
      roadmapInitiatives: evidence.roadmap.slice(0, 80).map(selectFields(advisorRoadmapFields)),
      suppliedEvidence: input.evidence,
    }, evidence.reportContext)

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
