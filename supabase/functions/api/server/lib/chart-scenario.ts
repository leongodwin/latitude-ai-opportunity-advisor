import { calculateOpportunityValue, sharedBenefitPool, summariseBenefitPools } from './opportunity-value.ts'
import { excludedFromInvestment, investmentCurrency } from './investment-charts.ts'
import type { ChartCase, ChartProps } from './chart-contract.ts'

/** Use the saved endpoints, without filling missing limits from the expected case. */
export function scenarioCase(item: ChartCase, scenario: ChartProps['scenario'] = 'Base'): ChartCase {
  const { benefitRange, investmentRange } = calculateOpportunityValue({ ...item, valueConfidence: undefined })
  const benefit = scenario === 'Base' ? benefitRange.base : scenario === 'Downside' ? item.annualValueLow : item.annualValueHigh
  const investment = scenario === 'Base' ? investmentRange.base : scenario === 'Downside' ? item.investmentRequiredHigh : item.investmentRequiredLow
  return {
    ...item, annualValueBase: benefit ?? null, annualValue: benefit ?? null,
    investmentRequiredBase: investment ?? null, investmentRequired: investment ?? null,
  }
}

export function caseIssue(item: ChartCase, items: ChartCase[]) {
  if (excludedFromInvestment(item)) return 'This case is outside the active portfolio.'
  if (investmentCurrency(item.currency) === 'unknown') return 'Confirm the currency for this case.'
  const label = sharedBenefitPool(item.valueDriverInputs)
  if (label) {
    const pool = summariseBenefitPools(items.filter(row => !excludedFromInvestment(row))).find(row => row.label === label)
    if (!pool || pool.currencyMismatch || pool.missing || pool.overAllocated)
      return 'Resolve the shared benefit allocation before using this forecast.'
  }
  return null
}
