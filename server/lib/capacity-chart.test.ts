import test from 'node:test'
import assert from 'node:assert/strict'
import { capacityCharts, capacityData } from './capacity-chart'
import { capacityPlanSchema } from './capacity-validation'

const opportunity = {
  id: 'case', title: 'Invoices', functionName: 'Finance', currency: 'GBP', status: 'candidate',
  valueValidated: false, valueConfidence: 'low', annualValue: null, investmentRequired: null,
}
const pilot = {
  id: '985aff94-77f3-4430-9377-51dc587ef0c0', opportunityId: 'case', status: 'draft',
  title: 'Trial', startDate: '2028-02-27', targetDate: '2028-03-01',
}
const delivery = { ...pilot, id: 'b', title: 'Delivery', startDate: '2028-03-01', targetDate: '2028-03-02' }
const data = { opportunities: [opportunity], profile: {}, validations: [], initiatives: [pilot, delivery] }
const plan = { effort: { case: 12 }, capacity: {
  assignments: { [pilot.id]: { specialist: 'QA', split: { '2028-02': 50, '2028-03': 100 } } },
  availability: { 'role:qa': { '2028-02': 3, '2028-03': 0 }, 'role:delivery team': { '2028-03': 5 } },
} }

test('capacity splits unique case effort across workstreams, leap days and roles, and handles zero availability', () => {
  const [chart] = capacityCharts({ ...data, plan })
  assert.deepEqual(chart.rows.map(row => row.slice(0, 6)), [
    ['Delivery team', '2028-02', 3, null, null, 'Missing capacity'],
    ['QA', '2028-02', 3, 3, 1, 'At capacity'],
    ['Delivery team', '2028-03', 4, 5, .8, 'Available'],
    ['QA', '2028-03', 2, 0, null, 'Over capacity'],
  ])
  assert.ok(capacityPlanSchema.safeParse(plan.capacity).success)
  assert.ok(!capacityPlanSchema.safeParse({ assignments: { [pilot.id]: { split: { '2028-03': 120 } } } }).success)
  assert.ok(!capacityPlanSchema.safeParse({ availability: { 'role:qa': { '2028-13': 1 } } }).success)
})
test('capacity withholds unknown effort and incomplete shared schedules, and omits cancelled and rejected work', () => {
  const incomplete = { ...delivery, startDate: null }
  const result = capacityData({ ...data, initiatives: [pilot, incomplete], plan })
  assert.equal(result.gaps.length, 1)
  assert.equal(result.rows[0].required, null)
  assert.equal(capacityData({ ...data, plan: {} }).rows[0].status, 'Missing effort')
  assert.equal(capacityCharts({ ...data, plan, opportunities: [{ ...opportunity, status: 'rejected' }] }).length, 0)
  assert.equal(capacityCharts({ ...data, plan, initiatives: [{ ...pilot, status: 'cancelled' }] }).length, 0)
})
