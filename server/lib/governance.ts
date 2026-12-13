export type GovernanceDecision = {
  id?: string
  opportunityId?: string | null
  decision: string
  createdAt: string | Date
  rationale?: string
  decidedByName?: string | null
}

/** A portfolio decision is a separate record, never a decision on every individual case. */
export function latestDecisionFor<D extends GovernanceDecision>(
  opportunityId: string | null,
  decisions: readonly D[],
): D | null {
  let latest: D | null = null
  let latestTime = -Infinity
  for (const row of decisions) {
    if ((row.opportunityId ?? null) !== opportunityId) continue
    const time = new Date(row.createdAt).getTime()
    // Equal timestamps use the same stable ordering as the evidence query.
    if (time > latestTime || (time === latestTime && (row.id ?? '') < (latest?.id ?? ''))) {
      latest = row
      latestTime = time
    }
  }
  return latest
}

/** Apply the latest instruction to the reporting view. A historic approval cannot
 * reinstate an opportunity which has since been reopened, rejected or archived. */
export function withLatestDecision<
  T extends { id?: string | null; status: string },
  D extends GovernanceDecision,
>(item: T, decisions: readonly D[]) {
  const governanceDecision = item.id ? latestDecisionFor(item.id, decisions) : null
  const recordedStatus = item.status
  let status: string = recordedStatus
  if (recordedStatus !== 'archived' && recordedStatus !== 'rejected') {
    if (governanceDecision?.decision === 'defer') status = 'deferred'
    if (governanceDecision?.decision === 'reject') status = 'rejected'
    if (governanceDecision?.decision === 'validate') status = 'review'
  }
  return { ...item, status, recordedStatus, governanceDecision }
}
