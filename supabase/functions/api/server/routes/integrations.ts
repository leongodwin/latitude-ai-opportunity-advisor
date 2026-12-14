import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import { openRouterStatus } from '../services/openrouter.ts'
import type { AuthenticatedRequest } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const connectionSchema = z.object({
  enabled: z.boolean(),
})

router.use(authenticate)

router.get(
  '/organisations/:organisationId/integrations',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant', 'viewer',
    ])
    const connection = await pool.query<{
      status: 'active' | 'disabled' | 'error'
      last_checked_at: Date | null
      last_error: string | null
    }>(
      `SELECT status, last_checked_at, last_error
       FROM integration_connections
       WHERE organisation_id = $1 AND provider = 'openrouter'`,
      [organisationId],
    )
    const runtime = openRouterStatus()
    response.json({
      integrations: [
        {
          provider: 'openrouter',
          label: 'OpenRouter',
          available: runtime.configured,
          enabled: connection.rows[0]?.status === 'active',
          status: connection.rows[0]?.status ?? 'disabled',
          model: runtime.model,
          fallbackModels: runtime.fallbackModels,
          lastCheckedAt: connection.rows[0]?.last_checked_at ?? null,
          lastError: connection.rows[0]?.last_error ?? null,
        },
      ],
    })
  }),
)

router.put(
  '/organisations/:organisationId/integrations/openrouter',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = connectionSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin',
    ])
    const runtime = openRouterStatus()
    if (input.enabled && !runtime.configured) {
      response.status(503).json({
        error: {
          code: 'ai_not_configured',
          message: 'OpenRouter runtime credentials are not configured',
        },
      })
      return
    }

    const connection = await withTransaction(async (client) => {
      const updated = await client.query(
        `INSERT INTO integration_connections
          (organisation_id, provider, status, settings, last_checked_at,
           created_by, updated_by)
         VALUES ($1, 'openrouter', $2, $3::jsonb, now(), $4, $4)
         ON CONFLICT (organisation_id, provider)
         DO UPDATE SET status = EXCLUDED.status, settings = EXCLUDED.settings,
           last_checked_at = now(), last_error = NULL, updated_by = $4,
           updated_at = now()
         RETURNING status, last_checked_at AS "lastCheckedAt"`,
        [
          organisationId,
          input.enabled ? 'active' : 'disabled',
          JSON.stringify({
            model: runtime.model,
            fallbackModels: runtime.fallbackModels,
          }),
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, metadata)
         VALUES ($1, $2, $3, 'integration', $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          input.enabled ? 'integration.enabled' : 'integration.disabled',
          JSON.stringify({ provider: 'openrouter' }),
        ],
      )
      return updated.rows[0]
    })
    response.json({ connection })
  }),
)

export const integrationRouter = router
