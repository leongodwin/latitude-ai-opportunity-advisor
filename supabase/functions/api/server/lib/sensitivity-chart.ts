import type { ChartExhibit, ChartInput, ChartProps } from './chart-contract.ts'
import { caseIssue, scenarioCase } from './chart-scenario.ts'
import { findFinancialDisputes } from './financial-disputes.ts'
import { investmentCurrency } from './investment-charts.ts'
import {
  calculateOperationalValue, calculateOpportunityValue, cashDifference, hasAttestedFinancialModel,
  readOperationalDrivers, type OperationalDrivers,
} from './opportunity-value.ts'

const format = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 })
type Driver = {
  label: string
  low: number
  high: number
  current: string
  lowText: string
  highText: string
}

export function tornadoModel(input: ChartInput, id: string, scenario: ChartProps['scenario'] = 'Base') {
  const item = input.opportunities.find(row => row.id === id)
  if (!item) return { issue: 'Select an active opportunity to compare its drivers.' }
  const issue = caseIssue(item, input.opportunities)
  if (issue) return { issue }
  const currency = investmentCurrency(item.currency)

  const view = scenarioCase(item, scenario)
  const inputs = { ...view, valueConfidence: undefined }
  const calc = calculateOpportunityValue(inputs)
  const net = calc.netValue
  const model = calc.financialModel
  const gross = calc.benefitRange.base
  const investment = calc.investmentRange.base
  if (model == null || model.adoptionRate == null || model.annualRecurringCost == null
    || net == null || !Number.isFinite(net) || gross == null || investment == null)
    return { issue: 'Complete the financial model and the selected scenario’s benefit and investment to compare drivers.' }

  const rows: Driver[] = []
  function stress(label: string, value: number, unit: string, recalculate: (next: number) => number | null) {
    const rate = unit === '%'
    const low = rate ? Math.max(0, value - 0.1) : 0.9 * value
    const high = rate ? Math.min(1, value + 0.1) : 1.1 * value
    const show = (n: number) => format.format(rate ? n * 100 : n) + unit
    const a = recalculate(low), b = recalculate(high)
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return
    rows.push({
      label, low: cashDifference(a, net!), high: cashDifference(b, net!),
      current: show(value), lowText: show(low), highText: show(high),
    })
  }

  // Preserve the selected scenario's allocation, delay, investment and costs for every benefit stress.
  const withBenefit = (n: number) => calculateOpportunityValue({ ...inputs, annualValueBase: n }).netValue
  const withModel = (patch: Partial<typeof model>) => calculateOpportunityValue({
    ...inputs, valueDriverInputs: { ...inputs.valueDriverInputs, financialModel: { ...model, ...patch } },
  }).netValue
  stress('Adoption', model.adoptionRate, '%', adoptionRate => withModel({ adoptionRate }))
  stress('Recurring cost', model.annualRecurringCost, '', annualRecurringCost => withModel({ annualRecurringCost }))
  stress('Investment', investment, '', investmentRequiredBase => calculateOpportunityValue({ ...inputs, investmentRequiredBase }).netValue)

  const drivers = readOperationalDrivers(item.valueDriverInputs)
  const baseline = calculateOperationalValue(drivers).grossCashableBenefit
  const linked = item.valueDriverInputs?.useOperationalValue === true
  const stored = calculateOpportunityValue({ ...item, valueConfidence: undefined }).benefitRange.base
  if (linked && (baseline == null || baseline !== stored)) return { issue: 'Review the operating inputs. They no longer reconcile to the saved gross benefit.' }
  const scaled = linked && baseline != null && (baseline > 0 || gross === 0)
  if (scaled) {
    const operational: [keyof OperationalDrivers, string, string][] = [
      ['annualVolume', 'Annual volume', ''],
      ['hourlyRate', 'Hourly labour cost', '/h'],
      ['exceptionRate', 'Exception rate', '%'],
      ['automationRate', 'Automation rate', '%'],
      ['minutesPerItem', 'Minutes per item', ' min'],
      ['cashableShare', 'Cashable share', '%'],
    ]
    for (const [key, label, unit] of operational) {
      const value = drivers[key]
      if (value == null) continue
      stress(label, value, unit, n => {
        const benefit = calculateOperationalValue({ ...drivers, [key]: n }).grossCashableBenefit
        // Hold the ratio between the chosen scenario and the saved operating model constant.
        return benefit == null ? null : withBenefit(baseline ? benefit * (gross / baseline) : benefit)
      })
    }
  } else {
    stress('Annual gross', gross, '', withBenefit)
  }
  rows.sort((a, b) => Math.abs(b.high - b.low) - Math.abs(a.high - a.low))
  const records = input.validations.filter(row => row.opportunityId === id && row.sourceArtifactActive !== false
    && row.status !== 'superseded' && row.subjectType !== 'decision')
  const disputed = findFinancialDisputes([item], records).length > 0
  const status = disputed ? 'Disputed' : hasAttestedFinancialModel(item) ? 'Attested inputs' : 'Provisional inputs'
  const note = status + '. Year one net change, one input at a time. Rates ±10 percentage points within 0–100%, other inputs ±10%.'
  return { item, currency, net, rows, note, records, model, investment, gross, scaled, status }
}

export function sensitivityCharts(input: ChartInput): ChartExhibit[] {
  return input.opportunities.flatMap((item): ChartExhibit[] => {
    const model = tornadoModel(input, item.id)
    if (!model.rows?.length) return []
    return [{
      kind: 'tornado', title: 'Investment sensitivity · ' + item.title,
      note: model.note, currency: model.currency,
      columns: ['Driver', 'Lower input Δ', 'Higher input Δ', 'Base net', 'Lower input', 'Higher input'],
      rows: model.rows.map(row => [row.label, row.low, row.high, model.net, row.lowText, row.highText]),
    }]
  })
}
