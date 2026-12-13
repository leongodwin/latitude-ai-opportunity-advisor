import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyCommand,
  comparePriority,
  parseFieldEdit,
  proposalPriority,
  successfullyReviewed,
} from '../../src/platform/workflow/reviewPriorities'
import type { AcceleratorProposal } from '../../src/platform/types'

const quote = {
  fieldPath: 'response',
  sourceQuote: 'We process invoices.',
  proposedValue: 'We process invoices.',
  sourceArtifactId: 'source',
  confidence: 'high' as const,
}
const evidence = {
  id: 'e1',
  runId: 'r',
  title: 'Invoices',
  kind: 'evidence_link',
  summary: '',
  version: 4,
  conflicts: [],
  applicationStatus: 'not_applied',
  reviewStatus: 'pending',
  targetType: 'validation',
  metadata: { completionFeedback: { sourceQuoteVerified: true } },
  fields: [quote],
  proposedChanges: {
    sourceArtifactId: 'source',
    sourceExcerpt: quote.sourceQuote,
    response: quote.sourceQuote,
    status: 'open',
    outcome: 'review',
  },
} satisfies AcceleratorProposal & { metadata: unknown }

test('a one-step review requires a verified verbatim unconfirmed observation', () => {
  assert.equal(proposalPriority(evidence).flags.verified, true)
  assert.equal(proposalPriority({ ...evidence, metadata: {} }).flags.verified, false)
  assert.equal(
    proposalPriority({ ...evidence, conflicts: [{ reason: 'contradiction' }] }).flags.verified,
    false,
  )
  assert.equal(
    proposalPriority({ ...evidence, proposedChanges: { ...evidence.proposedChanges, response: 'Inference' } })
      .flags.verified,
    false,
  )
  assert.equal(
    proposalPriority({ ...evidence, fields: [{ ...quote, confidence: 'low' }] }).flags.verified,
    false,
  )
  assert.equal(
    proposalPriority({ ...evidence, proposedChanges: { ...evidence.proposedChanges, outcome: 'confirmed' } })
      .flags.verified,
    false,
  )
  assert.equal(proposalPriority({ ...evidence, applicationStatus: 'applied' }).flags.open, false)
})

test('conflicts outrank financial deltas, source gaps and straightforward quotations', () => {
  const conflict = proposalPriority({ ...evidence, metadata: { driverConflicts: ['hourlyRate'] } })
  const missingSource = proposalPriority({ ...evidence, fields: [] })
  const money = (value: number) =>
    proposalPriority({
      ...evidence,
      proposedChanges: { annualValueBase: value },
      fields: [{ ...quote, fieldPath: 'annualValueBase', currentValue: '100', proposedValue: value }],
    })
  const low = money(110),
    high = money(200)
  assert.equal(high.changeLabel, 'Largest change 100%')
  assert.equal(missingSource.flags.unsupported, true)
  assert.deepEqual([missingSource, low, high, conflict].sort(comparePriority), [
    conflict,
    high,
    low,
    missingSource,
  ])
})

test('batch application preserves target versions and only uses acknowledged review versions', () => {
  assert.deepEqual(applyCommand({ ...evidence, targetVersion: 9 }), {
    proposalId: 'e1',
    expectedVersion: 4,
    targetExpectedVersion: 9,
  })
  const items = [evidence, { ...evidence, id: 'e2' }, { ...evidence, id: 'e3' }]
  const pending = successfullyReviewed(items, [
    { itemId: 'e2', proposalId: 'e2', outcome: 'conflict', retryable: true, currentVersion: 6 },
    { itemId: 'e1', proposalId: 'e1', outcome: 'updated', retryable: false, currentVersion: 5 },
    { itemId: 'e3', proposalId: 'e3', outcome: 'updated', retryable: false, currentVersion: 4 },
  ])
  assert.deepEqual(pending, [{ proposalId: 'e1', expectedVersion: 5 }])
})

test('review edits retain numeric, string, array and object types', () => {
  assert.equal(parseFieldEdit({ ...quote, proposedValue: 42 }, '0.5'), 0.5)
  assert.equal(parseFieldEdit(quote, '003'), '003')
  assert.deepEqual(parseFieldEdit({ ...quote, proposedValue: [] }, '["Control"]'), ['Control'])
  assert.deepEqual(parseFieldEdit({ ...quote, proposedValue: {} }, '{"cost":1}'), { cost: 1 })
  assert.throws(() => parseFieldEdit({ ...quote, proposedValue: 0 }, '"500"'))
  assert.throws(() => parseFieldEdit({ ...quote, proposedValue: {} }, '[]'))
})
