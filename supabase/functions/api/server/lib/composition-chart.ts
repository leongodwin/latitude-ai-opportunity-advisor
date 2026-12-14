import type { z } from 'zod'
import type { compositionPlanSchema } from './composition-validation.ts'
import type { ChartCase, ChartExhibit, ChartInput, ChartProps } from './chart-contract.ts'
import { caseIssue, scenarioCase } from './chart-scenario.ts'
import { excludedFromInvestment, investmentCurrency } from './investment-charts.ts'
import { findFinancialDisputes } from './financial-disputes.ts'
import {
  calculateOperationalValue, calculateOpportunityValue, hasAttestedFinancialModel, readFinancialModel,
  readOperationalDrivers, sharedBenefitPool,
} from './opportunity-value.ts'

export type CompositionPlan = z.infer<typeof compositionPlanSchema>
export const compositionColours = ['#0c7169','#30669a','#665297','#b2720e','#64727d'] as const
export const compositionLabels = ['Cashable savings','Noncash capacity','Additional margin','Cost avoidance','Unclassified']
export const compositionNote = 'Annual gross before adoption, after shared allocations. Noncash capacity is separate from the forecast. Illustrative extras are excluded.'
const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })

function split(item: ChartCase, input: ChartInput, scenario: ChartProps['scenario'], disputed: boolean) {
  const plan = input.plan.composition?.[item.id] ?? {}
  const linked = item.valueDriverInputs?.useOperationalValue === true
  const recorded = calculateOpportunityValue({ ...item, valueConfidence:undefined }).benefitRange.base
  const gross = scenarioCase(item, scenario).annualValue
  const pool = sharedBenefitPool(item.valueDriverInputs)
  const share = pool ? readFinancialModel(item.valueDriverInputs)?.benefitAllocation : 1
  const op = calculateOperationalValue(readOperationalDrivers(item.valueDriverInputs))
  const total = (plan.cashablePct ?? 0) + (plan.marginPct ?? 0) + (plan.avoidancePct ?? 0)
  const source = input.sources?.find(row => row.id === plan.sourceId)?.title
  const status = disputed ? 'Disputed' : hasAttestedFinancialModel(item) ? 'Attested model' : 'Estimate'
  const issue = caseIssue(item,input.opportunities)
    || (gross == null || share == null ? 'Missing gross benefit or allocation' : '')
    || (linked && (op.grossCashableBenefit == null || recorded !== op.grossCashableBenefit)
      ? 'Check operating drivers against the recorded benefit' : '')
    || (linked && !recorded && gross !== 0 ? 'Cannot scale a zero operating benefit' : '')
    || (!linked && total > 100 + 1e-10 ? 'Benefit shares exceed 100%' : '')

  const forecast = issue ? null : gross! * share!
  // The financial model includes only the cashable fraction of labour. Subtract
  // it before valuing residual capacity. Preserve that ratio across saved bands.
  const capacity = linked && forecast != null && op.capacityValue != null && recorded != null
    ? Math.max(0, op.capacityValue - recorded) * (recorded ? gross! / recorded : 1) * share! : null
  const portion = (pct?:number) => linked || forecast == null || pct == null ? null : forecast * pct / 100
  const values = [
    linked ? forecast : portion(plan.cashablePct), capacity, portion(plan.marginPct), portion(plan.avoidancePct),
    linked || forecast == null ? null : forecast * Math.max(0,100-total) / 100,
  ]
  // A manual gross can already contain other benefits. Only a reconciled labour
  // model can show a separate illustrative amount, never added to a bar or total.
  const extras = linked && !issue ? [
    plan.extraMargin == null ? '' : 'margin ' + number.format(plan.extraMargin * share!),
    plan.extraAvoidance == null ? '' : 'avoidance ' + number.format(plan.extraAvoidance * share!),
  ].filter(Boolean).join(', ') : ''
  const labels = [
    issue || status,
    !linked && total ? 'Proposed split' : '',
    extras && 'Illustrative only · '+extras,
    source || (plan.sourceId ? 'Source unavailable' : item.valueSource),
  ].filter(Boolean)
  return { item, linked, forecast, share, plan, issue, values, extras, status:labels.join(' · ') }
}

export function compositionGroups(input: ChartInput, scenario: ChartProps['scenario'] = 'Base') {
  const active = input.opportunities.filter(item => !excludedFromInvestment(item))
  const disputes = new Set(findFinancialDisputes(active,input.validations).map(row => row.opportunityId))
  return [...new Set(active.map(item => investmentCurrency(item.currency)))].sort().map(currency => ({
    currency, rows:active.filter(item => investmentCurrency(item.currency) === currency)
      .map(item => split(item,input,scenario,disputes.has(item.id))),
  }))
}

export function compositionCharts(input: ChartInput): ChartExhibit[] {
  return compositionGroups(input).map(({currency,rows}) => ({
    kind:'composition', title:'Benefit composition', note:compositionNote, currency,
    columns:['Case',...compositionLabels,'Source and status'],
    rows:rows.map(row => [row.item.title,...row.values,row.status]),
  }))
}
