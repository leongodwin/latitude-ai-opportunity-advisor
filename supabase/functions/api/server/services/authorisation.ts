import { pool, type Queryable } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import type { MembershipRole } from '../types.ts'

interface MembershipRow {
  role: MembershipRole
}

export async function requireOrganisationRole(
  organisationId: string,
  userId: string,
  allowedRoles: MembershipRole[],
  db: Queryable = pool,
) {
  const membership = await db.query<MembershipRow>(
    `SELECT role
     FROM memberships
     WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  )

  const role = membership.rows[0]?.role
  if (!role) {
    throw new AppError(404, 'organisation_not_found', 'Organisation not found')
  }
  if (!allowedRoles.includes(role)) {
    throw new AppError(
      403,
      'insufficient_permission',
      'Your organisation role cannot perform this action',
    )
  }
  return role
}
