import test from 'node:test'
import assert from 'node:assert/strict'
import { acknowledge, mergeFields } from '../../src/lib/draftSync'

const sent = { key: 'invoice', revision: 1, baseline: { score: 1 }, value: { score: 3 } }
test('late save cannot change another case or supersede a fresh revision', () => {
  for (const current of [{ ...sent, key: 'planning' }, { ...sent, revision: 2 }])
    assert.equal(acknowledge(current, sent, sent.value), current)
})
test('successful save clears submitted edits and retains subsequent typing', () => {
  assert.deepEqual(acknowledge(sent, sent, sent.value).baseline, sent.value)
  const next = acknowledge({ ...sent, value: { score: 4 } }, sent, sent.value)
  assert.deepEqual(next.baseline, sent.value)
  assert.equal(next.value.score, 4)
})
test('recovered identical values and independent pilot edits merge with server changes', () => {
  const base = { owner: '', score: 1, pilot: '' }
  const latest = { ...base, score: 4, owner: 'Morgan' }
  const result = mergeFields(base, { ...base, score: 4, pilot: 'Manual review' }, latest)
  assert.deepEqual(result, { value: { ...latest, pilot: 'Manual review' }, conflicts: [] })
  assert.deepEqual(mergeFields(base, { ...base, score: 2 }, latest).conflicts, ['score'])
})
