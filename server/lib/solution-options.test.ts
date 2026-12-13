import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compareSolutionOptions,
  draftSolutionChoice,
  markSolutionChoice,
  selectedSolutionId,
  unmarkedRationale,
} from './solution-options'

const invoice = { title: 'Invoice extraction', description: 'Manual handling of supplier invoices' }

test('the comparison covers six distinct approaches and does not assume a licence or choose for a consultant', () => {
  const result = compareSolutionOptions(invoice)
  assert.equal(result.recommendedId, 'ai_assisted')
  assert.equal(result.selectedId, null)
  assert.equal(new Set(result.options.map((item) => item.id)).size, 6)
  for (const option of result.options) {
    assert.ok(
      option.approach &&
        option.cost &&
        option.complexity &&
        option.risk &&
        option.licensing &&
        option.fit &&
        option.prerequisite,
    )
    assert.ok(option.controls.length && option.flow.length && option.benefit)
  }
  assert.deepEqual(result.options.find((item) => item.id === 'existing')?.products, [])
  assert.ok(result.options.some((item) => item.id === 'none'))
})

test('existing technology and profile constraints shape the suggestion', () => {
  assert.equal(
    compareSolutionOptions(invoice, { technologyLandscape: 'Dynamics 365 Business Central' }).recommendedId,
    'existing',
  )
  assert.equal(
    compareSolutionOptions(invoice, { businessConstraints: ['No AI permitted'] }).recommendedId,
    'process',
  )
  assert.equal(
    compareSolutionOptions({ title: 'Service desk chat' }, { businessConstraints: ['No new subscriptions'] })
      .recommendedId,
    'process',
  )
  assert.equal(compareSolutionOptions({ title: 'Service desk chat' }).recommendedId, 'agent')
  assert.equal(compareSolutionOptions({ title: 'Repeatable order routing' }).recommendedId, 'automation')
  assert.equal(
    compareSolutionOptions({ ...invoice, status: 'rejected' }, { technologyLandscape: 'SAP' }).recommendedId,
    'none',
  )
  assert.equal(compareSolutionOptions({ ...invoice, priorityBand: 'do_not_pursue' }).recommendedId, 'none')
})

test('assessment shared technology and constraints are carried into the comparison', () => {
  const comparison = compareSolutionOptions({
    ...invoice,
    provenance: {
      sharedFacts: {
        technology: { value: 'Sage', reference: 'IT interview' },
        constraint: { value: 'AI is prohibited', reference: 'Workshop' },
      },
    },
  })
  assert.equal(comparison.recommendedId, 'existing')
  assert.equal(comparison.context.reference, 'IT interview')
  assert.ok(comparison.options.find((item) => item.id === 'agent')?.fit.includes('constraint'))
  assert.equal(comparison.context.constraintReference, 'Workshop')
})

test('consultant choice persists with the rationale and only replaces explicitly selected solution fields', () => {
  const { options, metric } = compareSolutionOptions(invoice)
  const existing = { microsoftProducts: ['Incumbent'], solutionControls: ['Custom approval'] }
  const proposed = draftSolutionChoice(existing, options[0], metric, 'Avoid new purchases.')
  assert.equal(selectedSolutionId(proposed), 'process')
  assert.equal(unmarkedRationale(proposed), 'Avoid new purchases.')
  assert.equal(proposed.microsoftProducts, undefined)
  assert.equal(proposed.solutionControls, undefined)
  assert.equal(proposed.solutionConfidence, 'unvalidated')
  assert.equal('valueValidated' in proposed || 'status' in proposed || 'priorityBand' in proposed, false)
  assert.deepEqual(
    draftSolutionChoice(existing, options[0], metric, 'Use current staff.', ['microsoftProducts'])
      .microsoftProducts,
    [],
  )
  assert.equal(selectedSolutionId({ solutionRationale: 'Legacy rationale' }), null)
  assert.equal(markSolutionChoice(null, 'Legacy rationale'), 'Legacy rationale')
})
