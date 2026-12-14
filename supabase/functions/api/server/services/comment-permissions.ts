import type { MembershipRole } from '../types.ts'

export function canUpdateCommentStatus(
  role: MembershipRole,
  authorUserId: string | null,
  userId: string,
) {
  return role !== 'participant' || authorUserId === userId
}
