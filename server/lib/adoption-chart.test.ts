import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChartCase, ChartInput } from './chart-contract'
import { adoptionCurve, adoptionCharts } from './adoption-chart'

const financialModel = { adoptionRate: .8, annualRecurringCost: 2400, monthsBeforeBenefits: 2, benefitAllocation: 1 }
const item: ChartCase = {
  id:'1', title:'Invoices', functionName:'Finance', valueSource:'Workshop', currency:'GBP',
  annualValue:18000, investmentRequired:6000, status:'modelled', valueValidated:false, valueConfidence:'low',
  valueDriverInputs:{ financialModel },
}
const input: ChartInput = { plan: {}, profile: {}, opportunities:[item], validations:[] }
test('Break-even includes the delay, all running costs, saved allocation and investment', () => {
  const curve = adoptionCurve(input, item)
  assert.equal(curve.issue, null)
  assert.equal(curve.threshold, .56)
  assert.equal(curve.net(.8),3600)
  assert.deepEqual(adoptionCharts(input)[0].rows.filter(row => row[2]),[[.56,0,'Break-even'],[.8,3600,'Plan']])
  assert.ok(adoptionCurve(input,item,'Downside').issue)
  const downside = adoptionCurve(input,{...item,annualValueLow:14400,investmentRequiredHigh:7200},'Downside')
  assert.equal(downside.issue,null)
  assert.equal(downside.net(.8),0)
  assert.equal(downside.points.filter(p=>p.marker)[0].marker,'Plan · Break-even')
})
test('No adoption assumption required for a threshold. Missing cost, zero and unreachable are distinct.', () => {
  const curve = (model:object) => adoptionCurve(input,{ ...item, valueDriverInputs:{financialModel:{...financialModel,...model}} })
  assert.equal(curve({adoptionRate:null}).threshold,.56)
  assert.equal(curve({benefitAllocation:.5}).threshold,null)
  assert.equal(curve({monthsBeforeBenefits:12}).threshold,null)
  assert.ok(curve({annualRecurringCost:null}).issue)
  assert.equal(adoptionCurve(input,{...item,investmentRequired:0,annualValue:0,valueDriverInputs:{financialModel:{...financialModel,annualRecurringCost:0}}}).threshold,0)
  assert.equal(adoptionCharts({...input,opportunities:[{...item,latestDecision:'defer'}]}).length,0)
})
