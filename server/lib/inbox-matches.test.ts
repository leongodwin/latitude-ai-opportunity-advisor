import test from 'node:test'
import assert from 'node:assert/strict'
import { newPassages, inboxMatch } from './inbox-matches'

const prior = { id: 'first', version: 1, quote: 'We process 600 invoices per month.' }
const revision = { id: 'second', version: 2, quote: 'We process 900 invoices per month. Implementation cost is £16,000.' }
const draft = {
  title: 'Process invoices', area: 'Finance', role: 'Clerk', process: 'AP', activities: ['Review'],
  problem: prior.quote, outcome: 'Reduce costs', question: 'What has changed?', currency: 'GBP',
  quotes: [prior, revision],
}
const existing = {
  id: 'existing', version: 4, template: 'template', title: draft.title, currency: 'GBP',
  investmentRequiredBase: 12_000, valueDriverInputs: { operationalDrivers: { annualVolume: 7200 } },
  responses: [prior.quote],
}

test('duplicate imports preserve source text and never inflate evidence counts', () => {
  const repeat = { ...prior, id: 'copy', quote: ' We process 600 invoices\nper month. ' }
  assert.deepEqual(newPassages([prior, repeat, revision], [prior.quote]), [revision])
  assert.deepEqual(newPassages([prior, repeat, revision, revision]), [prior, revision])
  assert.deepEqual(newPassages([prior, repeat], [prior.quote]), [])
})

test('matching a revision describes the new figures without changing the case', () => {
  const before = structuredClone(existing)
  const match = inboxMatch(draft, existing)
  assert.deepEqual(existing, before)
  assert.equal(match.id, existing.id)
  assert.equal(match.version, existing.version)
  assert.equal(match.newQuotes, 1)
  assert.deepEqual(match.changes.map(field => [field.field, field.saved, field.proposed]), [
    ['annualVolume', 7200, 10800], ['investmentRequiredBase', 12_000, 16_000],
  ])
  const again = inboxMatch(draft, { ...existing, responses: [prior.quote, revision.quote] })
  assert.equal(again.newQuotes, 0)
  assert.deepEqual(again.changes, [])
})
