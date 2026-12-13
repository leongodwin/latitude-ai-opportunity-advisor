import assert from 'node:assert/strict'
import test from 'node:test'
import { collectCommonFacts, draftFromSources, draftModel } from './assessment-draft'

test('a single engagement proposes six processes, retains evidence and respects exclusions', () => {
  const source = {
    id: 'one',
    version: 2,
    title: 'Workshop',
    text: [
      'We process 3000 invoices per month. Each takes eight minutes.',
      'Review customer tickets',
      'We use Excel for monthly reports',
      'Work orders need attention',
      'New hires require paperwork',
      'Contract reviews take days',
    ].join('\n\n'),
  }
  const drafts = draftFromSources([source], 'Review effort', [])
  assert.equal(drafts.length, 6)
  assert.equal(draftModel(drafts[0]).calculated.annualHours, 4800)
  assert.equal(draftModel(drafts[0]).calculated.grossCashableBenefit, null)
  assert.ok(drafts.every((d) => d.quotes.every((q) => source.text.includes(q.quote))))
  assert.equal(draftFromSources([source], '', ['Finance']).length, 4)
  assert.equal(collectCommonFacts([source])[0][0].quote, 'Excel')
  assert.deepEqual(
    draftFromSources([{ ...source, text: 'What is the number of invoices per month?' }], '', []),
    [],
  )
})
