import assert from 'node:assert/strict'
import test from 'node:test'
import { timeSavingSuggestion, valueGaps } from '../../src/platform/workflow/editorFields'

const source = {
  id: 'response-1', sourceReference: 'Finance workshop', sourceArtifactId: 'source-1',
  status: 'open', outcome: 'review', response: 'A 50% time saving is possible.',
}

test('time savings are quoted suggestions with provenance and no implied exceptions', () => {
  assert.deepEqual(timeSavingSuggestion([source]), {
    validationId: source.id, sourceArtifactId: source.sourceArtifactId,
    reference: source.sourceReference, quote: '50% time saving', value: 0.5,
  })
  for (const response of ['Expected time saving is 50%.', 'Save 50% of the handling time', 'Reduce processing time by 50%', 'Time saving of 50%']) {
    assert.equal(timeSavingSuggestion([{ ...source, response }])?.value, 0.5)
  }
  for (const response of ['50% cashable', '150% time saved', 'Not 50% time saving', '50% adoption']) {
    assert.equal(timeSavingSuggestion([{ ...source, response }]), null)
  }
  assert.equal(timeSavingSuggestion([{ ...source, outcome: 'rejected' }]), null)
  assert.equal(timeSavingSuggestion([source, { ...source, response: '45% less time' }]), null)
})

test('value gaps accept explicit zeroes, and surface unknown exceptions or reversed ranges', () => {
  const item = {
    valueDriverInputs: {
      useOperationalValue: true,
      operationalDrivers: { annualVolume: 10, minutesPerItem: 4, hourlyRate: 5, automationRate: 0.5, cashableShare: 0 },
      financialModel: { adoptionRate: 1, benefitAllocation: 1, annualRecurringCost: 0, monthsBeforeBenefits: 0 },
    },
    annualValueLow: 0, annualValueBase: 0, annualValueHigh: 0, investmentRequiredLow: 2, investmentRequiredBase: 1, investmentRequiredHigh: 4,
    valueFormula: 'Labour', valueSource: 'Workshop', valueAssumptions: ['Noncash saving'],
  }
  assert.deepEqual(valueGaps(item), ['exceptions', 'investment range order'])
})
