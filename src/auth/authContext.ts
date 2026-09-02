import { createContext, useContext } from 'react'

type MembershipRole =
  | 'owner'
  | 'admin'
  | 'consultant'
  | 'participant'
  | 'viewer'

export interface UserSession {
  sessionId: string
  user: {
    id: string
    email: string
    displayName: string
  }
  organisations: Array<{
    id: string
    name: string
    slug: string
    role: MembershipRole
  }>
}

export interface AuthValue {
  session: UserSession
  mode: 'authenticated' | 'demo'
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthValue | null>(null)

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) {
    throw new Error('useAuth must be used inside an authenticated AuthProvider')
  }
  return value
}
