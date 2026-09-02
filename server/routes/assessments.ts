import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import type { AuthenticatedRequest } from '../types'

const router = Router()
const uuidSchema = z.string().uuid()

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

export const assessmentRouter = router
