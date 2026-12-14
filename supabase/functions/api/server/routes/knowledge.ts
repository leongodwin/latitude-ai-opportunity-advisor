import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { planStarterPackActivities } from '../lib/process-starter-pack.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import type { AuthenticatedRequest } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const writableRoles = ['owner', 'admin', 'consultant'] as const

const itemSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  kind: z.enum(['function', 'role', 'process', 'activity']),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).default(''),
  metadata: z.record(z.string(), z.unknown()).default({}),
  sortOrder: z.number().int().min(-10000).max(10000).optional(),
})

const updateItemSchema = itemSchema.partial().extend({
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => Object.keys(value).some((key) => key !== 'expectedVersion'),
  { message: 'At least one knowledge field must be updated' },
)

const starterPackActivitySchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).default(''),
})
const createItemSchema = itemSchema.extend({
  assessmentId: uuidSchema.optional(),
})
const processStarterPackSchema = z.object({
  parentId: uuidSchema,
  assessmentId: uuidSchema.optional(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).default(''),
  metadata: z.record(z.string(), z.unknown()).default({}),
  activities: z.array(starterPackActivitySchema).max(20).default([]),
})

async function validateAssessment(
  organisationId: string,
  assessmentId: string | undefined,
) {
  if (!assessmentId) return
  const assessment = await pool.query(
    `SELECT 1 FROM assessments WHERE id = $1 AND organisation_id = $2`,
    [assessmentId, organisationId],
  )
  if (!assessment.rowCount) {
    throw new AppError(400, 'invalid_assessment', 'Assessment not found')
  }
}

async function linkKnowledgeItem(
  client: { query: <R extends import('pg').QueryResultRow = import('pg').QueryResultRow>(text: string, values?: readonly unknown[]) => Promise<import('pg').QueryResult<R>> },
  organisationId: string,
  assessmentId: string | undefined,
  knowledgeItemId: string,
  userId: string,
) {
  if (!assessmentId) return
  await client.query(
    `INSERT INTO assessment_knowledge_items
      (organisation_id, assessment_id, knowledge_item_id, created_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (assessment_id, knowledge_item_id) DO NOTHING`,
    [organisationId, assessmentId, knowledgeItemId, userId],
  )
}

async function createStarterValidation(
  client: { query: <R extends import('pg').QueryResultRow = import('pg').QueryResultRow>(text: string, values?: readonly unknown[]) => Promise<import('pg').QueryResult<R>> },
  organisationId: string,
  assessmentId: string | undefined,
  knowledgeItemId: string,
  subjectType: 'process' | 'activity',
  itemName: string,
  question: string,
  userId: string,
) {
  if (!assessmentId) return
  await client.query(
    `INSERT INTO assessment_validation_records
      (organisation_id, assessment_id, knowledge_item_id, subject_type,
       question, response, outcome, evidence_type, source_reference,
       confidence, provenance, status, created_by, updated_by)
     SELECT $1, $2, $3, $4, $5, $6, 'review', 'assumption', $7,
            'unverified', 'assumption', 'open', $8, $8
     WHERE NOT EXISTS (
       SELECT 1 FROM assessment_validation_records
       WHERE assessment_id = $2 AND knowledge_item_id = $3
         AND status <> 'superseded'
     )`,
    [
      organisationId,
      assessmentId,
      knowledgeItemId,
      subjectType,
      question,
      `Starter pack draft for ${itemName}; confirm with the process owner.`,
      `Process starter pack: ${itemName}`,
      userId,
    ],
  )
}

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
    const assessmentId = request.query.assessmentId
      ? uuidSchema.parse(request.query.assessmentId)
      : undefined
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant', 'viewer',
    ])
    await validateAssessment(organisationId, assessmentId)
    const result = await pool.query(
      `SELECT
         id, parent_id AS "parentId", kind, name, description, metadata,
         sort_order AS "sortOrder", version, created_at AS "createdAt",
         updated_at AS "updatedAt"
       FROM knowledge_items
       WHERE organisation_id = $1 AND status = 'active'
         AND (
           $2::uuid IS NULL
           OR knowledge_items.kind = 'function'
           OR EXISTS (
             SELECT 1 FROM assessment_knowledge_items scoped
             WHERE scoped.organisation_id = $1
               AND scoped.assessment_id = $2
               AND scoped.knowledge_item_id = knowledge_items.id
           )
         )
       ORDER BY sort_order, CASE WHEN kind <> 'activity' THEN name END, created_at, id`,
      [organisationId, assessmentId ?? null],
    )
    response.json({ items: result.rows })
  }),
)

router.post(
  '/organisations/:organisationId/knowledge',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = createItemSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [...writableRoles])
    await validateAssessment(organisationId, input.assessmentId)
    await validateHierarchy(organisationId, input.parentId, input.kind)

    const result = await withTransaction(async (client) => {
      let sortOrder = input.sortOrder
      if (input.kind === 'activity' && sortOrder === undefined) {
        // Serialise with process pack writes before reading the last position.
        await client.query('SELECT id FROM knowledge_items WHERE organisation_id=$1 AND id=$2 FOR UPDATE',
          [organisationId, input.parentId])
        const next = await client.query<{ position: number }>(
          `SELECT COALESCE(MAX(sort_order), 0) + 1 AS position FROM knowledge_items
           WHERE organisation_id=$1 AND parent_id=$2 AND kind='activity' AND status='active'`,
          [organisationId, input.parentId],
        )
        sortOrder = next.rows[0].position
      }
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
          sortOrder ?? 0,
          auth.user.id,
        ],
      )
      await linkKnowledgeItem(
        client,
        organisationId,
        input.assessmentId,
        created.rows[0].id,
        auth.user.id,
      )
      if (input.kind === 'process' || input.kind === 'activity') {
        await createStarterValidation(
          client,
          organisationId,
          input.assessmentId,
          created.rows[0].id,
          input.kind,
          input.name,
          `Confirm the current state, owner and evidence for ${input.name}.`,
          auth.user.id,
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'knowledge.created', 'knowledge_item', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({
            kind: input.kind,
            name: input.name,
            assessmentId: input.assessmentId ?? null,
          }),
        ],
      )
      return created.rows[0]
    })
    response.status(201).json({ item: result })
  }),
)

const knowledgeItemSelect = `
  id, parent_id AS "parentId", kind, name, description, metadata,
  sort_order AS "sortOrder", version, created_at AS "createdAt",
  updated_at AS "updatedAt"`

router.post(
  '/organisations/:organisationId/knowledge/process-starter-packs',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = processStarterPackSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [...writableRoles])
    await validateAssessment(organisationId, input.assessmentId)
    await validateHierarchy(organisationId, input.parentId, 'process')

    const result = await withTransaction(async (client) => {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        [`${organisationId}:${input.parentId}:${input.name.toLowerCase()}`],
      )
      const existingProcess = await client.query<{
        id: string
        parentId: string
        kind: string
        name: string
        description: string
        metadata: Record<string, unknown>
        sortOrder: number
        version: number
        createdAt: string
        updatedAt: string
      }>(
        `SELECT ${knowledgeItemSelect}
         FROM knowledge_items
         WHERE organisation_id = $1 AND parent_id = $2 AND kind = 'process'
           AND status = 'active' AND lower(name) = lower($3)
         FOR UPDATE`,
        [organisationId, input.parentId, input.name],
      )

      let process = existingProcess.rows[0]
      const wasExisting = Boolean(process)
      if (!process) {
        const created = await client.query(
          `INSERT INTO knowledge_items
            (organisation_id, parent_id, kind, name, description, metadata,
             created_by, updated_by)
           VALUES ($1, $2, 'process', $3, $4, $5::jsonb, $6, $6)
           RETURNING ${knowledgeItemSelect}`,
          [
            organisationId,
            input.parentId,
            input.name,
            input.description,
            JSON.stringify(input.metadata),
            auth.user.id,
          ],
        )
        process = created.rows[0]
        await linkKnowledgeItem(
          client,
          organisationId,
          input.assessmentId,
          process.id,
          auth.user.id,
        )
        await createStarterValidation(
          client,
          organisationId,
          input.assessmentId,
          process.id,
          'process',
          process.name,
          `Confirm the current state, owner and evidence for ${process.name}.`,
          auth.user.id,
        )
      } else {
        await linkKnowledgeItem(
          client,
          organisationId,
          input.assessmentId,
          process.id,
          auth.user.id,
        )
        await createStarterValidation(
          client,
          organisationId,
          input.assessmentId,
          process.id,
          'process',
          process.name,
          `Confirm the current state, owner and evidence for ${process.name}.`,
          auth.user.id,
        )
      }

      const existingActivities = await client.query<{ id: string; name: string; sortOrder: number }>(
        `SELECT id, name, sort_order AS "sortOrder" FROM knowledge_items
         WHERE organisation_id = $1 AND parent_id = $2 AND kind = 'activity'
           AND status = 'active' ORDER BY sort_order, created_at, id`,
        [organisationId, process.id],
      )
      const plan = planStarterPackActivities(input.activities, existingActivities.rows)

      const createdActivities: Array<Record<string, unknown>> = []
      for (const activity of plan.toCreate) {
        const createdActivity = await client.query(
          `INSERT INTO knowledge_items
            (organisation_id, parent_id, kind, name, description, sort_order, created_by, updated_by)
           VALUES ($1, $2, 'activity', $3, $4, $5, $6, $6)
           RETURNING ${knowledgeItemSelect}`,
          [
            organisationId,
            process.id,
            activity.name,
            activity.description ?? '',
            activity.sortOrder,
            auth.user.id,
          ],
        )
        createdActivities.push(createdActivity.rows[0])
        await linkKnowledgeItem(
          client,
          organisationId,
          input.assessmentId,
          createdActivity.rows[0].id,
          auth.user.id,
        )
        await createStarterValidation(
          client,
          organisationId,
          input.assessmentId,
          createdActivity.rows[0].id,
          'activity',
          activity.name,
          `Confirm how "${activity.name}" is performed and what evidence supports it.`,
          auth.user.id,
        )
      }
      if (input.assessmentId && existingActivities.rows.length) {
        for (const activity of existingActivities.rows) {
          await linkKnowledgeItem(
            client,
            organisationId,
            input.assessmentId,
            activity.id,
            auth.user.id,
          )
          await createStarterValidation(
            client,
            organisationId,
            input.assessmentId,
            activity.id,
            'activity',
            activity.name,
            `Confirm how "${activity.name}" is performed and what evidence supports it.`,
            auth.user.id,
          )
        }
      }

      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'knowledge.starter_pack_applied', 'knowledge_item', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          process.id,
          JSON.stringify({
            processName: input.name,
            wasExisting,
            activitiesCreated: createdActivities.length,
            activitiesAlreadyPresent: plan.alreadyPresent,
            assessmentId: input.assessmentId ?? null,
          }),
        ],
      )

      return {
        process,
        activitiesCreated: createdActivities,
        activitiesAlreadyPresent: plan.alreadyPresent,
        wasExisting,
      }
    })
    response.status(result.wasExisting && !result.activitiesCreated.length ? 200 : 201).json(result)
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
