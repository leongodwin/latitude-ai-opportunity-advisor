import type { MembershipRole } from '../types'

export function canUpdateCommentStatus(
  role: MembershipRole,
  authorUserId: string | null,
  userId: string,
) {
  return role !== 'participant' || authorUserId === userId
}
