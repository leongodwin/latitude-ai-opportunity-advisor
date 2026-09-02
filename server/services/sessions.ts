import type { Request, Response } from 'express'
import { config } from '../config'
import { pool, type Queryable } from '../db'
import type { AuthContext, MembershipRole } from '../types'
import { createSessionToken, hashIpAddress, hashToken } from '../lib/security'

interface SessionUserRow {
  session_id: string
  user_id: string
  email: string
  display_name: string
}

interface MembershipRow {
  id: string
  name: string
  slug: string
  role: MembershipRole
}

export async function createUserSession(
  userId: string,
  request: Request,
  response: Response,
  db: Queryable = pool,
) {
  const token = createSessionToken()
  const expiresAt = new Date(
    Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000,
  )
  const userAgent = request.get('user-agent')?.slice(0, 500) ?? null

  await db.query(
    `INSERT INTO sessions
      (token_hash, user_id, expires_at, ip_hash, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      hashToken(token),
      userId,
      expiresAt,
      hashIpAddress(request.ip, config.ipHashSecret),
      userAgent,
    ],
  )

  response.cookie(config.sessionCookieName, token, {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })
}

export async function loadAuthContext(
  token: string,
  db: Queryable = pool,
): Promise<AuthContext | null> {
  const session = await db.query<SessionUserRow>(
    `SELECT
       s.id AS session_id,
       u.id AS user_id,
       u.email::text,
       u.display_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.expires_at > now()
       AND u.status = 'active'`,
    [hashToken(token)],
  )

  if (!session.rowCount) return null

  const row = session.rows[0]
  const memberships = await db.query<MembershipRow>(
    `SELECT o.id, o.name, o.slug::text, m.role
     FROM memberships m
     JOIN organisations o ON o.id = m.organisation_id
     WHERE m.user_id = $1
     ORDER BY o.name`,
    [row.user_id],
  )

  await db.query(
    `UPDATE sessions
     SET last_seen_at = now()
     WHERE id = $1
       AND last_seen_at < now() - interval '5 minutes'`,
    [row.session_id],
  )

  return {
    sessionId: row.session_id,
    user: {
      id: row.user_id,
      email: row.email,
      displayName: row.display_name,
    },
    organisations: memberships.rows,
  }
}

export async function destroyUserSession(
  token: string | undefined,
  response: Response,
  db: Queryable = pool,
) {
  if (token) {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [
      hashToken(token),
    ])
  }
  response.clearCookie(config.sessionCookieName, {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
  })
}
