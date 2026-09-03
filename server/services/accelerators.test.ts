import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertSafeAcceleratorChanges,
  hashAcceleratorInput,
  processBatchItems,
  stableJsonStringify,
  summariseAcceleratorProposals,
  validateIdempotencyReuse,
} from './accelerators'

test('stableJsonStringify normalises object key ordering for idempotent hashing', () => {
  const left = { b: 2, a: { y: 2, x: 1 } }
  const right = { a: { x: 1, y: 2 }, b: 2 }

  assert.equal(stableJsonStringify(left), stableJsonStringify(right))
  assert.equal(hashAcceleratorInput(left), hashAcceleratorInput(right))
})

test('accelerator safety rules block invalid direct approval and validation changes', () => {
  assert.throws(
    () => assertSafeAcceleratorChanges('opportunity', { valueValidated: true }),
    /cannot set valueValidated to true/i,
  )
  assert.throws(
    () => assertSafeAcceleratorChanges('opportunity', { status: 'approved' }),
    /cannot directly set an opportunity to validated or approved/i,
  )
  assert.throws(
    () => assertSafeAcceleratorChanges('validation', { outcome: 'confirmed' }),
    /cannot directly confirm or validate evidence records/i,
  )
})

test('validateIdempotencyReuse rejects reuse with a different payload hash', () => {
  assert.throws(
    () => validateIdempotencyReuse('left-hash', 'right-hash'),
    /idempotency key has already been used for a different accelerator request/i,
  )
  assert.doesNotThrow(() => validateIdempotencyReuse('same-hash', 'same-hash'))
})

test('summariseAcceleratorProposals counts review and application outcomes', () => {
  const summary = summariseAcceleratorProposals([
    { reviewStatus: 'accepted', applicationStatus: 'applied' },
    { reviewStatus: 'accepted', applicationStatus: 'failed' },
    { reviewStatus: 'rejected', applicationStatus: 'not_applied' },
  ])

  assert.deepEqual(summary, {
    proposalCount: 3,
    acceptedCount: 2,
    rejectedCount: 1,
    appliedCount: 1,
    failedCount: 1,
  })
})

test('processBatchItems reports per-item failures without blocking later items', async () => {
  const { results, failed } = await processBatchItems(
    ['ok-1', 'bad', 'ok-2'],
    async (item) => {
      if (item === 'bad') throw new Error('broken item')
      return item.toUpperCase()
    },
  )

  assert.deepEqual(results, ['OK-1', 'OK-2'])
  assert.deepEqual(failed, [{ index: 1, reason: 'broken item' }])
})
