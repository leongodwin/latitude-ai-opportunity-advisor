export type ValueConfidence = 'unvalidated' | 'low' | 'medium' | 'high'

export interface OpportunityValueInputs {
  annualValue?: number | null
  annualValueLow?: number | null
  annualValueBase?: number | null
  annualValueHigh?: number | null
  investmentRequired?: number | null
  investmentRequiredLow?: number | null
  investmentRequiredBase?: number | null
  investmentRequiredHigh?: number | null
  valueConfidence?: ValueConfidence
}

export interface OpportunityValueRange {
  low: number | null
  base: number | null
  high: number | null
}

export interface OpportunityValueCalculation {
  benefit: number | null
  benefitRange: OpportunityValueRange
  netValue: number | null
  netValueRange: OpportunityValueRange
  paybackMonths: number | null
  paybackMonthsRange: OpportunityValueRange
  confidenceAdjustedValue: number | null
  confidenceAdjustedValueRange: OpportunityValueRange
}

const confidenceFactors: Record<ValueConfidence, number> = {
  unvalidated: 0,
  low: 0.5,
  medium: 0.75,
  high: 1,
}

function range(
  low: number | null | undefined,
  base: number | null | undefined,
  high: number | null | undefined,
  fallback: number | null | undefined,
): OpportunityValueRange {
  const value = fallback ?? null
  return { low: low ?? value, base: base ?? value, high: high ?? value }
}

function subtract(benefit: number | null, investment: number | null) {
  return benefit === null || investment === null ? null : benefit - investment
}

function payback(benefit: number | null, investment: number | null) {
  return benefit === null || investment === null || benefit <= 0
    ? null
    : Math.round((investment / benefit) * 12 * 100) / 100
}

export function calculateOpportunityValue(
  inputs: OpportunityValueInputs,
): OpportunityValueCalculation {
  const benefits = range(
    inputs.annualValueLow,
    inputs.annualValueBase,
    inputs.annualValueHigh,
    inputs.annualValue,
  )
  const investments = range(
    inputs.investmentRequiredLow,
    inputs.investmentRequiredBase,
    inputs.investmentRequiredHigh,
    inputs.investmentRequired,
  )
  const netValueRange = {
    low: subtract(benefits.low, investments.low),
    base: subtract(benefits.base, investments.base),
    high: subtract(benefits.high, investments.high),
  }
  const paybackMonthsRange = {
    low: payback(benefits.low, investments.low),
    base: payback(benefits.base, investments.base),
    high: payback(benefits.high, investments.high),
  }
  const factor = confidenceFactors[inputs.valueConfidence ?? 'unvalidated']
  const confidenceAdjustedValueRange = {
    low: benefits.low === null ? null : benefits.low * factor,
    base: benefits.base === null ? null : benefits.base * factor,
    high: benefits.high === null ? null : benefits.high * factor,
  }
  return {
    benefit: benefits.base,
    benefitRange: benefits,
    netValue: netValueRange.base,
    netValueRange,
    paybackMonths: paybackMonthsRange.base,
    paybackMonthsRange,
    confidenceAdjustedValue: confidenceAdjustedValueRange.base,
    confidenceAdjustedValueRange,
  }
}
