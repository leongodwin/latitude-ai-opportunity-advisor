import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChartCase, ChartInput } from './chart-contract'
import { effortCharts, effortGroups, suggestedEffort } from './effort-chart'

const base: ChartCase = {
  id: 'x', title: 'Invoice triage', currency: 'GBP', functionName: 'Finance',
  valueValidated: false, valueConfidence: 'high', status: 'draft',
  annualValue: 10_000, investmentRequired: 2000,
}
const pooled = (allocation: number) => ({ benefitPool: 'Intake', financialModel: { benefitAllocation: allocation } })
const sample = (opportunities: ChartCase[]): ChartInput => ({
  opportunities, validations: [], plan: { effort: { x: 1, y: 40, z: 0 } }, profile: {},
})
const record = {
  opportunityId: 'x', sourceArtifactId: 'source', sourceReference: 'Scope',
  status: 'validated', outcome: 'confirmed', confidence: 'high',
}

test('effort uses financial value and person-days per currency, keeps zeroes, omits excluded opportunities', () => {
  const input = sample([
    base, { ...base, id: 'y', annualValue: 10 }, { ...base, id: 'z', currency: 'usd', annualValue: 0, investmentRequired: 0 },
    { ...base, id: 'excluded', latestDecision: 'defer' }, { ...base, id: 'rejected', status: 'rejected' },
  ])
  input.validations.push(record)
  const [gbp, usd] = effortCharts(input)
  assert.equal(gbp.currency, 'GBP')
  assert.equal(usd.currency, 'USD')
  assert.deepEqual(gbp.rows, [
    [base.title, 1, 10_000, 2000, 'high', 'Quick wins'],
    [base.title, 40, 10, 2000, 'unverified', 'Reconsider'],
  ])
  assert.deepEqual(usd.rows[0], [base.title, 0, 0, 0, 'unverified', 'Incremental'])
})

test('shared pools count each share once and suppress ambiguous annual values', () => {
  const input = sample([{ ...base, valueDriverInputs: pooled(0.6) }, { ...base, id: 'y', valueDriverInputs: pooled(0.4) }])
  assert.deepEqual(effortCharts(input)[0].rows.map(r => r[2]), [6000,4000])
  input.opportunities[1].valueDriverInputs = pooled(0.5)
  assert.ok(effortGroups(input)[0].cases.every(row => row.value == null && row.reason === 'Pool above 100%'))
  input.opportunities[1].currency = 'USD'
  assert.ok(effortGroups(input).every(g => g.cases[0].reason === 'Mixed pool currencies'))
})

test('incomplete values, bad days, investment, unknown currency and partial ranges stay missing', () => {
  const input = sample([
    { ...base, annualValueHigh: 1000 }, { ...base, id: 'f', investmentRequired: null },
    { ...base, id: 'z', currency: 'XXX' },
  ])
  input.plan.effort = { x: -30 }
  const [gbp, unknown] = effortCharts(input)
  assert.deepEqual(gbp.rows[0].slice(1,3), [null, null])
  assert.deepEqual(gbp.rows[1].slice(1,4), [null, 10_000, null])
  assert.deepEqual(unknown.rows[0].slice(2,4), [null, null])
})

test('suggestions require explicit effort and separate conflicting estimates from elapsed time and savings', () => {
  const readings = suggestedEffort([
    { ...record, response: 'Pilot takes 30 days. Saving 400 person-days. Implementation effort 12.5 person-days.' },
    { ...record, response: 'Build: 4 person-days. Delivery needs 4 person days.' },
    { ...record, response: 'Pilot effort 7 person-days.', sourceArtifactActive: false },
  ])
  assert.deepEqual(readings.map(row => row.days), [12.5, 4])
})
