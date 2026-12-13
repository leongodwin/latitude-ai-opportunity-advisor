import { readFinancialModel, readOperationalDrivers, type DriverSource } from '../../../server/lib/opportunity-value'
import type { ProductionOpportunity } from '../types'

/** An observed time reduction is a possible modelling assumption, never proof of
 * automation, exception handling, adoption or a reduction in actual spending. */
export function timeSavingSuggestion(sources: DriverSource[]) {
  const matches = []
  for (const source of sources) {
    if (source.status === 'superseded' || ['rejected', 'not_applicable'].includes(source.outcome)) continue
    const percent = /\b(\d+(?:\.\d+)?)\s*%\s*(?:less (?:handling |processing )?time|(?:handling |processing )?time (?:saving|saved|reduction)s?)\b|\bsav(?:e|es|ing)\s+(\d+(?:\.\d+)?)\s*%\s*(?:of (?:the )?)?(?:handling |processing )?time\b|\b(?:reduc(?:e|es|ing) (?:handling |processing )?time by|(?:handling |processing )?time (?:savings?|saved|reduction)(?: of| is|:)?)\s*(\d+(?:\.\d+)?)\s*%/gi
    for (const match of source.response.matchAll(percent)) {
      const value = Number(match[1] ?? match[2] ?? match[3]) / 100
      if (value > 1 || /(?:[.\d-]|\b(?:not|incorrect|no)\s*)$/i.test(source.response.slice(0, match.index))) continue
      matches.push({ value, quote: match[0], validationId: source.id, sourceArtifactId: source.sourceArtifactId ?? null, reference: source.sourceReference })
    }
  }
  return new Set(matches.map(item => item.value)).size === 1 ? matches[0] : null
}

export function valueGaps(item: Pick<ProductionOpportunity,
  | 'valueDriverInputs' | 'annualValueLow' | 'annualValueBase' | 'annualValueHigh'
  | 'investmentRequiredLow' | 'investmentRequiredBase' | 'investmentRequiredHigh'
  | 'valueFormula' | 'valueSource' | 'valueAssumptions'>) {
  const model = readFinancialModel(item.valueDriverInputs)
  const drivers = readOperationalDrivers(item.valueDriverInputs)
  const missing: string[] = []
  if (item.valueDriverInputs?.useOperationalValue) {
    if (drivers.annualVolume === null) missing.push('volume')
    if (drivers.minutesPerItem === null) missing.push('minutes')
    if (drivers.hourlyRate === null) missing.push('hourly cost')
    if (drivers.automationRate === null) missing.push('automation')
    if (drivers.exceptionRate === null) missing.push('exceptions')
    if (drivers.cashableShare === null) missing.push('cashable share')
  }
  if (model?.annualRecurringCost == null) missing.push('annual running cost')
  if (model?.adoptionRate == null) missing.push('adoption')
  if (model?.benefitAllocation == null) missing.push('allocation')
  if (model?.monthsBeforeBenefits == null) missing.push('benefit delay')
  const range = (name: string, low?: number | null, base?: number | null, high?: number | null) => {
    if (low == null || base == null || high == null) missing.push(name + ' range')
    else if (low > base || base > high) missing.push(name + ' range order')
  }
  range('benefit', item.annualValueLow, item.annualValueBase, item.annualValueHigh)
  range('investment', item.investmentRequiredLow, item.investmentRequiredBase, item.investmentRequiredHigh)
  if (!item.valueFormula?.trim()) missing.push('formula')
  if (!item.valueSource?.trim()) missing.push('source')
  if (!item.valueAssumptions.some(value => value.trim())) missing.push('assumptions')
  return missing
}
