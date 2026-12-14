import type { ChartExhibit, ChartInput } from './chart-contract.ts'
import { findFinancialDisputes } from './financial-disputes.ts'
import {
  evidenceConfidence, excludedFromInvestment, investmentCurrency, type EvidenceReference,
} from './investment-charts.ts'
import { calculateOpportunityValue, hasAttestedFinancialModel, sharedBenefitPool, summariseBenefitPools } from './opportunity-value.ts'

export const effortColours = {
  high: '#0c7169', medium: '#30669a', low: '#925509', unverified: '#64727d', disputed: '#a42e51',
}

/** Calendar durations and time saved are not estimates of implementation effort. */
export function suggestedEffort(records: EvidenceReference[]) {
  const readings = new Map<number, string>()
  for (const row of records) {
    if (row.status === 'superseded' || row.sourceArtifactActive === false || row.subjectType === 'decision'
      || ['rejected', 'not_applicable'].includes(row.outcome)) continue
    const source = row.response ?? ''
    const pattern = /\b(?:implementation|delivery|build|pilot)(?:\s+effort)?\s*(?:(?:is|of|requires|needs|takes|estimated at|:|=)\s*)?(\d+(?:\.\d+)?)\s*person[- ]days?\b/gi
    for (const match of source.matchAll(pattern)) {
      const days = Number(match[1])
      if (Number.isFinite(days) && days <= 1_000_000) readings.set(days, row.sourceReference || match[0])
    }
  }
  return Array.from(readings, ([days, source]) => ({ days, source }))
}

function axisMaximum(max: number) {
  if (!max) return 1
  const step = 10 ** (Math.floor(Math.log10(max)) - 1)
  return Math.ceil((1.12 * max) / (step * 4)) * step * 4
}

export function effortAxes(rows: ChartExhibit['rows']) {
  let x = 0, y = 0
  for (const [, days, value] of rows) {
    if (typeof days !== 'number' || typeof value !== 'number') continue
    x = Math.max(x, days)
    y = Math.max(y, value)
  }
  return { days: axisMaximum(x), value: axisMaximum(y) }
}

function amount(value: number | null | undefined) {
  return value != null && value >= 0 && Number.isFinite(value) ? value : null
}

export function effortGroups(input: ChartInput) {
  const active = input.opportunities.filter(item => !excludedFromInvestment(item))
    .map(item => ({ ...item, currency: investmentCurrency(item.currency) }))
  const disputed = new Set(findFinancialDisputes(active, input.validations).map(row => row.opportunityId))
  const pools = new Map(summariseBenefitPools(active).map(pool => [pool.label, pool]))
  return [...new Set(active.map(item => item.currency))].sort().map(currency => {
    const rows = active.filter(item => item.currency === currency).map(item => {
      const records = input.validations.filter(record => record.opportunityId === item.id)
      const calc = calculateOpportunityValue({ ...item, valueConfidence: undefined })
      const pool = pools.get(sharedBenefitPool(item.valueDriverInputs))
      const share = calc.financialModel?.benefitAllocation ?? (pool ? null : 1)
      const reason = currency === 'unknown' ? 'Confirm currency'
        : pool?.currencyMismatch ? 'Mixed pool currencies'
        : pool?.missing ? 'Incomplete pool allocation'
        : pool?.overAllocated ? 'Pool above 100%'
        : amount(calc.benefitRange.base) == null ? 'Missing annual value' : ''
      const value = reason || share == null ? null : calc.benefitRange.base! * share
      const effort = amount(input.plan.effort?.[item.id])
      const days = effort != null && effort <= 1_000_000 ? effort : null
      const investment = currency === 'unknown' ? null : amount(calc.investmentRange.base)
      const confidence = disputed.has(item.id) ? 'disputed' as const : evidenceConfidence(item, records)
      return {
        id: item.id, title: item.title, days, value, investment, confidence, reason, share,
        gross: calc.benefitRange.base, attested: hasAttestedFinancialModel(item), valueSource: item.valueSource,
        suggestions: suggestedEffort(records),
        sources: records.filter(r => r.subjectType !== 'decision' && r.status !== 'superseded'
          && r.sourceArtifactActive !== false && !!r.sourceReference).map(r => r.sourceReference),
      }
    })
    const axes = effortAxes(rows.map(row => [row.title, row.days, row.value]))
    return {
      currency, axes,
      cases: rows.map((row, i) => ({
        ...row, number: i + 1,
        quadrant: row.value == null ? row.reason : row.days == null ? 'Missing effort'
          : row.value >= axes.value / 2
            ? row.days <= axes.days / 2 ? 'Quick wins' : 'Strategic bets'
            : row.days <= axes.days / 2 ? 'Incremental' : 'Reconsider',
      })),
    }
  })
}

export const effortNote = 'Annual gross value before adoption, allocated for shared pools. Bubble size shows investment and colour shows evidence confidence. Quadrants split each displayed scale at its midpoint.'

export function effortCharts(input: ChartInput): ChartExhibit[] {
  return effortGroups(input).map(({ currency, cases }) => ({
    kind: 'effort', title: 'Value vs implementation effort', currency, note: effortNote,
    columns: ['Case', 'Person-days', 'Annual value', 'Investment', 'Confidence', 'Quadrant'],
    rows: cases.map(row => [row.title, row.days, row.value, row.investment, row.confidence, row.quadrant]),
  }))
}
