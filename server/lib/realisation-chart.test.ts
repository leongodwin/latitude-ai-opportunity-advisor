import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChartInput } from './chart-contract'
import { realisationModel, realisationCharts } from './realisation-chart'

const item = {
  id:'1', title:'Invoices', functionName:'Finance', currency:'GBP',
  annualValue:18000, investmentRequired:6000, status:'modelled', valueValidated:false, valueConfidence:'low',
  valueDriverInputs:{ financialModel:{ adoptionRate:.8, annualRecurringCost:2400, monthsBeforeBenefits:2, benefitAllocation:1 } },
}
const initiative = {id:'a', title:'Entry', opportunityId:'1', startDate:'2024-01-24', targetDate:'2024-03-04', status:'ready'}
const input: ChartInput = { plan: {}, profile: {}, opportunities:[item], validations:[], initiatives:[initiative] }
test('Quarterly net reconciles to first year even with multiple milestones and sourced observations', () => {
  const saved = {...input, initiatives:[initiative,{...initiative,id:'b',startDate:'2024-03-04'}],
    sources:[{id:'s',title:'Ledger'}], plan:{ realised:{'GBP:2024 Q1':{benefit:0,sourceId:'s'}} }}
  const [chart] = realisationCharts(saved)
  assert.deepEqual(chart.rows[0].slice(0,6),['2024 Q1',6000,600,1200,-5400,0])
  assert.match(String(chart.rows[0][6]),/Ledger/)
  assert.equal(chart.rows[3][4],3600)
  assert.equal(chart.rows[1][5],null)
  assert.equal(realisationCharts({...saved,sources:[]})[0].rows[0][5],null)
})
test('Only scheduled and unblocked cases enter the forecast, each currency separately', () => {
  const result = realisationModel({...input,opportunities:[item,{...item,id:'2',currency:'USD'},{...item,id:'3'}],
    initiatives:[initiative,{...initiative,id:'b',opportunityId:'2'},{...initiative,id:'c',opportunityId:'3',status:'blocked'}]})
  assert.deepEqual(result.groups.map(row=>row.currency),['GBP','USD'])
  assert.equal(result.excluded[0].reason,'Blocked workstream')
  assert.equal(realisationModel(input,'Downside').groups.length,0)
  assert.equal(realisationModel({...input,initiatives:[]}).groups.length,0)
})

test('Downstream cases wait for predecessor issues to be resolved', () => {
  const parent = {...initiative,id:'parent',status:'blocked',opportunityId:null,targetDate:'2024-01-22'}
  const child = {...initiative,dependencyIds:['parent']}
  assert.equal(realisationModel({...input,initiatives:[parent,child]}).groups.length,0)
  assert.equal(realisationModel({...input,initiatives:[child]}).groups.length,0)
  assert.equal(realisationModel({...input,initiatives:[{...parent,status:'complete'},child]}).groups.length,1)
})
