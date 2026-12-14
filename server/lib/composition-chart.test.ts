import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChartCase, ChartInput } from './chart-contract'
import { compositionCharts, compositionGroups, type CompositionPlan } from './composition-chart'
import { compositionPlanSchema } from './composition-validation'

const id = '02734560-3b6d-42cf-aff0-e5d1f9e00348'
const item: ChartCase = {
  id, title:'Invoice', functionName:'Finance', status:'draft', valueConfidence:'low', valueValidated:false,
  currency:'GBP', annualValue:18_000, annualValueBase:18_000, annualValueLow:14_400, investmentRequired:6000,
}
const operationalDrivers = { annualVolume:10000, hourlyRate:30, minutesPerItem:10, cashableShare:0.5, automationRate:0.8, exceptionRate:0.1 }
const linked = { ...item, valueDriverInputs:{ useOperationalValue:true, operationalDrivers, benefitPool:'intake', financialModel:{benefitAllocation:0.6} } }
const data = (plan:CompositionPlan[string], ...opportunities:ChartCase[]):ChartInput => ({
  plan:{composition:{[id]:plan}}, validations:[], profile:{}, opportunities,
})

test('labour model separates cashable share and residual capacity, excludes extras and scales the assigned pool only once', () => {
  const input = data({extraMargin:100, extraAvoidance:200},linked)
  const [row] = compositionCharts(input)[0].rows
  assert.deepEqual(row.slice(1,6),[10800,10800,null,null,null])
  assert.match(String(row[6]),/margin 60, avoidance 120/)
  const [down] = compositionGroups(input,'Downside')[0].rows
  assert.equal(down.forecast,8640)
  assert.equal(down.values[1],8640)
})

test('manual shares stay within the original gross, unknown capacity and unallocated value remain visible', () => {
  const [row] = compositionCharts(data({cashablePct:10, marginPct:30, avoidancePct:50, extraMargin:999},item))[0].rows
  assert.deepEqual(row.slice(1,6),[1800,null,5400,9000,1800])
  assert.doesNotMatch(String(row[6]),/999/)
  assert.deepEqual(compositionCharts(data({},item))[0].rows[0].slice(1,6),[null,null,null,null,18000])
  assert.equal(compositionPlanSchema.safeParse({[id]:{cashablePct:80,marginPct:21}}).success,false)
  assert.equal(compositionPlanSchema.safeParse({[id]:{cashablePct:80,marginPct:20}}).success,true)
})

test('capacity-only work retains zero cash and invalid pools or missing drivers never emit phantom amounts', () => {
  const zero = { ...linked, annualValueBase:0, valueDriverInputs:{ useOperationalValue:true, operationalDrivers:{...operationalDrivers,cashableShare:0} } }
  assert.deepEqual(compositionCharts(data({},zero))[0].rows[0].slice(1,3),[0,36_000])
  const broken = data({},linked, {...linked,id:'y'}, {...item,id:'z',currency:'USD',annualValueBase:null})
  const result = compositionCharts(broken)
  assert.equal(result.length,2)
  assert.ok(result.every(group => group.rows.every(row => row.slice(1,6).every(value => value == null))))
})
