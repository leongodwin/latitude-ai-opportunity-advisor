import {
  calculateOpportunityValue,
  calculatePortfolioPayback,
  cashDifference,
  hasAttestedFinancialModel,
  projectCashFlow,
  readFinancialModel,
  sharedBenefitPool,
  summariseBenefitPools,
  type OpportunityValueInputs,
} from './opportunity-value.ts'
import { findFinancialDisputes, financialRevisionPatch, type FinancialDispute } from './financial-disputes.ts'

type Case = Omit<OpportunityValueInputs, 'valueConfidence'> & {
  id?: string | null
  title?: string
  currency: string
  valueValidated?: boolean
  valueScore?: number | null
  feasibilityScore?: number | null
  priorityBand?: string
  status?: string
  latestDecision?: string | null
}
export type EvidenceReference = {
  version?: number | null
  id?: string | null
  opportunityId?: string | null
  subjectType?: string
  response?: string
  question?: string
  sourceReference?: string | null
  sourceArtifactId?: string | null
  sourceArtifactActive?: boolean
  status: string
  outcome: string
  confidence?: string | null
}

const ratings = ['low', 'medium', 'high'] as const
// Older confirmed records have no confidence field. Explicitly unverified records remain unverified.
const rating = (record: EvidenceReference) => ratings.findIndex(value => value === (record.confidence ?? 'low'))

export function confirmedEvidence(record: EvidenceReference) {
  return record.subjectType !== 'decision'
    && !!record.sourceArtifactId?.trim()
    && record.sourceArtifactActive !== false
    && record.status === 'validated'
    && record.outcome === 'confirmed'
    && rating(record) >= 0
}

export function evidenceConfidence(item: Case, records: EvidenceReference[]): (typeof ratings)[number] | 'unverified' {
  if (!item.id) return 'unverified'
  const linked = records.filter(record => record.opportunityId === item.id && record.subjectType !== 'decision')
  const confirmed = linked.filter(confirmedEvidence)
  if (!confirmed.length || findFinancialDisputes([item], linked).length) return 'unverified'
  return ratings[Math.min(...confirmed.map(rating))]
}

export function excludedFromInvestment(item: Pick<Case, 'priorityBand' | 'status' | 'latestDecision'>) {
  return item.priorityBand === 'do_not_pursue'
    || ['rejected', 'archived', 'deferred'].includes(item.status ?? '')
    || item.latestDecision === 'defer' || item.latestDecision === 'reject'
}

export const investmentCurrency = (code?: string | null) => {
  const currency = code?.trim().toUpperCase() ?? ''
  return /^[A-Z]{3}$/.test(currency) && currency !== 'XXX' ? currency : 'unknown'
}

/** Check the whole portfolio before splitting the forecast into currencies. */
export function financialIssues(items: Case[], currency?: string) {
  const active = items
    .filter((item) => !excludedFromInvestment(item))
    .map((item) => ({
      id: item.id,
      currency: investmentCurrency(item.currency),
      valueDriverInputs: item.valueDriverInputs,
      valueValidated: !!item.valueValidated,
    }))
  const selected = currency === undefined ? undefined : investmentCurrency(currency)
  const issues: { detail: string; targetId?: string }[] = []
  const unknown = active.find((item) => item.currency === 'unknown')
  if ((!selected || selected === 'unknown') && unknown) {
    issues.push({ detail: 'Confirm the missing currency before combining cases.', targetId: unknown.id ?? undefined })
  }
  for (const pool of summariseBenefitPools(active)) {
    if (selected && !pool.currencies.has(selected)) continue
    const reason = pool.currencyMismatch
      ? 'uses different currencies'
      : pool.overAllocated
        ? 'claims more than 100% of the benefit'
        : pool.missing
          ? 'has missing allocation shares'
          : ''
    if (reason) {
      const target = active.find(item => sharedBenefitPool(item.valueDriverInputs) === pool.label
        && (pool.currencyMismatch || pool.overAllocated || readFinancialModel(item.valueDriverInputs)?.benefitAllocation == null))
      issues.push({ detail: 'Shared benefit “' + pool.label.slice(0, 100) + '” ' + reason + '.', targetId: target?.id ?? undefined })
    }
  }
  return issues
}

export function financialWarnings(items: Case[], currency?: string) {
  return financialIssues(items, currency).map(issue => issue.detail)
}

/** Per-currency totals remain unknown when any contributing estimate is missing.
 * A shared pool counts only the share claimed by each case, before adoption.
 */
export function summariseInvestment(items: Case[]) {
  const active = items
    .filter((item) => !excludedFromInvestment(item))
    .map((item) => ({
      ...item,
      valueValidated: hasAttestedFinancialModel(item),
      currency: investmentCurrency(item.currency),
      calculation: calculateOpportunityValue(item),
    }))
  const currencies = [...new Set(active.map((item) => item.currency))].sort()
  const currencySummaries = currencies.map((currency) => {
    const cases = active.filter((item) => item.currency === currency)
    const validBenefits = !financialWarnings(active, currency).length
    const total = (
      kind: 'benefitRange' | 'investmentRange',
      band: 'low' | 'base' | 'high',
      validated?: boolean,
    ) => {
      if (currency === 'unknown' || (kind === 'benefitRange' && !validBenefits)) return null
      let sum = 0
      for (const item of cases) {
        if (validated !== undefined && !!item.valueValidated !== validated) continue
        const value = item.calculation[kind][band]
        const share =
          kind === 'benefitRange' && sharedBenefitPool(item.valueDriverInputs)
            ? item.calculation.financialModel?.benefitAllocation
            : 1
        if (value == null || !Number.isFinite(value) || share == null) return null
        sum += value * share
      }
      return sum
    }
    const validatedCount = cases.filter((item) => item.valueValidated).length
    const totalAnnualValue = total('benefitRange', 'base')
    const totalInvestmentRequired = total('investmentRange', 'base')
    return {
      currency,
      opportunityCount: cases.length,
      validatedCount,
      provisionalCount: cases.length - validatedCount,
      totalAnnualValue,
      totalAnnualValueBase: totalAnnualValue,
      totalAnnualValueLow: total('benefitRange', 'low'),
      totalAnnualValueHigh: total('benefitRange', 'high'),
      totalInvestmentRequired,
      totalInvestmentRequiredBase: totalInvestmentRequired,
      totalInvestmentRequiredLow: total('investmentRange', 'low'),
      totalInvestmentRequiredHigh: total('investmentRange', 'high'),
      validatedAnnualValue: total('benefitRange', 'base', true),
      provisionalAnnualValue: total('benefitRange', 'base', false),
    }
  })
  const single = currencySummaries.length === 1 ? currencySummaries[0] : undefined
  return {
    currencySummaries,
    single,
    isMixedCurrency: currencies.length > 1,
    warnings: financialWarnings(active),
  }
}

export function positionOnMatrix(item: Case) {
  const valid = (score: unknown): score is number =>
    typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 5
  if (excludedFromInvestment(item) || !item.id || !valid(item.feasibilityScore) || !valid(item.valueScore))
    return null
  return { x: item.feasibilityScore, y: item.valueScore }
}

export const scenarios = ['Downside', 'Base', 'Upside'] as const
type Scenario = (typeof scenarios)[number]
export type Sensitivity = { adoptionPoints: number; extraMonths: number }
const recorded: Sensitivity = { adoptionPoints: 0, extraMonths: 0 }

function scenarioInput(item: Case, scenario: Scenario, sensitivity: Sensitivity) {
  const { benefitRange, investmentRange, financialModel, missingInputs } = calculateOpportunityValue(item)
  if (!financialModel || missingInputs.length > 0) return null
  const annualValue =
    scenario === 'Base' ? benefitRange.base : scenario === 'Downside' ? benefitRange.low : benefitRange.high
  const investmentRequired =
    scenario === 'Base'
      ? investmentRange.base
      : scenario === 'Downside'
        ? investmentRange.high
        : investmentRange.low
  if (annualValue == null || investmentRequired == null) return null
  return {
    annualValue,
    investmentRequired,
    pooled: !!sharedBenefitPool(item.valueDriverInputs),
    valueDriverInputs: {
      financialModel: {
        adoptionRate: Math.max(
          0,
          Math.min(1, financialModel.adoptionRate! + sensitivity.adoptionPoints / 100),
        ),
        benefitAllocation: financialModel.benefitAllocation!,
        monthsBeforeBenefits: Math.max(
          0,
          Math.min(120, financialModel.monthsBeforeBenefits! + sensitivity.extraMonths),
        ),
        annualRecurringCost: financialModel.annualRecurringCost!,
      },
    },
  }
}

/** Each scenario has one currency and complete drivers. Never silently drop a missing case. */
export function investmentSeries(items: Case[], scenario: Scenario, years: 3 | 5, sensitivity = recorded) {
  const included = items.filter((item) => !excludedFromInvestment(item))
  if (
    !included.length ||
    financialWarnings(included).length ||
    new Set(included.map((item) => investmentCurrency(item.currency))).size !== 1
  )
    return null
  const cases = included
    .map((item) => scenarioInput(item, scenario, sensitivity))
    .filter((item) => item !== null)
  if (cases.length !== included.length) return null
  const sum = (get: (item: (typeof cases)[number]) => number) =>
    cases.reduce((total, item) => total + get(item), 0)
  const grossBenefit = (item: (typeof cases)[number]) =>
    item.annualValue * (item.pooled ? item.valueDriverInputs.financialModel.benefitAllocation : 1)
  const gross = sum(grossBenefit)
  const adopted = sum((item) => grossBenefit(item) * item.valueDriverInputs.financialModel.adoptionRate)
  const allocated = sum((item) => {
    const model = item.valueDriverInputs.financialModel
    return item.annualValue * model.adoptionRate * model.benefitAllocation
  })
  const recurring = sum((item) => item.valueDriverInputs.financialModel.annualRecurringCost)
  const forecasts = cases.map((item) => projectCashFlow(item, years)!)
  let cumulativeBenefit = 0
  let cumulativeCost = 0
  const annual = Array.from({ length: years }, (_, index) => {
    const benefit = forecasts.reduce((total, rows) => total + rows[index].benefit, 0)
    const cost = forecasts.reduce((total, rows) => total + rows[index].cost, 0)
    const net = cashDifference(benefit, cost)
    cumulativeBenefit += benefit
    cumulativeCost += cost
    return { year: index + 1, benefit, cost, net, cumulative: cashDifference(cumulativeBenefit, cumulativeCost) }
  })
  // Add the exact benefit start dates as vertices so delayed returns remain flat or negative before launch.
  const duration = years * 12
  const months = [
    ...new Set([
      0,
      ...annual.map((item) => item.year * 12),
      ...cases
        .map((item) => item.valueDriverInputs.financialModel.monthsBeforeBenefits)
        .filter((month) => month < duration),
    ]),
  ].sort((a, b) => a - b)
  const points = months.map((month) => ({
    month,
    balance: cashDifference(
      sum((item) => {
        const model = item.valueDriverInputs.financialModel
        return item.annualValue * model.adoptionRate * model.benefitAllocation * Math.max(0, month - model.monthsBeforeBenefits) / 12
      }),
      sum(item => item.valueDriverInputs.financialModel.annualRecurringCost * month / 12 + item.investmentRequired),
    ),
  }))
  const realised = annual[0].benefit
  const operatingNet = cashDifference(realised, recurring)
  const waterfall = [
    { label: 'Gross benefit', from: 0, to: gross },
    { label: 'Adoption', from: gross, to: adopted },
    { label: 'Allocation', from: adopted, to: allocated },
    { label: 'Start delay', from: allocated, to: realised },
    { label: 'Operating cost', from: realised, to: operatingNet },
    { label: 'Investment', from: operatingNet, to: annual[0].net },
    { label: 'First year net', from: 0, to: annual[0].net },
  ]
  return { scenario, annual, points, payback: calculatePortfolioPayback(cases).base, waterfall }
}


/** A scenario is evaluated in isolation. Never feed these copies to the funding totals. */
export function disputeForecast(item:Case, dispute:FinancialDispute) {
  if (dispute.manualBenefit || dispute.currency !== investmentCurrency(item.currency)) return null
  const patch=financialRevisionPatch(item,dispute)
  if(!patch) return null
  const saved={...item,latestDecision:null,status:undefined,priorityBand:undefined}
  const before=investmentSeries([saved],'Base',3)
  const after=investmentSeries([{...saved,...patch,valueValidated:false}],'Base',3)
  if(!before || !after || before.annual[0].net!==dispute.before.firstYearNet ||
    after.annual[0].net!==dispute.after.firstYearNet) return null
  return {before,after}
}

/** The curve is piecewise linear with a vertex for each benefit start. */
export function peakFunding(points: Array<{month:number;balance:number}>) {
  return points.reduce((low,point)=>point.balance < low.balance ? point : low, {month:0,balance:0})
}
