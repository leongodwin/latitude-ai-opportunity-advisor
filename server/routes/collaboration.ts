import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import { canUpdateCommentStatus } from '../services/comment-permissions'
import { requireAssessment } from '../services/tenancy'
import type { AuthenticatedRequest } from '../types'

const router = Router()
const uuidSchema = z.string().uuid()
const commentSchema = z.object({
  body: z.string().trim().min(2).max(2000),
})

router.use(authenticate)

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/collaboration',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant', 'viewer',
    ])
    await requireAssessment(organisationId, assessmentId)

    const [comments, activity] = await Promise.all([
      pool.query(
        `SELECT
           comment.id, comment.body, comment.status,
           comment.author_user_id AS "authorUserId",
           COALESCE(author.display_name, 'Former member') AS "authorName",
           comment.resolved_at AS "resolvedAt",
           comment.created_at AS "createdAt", comment.updated_at AS "updatedAt"
         FROM assessment_comments comment
         LEFT JOIN users author ON author.id = comment.author_user_id
         WHERE comment.assessment_id = $1 AND comment.organisation_id = $2
         ORDER BY comment.created_at DESC
         LIMIT 100`,
        [assessmentId, organisationId],
      ),
      pool.query(
        `SELECT
           event.id, event.action, event.metadata,
           COALESCE(actor.display_name, 'System') AS "actorName",
           event.created_at AS "createdAt"
         FROM audit_events event
         LEFT JOIN users actor ON actor.id = event.actor_user_id
         WHERE event.organisation_id = $1
           AND (
             (event.entity_type = 'assessment' AND event.entity_id = $2)
             OR event.metadata ->> 'assessmentId' = $2::text
           )
         ORDER BY event.created_at DESC
         LIMIT 40`,
        [organisationId, assessmentId],
      ),
    ])
    response.json({ comments: comments.rows, activity: activity.rows })
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/comments',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = commentSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant',
    ])
    await requireAssessment(organisationId, assessmentId)

    const comment = await withTransaction(async (client) => {
      const created = await client.query(
        `INSERT INTO assessment_comments
          (organisation_id, assessment_id, author_user_id, body)
         VALUES ($1, $2, $3, $4)
         RETURNING id, body, status, author_user_id AS "authorUserId",
           $5::text AS "authorName", resolved_at AS "resolvedAt",
           created_at AS "createdAt", updated_at AS "updatedAt"`,
        [organisationId, assessmentId, auth.user.id, input.body, auth.user.displayName],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'comment.created', 'comment', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({ assessmentId }),
        ],
      )
      return created.rows[0]
    })
    response.status(201).json({ comment })
  }),
)

router.patch(
  '/organisations/:organisationId/assessments/:assessmentId/comments/:commentId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const commentId = uuidSchema.parse(request.params.commentId)
    const input = z.object({ status: z.enum(['open', 'resolved']) }).parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    const role = await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant',
    ])
    await requireAssessment(organisationId, assessmentId)

    const existing = await pool.query<{ author_user_id: string | null }>(
      `SELECT author_user_id FROM assessment_comments
       WHERE id = $1 AND assessment_id = $2 AND organisation_id = $3`,
      [commentId, assessmentId, organisationId],
    )
    if (!existing.rowCount) {
      throw new AppError(404, 'comment_not_found', 'Comment not found')
    }
    if (
      !canUpdateCommentStatus(
        role,
        existing.rows[0].author_user_id,
        auth.user.id,
      )
    ) {
      throw new AppError(
        403,
        'insufficient_permission',
        'Participants can only resolve their own comments',
      )
    }

    const comment = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE assessment_comments
         SET status = $1::text,
           resolved_by = CASE
             WHEN $1::text = 'resolved' THEN $2::uuid
             ELSE NULL
           END,
           resolved_at = CASE
             WHEN $1::text = 'resolved' THEN now()
             ELSE NULL
           END,
           updated_at = now()
         WHERE id = $3
         RETURNING id, body, status, author_user_id AS "authorUserId",
           resolved_at AS "resolvedAt", created_at AS "createdAt",
           updated_at AS "updatedAt"`,
        [input.status, auth.user.id, commentId],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'comment', $4, $5::jsonb)`,
        [
          organisationId,
          auth.user.id,
          input.status === 'resolved' ? 'comment.resolved' : 'comment.reopened',
          commentId,
          JSON.stringify({ assessmentId }),
        ],
      )
      return updated.rows[0]
    })
    response.json({ comment })
  }),
)

export const collaborationRouter = router
