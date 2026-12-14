import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { buildOpportunityStarterPack } from '../lib/opportunity-starter-pack.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import {
  requestDiscoverySuggestions,
  requireOpenRouterEnabled,
} from '../services/openrouter.ts'
import {
  beginIdempotentOperation,
  completeIdempotentOperation,
  stableInputHash,
} from '../services/workflow-policy.ts'
import type { AuthenticatedRequest, MembershipRole } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const writableRoles: MembershipRole[] = [
  'owner',
  'admin',
  'consultant',
  'participant',
]

const discoverySchema = z.object({
  kind: z.enum(['function', 'role', 'use_case']),
  functionId: z.string().trim().min(2).max(120),
  roleId: z.string().trim().min(2).max(120),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000),
  pattern: z.string().trim().max(500).default(''),
  suggestedQuestion: z.string().trim().max(500).default(''),
  opportunityType: z.enum(['AI', 'Automation', 'AI + Automation']).nullable(),
  status: z.enum(['selected', 'dismissed']),
  notes: z.string().trim().max(2000).default(''),
  expectedVersion: z.number().int().positive().nullable().optional(),
})
const discoverySuggestionsInputSchema = z.object({
  functionId: z.string().trim().min(2).max(120),
  functionName: z.string().trim().min(2).max(160),
  functionDescription: z.string().trim().max(500),
  roleName: z.string().trim().min(2).max(160),
  roleDescription: z.string().trim().min(2).max(1000),
})
const roleSuggestionBatchSchema = z.object({
  operationId: z.string().trim().min(8).max(120),
  role: discoverySchema.extend({
    templateId: z.string().trim().min(2).max(160),
    kind: z.literal('role').default('role'),
    status: z.enum(['selected', 'dismissed']).default('selected'),
  }),
  suggestions: z.array(discoverySchema.extend({
    templateId: z.string().trim().min(2).max(160),
    kind: z.literal('use_case').default('use_case'),
  })).min(1).max(50),
})
const discoverySuggestionsLimiter = rateLimit({
  windowMs: 60_000,
  limit: 8,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: {
      code: 'ai_rate_limited',
      message: 'The discovery suggestion limit has been reached. Try again shortly.',
    },
  },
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

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/discovery/suggestions',
  discoverySuggestionsLimiter,
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = discoverySuggestionsInputSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await assertAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      writableRoles,
    )
    await requireOpenRouterEnabled(organisationId)

    const knowledge = await pool.query(
      `SELECT kind, name, description
       FROM knowledge_items
       WHERE organisation_id = $1 AND status = 'active'
       ORDER BY sort_order, name
       LIMIT 80`,
      [organisationId],
    )
    const generated = await requestDiscoverySuggestions(
      input.functionName,
      input.functionDescription,
      input.roleName,
      input.roleDescription,
      knowledge.rows,
    )
    await pool.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'discovery.suggestions_generated', 'assessment', $3, $4::jsonb)`,
      [
        organisationId,
        auth.user.id,
        assessmentId,
        JSON.stringify({
          functionId: input.functionId,
          roleName: input.roleName,
          model: generated.model,
          suggestionCount: generated.result.suggestions.length,
        }),
      ],
    )
    response.json(generated)
  }),
)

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
         suggested_question AS "suggestedQuestion",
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

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/discovery/:discoveryItemId/opportunity-starter-pack',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const discoveryItemId = uuidSchema.parse(request.params.discoveryItemId)
    const auth = (request as AuthenticatedRequest).auth
    await assertAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      writableRoles,
    )
    const discovery = await pool.query<{
      name: string
      description: string
      pattern: string
      opportunity_type: 'AI' | 'Automation' | 'AI + Automation' | null
      suggested_question: string
    }>(
      `SELECT name, description, pattern, opportunity_type, suggested_question
       FROM assessment_discovery_items
       WHERE id = $1 AND organisation_id = $2 AND assessment_id = $3
         AND kind = 'use_case' AND status = 'selected'`,
      [discoveryItemId, organisationId, assessmentId],
    )
    if (!discovery.rowCount) {
      throw new AppError(
        400,
        'invalid_discovery_item',
        'A selected discovery use case is required',
      )
    }
    const source = discovery.rows[0]
    const draft = buildOpportunityStarterPack({
      name: source.name,
      description: source.description,
      pattern: source.pattern,
      opportunityType: source.opportunity_type,
      suggestedQuestion: source.suggested_question,
    })
    response.json({ draft })
  }),
)

const bulkStarterPackSchema = z.object({
  discoveryItemIds: z.array(uuidSchema).min(1).max(50),
})

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/discovery/opportunity-starter-packs/bulk',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = bulkStarterPackSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await assertAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      writableRoles,
    )
    const discoveryItems = await pool.query<{
      id: string
      name: string
      description: string
      pattern: string
      opportunity_type: 'AI' | 'Automation' | 'AI + Automation' | null
      suggested_question: string
    }>(
      `SELECT id, name, description, pattern, opportunity_type, suggested_question
       FROM assessment_discovery_items
       WHERE organisation_id = $1 AND assessment_id = $2
         AND kind = 'use_case' AND status = 'selected'
         AND id = ANY($3::uuid[])`,
      [organisationId, assessmentId, input.discoveryItemIds],
    )
    const found = new Map(discoveryItems.rows.map((row) => [row.id, row]))
    const drafts = input.discoveryItemIds
      .filter((id) => found.has(id))
      .map((discoveryItemId) => {
        const source = found.get(discoveryItemId)!
        return {
          discoveryItemId,
          name: source.name,
          draft: buildOpportunityStarterPack({
            name: source.name,
            description: source.description,
            pattern: source.pattern,
            opportunityType: source.opportunity_type,
            suggestedQuestion: source.suggested_question,
          }),
        }
      })
    const skipped = input.discoveryItemIds
      .filter((id) => !found.has(id))
      .map((discoveryItemId) => ({
        discoveryItemId,
        reason: 'This discovery item is not a currently selected use case',
      }))
    response.json({ drafts, skipped })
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
        input.suggestedQuestion,
        input.opportunityType,
        input.status,
        input.notes,
        auth.user.id,
      ]
      const result = current
        ? await client.query(
            `UPDATE assessment_discovery_items
             SET kind = $1::text, function_id = $2::text, role_id = $3::text, name = $4::text,
                 description = $5::text, pattern = $6::text, suggested_question = $7::text,
                 opportunity_type = $8::text, status = $9::text, notes = $10::text,
                 updated_by = $11::uuid,
                 version = version + 1, updated_at = now()
             WHERE id = $12::uuid
             RETURNING
               id, template_id AS "templateId", kind,
               function_id AS "functionId", role_id AS "roleId",
               name, description, pattern,
               suggested_question AS "suggestedQuestion",
               opportunity_type AS "opportunityType",
               status, notes, version,
               created_by AS "createdBy", updated_by AS "updatedBy",
               created_at AS "createdAt", updated_at AS "updatedAt"`,
            [...values.slice(3), current.id],
          )
        : await client.query(
            `INSERT INTO assessment_discovery_items
              (organisation_id, assessment_id, template_id, kind,
               function_id, role_id, name, description, pattern, suggested_question,
               opportunity_type, status, notes, created_by, updated_by)
             VALUES ($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text,
                     $7::text, $8::text, $9::text, $10::text, $11::text, $12::text,
                     $13::text, $14::uuid, $14::uuid)
             RETURNING
               id, template_id AS "templateId", kind,
               function_id AS "functionId", role_id AS "roleId",
               name, description, pattern,
              suggested_question AS "suggestedQuestion",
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

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/discovery/role-suggestions/batch',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const input = roleSuggestionBatchSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await assertAssessmentAccess(
      organisationId,
      assessmentId,
      auth.user.id,
      writableRoles,
    )

    const result = await withTransaction(async (client) => {
      const idempotency = await beginIdempotentOperation<{
        operationId: string
        role: unknown
        suggestions: unknown[]
      }>(client, {
        organisationId,
        assessmentId,
        operationId: input.operationId,
        operationType: 'discovery.role_suggestions_batch',
        inputHash: stableInputHash(input),
      })
      if (idempotency.status === 'replayed' && idempotency.result) {
        return { ...idempotency.result, replayed: true }
      }

      const upsert = async (
        templateId: string,
        item: z.infer<typeof discoverySchema>,
      ) => {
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
          item.expectedVersion !== null &&
          item.expectedVersion !== undefined &&
          item.expectedVersion !== current.version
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
          item.kind,
          item.functionId,
          item.roleId,
          item.name,
          item.description,
          item.pattern,
          item.suggestedQuestion,
          item.opportunityType,
          item.status,
          item.notes,
          auth.user.id,
        ]
        return current
          ? (await client.query(
              `UPDATE assessment_discovery_items
               SET kind = $1::text, function_id = $2::text, role_id = $3::text, name = $4::text,
                   description = $5::text, pattern = $6::text, suggested_question = $7::text,
                   opportunity_type = $8::text, status = $9::text, notes = $10::text,
                   updated_by = $11::uuid, version = version + 1, updated_at = now()
               WHERE id = $12::uuid
               RETURNING
                 id, template_id AS "templateId", kind,
                 function_id AS "functionId", role_id AS "roleId",
                 name, description, pattern,
                 suggested_question AS "suggestedQuestion",
                 opportunity_type AS "opportunityType",
                 status, notes, version,
                 created_by AS "createdBy", updated_by AS "updatedBy",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
              [...values.slice(3), current.id],
            )).rows[0]
          : (await client.query(
              `INSERT INTO assessment_discovery_items
                (organisation_id, assessment_id, template_id, kind,
                 function_id, role_id, name, description, pattern, suggested_question,
                 opportunity_type, status, notes, created_by, updated_by)
               VALUES ($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text,
                       $7::text, $8::text, $9::text, $10::text, $11::text, $12::text,
                       $13::text, $14::uuid, $14::uuid)
               RETURNING
                 id, template_id AS "templateId", kind,
                 function_id AS "functionId", role_id AS "roleId",
                 name, description, pattern,
                 suggested_question AS "suggestedQuestion",
                 opportunity_type AS "opportunityType",
                 status, notes, version,
                 created_by AS "createdBy", updated_by AS "updatedBy",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
              values,
            )).rows[0]
      }

      const role = await upsert(input.role.templateId, input.role)
      const suggestions = []
      for (const suggestion of input.suggestions) {
        suggestions.push(await upsert(suggestion.templateId, suggestion))
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'discovery.role_suggestions_batch', 'assessment', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          assessmentId,
          JSON.stringify({
            operationId: input.operationId,
            roleTemplateId: input.role.templateId,
            suggestionCount: suggestions.length,
          }),
        ],
      )
      const payload = { operationId: input.operationId, role, suggestions, replayed: false }
      await completeIdempotentOperation(client, {
        organisationId,
        assessmentId,
        operationId: input.operationId,
        operationType: 'discovery.role_suggestions_batch',
        responsePayload: payload,
      })
      return payload
    })

    response.status(result.replayed ? 200 : 201).json(result)
  }),
)

export const discoveryRouter = router
