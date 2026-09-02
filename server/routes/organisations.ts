import { Router } from 'express'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { config } from '../config'
import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { createSessionToken, hashToken } from '../lib/security'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import type { AuthenticatedRequest, MembershipRole } from '../types'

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

router.use(authenticate)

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
