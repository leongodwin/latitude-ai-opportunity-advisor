import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import type { AuthenticatedRequest, MembershipRole } from '../types'

const router = Router()
const uuidSchema = z.string().uuid()
const writableRoles: MembershipRole[] = [
  'owner',
  'admin',
  'consultant',
  'participant',
]

const discoverySchema = z.object({
  kind: z.enum(['role', 'use_case']),
  functionId: z.string().trim().min(2).max(120),
  roleId: z.string().trim().min(2).max(120),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000),
  pattern: z.string().trim().max(500).default(''),
  opportunityType: z.enum(['AI', 'Automation', 'AI + Automation']).nullable(),
  status: z.enum(['selected', 'dismissed']),
  notes: z.string().trim().max(2000).default(''),
  expectedVersion: z.number().int().positive().nullable().optional(),
})

async function assertAssessmentAccess(
  organisationId: string,
  assessmentId: string,
  userId: string,
  roles: MembershipRole[],
) {
  await requireOrganisationRole(organisationId, userId, roles)
  const assessment = await pool.query(
    `SELECT id FROM assessments
     WHERE id = $1 AND organisation_id = $2`,
    [assessmentId, organisationId],
  )
  if (!assessment.rowCount) {
    throw new AppError(404, 'assessment_not_found', 'Assessment not found')
  }
}

router.use(authenticate)

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/discovery',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await assertAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      ['owner', 'admin', 'consultant', 'participant', 'viewer'],
    )
    const result = await pool.query(
      `SELECT
         id, template_id AS "templateId", kind,
         function_id AS "functionId", role_id AS "roleId",
         name, description, pattern,
         opportunity_type AS "opportunityType",
         status, notes, version,
         created_by AS "createdBy", updated_by AS "updatedBy",
         created_at AS "createdAt", updated_at AS "updatedAt"
       FROM assessment_discovery_items
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY updated_at DESC`,
      [organisationId, assessmentId],
    )
    response.json({ items: result.rows })
  }),
)

router.put(
  '/organisations/:organisationId/assessments/:assessmentId/discovery/:templateId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const templateId = z.string().trim().min(2).max(160).parse(request.params.templateId)
    const input = discoverySchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await assertAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      writableRoles,
    )

    const item = await withTransaction(async (client) => {
      const existing = await client.query<{ id: string; version: number }>(
        `SELECT id, version
         FROM assessment_discovery_items
         WHERE organisation_id = $1 AND assessment_id = $2 AND template_id = $3
         FOR UPDATE`,
        [organisationId, assessmentId, templateId],
      )
      const current = existing.rows[0]
      if (
        current &&
        input.expectedVersion !== null &&
        input.expectedVersion !== undefined &&
        input.expectedVersion !== current.version
      ) {
        throw new AppError(
          409,
          'version_conflict',
          'This discovery suggestion changed elsewhere. Refresh before saving again.',
        )
      }

      const values = [
        organisationId,
        assessmentId,
        templateId,
        input.kind,
        input.functionId,
        input.roleId,
        input.name,
        input.description,
        input.pattern,
        input.opportunityType,
        input.status,
        input.notes,
        auth.user.id,
      ]
      const result = current
        ? await client.query(
            `UPDATE assessment_discovery_items
             SET kind = $1::text, function_id = $2::text, role_id = $3::text, name = $4::text,
                 description = $5::text, pattern = $6::text, opportunity_type = $7::text,
                 status = $8::text, notes = $9::text, updated_by = $10::uuid,
                 version = version + 1, updated_at = now()
             WHERE id = $11::uuid
             RETURNING
               id, template_id AS "templateId", kind,
               function_id AS "functionId", role_id AS "roleId",
               name, description, pattern,
               opportunity_type AS "opportunityType",
               status, notes, version,
               created_by AS "createdBy", updated_by AS "updatedBy",
               created_at AS "createdAt", updated_at AS "updatedAt"`,
            [...values.slice(3), current.id],
          )
        : await client.query(
            `INSERT INTO assessment_discovery_items
              (organisation_id, assessment_id, template_id, kind,
               function_id, role_id, name, description, pattern,
               opportunity_type, status, notes, created_by, updated_by)
             VALUES ($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text,
                     $7::text, $8::text, $9::text, $10::text, $11::text, $12::text,
                     $13::uuid, $13::uuid)
             RETURNING
               id, template_id AS "templateId", kind,
               function_id AS "functionId", role_id AS "roleId",
               name, description, pattern,
               opportunity_type AS "opportunityType",
               status, notes, version,
               created_by AS "createdBy", updated_by AS "updatedBy",
               created_at AS "createdAt", updated_at AS "updatedAt"`,
            values,
          )

      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'discovery.updated', 'assessment_discovery', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          result.rows[0].id,
          JSON.stringify({
            templateId,
            kind: input.kind,
            status: input.status,
          }),
        ],
      )
      return result.rows[0]
    })

    response.json({ item })
  }),
)

export const discoveryRouter = router
