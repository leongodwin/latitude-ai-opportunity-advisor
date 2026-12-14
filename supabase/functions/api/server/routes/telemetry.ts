import { Router } from 'express'
import { z } from 'zod'
import { pool, withTransaction } from '../db.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import type { AuthenticatedRequest } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const updateSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  localWorkflowPilotEnabled: z.boolean().optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
  consentGranted: z.boolean().optional(),
}).refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one telemetry setting must be updated' },
)

const settingsSelect = `
  enabled,
  local_workflow_pilot_enabled AS "localWorkflowPilotEnabled",
  retention_days AS "retentionDays",
  consent_granted AS "consentGranted"`

function formatSettings(row?: {
  enabled: boolean
  localWorkflowPilotEnabled: boolean
  retentionDays: number
  consentGranted: boolean
}) {
  return {
    settings: {
      enabled: row?.enabled ?? false,
      localWorkflowPilotEnabled: row?.localWorkflowPilotEnabled ?? false,
      retentionDays: row?.retentionDays ?? 30,
    },
    consent: {
      granted: row?.consentGranted ?? false,
    },
  }
}

router.use(authenticate)

router.get(
  '/organisations/:organisationId/telemetry/settings',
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
    const result = await pool.query(
      `SELECT ${settingsSelect}
       FROM organisation_telemetry_settings
       WHERE organisation_id = $1`,
      [organisationId],
    )
    response.json(formatSettings(result.rows[0]))
  }),
)

router.patch(
  '/organisations/:organisationId/telemetry/settings',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = updateSettingsSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, ['owner', 'admin'])

    const settings = await withTransaction(async (client) => {
      const current = await client.query(
        `SELECT ${settingsSelect}
         FROM organisation_telemetry_settings
         WHERE organisation_id = $1
         FOR UPDATE`,
        [organisationId],
      )
      const prior = formatSettings(current.rows[0])
      const enabled = input.enabled ?? prior.settings.enabled
      const localWorkflowPilotEnabled =
        input.localWorkflowPilotEnabled ?? prior.settings.localWorkflowPilotEnabled
      const retentionDays = input.retentionDays ?? prior.settings.retentionDays
      const consentGranted = input.consentGranted ?? prior.consent.granted

      const updated = await client.query(
        `INSERT INTO organisation_telemetry_settings
          (organisation_id, enabled, local_workflow_pilot_enabled, retention_days,
           consent_granted, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (organisation_id)
         DO UPDATE SET enabled = EXCLUDED.enabled,
           local_workflow_pilot_enabled = EXCLUDED.local_workflow_pilot_enabled,
           retention_days = EXCLUDED.retention_days,
           consent_granted = EXCLUDED.consent_granted,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
         RETURNING ${settingsSelect}`,
        [
          organisationId,
          enabled,
          localWorkflowPilotEnabled,
          retentionDays,
          consentGranted,
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'telemetry.settings_updated', 'organisation', $1, $3::jsonb)`,
        [
          organisationId,
          auth.user.id,
          JSON.stringify({
            fields: Object.keys(input),
            workflowPilotEnabled: localWorkflowPilotEnabled,
            analyticsEnabled: enabled && consentGranted,
          }),
        ],
      )
      return updated.rows[0]
    })

    response.json(formatSettings(settings))
  }),
)

export const telemetryRouter = router
