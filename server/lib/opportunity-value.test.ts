import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateOpportunityValue } from './opportunity-value'

test('calculates range values and confidence adjustment deterministically', () => {
  const result = calculateOpportunityValue({
    annualValueLow: 80,
    annualValueBase: 100,
    annualValueHigh: 140,
    investmentRequiredLow: 20,
    investmentRequiredBase: 40,
    investmentRequiredHigh: 70,
    valueConfidence: 'medium',
  })
  assert.deepEqual(result.benefitRange, { low: 80, base: 100, high: 140 })
  assert.deepEqual(result.netValueRange, { low: 60, base: 60, high: 70 })
  assert.deepEqual(result.paybackMonthsRange, { low: 3, base: 4.8, high: 6 })
  assert.equal(result.confidenceAdjustedValue, 75)
})

test('uses legacy point fields when ranges are absent', () => {
  const result = calculateOpportunityValue({
    annualValue: 120,
    investmentRequired: 60,
    valueConfidence: 'high',
  })
  assert.deepEqual(result.benefitRange, { low: 120, base: 120, high: 120 })
  assert.equal(result.netValue, 60)
  assert.equal(result.paybackMonths, 6)
})
