import type { Request } from 'express'

export type MembershipRole =
  | 'owner'
  | 'admin'
  | 'consultant'
  | 'participant'
  | 'viewer'

export interface OrganisationMembership {
  id: string
  name: string
  slug: string
  role: MembershipRole
}

export interface AuthContext {
  sessionId: string
  user: {
    id: string
    email: string
    displayName: string
  }
  organisations: OrganisationMembership[]
}

export interface AuthenticatedRequest extends Request {
  auth: AuthContext
}
