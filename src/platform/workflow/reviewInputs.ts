import {
  calculateOperationalValue,
  operationalFormula,
  readOperationalDrivers,
  readFinancialModel,
  type FinancialModel,
  type OperationalDrivers,
  type OpportunityValueInputs,
} from '../../../server/lib/opportunity-value'
import type { ProductionOpportunity } from '../types'

export const priorityScores = [
  ['valueScore', 'Value'],
  ['feasibilityScore', 'Feasibility'],
  ['readinessScore', 'Readiness'],
  ['strategicAlignmentScore', 'Strategic fit'],
  ['riskScore', 'Risk'],
] as const

export const operationalFields = [
  ['annualVolume', 'Items per year'],
  ['minutesPerItem', 'Minutes per item'],
  ['hourlyRate', 'Loaded cost per hour'],
  ['automationRate', 'Automation of eligible work %'],
  ['exceptionRate', 'Exceptions excluded %'],
  ['cashableShare', 'Cashable share of capacity %'],
] as const
export const financialFields = [
  ['annualRecurringCost', 'Annual recurring cost'],
  ['adoptionRate', 'Expected adoption %'],
  ['benefitAllocation', 'Benefit allocated to this case %'],
  ['monthsBeforeBenefits', 'Months before benefits start'],
] as const

export function operationalDraft<T extends OpportunityValueInputs>(
  current: T,
  inputs: Record<string, unknown>,
) {
  if (!inputs.useOperationalValue) return { ...current, valueDriverInputs: inputs }
  const result = calculateOperationalValue(readOperationalDrivers(inputs))
  return {
    ...current,
    valueDriverInputs: {
      ...inputs,
      financialModel: readFinancialModel(inputs) ?? {
        annualRecurringCost: null,
        adoptionRate: null,
        benefitAllocation: null,
        monthsBeforeBenefits: null,
      },
    },
    annualValueBase: result.grossCashableBenefit,
    annualValue: result.grossCashableBenefit,
    annualHoursSaved: result.releasedHours,
    valueFormula: operationalFormula,
  }
}

export function changeInput<T extends OpportunityValueInputs>(
  item: T,
  key: keyof OperationalDrivers | keyof FinancialModel,
  value: number | null,
) {
  const inputs = item.valueDriverInputs
  const labour = readOperationalDrivers(inputs)
  if (key in labour)
    return operationalDraft(item, {
      ...inputs,
      operationalDrivers: { ...labour, [key]: value },
    })
  return {
    ...item,
    valueDriverInputs: {
      ...inputs,
      financialModel: {
        annualRecurringCost: null,
        adoptionRate: null,
        benefitAllocation: null,
        monthsBeforeBenefits: null,
        ...readFinancialModel(inputs),
        [key]: value,
      },
    },
  }
}

export const rangeRows = [
  ['Annual value', 'annualValueLow', 'annualValueBase', 'annualValueHigh'],
  ['Investment', 'investmentRequiredLow', 'investmentRequiredBase', 'investmentRequiredHigh'],
] as const

export function unorderedRanges(item: OpportunityValueInputs) {
  return rangeRows
    .filter(([, low, base, high]) => {
      const values = [item[low], item[base], item[high]].filter((n): n is number => n != null)
      return values.some((n, i) => i > 0 && n < values[i - 1])
    })
    .map(([name]) => name)
}

/** A consultant chooses the sensitivity. Never replace an observed endpoint,
 * treat missing as zero, or update linked base values to make a range fit. */
export function rangeProposal(item: OpportunityValueInputs, spread: number | null) {
  if (spread === null || !Number.isFinite(spread) || spread < 0 || spread > 100) return null
  const patch: Partial<Record<(typeof rangeRows)[number][1 | 3], number>> = {}
  const notes: string[] = []
  for (const [label, low, base, high] of rangeRows) {
    const amount = item[base]
    if (amount == null || amount < 0 || !Number.isFinite(amount)) continue
    for (const [field, sign, end] of [
      [low, -1, 'low'],
      [high, 1, 'high'],
    ] as const) {
      if (item[field] != null) continue
      const value = Math.round(amount * (100 + sign * spread)) / 100
      if (!Number.isFinite(value)) continue
      patch[field] = value
      notes.push(
        `${label.toLowerCase()} ${end} ${value.toLocaleString('en-GB', { maximumFractionDigits: 2 })}`,
      )
    }
  }
  if (!notes.length || unorderedRanges({ ...item, ...patch }).length) return null
  return {
    patch,
    notes,
    assumption: `Illustrative sensitivity of ${spread}% around the base when entered. Consultant estimates for ${notes.join(', ')}.`,
  }
}

export function applyRangeProposal<
  T extends OpportunityValueInputs & Pick<ProductionOpportunity, 'valueAssumptions'>,
>(item: T, spread: number | null) {
  const proposal = rangeProposal(item, spread)
  if (!proposal) return item
  return { ...item, ...proposal.patch, valueAssumptions: [...item.valueAssumptions, proposal.assumption] }
}
