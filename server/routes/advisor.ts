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

    const [knowledge, comments] = await Promise.all([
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
    ])

    const advisor = await requestAdvisor(input.question, {
      assessment,
      organisationKnowledge: knowledge.rows,
      collaborationNotes: comments.rows,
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
