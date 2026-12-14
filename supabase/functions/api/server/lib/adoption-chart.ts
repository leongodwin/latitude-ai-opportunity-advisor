import type { ChartCase, ChartInput, ChartExhibit, ChartProps } from './chart-contract.ts'
import { scenarioCase, caseIssue } from './chart-scenario.ts'
import { calculateOpportunityValue, cashDifference, hasAttestedFinancialModel } from './opportunity-value.ts'
import { findFinancialDisputes } from './financial-disputes.ts'

export const asPercent = (n: number) => Number((100 * n).toFixed(2)) + '%'

export function adoptionCurve(input: ChartInput, row: ChartCase, scenario: ChartProps['scenario'] = 'Base') {
  const issue = caseIssue(row, input.opportunities)
  if (issue) return { issue }
  const calculation = calculateOpportunityValue({ ...scenarioCase(row, scenario), valueConfidence: undefined })
  const { benefit, investmentRange: { base: investment }, financialModel: model } = calculation
  if (benefit == null || investment == null)
    return { issue: scenario === 'Base' ? 'Enter the annual benefit and investment.' : 'Add the corresponding benefit and investment limits to compare this scenario.' }
  if (!model || model.annualRecurringCost == null || model.monthsBeforeBenefits == null || model.benefitAllocation == null)
    return { issue: 'Complete the benefit allocation, start delay and recurring cost to calculate break-even.' }

  // Solve the same first-year function as the value editor, without needing an adoption assumption.
  const months = Math.max(0, 12 - model.monthsBeforeBenefits)
  const full = benefit * model.benefitAllocation * months / 12
  const cost = model.annualRecurringCost + investment
  const net = (rate: number) => cashDifference(full * rate, cost)
  const threshold = cost === 0 ? 0 : full <= 0 || net(1) < 0 ? null : Math.min(1, cost / full)
  const plan = model.adoptionRate
  const rates = new Set(Array.from({length: 11}, (_, i) => i / 10))
  if (threshold != null) rates.add(threshold)
  if (plan != null) rates.add(plan)
  const points = [...rates].sort((a, b) => a-b).map(rate => ({
    rate, net: net(rate), marker: [rate === plan && 'Plan', rate === threshold && 'Break-even'].filter(Boolean).join(' · '),
  }))
  const disputed = findFinancialDisputes([row],input.validations).length > 0
  const status = disputed ? 'Disputed' : hasAttestedFinancialModel(row) ? 'Attested inputs' : 'Estimated'
  const note = [status, threshold == null ? 'No break-even within year one' : 'First-year break-even at '+asPercent(threshold),
    plan == null ? 'No adoption plan' : 'Plan '+asPercent(plan), months+' benefit months', asPercent(model.benefitAllocation)+' allocation'].join(' · ')
  return { issue: null, threshold, full, cost, net, points, plan, note, model, benefit, months, investment }
}

export function adoptionCharts(input: ChartInput): ChartExhibit[] {
  return input.opportunities.flatMap(row => {
    const curve = adoptionCurve(input, row)
    if (curve.issue !== null) return []
    return [{
      kind: 'adoption' as const, title: 'Adoption break-even · '+row.title, currency: row.currency,
      columns: ['Adoption', 'Year one net', 'Marker'], note: curve.note,
      rows: curve.points.map(point => [point.rate, point.net, point.marker]),
    }]
  })
}
