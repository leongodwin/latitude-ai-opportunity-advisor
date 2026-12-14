import { Router } from 'express'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { config } from '../config.ts'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { createSessionToken, hashToken } from '../lib/security.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import type { AuthenticatedRequest, MembershipRole } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const invitationSchema = z.object({
  email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  role: z.enum(['admin', 'consultant', 'participant', 'viewer']),
})
const acceptInvitationSchema = z.object({
  token: z.string().min(40).max(200),
})
const membershipRoleSchema = z.object({
  role: z.enum(['owner', 'admin', 'consultant', 'participant', 'viewer']),
})
const profileListSchema = z.array(
  z.string().trim().min(1).max(500),
).max(100)
const maturitySchema = z.number().min(1).max(5).multipleOf(0.1).nullable()
const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  industry: z.string().trim().min(1).max(160).nullable().optional(),
  employeeCount: z.number().int().positive().nullable().optional(),
  profileSummary: z.string().trim().max(4000).optional(),
  operatingModel: z.string().trim().max(4000).optional(),
  primaryLocation: z.string().trim().max(160).optional(),
  annualRevenueBand: z.string().trim().max(120).optional(),
  technologyLandscape: z.string().trim().max(4000).optional(),
  strategicPriorities: profileListSchema.optional(),
  businessConstraints: profileListSchema.optional(),
  microsoftContext: z.record(z.string(), z.unknown()).optional(),
  aiMaturity: maturitySchema.optional(),
  dataMaturity: maturitySchema.optional(),
  automationMaturity: maturitySchema.optional(),
  governanceMaturity: maturitySchema.optional(),
  maturityNotes: z.string().trim().max(4000).optional(),
  expectedVersion: z.number().int().positive(),
}).refine(
  (value) => Object.keys(value).some((key) => key !== 'expectedVersion'),
  { message: 'At least one organisation profile field must be updated' },
)

const profileSelect = `
  id, name, slug::text, industry, employee_count AS "employeeCount",
  profile_summary AS "profileSummary", operating_model AS "operatingModel",
  primary_location AS "primaryLocation",
  annual_revenue_band AS "annualRevenueBand",
  technology_landscape AS "technologyLandscape",
  strategic_priorities AS "strategicPriorities",
  business_constraints AS "businessConstraints",
  microsoft_context AS "microsoftContext",
  ai_maturity::float8 AS "aiMaturity",
  data_maturity::float8 AS "dataMaturity",
  automation_maturity::float8 AS "automationMaturity",
  governance_maturity::float8 AS "governanceMaturity",
  maturity_notes AS "maturityNotes", profile_version AS "profileVersion",
  profile_version AS "version",
  profile_updated_by AS "updatedBy", created_at AS "createdAt",
  updated_at AS "updatedAt"`

router.use(authenticate)

router.get(
  [
    '/organisations/:organisationId/profile',
    '/organisations/:organisationId/maturity',
  ],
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
      `SELECT ${profileSelect}
       FROM organisations WHERE id = $1`,
      [organisationId],
    )
    response.json({ profile: result.rows[0] })
  }),
)

const updateProfileHandler = asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = updateProfileSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
    ])

    const profile = await withTransaction(async (client) => {
      const assignments: string[] = []
      const values: unknown[] = []
      const add = (column: string, value: unknown, cast = '') => {
        values.push(value)
        assignments.push(`${column} = $${values.length}${cast}`)
      }
      if (input.name !== undefined) add('name', input.name, '::text')
      if (input.industry !== undefined) add('industry', input.industry, '::text')
      if (input.employeeCount !== undefined) add('employee_count', input.employeeCount, '::integer')
      if (input.profileSummary !== undefined) add('profile_summary', input.profileSummary, '::text')
      if (input.operatingModel !== undefined) add('operating_model', input.operatingModel, '::text')
      if (input.primaryLocation !== undefined) add('primary_location', input.primaryLocation, '::text')
      if (input.annualRevenueBand !== undefined) add('annual_revenue_band', input.annualRevenueBand, '::text')
      if (input.technologyLandscape !== undefined) add('technology_landscape', input.technologyLandscape, '::text')
      if (input.strategicPriorities !== undefined) add('strategic_priorities', JSON.stringify(input.strategicPriorities), '::jsonb')
      if (input.businessConstraints !== undefined) add('business_constraints', JSON.stringify(input.businessConstraints), '::jsonb')
      if (input.microsoftContext !== undefined) add('microsoft_context', JSON.stringify(input.microsoftContext), '::jsonb')
      if (input.aiMaturity !== undefined) add('ai_maturity', input.aiMaturity, '::numeric')
      if (input.dataMaturity !== undefined) add('data_maturity', input.dataMaturity, '::numeric')
      if (input.automationMaturity !== undefined) add('automation_maturity', input.automationMaturity, '::numeric')
      if (input.governanceMaturity !== undefined) add('governance_maturity', input.governanceMaturity, '::numeric')
      if (input.maturityNotes !== undefined) add('maturity_notes', input.maturityNotes, '::text')
      add('profile_updated_by', auth.user.id, '::uuid')
      values.push(organisationId, input.expectedVersion)
      const idIndex = values.length - 1
      const updated = await client.query(
        `UPDATE organisations
         SET ${assignments.join(', ')},
           profile_version = profile_version + 1, updated_at = now()
         WHERE id = $${idIndex}::uuid
           AND profile_version = $${idIndex + 1}::integer
         RETURNING ${profileSelect}`,
        values,
      )
      if (!updated.rowCount) {
        const exists = await client.query(
          'SELECT 1 FROM organisations WHERE id = $1',
          [organisationId],
        )
        if (!exists.rowCount) {
          throw new AppError(404, 'organisation_not_found', 'Organisation not found')
        }
        throw new AppError(
          409,
          'version_conflict',
          'This organisation profile changed elsewhere. Refresh before saving again.',
        )
      }
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'organisation.profile_updated', 'organisation', $1, $3::jsonb)`,
        [
          organisationId,
          auth.user.id,
          JSON.stringify({
            fields: Object.keys(input).filter((key) => key !== 'expectedVersion'),
            fromVersion: input.expectedVersion,
          }),
        ],
      )
      return updated.rows[0]
    })
    response.json({ profile })
})

router.patch(
  [
    '/organisations/:organisationId/profile',
    '/organisations/:organisationId/maturity',
  ],
  updateProfileHandler,
)
router.put(
  [
    '/organisations/:organisationId/profile',
    '/organisations/:organisationId/maturity',
  ],
  updateProfileHandler,
)

router.get(
  '/organisations/:organisationId/members',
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

    const members = await pool.query(
      `SELECT
         user_record.id, user_record.email::text,
         user_record.display_name AS "displayName",
         membership.role, membership.created_at AS "joinedAt"
       FROM memberships membership
       JOIN users user_record ON user_record.id = membership.user_id
       WHERE membership.organisation_id = $1
       ORDER BY
         CASE membership.role
           WHEN 'owner' THEN 1
           WHEN 'admin' THEN 2
           WHEN 'consultant' THEN 3
           WHEN 'participant' THEN 4
           ELSE 5
         END,
         user_record.display_name`,
      [organisationId],
    )
    response.json({ members: members.rows })
  }),
)

router.get(
  '/organisations/:organisationId/invitations',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
    ])

    const invitations = await pool.query(
      `SELECT
         invitation.id, invitation.email::text, invitation.role,
         invitation.expires_at AS "expiresAt",
         invitation.created_at AS "createdAt",
         inviter.display_name AS "invitedBy"
       FROM invitations invitation
       JOIN users inviter ON inviter.id = invitation.invited_by
       WHERE invitation.organisation_id = $1
         AND invitation.accepted_at IS NULL
         AND invitation.expires_at > now()
       ORDER BY invitation.created_at DESC`,
      [organisationId],
    )
    response.json({ invitations: invitations.rows })
  }),
)

router.post(
  '/organisations/:organisationId/invitations',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = invitationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
    ])

    const token = createSessionToken()
    const invitation = await withTransaction(async (client) => {
      const existingMember = await client.query(
        `SELECT 1
         FROM memberships membership
         JOIN users user_record ON user_record.id = membership.user_id
         WHERE membership.organisation_id = $1 AND user_record.email = $2`,
        [organisationId, input.email],
      )
      if (existingMember.rowCount) {
        throw new AppError(
          409,
          'already_a_member',
          'This person already belongs to the organisation',
        )
      }

      await client.query(
        `DELETE FROM invitations
         WHERE organisation_id = $1
           AND email = $2
           AND accepted_at IS NULL`,
        [organisationId, input.email],
      )
      const created = await client.query<{
        id: string
        expires_at: Date
        created_at: Date
      }>(
        `INSERT INTO invitations
          (organisation_id, email, role, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')
         RETURNING id, expires_at, created_at`,
        [
          organisationId,
          input.email,
          input.role,
          hashToken(token),
          auth.user.id,
        ],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'invitation.created', 'invitation', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          created.rows[0].id,
          JSON.stringify({ email: input.email, role: input.role }),
        ],
      )
      return created.rows[0]
    })

    const invitationUrl = new URL(config.appOrigin)
    invitationUrl.searchParams.set('invite', token)
    response.status(201).json({
      invitation: {
        id: invitation.id,
        email: input.email,
        role: input.role,
        expiresAt: invitation.expires_at,
        createdAt: invitation.created_at,
        invitedBy: auth.user.displayName,
        url: invitationUrl.toString(),
      },
    })
  }),
)

router.patch(
  '/organisations/:organisationId/members/:userId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const userId = uuidSchema.parse(request.params.userId)
    const input = membershipRoleSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    const requesterRole = await requireOrganisationRole(
      organisationId,
      auth.user.id,
      ['owner', 'admin'],
    )

    const member = await withTransaction(async (client) => {
      const target = await client.query<{ role: MembershipRole }>(
        `SELECT role FROM memberships
         WHERE organisation_id = $1 AND user_id = $2
         FOR UPDATE`,
        [organisationId, userId],
      )
      if (!target.rowCount) {
        throw new AppError(404, 'member_not_found', 'Member not found')
      }

      const currentRole = target.rows[0].role
      if (
        requesterRole !== 'owner' &&
        (currentRole === 'owner' || input.role === 'owner')
      ) {
        throw new AppError(
          403,
          'owner_permission_required',
          'Only an owner can change owner membership',
        )
      }
      if (currentRole === 'owner' && input.role !== 'owner') {
        await requireAdditionalOwner(organisationId, client)
      }

      const updated = await client.query(
        `UPDATE memberships SET role = $1
         WHERE organisation_id = $2 AND user_id = $3
         RETURNING organisation_id AS "organisationId",
           user_id AS "userId", role`,
        [input.role, organisationId, userId],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'membership.role_changed', 'user', $3, $4::jsonb)`,
        [
          organisationId,
          auth.user.id,
          userId,
          JSON.stringify({ from: currentRole, to: input.role }),
        ],
      )
      return updated.rows[0]
    })
    response.json({ member })
  }),
)

router.delete(
  '/organisations/:organisationId/members/:userId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const userId = uuidSchema.parse(request.params.userId)
    const auth = (request as AuthenticatedRequest).auth
    const requesterRole = await requireOrganisationRole(
      organisationId,
      auth.user.id,
      ['owner', 'admin'],
    )

    await withTransaction(async (client) => {
      const target = await client.query<{ role: MembershipRole }>(
        `SELECT role FROM memberships
         WHERE organisation_id = $1 AND user_id = $2
         FOR UPDATE`,
        [organisationId, userId],
      )
      if (!target.rowCount) {
        throw new AppError(404, 'member_not_found', 'Member not found')
      }
      if (target.rows[0].role === 'owner') {
        if (requesterRole !== 'owner') {
          throw new AppError(
            403,
            'owner_permission_required',
            'Only an owner can remove an owner',
          )
        }
        await requireAdditionalOwner(organisationId, client)
      }

      await client.query(
        'DELETE FROM memberships WHERE organisation_id = $1 AND user_id = $2',
        [organisationId, userId],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id)
         VALUES ($1, $2, 'membership.removed', 'user', $3)`,
        [organisationId, auth.user.id, userId],
      )
    })
    response.status(204).send()
  }),
)

router.post(
  '/invitations/accept',
  asyncHandler(async (request, response) => {
    const input = acceptInvitationSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth

    const organisationId = await withTransaction(async (client) => {
      const invitation = await client.query<{
        id: string
        organisation_id: string
        role: MembershipRole
      }>(
        `SELECT id, organisation_id, role
         FROM invitations
         WHERE token_hash = $1
           AND email = $2
           AND accepted_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [hashToken(input.token), auth.user.email],
      )
      if (!invitation.rowCount) {
        throw new AppError(
          400,
          'invalid_invitation',
          'The invitation is invalid, expired, or belongs to another email',
        )
      }

      const row = invitation.rows[0]
      await client.query(
        `INSERT INTO memberships (organisation_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (organisation_id, user_id) DO NOTHING`,
        [row.organisation_id, auth.user.id, row.role],
      )
      await client.query(
        'UPDATE invitations SET accepted_at = now() WHERE id = $1',
        [row.id],
      )
      await client.query(
        `INSERT INTO audit_events
          (organisation_id, actor_user_id, action, entity_type, entity_id)
         VALUES ($1, $2, 'invitation.accepted', 'user', $2)`,
        [row.organisation_id, auth.user.id],
      )
      return row.organisation_id
    })
    response.json({ organisationId })
  }),
)

async function requireAdditionalOwner(
  organisationId: string,
  client: PoolClient,
) {
  const owners = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count
     FROM memberships
     WHERE organisation_id = $1 AND role = 'owner'`,
    [organisationId],
  )
  if (Number(owners.rows[0].count) <= 1) {
    throw new AppError(
      409,
      'last_owner',
      'Assign another owner before changing this membership',
    )
  }
}

export const organisationRouter = router
