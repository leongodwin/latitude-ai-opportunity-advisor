import { findFinancialDisputes } from './financial-disputes'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  disputeForecast, peakFunding, evidenceConfidence,
  excludedFromInvestment,
  financialWarnings,
  investmentSeries,
  positionOnMatrix,
  summariseInvestment,
} from './investment-charts'
import { calculateOpportunityValue } from './opportunity-value'
import { buildReportContext } from '../services/report-context'
import { buildDeterministicAdvisorReport } from '../services/deterministic-report'

const example = {
  id: 'o1',
  title: 'Triage',
  valueScore: 5,
  feasibilityScore: 3,
  currency: 'GBP',
  annualValue: 120000,
  annualValueLow: 90000,
  annualValueBase: 120000,
  annualValueHigh: 150000,
  investmentRequired: 13000,
  investmentRequiredLow: 10000,
  investmentRequiredBase: 13000,
  investmentRequiredHigh: 18000,
  valueDriverInputs: {
    financialModel: {
      adoptionRate: 0.5,
      benefitAllocation: 0.5,
      monthsBeforeBenefits: 6,
      annualRecurringCost: 6000,
    },
  },
  valueConfidence: 'medium' as const,
  valueAssumptions: [],
  paybackMonths: 0,
  valueValidated: false,
  status: 'draft',
}

test('report matrix uses snapshot case IDs and actual scores, including cases with no recorded solution', () => {
  const { valueRanges } = buildReportContext({
    opportunities: [
      example,
      {
        ...example,
        id: 'o2',
        feasibilityScore: '1',
        valueScore: null,
        priorityBand: 'now',
        annualValueBase: null,
      },
    ],
    validations: [],
    roadmap: [],
    staleDependencies: [],
    numericClaims: [],
  })
  assert.deepEqual(positionOnMatrix(valueRanges[0]), { x: 3, y: 5 })
  assert.equal(valueRanges[1].id, 'o2')
  assert.equal(positionOnMatrix(valueRanges[1]), null)
  assert.equal(valueRanges[1].paybackMonths, null)
  assert.equal(positionOnMatrix({ ...example, priorityBand: 'do_not_pursue' }), null)
  assert.equal(positionOnMatrix({ ...example, id: null }), null)
  assert.equal(positionOnMatrix({ ...example, valueScore: 6 }), null)
})

test('matrix uses weakest confirmed and sourced evidence confidence for the matching case only', () => {
  const record = {
    opportunityId: 'o1',
    subjectType: 'process',
    sourceReference: 'Recorded interview',
    sourceArtifactId: 'source-1',
    status: 'validated',
    outcome: 'confirmed',
    confidence: 'high',
  }
  assert.equal(evidenceConfidence(example, [{ ...record, opportunityId: 'o2' }]), 'unverified')
  assert.equal(evidenceConfidence(example, [{ ...record, sourceArtifactActive: false }]), 'unverified')
  assert.equal(evidenceConfidence(example, [{ ...record, status: 'open' }]), 'unverified')
  assert.equal(evidenceConfidence(example, [{ ...record, sourceArtifactId: null }]), 'unverified')
  assert.equal(evidenceConfidence(example, [{ ...record, subjectType: 'decision' }]), 'unverified')
  assert.equal(evidenceConfidence(example, [{ ...record, confidence: 'unverified' }]), 'unverified')
  assert.equal(evidenceConfidence(example, [{ ...record, confidence: undefined }]), 'low')
  assert.equal(evidenceConfidence(example, [record]), 'high')
  assert.equal(evidenceConfidence(example, [record, { ...record, confidence: 'low' }]), 'low')
  const disputed = { ...record, status: 'open', outcome: 'review', id: 'v2', response: 'Adoption rate 80%.' }
  assert.equal(evidenceConfidence(example, [record, disputed]), 'unverified')
  assert.equal(evidenceConfidence(example, [record, { ...disputed, status: 'superseded' }]), 'high')
})

test('an incomplete legacy model is provisional even when the stored flag is true', () => {
  const legacy = { ...example, valueValidated: true, valueDriverInputs: {} }
  const summary = summariseInvestment([legacy]).single!
  assert.equal(summary.totalAnnualValue, example.annualValueBase)
  assert.equal(summary.provisionalAnnualValue, example.annualValueBase)
  assert.equal(summary.validatedCount, 0)
  assert.equal(summary.provisionalCount, 1)
  assert.equal(investmentSeries([legacy], 'Base', 3), null)
  assert.equal(investmentSeries([example, legacy], 'Downside', 5), null)
})

test('exact break-even does not turn floating point residuals into a payback estimate', () => {
  const record = {
    currency: 'GBP', annualValue: 100, investmentRequired: 1,
    valueDriverInputs: { financialModel: {
      adoptionRate: 0.03, benefitAllocation: 0.1, annualRecurringCost: 0.3, monthsBeforeBenefits: 0,
    } },
  }
  const model = calculateOpportunityValue(record)
  const series = investmentSeries([record], 'Base', 5)!
  assert.equal(model.annualNetBenefitRange.base, 0)
  assert.equal(model.paybackMonths, null)
  assert.equal(series.payback, null)
  assert.equal(series.annual[1].net, 0)
  assert.equal(series.waterfall[4].to, 0)
  const free = investmentSeries([{ ...record, investmentRequired: 0 }], 'Base', 5)!
  assert.ok(free.points.every(point => point.balance === 0))
  assert.ok(free.annual.every(row => row.net === 0 && row.cumulative === 0))
  const margin = { ...record, valueDriverInputs: { financialModel: { ...record.valueDriverInputs.financialModel, annualRecurringCost: 0.29 } } }
  assert.equal(investmentSeries([margin], 'Base', 5)?.payback, 1200)
})

test('deferred and rejected cases leave the matrix, forecasts, warnings and totals together', () => {
  for (const change of [{ status: 'deferred' }, { latestDecision: 'defer' }, { latestDecision: 'reject' }]) {
    const excluded = { ...example, id: 'paused', currency: 'XXX', ...change }
    assert.equal(excludedFromInvestment(excluded), true)
    assert.equal(positionOnMatrix(excluded), null)
    assert.deepEqual(summariseInvestment([example, excluded]), summariseInvestment([example]))
    assert.deepEqual(investmentSeries([example, excluded], 'Base', 3), investmentSeries([example], 'Base', 3))
  }
  assert.equal(excludedFromInvestment({ latestDecision: 'approve' }), false)
})

test('financial waterfall matches shared net calculation and five year chart includes costs from month zero', () => {
  const series = investmentSeries([example], 'Base', 5)!
  assert.equal(series.waterfall.at(-1)?.to, calculateOpportunityValue(example).netValue)
  assert.deepEqual(series.points.slice(0, 3), [
    { month: 0, balance: -13000 },
    { month: 6, balance: -16000 },
    { month: 12, balance: -4000 },
  ])
  assert.equal(series.payback, 14)
  assert.equal(series.annual[4].cumulative, 92000)
  assert.equal(series.points.at(-1)?.balance, 92000)
  assert.equal(investmentSeries([example], 'Downside', 3)?.annual[0].net, 11250 - 6000 - 18000)
  assert.equal(investmentSeries([example], 'Upside', 3)?.annual[0].net, 18750 - 6000 - 10000)
})

test('scenario previews are temporary, isolate currencies, reject partial inputs and exclude rejected opportunities', () => {
  const preview = investmentSeries([example], 'Base', 3, { adoptionPoints: -100, extraMonths: 3 })!
  assert.equal(preview.payback, null)
  assert.equal(preview.annual[0].net, -19000)
  assert.equal(example.valueDriverInputs.financialModel.adoptionRate, 0.5)
  assert.equal(investmentSeries([example, { ...example, currency: 'USD' }], 'Base', 3), null)
  assert.equal(investmentSeries([example, { ...example, annualValueBase: null }], 'Base', 3), null)
  assert.equal(investmentSeries([{ ...example, annualValueLow: null }], 'Downside', 3), null)
  assert.equal(investmentSeries([{ ...example, valueDriverInputs: {} }], 'Base', 3), null)
  assert.equal(
    investmentSeries([example, { ...example, status: 'rejected' }], 'Base', 3)?.annual[0].net,
    -4000,
  )
})

test('decision pack excludes non-pursuit and rejected cases from totals, payback and recommendations', () => {
  const excluded = { ...example, id: 'o2', title: 'On hold', currency: 'USD', priorityBand: 'do_not_pursue' }
  const inputs = { validations: [], roadmap: [], staleDependencies: [], numericClaims: [] }
  const report = buildDeterministicAdvisorReport(
    buildReportContext({ ...inputs, opportunities: [example, excluded] }),
  )
  assert.equal(report.decisionPack.quantifiedOutcome.currency, 'GBP')
  assert.equal(report.decisionPack.quantifiedOutcome.paybackMonthsBase, 14)
  assert.equal(report.recommendations.length, 1)
  const none = buildDeterministicAdvisorReport(buildReportContext({ ...inputs, opportunities: [excluded] }))
  assert.equal(none.decisionPack.recommendation, 'defer')
  assert.equal(none.decisionPack.quantifiedOutcome.annualValueBase, null)
})

test('named shared benefits count once before adoption without reducing the investment or applying shares twice', () => {
  const shared = {
    ...example,
    valueDriverInputs: { ...example.valueDriverInputs, benefitPool: 'Triage time' },
  }
  const cases = [
    shared,
    {
      ...shared,
      id: 'o2',
      valueValidated: true,
      valueDriverInputs: { ...shared.valueDriverInputs, benefitPool: ' TRIAGE   Time ' },
    },
  ]
  const summary = summariseInvestment(cases)
  assert.deepEqual(summary.warnings, [])
  assert.equal(summary.single?.totalAnnualValue, 120000)
  assert.equal(summary.single?.validatedAnnualValue, 60000)
  assert.equal(summary.single?.provisionalAnnualValue, 60000)
  assert.equal(summary.single?.totalInvestmentRequired, 26000)
  const series = investmentSeries(cases, 'Base', 3)!
  assert.equal(series.waterfall[0].to, 120000)
  assert.equal(series.annual[0].benefit, 30000)
  assert.equal(series.annual[0].net, -8000)
  assert.equal(series.payback, 14)
  const overlapping = [...cases, shared]
  assert.equal(investmentSeries(overlapping, 'Base', 3), null)
  assert.equal(summariseInvestment(overlapping).single?.totalAnnualValue, null)
  assert.equal(summariseInvestment(overlapping).single?.totalInvestmentRequired, 39000)
  assert.match(financialWarnings(overlapping)[0], /100%/)
  const mixed = [shared, { ...shared, currency: 'USD' }, { ...example, currency: 'EUR' }]
  assert.match(financialWarnings(mixed, 'GBP')[0], /different currencies/)
  assert.deepEqual(financialWarnings(mixed, 'EUR'), [])
  assert.deepEqual(
    summariseInvestment(mixed).currencySummaries.map((item) => item.totalAnnualValue),
    [120000, null, null],
  )
  assert.match(
    financialWarnings([{ ...shared, valueDriverInputs: { benefitPool: 'Triage time' } }])[0],
    /missing allocation/,
  )
})

test('a deferred case compares competing source forecasts without entering the funding totals',()=>{
  const saved={...example,latestDecision:'defer',annualValue:43200,annualValueBase:43200,investmentRequiredBase:12000,
    valueDriverInputs:{useOperationalValue:true,
      operationalDrivers:{annualVolume:36000,minutesPerItem:8,hourlyRate:30,automationRate:0.5,exceptionRate:0,cashableShare:0.6},
      financialModel:{adoptionRate:0.8,benefitAllocation:1,monthsBeforeBenefits:3,annualRecurringCost:2000}}}
  const [reply]=findFinancialDisputes([saved],[{id:'source',opportunityId:saved.id,response:'Cashable share is 20%. Implementation cost is £18,000.'}])
  const result=disputeForecast(saved,reply)!
  assert.equal(result.before.annual[2].cumulative,77040)
  assert.equal(result.after.annual[2].cumulative,7680)
  assert.deepEqual(peakFunding(result.before.points),{month:3,balance:-12500})
  assert.deepEqual(peakFunding(result.after.points),{month:3,balance:-18500})
  assert.deepEqual(peakFunding([{month:0,balance:0},{month:12,balance:150}]),{month:0,balance:0})
  assert.equal(disputeForecast(saved,{...reply,status:'ambiguous'}),null)
  assert.equal(investmentSeries([saved],'Base',3),null)
})
