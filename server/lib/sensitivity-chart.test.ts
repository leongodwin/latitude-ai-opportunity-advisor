import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChartInput, ChartCase } from './chart-contract'
import { sensitivityCharts, tornadoModel } from './sensitivity-chart'

const financialModel = { adoptionRate: 0.8, annualRecurringCost: 2400, monthsBeforeBenefits: 2, benefitAllocation: 1 }
const operationalDrivers = { annualVolume: 10_000, hourlyRate: 30, minutesPerItem: 10, automationRate: 0.8, exceptionRate: 0.1, cashableShare: 0.5 }
const invoice: ChartCase = {
  id: 'x', title: 'Invoice triage', currency: 'GBP', functionName: 'Finance',
  valueValidated: false, valueConfidence: 'high', status: 'draft',
  annualValue: 18_000, investmentRequired: 6000,
  annualValueBase: 18_000, annualValueLow: 14_400, annualValueHigh: 21_600,
  investmentRequiredBase: 6_000, investmentRequiredLow: 4800, investmentRequiredHigh: 7200,
  valueDriverInputs: { financialModel, operationalDrivers, useOperationalValue: true },
}
const sample = (...cases: ChartCase[]): ChartInput => ({ opportunities: cases, validations: [], plan: {}, profile: {} })

test('sensitivity varies only one input, preserves lag, reverses costs and sorts by spread', () => {
  const input = sample(invoice)
  const [chart] = sensitivityCharts(input)
  assert.equal(chart.rows.length, 9)
  const impacts = (label: string) => chart.rows.find(r => r[0] === label)?.slice(1,4).map(x => Math.round(Number(x)))
  assert.deepEqual(impacts('Adoption'), [-1500,1500,3600])
  assert.deepEqual(impacts('Exception rate'), [1333,-1333,3600])
  assert.deepEqual(impacts('Annual volume'), [-1200,1200,3600])
  assert.deepEqual(impacts('Hourly labour cost'), [-1200,1200,3600])
  assert.deepEqual(impacts('Recurring cost'), [240,-240,3600])
  assert.deepEqual(impacts('Investment'), [600,-600,3600])
  assert.equal(chart.rows[0][0], 'Cashable share')
})

test('conservative and optimistic operating changes use selected limits and retain shared allocations', () => {
  const input = sample({ ...invoice, valueDriverInputs: {
    ...invoice.valueDriverInputs, benefitPool:'admin', financialModel: { ...financialModel, benefitAllocation: 0.5 },
  } })
  const downside = tornadoModel(input,'x','Downside')
  assert.equal(downside.net,-4800)
  assert.equal(Math.round(downside.rows!.find(row => row.label === 'Annual volume')!.high),480)
  const upside = tornadoModel(input,'x','Upside')
  assert.equal(upside.net,0)
  assert.equal(Math.round(upside.rows!.find(row => row.label === 'Annual volume')!.high),720)
})

test('manual cases show gross sensitivity while incomplete, excluded and overclaimed cases are withheld', () => {
  const manual = { ...invoice, valueDriverInputs: { financialModel }, annualValueLow:null }
  assert.equal(sensitivityCharts(sample(manual))[0].rows.length,4)
  assert.ok(tornadoModel(sample(manual),'x','Downside').issue)
  const pooled = { ...invoice, valueDriverInputs: { financialModel, benefitPool:'shared' } }
  assert.deepEqual(sensitivityCharts(sample(pooled,{...pooled,id:'y'},{...invoice,latestDecision:'defer'}, { ...invoice,id:'z',valueDriverInputs:{} })),[])
  assert.deepEqual(sensitivityCharts(sample({ ...invoice, annualValueBase:20_000 })),[])
})
