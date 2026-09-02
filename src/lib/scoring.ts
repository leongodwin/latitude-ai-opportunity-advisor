import type { Opportunity } from '../types'

export const formatCurrency = (value: number, compact = false) =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
    notation: compact ? 'compact' : 'standard',
  }).format(value)

export const formatNumber = (value: number) =>
  new Intl.NumberFormat('en-GB').format(value)

export const totalAnnualValue = (items: Opportunity[]) =>
  items.reduce((sum, item) => sum + item.annualValue, 0)

export const totalInvestment = (items: Opportunity[]) =>
  items.reduce((sum, item) => sum + item.investment, 0)

export const weightedConfidence = (items: Opportunity[]) => {
  const weights = { High: 1, Medium: 0.72, Low: 0.42 }
  const value = items.reduce(
    (sum, item) => sum + item.annualValue * weights[item.confidence],
    0,
  )
  return Math.round(value)
}

export const paybackMonths = (item: Opportunity) =>
  Math.max(1, Math.round((item.investment / item.annualValue) * 12))

export const scoreBand = (score: number) => {
  if (score >= 85) return 'Priority'
  if (score >= 70) return 'Promising'
  return 'Investigate'
}
