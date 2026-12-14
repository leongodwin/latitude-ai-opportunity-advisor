import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { config } from '../config.ts'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { hashPassword, hashToken, verifyPassword } from '../lib/security.ts'
import { authenticate } from '../middleware/auth.ts'
import {
  createUserSession,
  destroyUserSession,
} from '../services/sessions.ts'
import type { AuthenticatedRequest } from '../types.ts'

const router = Router()

const credentialsSchema = z.object({
  email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(200),
})

const registerSchema = credentialsSchema.extend({
  displayName: z.string().trim().min(2).max(120),
  organisationName: z.string().trim().min(2).max(160).optional(),
  inviteToken: z.string().min(40).max(200).optional(),
}).superRefine((value, context) => {
  if (!value.inviteToken && !value.organisationName) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['organisationName'],
      message: 'Organisation name is required',
    })
  }
})

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: {
      code: 'rate_limited',
      message: 'Too many sign-in attempts. Try again later.',
    },
  },
})

const dummyHashPromise = hashPassword('not-a-real-user-password')

const createSlug = (name: string) => {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'organisation'
  return `${base}-${randomUUID().slice(0, 6)}`
}

router.post(
  '/register',
  authLimiter,
  asyncHandler(async (request, response) => {
    const input = registerSchema.parse(request.body)
    const passwordHash = await hashPassword(input.password)

    const userId = await withTransaction(async (client) => {
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [input.email, passwordHash, input.displayName],
      )
      const id = user.rows[0].id

      if (input.inviteToken) {
        const invitation = await client.query<{
          id: string
          organisation_id: string
          role: string
        }>(
          `SELECT id, organisation_id, role
           FROM invitations
           WHERE token_hash = $1
             AND email = $2
             AND accepted_at IS NULL
             AND expires_at > now()
           FOR UPDATE`,
          [hashToken(input.inviteToken), input.email],
        )
        if (!invitation.rowCount) {
          throw new AppError(
            400,
            'invalid_invitation',
            'The invitation is invalid, expired, or belongs to another email',
          )
        }

        const invited = invitation.rows[0]
        await client.query(
          `INSERT INTO memberships (organisation_id, user_id, role)
           VALUES ($1, $2, $3)`,
          [invited.organisation_id, id, invited.role],
        )
        await client.query(
          'UPDATE invitations SET accepted_at = now() WHERE id = $1',
          [invited.id],
        )
        await client.query(
          `INSERT INTO audit_events
            (organisation_id, actor_user_id, action, entity_type, entity_id)
           VALUES ($1, $2, 'invitation.accepted', 'user', $2)`,
          [invited.organisation_id, id],
        )
      } else {
        const organisationName = input.organisationName!
        const organisation = await client.query<{ id: string }>(
          `INSERT INTO organisations (name, slug, created_by)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [organisationName, createSlug(organisationName), id],
        )

        await client.query(
          `INSERT INTO memberships (organisation_id, user_id, role)
           VALUES ($1, $2, 'owner')`,
          [organisation.rows[0].id, id],
        )
        await client.query(
          `INSERT INTO knowledge_items
            (organisation_id, kind, name, description, sort_order, created_by, updated_by)
           SELECT $1, 'function', starter.name, starter.description, starter.sort_order, $2, $2
           FROM (
             VALUES
               ('Finance', 'Financial control, planning, transactions and reporting.', 10),
               ('Sales', 'Pipeline development, opportunity management and commercial conversion.', 20),
               ('Operations', 'Core service delivery, capacity, quality and operational control.', 30),
               ('Customer service', 'Customer enquiries, case resolution and service experience.', 40),
               ('People & culture', 'Workforce planning, employee lifecycle and organisational development.', 50),
               ('IT', 'Technology operations, security, data and platform enablement.', 60),
               ('Marketing', 'Market insight, campaign operations and demand generation.', 70),
               ('Legal & compliance', 'Contract, policy, regulatory and assurance activities.', 80)
           ) AS starter(name, description, sort_order)`,
          [organisation.rows[0].id, id],
        )
        await client.query(
          `INSERT INTO audit_events
            (organisation_id, actor_user_id, action, entity_type, entity_id)
           VALUES ($1, $2, 'organisation.created', 'organisation', $1)`,
          [organisation.rows[0].id, id],
        )
      }
      return id
    })

    await createUserSession(userId, request, response)
    response.status(201).json({ ok: true })
  }),
)

router.post(
  '/login',
  authLimiter,
  asyncHandler(async (request, response) => {
    const input = credentialsSchema.parse(request.body)
    const result = await pool.query<{
      id: string
      password_hash: string
      status: string
    }>(
      'SELECT id, password_hash, status FROM users WHERE email = $1',
      [input.email],
    )

    const user = result.rows[0]
    const passwordMatches = await verifyPassword(
      user?.password_hash ?? (await dummyHashPromise),
      input.password,
    )

    if (!user || !passwordMatches || user.status !== 'active') {
      response.status(401).json({
        error: {
          code: 'invalid_credentials',
          message: 'Email or password is incorrect',
        },
      })
      return
    }

    await withTransaction(async (client) => {
      await client.query('UPDATE users SET last_login_at = now() WHERE id = $1', [
        user.id,
      ])
      await client.query(
        `INSERT INTO audit_events
          (actor_user_id, action, entity_type, entity_id)
         VALUES ($1, 'user.logged_in', 'user', $1)`,
        [user.id],
      )
    })
    await createUserSession(user.id, request, response)
    response.json({ ok: true })
  }),
)

router.get(
  '/me',
  authenticate,
  asyncHandler(async (request, response) => {
    response.json({ session: (request as AuthenticatedRequest).auth })
  }),
)

router.post(
  '/logout',
  asyncHandler(async (request, response) => {
    const token = request.cookies?.[config.sessionCookieName] as
      | string
      | undefined
    await destroyUserSession(token, response)
    response.status(204).send()
  }),
)

export const authRouter = router
