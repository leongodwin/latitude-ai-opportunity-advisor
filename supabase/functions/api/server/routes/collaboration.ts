import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import { canUpdateCommentStatus } from '../services/comment-permissions.ts'
import { requireAssessment } from '../services/tenancy.ts'
import type { AuthenticatedRequest, MembershipRole } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const commentSchema = z.object({
  body: z.string().trim().min(2).max(2000),
})
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const participantAskSchema = z.object({
  kind: z.enum(['task', 'decision_ask']),
  opportunityId: uuidSchema.nullable().optional(),
  text: z.string().trim().min(2).max(500),
  ownerUserId: uuidSchema.nullable().optional(),
  ownerLabel: z.string().trim().max(200).default(''),
  dueDate: dateSchema.nullable().optional(),
  sourceArtifactId: uuidSchema.nullable().optional(),
})
const participantAskOutcomeSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum(['open', 'in_progress', 'blocked', 'complete', 'cancelled', 'decided', 'deferred']),
  outcome: z.string().trim().max(4000).default(''),
  sourceArtifactId: uuidSchema.nullable().optional(),
})
const readRoles: MembershipRole[] = ['owner', 'admin', 'consultant', 'participant', 'viewer']
const writeRoles: MembershipRole[] = ['owner', 'admin', 'consultant', 'participant']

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

async function requireMemberReference(
  organisationId: string,
  userId: string | null | undefined,
) {
  if (!userId) return
  const result = await pool.query(
    `SELECT 1 FROM memberships WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  )
  if (!result.rowCount) {
    throw new AppError(400, 'invalid_owner', 'The owner must belong to the organisation')
  }
}

async function requireOpportunityReference(
  organisationId: string,
  assessmentId: string,
  opportunityId: string | null | undefined,
) {
  if (!opportunityId) return
  const result = await pool.query(
    `SELECT 1 FROM assessment_opportunities
     WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
       AND status <> 'archived'`,
    [opportunityId, organisationId, assessmentId],
  )
  if (!result.rowCount) {
    throw new AppError(400, 'invalid_opportunity', 'Opportunity not found')
  }
}

router.use(authenticate)

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/collaboration',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      ...readRoles,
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

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/collaboration/participant-asks',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, readRoles)
    await requireAssessment(organisationId, assessmentId)
    const [tasks, decisionAsks] = await Promise.all([
      pool.query(
        `SELECT id, 'task' AS kind, task AS text, opportunity_id AS "opportunityId",
           owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
           due_date AS "dueDate", source, source_artifact_id AS "sourceArtifactId",
           outcome_notes AS outcome, version, created_at AS "createdAt", updated_at AS "updatedAt"
         FROM assessment_preparation_tasks
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY status, due_date NULLS LAST, created_at`,
        [organisationId, assessmentId],
      ),
      pool.query(
        `SELECT id, 'decision_ask' AS kind, ask AS text, NULL::uuid AS "opportunityId",
           owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
           due_date AS "dueDate", source, source_artifact_id AS "sourceArtifactId",
           response AS outcome, version, created_at AS "createdAt", updated_at AS "updatedAt"
         FROM assessment_decision_asks
         WHERE organisation_id = $1 AND assessment_id = $2
         ORDER BY status, due_date NULLS LAST, created_at`,
        [organisationId, assessmentId],
      ),
    ])
    response.json({ asks: [...tasks.rows, ...decisionAsks.rows] })
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/collaboration/participant-asks',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = participantAskSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, writeRoles)
    await requireAssessment(organisationId, assessmentId)
    await Promise.all([
      requireMemberReference(organisationId, input.ownerUserId),
      requireOpportunityReference(organisationId, assessmentId, input.opportunityId),
      requireSourceArtifactReference(organisationId, assessmentId, input.sourceArtifactId),
    ])
    const ask = await withTransaction(async (client) => {
      const result = input.kind === 'task'
        ? await client.query(
            `INSERT INTO assessment_preparation_tasks
              (organisation_id, assessment_id, opportunity_id, task, owner_user_id,
               owner_label, status, due_date, source, source_artifact_id, created_by, updated_by)
             VALUES ($1,$2,$3,$4,$5,$6,'open',$7,'collaboration',$8,$9,$9)
             RETURNING id, 'task' AS kind, task AS text, opportunity_id AS "opportunityId",
               owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
               due_date AS "dueDate", source, source_artifact_id AS "sourceArtifactId",
               outcome_notes AS outcome, version, created_at AS "createdAt", updated_at AS "updatedAt"`,
            [
              organisationId,
              assessmentId,
              input.opportunityId ?? null,
              input.text,
              input.ownerUserId ?? null,
              input.ownerLabel,
              input.dueDate ?? null,
              input.sourceArtifactId ?? null,
              auth.user.id,
            ],
          )
        : await client.query(
            `INSERT INTO assessment_decision_asks
              (organisation_id, assessment_id, ask, owner_user_id, owner_label,
               status, due_date, source, source_artifact_id, created_by, updated_by)
             VALUES ($1,$2,$3,$4,$5,'open',$6,'collaboration',$7,$8,$8)
             RETURNING id, 'decision_ask' AS kind, ask AS text, NULL::uuid AS "opportunityId",
               owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
               due_date AS "dueDate", source, source_artifact_id AS "sourceArtifactId",
               response AS outcome, version, created_at AS "createdAt", updated_at AS "updatedAt"`,
            [
              organisationId,
              assessmentId,
              input.text,
              input.ownerUserId ?? null,
              input.ownerLabel,
              input.dueDate ?? null,
              input.sourceArtifactId ?? null,
              auth.user.id,
            ],
          )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'participant_ask.created', $3, $4, $5::jsonb)`,
        [
          organisationId,
          auth.user.id,
          input.kind,
          result.rows[0].id,
          JSON.stringify({ assessmentId, sourceArtifactId: input.sourceArtifactId ?? null }),
        ],
      )
      return result.rows[0]
    })
    response.status(201).json({ ask })
  }),
)

router.patch(
  '/organisations/:organisationId/assessments/:assessmentId/collaboration/participant-asks/:kind/:askId/outcome',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const kind = z.enum(['task', 'decision_ask']).parse(request.params.kind)
    const askId = uuidSchema.parse(request.params.askId)
    const input = participantAskOutcomeSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, writeRoles)
    await requireAssessment(organisationId, assessmentId)
    await requireSourceArtifactReference(organisationId, assessmentId, input.sourceArtifactId)
    if (kind === 'task' && !['open', 'in_progress', 'blocked', 'complete', 'cancelled'].includes(input.status)) {
      throw new AppError(400, 'invalid_task_status', 'Invalid task outcome status')
    }
    if (kind === 'decision_ask' && !['open', 'decided', 'deferred', 'cancelled'].includes(input.status)) {
      throw new AppError(400, 'invalid_decision_ask_status', 'Invalid decision ask outcome status')
    }
    const ask = await withTransaction(async (client) => {
      const result = kind === 'task'
        ? await client.query(
            `UPDATE assessment_preparation_tasks
             SET status=$1, outcome_notes=$2, source_artifact_id=COALESCE($3, source_artifact_id),
               version=version+1, updated_by=$4, updated_at=now()
             WHERE id=$5 AND organisation_id=$6 AND assessment_id=$7 AND version=$8
             RETURNING id, 'task' AS kind, task AS text, opportunity_id AS "opportunityId",
               owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
               due_date AS "dueDate", source, source_artifact_id AS "sourceArtifactId",
               outcome_notes AS outcome, version, created_at AS "createdAt", updated_at AS "updatedAt"`,
            [input.status, input.outcome, input.sourceArtifactId ?? null, auth.user.id, askId, organisationId, assessmentId, input.expectedVersion],
          )
        : await client.query(
            `UPDATE assessment_decision_asks
             SET status=$1, response=$2, source_artifact_id=COALESCE($3, source_artifact_id),
               version=version+1, updated_by=$4, updated_at=now()
             WHERE id=$5 AND organisation_id=$6 AND assessment_id=$7 AND version=$8
             RETURNING id, 'decision_ask' AS kind, ask AS text, NULL::uuid AS "opportunityId",
               owner_user_id AS "ownerUserId", owner_label AS "ownerLabel", status,
               due_date AS "dueDate", source, source_artifact_id AS "sourceArtifactId",
               response AS outcome, version, created_at AS "createdAt", updated_at AS "updatedAt"`,
            [input.status, input.outcome, input.sourceArtifactId ?? null, auth.user.id, askId, organisationId, assessmentId, input.expectedVersion],
          )
      if (!result.rowCount) {
        throw new AppError(409, 'version_conflict', 'Participant ask changed elsewhere')
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'participant_ask.outcome_recorded', $3, $4, $5::jsonb)`,
        [
          organisationId,
          auth.user.id,
          kind,
          askId,
          JSON.stringify({ assessmentId, status: input.status, sourceArtifactId: input.sourceArtifactId ?? null }),
        ],
      )
      return result.rows[0]
    })
    response.json({ ask })
  }),
)

export const collaborationRouter = router
