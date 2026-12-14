import test from 'node:test'
import assert from 'node:assert/strict'
import { confidenceCharts } from './confidence-chart'

const item = {
  id: 'case', title: 'Invoices', currency: 'GBP', status: 'candidate', functionName: 'Finance',
  annualValue: 60000, investmentRequired: 12000, annualValueBase: 60000, investmentRequiredBase: 12000,
  annualValueLow: 40000, annualValueHigh: 80000, investmentRequiredLow: 10000, investmentRequiredHigh: 15000,
  valueValidated: false, valueConfidence: 'high',
  valueDriverInputs: {
    financialModel: { adoptionRate: 0.8, benefitAllocation: 0.5, annualRecurringCost: 4000, monthsBeforeBenefits: 3 },
  },
}
const record = {
  opportunityId: 'case', status: 'validated', outcome: 'confirmed', confidence: 'high',
  sourceReference: 'Pilot', sourceArtifactId: 'doc',
}
const input = { opportunities: [item], validations: [record], plan: {}, profile: {} }
test('confidence compares net scenarios with the weakest active evidence, independent of value confidence', () => {
  const validations = [record, { ...record, confidence: 'medium' }, { ...record, confidence: 'low', sourceArtifactActive: false }]
  const [chart] = confidenceCharts({ ...input, validations })
  assert.deepEqual(chart.rows[0], ['Invoices', 'medium', 2000, -7000, 10000, 'Pilot'])
  assert.equal(confidenceCharts({ ...input, validations: [] })[0].rows[0][1], 'unverified')
  const conflict = { ...record, status: 'open', outcome: 'review', response: 'Implementation cost is £18,000.' }
  assert.equal(confidenceCharts({ ...input, validations: [record, conflict] })[0].rows[0][1], 'disputed')
})

test('confidence omits inactive cases, separates currencies, and avoids filling partial ranges and gaps', () => {
  const opportunities = [
    { ...item, annualValueLow: null, investmentRequiredLow: null },
    { ...item, currency: 'USD', id: 'b', valueDriverInputs: undefined },
    { ...item, id: 'c', currency: 'XXX' }, { ...item, id: 'd', status: 'rejected' },
  ]
  const charts = confidenceCharts({ ...input, opportunities })
  assert.deepEqual(charts.map(c => c.currency), ['GBP', 'USD', 'unknown'])
  assert.deepEqual(charts.map(c => c.rows.length), [1, 1, 1])
  assert.deepEqual(charts.map(c => c.rows[0].slice(2, 5)), [[2000, null, null], [null, null, null], [null, null, null]])
})
