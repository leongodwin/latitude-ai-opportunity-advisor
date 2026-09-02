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
const writableRoles = ['owner', 'admin', 'consultant'] as const

const itemSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  kind: z.enum(['function', 'role', 'process', 'activity']),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).default(''),
  metadata: z.record(z.string(), z.unknown()).default({}),
  sortOrder: z.number().int().min(-10000).max(10000).default(0),
})

const updateItemSchema = itemSchema.partial().extend({
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => Object.keys(value).some((key) => key !== 'expectedVersion'),
  { message: 'At least one knowledge field must be updated' },
)

async function validateHierarchy(
  organisationId: string,
  parentId: string | null | undefined,
  kind: z.infer<typeof itemSchema>['kind'],
) {
  if (kind === 'function') {
    if (parentId) {
      throw new AppError(
        400,
        'invalid_parent',
        'Functions must be top-level knowledge items',
      )
    }
    return
  }
  if (!parentId) {
    throw new AppError(
      400,
      'invalid_parent',
      `${kind === 'activity' ? 'Activities' : 'Roles and processes'} require a parent`,
    )
  }
  const parent = await pool.query<{ kind: string }>(
    `SELECT kind FROM knowledge_items
     WHERE id = $1 AND organisation_id = $2 AND status = $3`,
    [parentId, organisationId, 'active'],
  )
  if (!parent.rowCount) {
    throw new AppError(400, 'invalid_parent', 'Knowledge parent was not found')
  }
  const expectedParentKind = kind === 'activity' ? 'process' : 'function'
  if (parent.rows[0].kind !== expectedParentKind) {
    throw new AppError(
      400,
      'invalid_parent',
      `${kind} items must sit beneath a ${expectedParentKind}`,
    )
  }
}

router.use(authenticate)

router.get(
  '/organisations/:organisationId/knowledge',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant', 'viewer',
    ])
    const result = await pool.query(
      `SELECT
         id, parent_id AS "parentId", kind, name, description, metadata,
         sort_order AS "sortOrder", version, created_at AS "createdAt",
         updated_at AS "updatedAt"
       FROM knowledge_items
       WHERE organisation_id = $1 AND status = 'active'
       ORDER BY sort_order, name`,
      [organisationId],
    )
    response.json({ items: result.rows })
  }),
)

router.post(
  '/organisations/:organisationId/knowledge',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = itemSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [...writableRoles])
    await validateHierarchy(organisationId, input.parentId, input.kind)

    const result = await withTransaction(async (client) => {
      const created = await client.query(
        `INSERT INTO knowledge_items
          (organisation_id, parent_id, kind, name, description, metadata,
           sort_order, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $8)
         RETURNING
           id, parent_id AS "parentId", kind, name, description, metadata,
           sort_order AS "sortOrder", version, created_at AS "createdAt",
           updated_at AS "updatedAt"`,
        [
          organisationId,
          input.parentId ?? null,
          input.kind,
          input.name,
          input.description,
          JSON.stringify(input.metadata),
          input.sortOrder,
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'knowledge.created', 'knowledge_item', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({ kind: input.kind, name: input.name }),
        ],
      )
      return created.rows[0]
    })
    response.status(201).json({ item: result })
  }),
)

router.patch(
  '/organisations/:organisationId/knowledge/:itemId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const itemId = uuidSchema.parse(request.params.itemId)
    const input = updateItemSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [...writableRoles])
    const current = await pool.query<{
      parent_id: string | null
      kind: z.infer<typeof itemSchema>['kind']
    }>(
      `SELECT parent_id, kind FROM knowledge_items
       WHERE id = $1 AND organisation_id = $2 AND status = 'active'`,
      [itemId, organisationId],
    )
    if (!current.rowCount) {
      throw new AppError(404, 'knowledge_not_found', 'Knowledge item not found')
    }
    await validateHierarchy(
      organisationId,
      input.parentId !== undefined
        ? input.parentId
        : current.rows[0].parent_id,
      input.kind ?? current.rows[0].kind,
    )
    if (input.parentId === itemId) {
      throw new AppError(400, 'invalid_parent', 'An item cannot be its own parent')
    }
    if (input.parentId) {
      const cycle = await pool.query(
        `WITH RECURSIVE descendants AS (
           SELECT id FROM knowledge_items
           WHERE parent_id = $1 AND organisation_id = $2
           UNION ALL
           SELECT child.id
           FROM knowledge_items child
           JOIN descendants parent ON child.parent_id = parent.id
           WHERE child.organisation_id = $2
         )
         SELECT 1 FROM descendants WHERE id = $3`,
        [itemId, organisationId, input.parentId],
      )
      if (cycle.rowCount) {
        throw new AppError(
          400,
          'invalid_parent',
          'A knowledge item cannot be moved beneath one of its children',
        )
      }
    }

    const item = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE knowledge_items
         SET
           parent_id = CASE WHEN $1::boolean THEN $2::uuid ELSE parent_id END,
           kind = COALESCE($3, kind),
           name = COALESCE($4, name),
           description = COALESCE($5, description),
           metadata = COALESCE($6::jsonb, metadata),
           sort_order = COALESCE($7, sort_order),
           updated_by = $8,
           version = version + 1,
           updated_at = now()
         WHERE id = $9 AND organisation_id = $10 AND status = 'active'
           AND version = $11
         RETURNING
           id, parent_id AS "parentId", kind, name, description, metadata,
           sort_order AS "sortOrder", version, created_at AS "createdAt",
           updated_at AS "updatedAt"`,
        [
          input.parentId !== undefined,
          input.parentId ?? null,
          input.kind ?? null,
          input.name ?? null,
          input.description ?? null,
          input.metadata === undefined ? null : JSON.stringify(input.metadata),
          input.sortOrder ?? null,
          auth.user.id,
          itemId,
          organisationId,
          input.expectedVersion,
        ],
      )
      if (!updated.rowCount) {
        const exists = await client.query(
          'SELECT 1 FROM knowledge_items WHERE id = $1 AND organisation_id = $2',
          [itemId, organisationId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'knowledge_not_found', 'Knowledge item not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This knowledge item changed elsewhere. Refresh before saving again.',
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'knowledge.updated', 'knowledge_item', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          itemId,
          JSON.stringify({
            fields: Object.keys(input).filter((key) => key !== 'expectedVersion'),
            fromVersion: input.expectedVersion,
          }),
        ],
      )
      return updated.rows[0]
    })
    response.json({ item })
  }),
)

router.delete(
  '/organisations/:organisationId/knowledge/:itemId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const itemId = uuidSchema.parse(request.params.itemId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [...writableRoles])
    await withTransaction(async (client) => {
      const archived = await client.query(
        `UPDATE knowledge_items
         SET status = 'archived', updated_by = $1, updated_at = now()
         WHERE id = $2 AND organisation_id = $3 AND status = 'active'
         RETURNING id`,
        [auth.user.id, itemId, organisationId],
      )
      if (!archived.rowCount) {
        throw new AppError(404, 'knowledge_not_found', 'Knowledge item not found')
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id)
         VALUES ($1, $2, 'knowledge.archived', 'knowledge_item', $3)`,
        [organisationId, auth.user.id, itemId],
      )
    })
    response.status(204).send()
  }),
)

export const knowledgeRouter = router
