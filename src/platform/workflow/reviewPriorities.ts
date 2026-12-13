import type { AcceleratorApplyResult, AcceleratorProposal, AcceleratorProposalField } from '../types'

type Proposal = AcceleratorProposal & {
  metadata?: { driverConflicts?: string[]; completionFeedback?: { sourceQuoteVerified?: boolean } }
  targetVersion?: number | null
}

export const queueFilters = {
  open: 'Needs review',
  conflict: 'Conflicts',
  financial: 'Financial',
  unsupported: 'Source gaps',
  verified: 'Exact quotes',
  accepted: 'Ready to apply',
  all: 'All records',
}
export type QueueFilter = keyof typeof queueFilters

export function proposalPriority(proposal: Proposal) {
  const fields = proposal.fields ?? []
  const isOpen =
    proposal.applicationStatus !== 'applied' &&
    proposal.applicationStatus !== 'skipped' &&
    proposal.reviewStatus !== 'superseded' &&
    proposal.reviewStatus !== 'rejected'
  const conflicts = [
    ...proposal.conflicts.map((item) => item.reason ?? item.fieldPath ?? 'Conflicting evidence'),
    ...(proposal.metadata?.driverConflicts ?? []).map((field) => 'Conflicting input · ' + field),
  ]
  const failed = proposal.applicationStatus === 'failed'
  const unsupported =
    !fields.length ||
    fields.some(
      (field) =>
        !field.sourceQuote?.trim() ||
        !(field.sourceArtifactId || field.sourceValidationId || field.provenance?.numericClaimId),
    )
  const financialKeys =
    /^(currency|annualValue|annualHoursSaved|investmentRequired|paybackMonths|valueDriverInputs|valueFormula|benefitAllocation)/i
  const financial = Object.keys(proposal.proposedChanges).some((key) => financialKeys.test(key))
  const relativeChanges: number[] = []
  let newFigure = false
  for (const field of fields) {
    if (!financialKeys.test(field.fieldPath)) continue
    const before = field.currentValue
    const after = field.effectiveValue ?? field.proposedValue
    if (typeof after !== 'number') continue
    if (before == null || before === '' || Number(before) === 0) {
      if (before == null || after !== 0) newFigure = true
    } else if (Number.isFinite(Number(before))) {
      relativeChanges.push(Math.abs((after - Number(before)) / Number(before)))
    }
  }
  const maxDelta = Math.max(0, ...relativeChanges)
  const changeLabel = [
    newFigure ? 'New figure' : '',
    maxDelta
      ? 'Largest change ' + (maxDelta * 100).toLocaleString('en-GB', { maximumFractionDigits: 1 }) + '%'
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const blocked =
    proposal.dependencies?.some((item) => item.proposalId === proposal.id && item.satisfied === false) ??
    false
  const quote = fields.find((field) => field.fieldPath === 'response')
  const changes = proposal.proposedChanges
  const verified =
    isOpen &&
    !blocked &&
    !failed &&
    !unsupported &&
    !financial &&
    !conflicts.length &&
    proposal.kind === 'evidence_link' &&
    proposal.targetType === 'validation' &&
    proposal.metadata?.completionFeedback?.sourceQuoteVerified === true &&
    !!quote &&
    quote.confidence === 'high' &&
    !!quote.sourceArtifactId &&
    changes.sourceArtifactId === quote.sourceArtifactId &&
    changes.response === quote.sourceQuote &&
    changes.sourceExcerpt === quote.sourceQuote &&
    changes.status === 'open' &&
    changes.outcome === 'review'
  const accepted = isOpen && proposal.reviewStatus === 'accepted' && (proposal.allowedActions?.apply ?? true)
  const flags = {
    open: isOpen,
    conflict: isOpen && (!!conflicts.length || failed || blocked),
    financial: isOpen && financial,
    unsupported: isOpen && unsupported,
    verified,
    accepted,
    all: true,
  }
  const rank = !isOpen ? 5 : flags.conflict ? 0 : financial ? 1 : unsupported ? 2 : verified ? 4 : 3
  return { flags, conflicts, failed, rank, maxDelta, changeLabel, blocked }
}

export function comparePriority(
  a: ReturnType<typeof proposalPriority>,
  b: ReturnType<typeof proposalPriority>,
) {
  return a.rank - b.rank || b.maxDelta - a.maxDelta
}

export function applyCommand(proposal: Proposal, version = proposal.version) {
  return {
    proposalId: proposal.id,
    expectedVersion: version,
    ...(proposal.targetVersion != null ? { targetExpectedVersion: proposal.targetVersion } : {}),
  }
}

export function successfullyReviewed(items: AcceleratorProposal[], results: AcceleratorApplyResult[]) {
  return items.flatMap((item) => {
    const result = results.find((row) => row.itemId === item.id)
    return result?.outcome === 'updated' && result.currentVersion && result.currentVersion > item.version
      ? [applyCommand(item, result.currentVersion)]
      : []
  })
}

/** Keep nested objects and typed numbers intact when editing an individual field. */
export function parseFieldEdit(field: AcceleratorProposalField, input: string) {
  const original = field.proposedValue
  if (typeof original === 'string') return input
  const value: unknown = JSON.parse(input)
  if (typeof original === 'number' && (typeof value !== 'number' || !Number.isFinite(value)))
    throw new Error('Enter a number.')
  if (Array.isArray(original) && !Array.isArray(value)) throw new Error('Enter a JSON list.')
  if (
    original !== null &&
    typeof original === 'object' &&
    !Array.isArray(original) &&
    (!value || Array.isArray(value) || typeof value !== 'object')
  )
    throw new Error('Enter a JSON object.')
  if (typeof original === 'boolean' && typeof value !== 'boolean') throw new Error('Enter true or false.')
  return value
}
