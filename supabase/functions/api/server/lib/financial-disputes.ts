import {
  calculateOperationalValue, calculateOpportunityValue, extractOperationalDrivers,
  readFinancialModel, readOperationalDrivers, proposeOperationalDrivers, type DriverSource,
  type DriverKey, type FinancialModel, type OperationalDrivers, type OpportunityValueInputs,
} from './opportunity-value.ts'

type Case = Omit<OpportunityValueInputs, 'valueConfidence'> & {
  id?: string | null
  title?: string
  currency?: string | null
  status?: string
  priorityBand?: string
}

type Evidence = {
  id?: string | null
  opportunityId?: string | null
  subjectType?: string
  response?: string | null
  question?: string | null
  status?: string
  outcome?: string
  sourceReference?: string | null
  sourceArtifactId?: string | null
  sourceArtifactActive?: boolean
}

type Artifact = { id?: string | null; status?: string; title?: string }

export interface DisputedDriver {
  field: DriverKey
  label: string
  saved: number
  proposed: number | null
  candidates: number[]
  superseded: number[]
  unit: string
}

interface FinancialImpact {
  firstYearNet: number | null
  netAnnualBenefit: number | null
  paybackMonths: number | null
}

export interface FinancialDispute {
  opportunityId: string
  title: string
  currency: string
  validationId: string | null
  sourceArtifactId: string | null
  sourceReference: string
  quote: string
  changes: DisputedDriver[]
  before: FinancialImpact
  after: FinancialImpact
  status: 'conflicting' | 'ambiguous'
  manualBenefit: boolean
}

const labels: Record<DriverKey, string> = {
  annualVolume: 'Annual volume',
  minutesPerItem: 'Time per item',
  hourlyRate: 'Loaded hourly cost',
  automationRate: 'Automation rate',
  exceptionRate: 'Exception rate',
  cashableShare: 'Cashable share',
  annualRecurringCost: 'Annual recurring cost',
  adoptionRate: 'Adoption rate',
  benefitAllocation: 'Benefit allocation',
  monthsBeforeBenefits: 'Benefit delay',
  investmentRequiredBase: 'Implementation cost',
}

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 })
export function formatDisputeValue(value: number | null, unit: string) {
  if (value === null) return 'Unknown'
  if (unit === 'fraction') return number.format(value * 100) + '%'
  const monetary = /^([A-Z]{3})(\/.*)?$/.exec(unit)
  if (monetary) return monetary[1] + ' ' + number.format(value) + (monetary[2] ?? '')
  return number.format(value) + ' ' + unit
}

// Only supply the missing label for a short, unit-bearing reply to one specific question.
// Never mine the question itself for figures. It may quote the consultant's old estimate.
function contextualise(answer: string, question: string) {
  const bare = answer.trim().replace(/^(?:it (?:is|should be)|now|only)\s+/i, '').replace(/[.!]$/, '')
  if (!/^(?:(?:GBP|USD|EUR|CAD|AUD|[£€$])\s*)?\d[\d,]*(?:\.\d+)?(?:\s*(?:%|months?|minutes?))?$/i.test(bare)) return answer
  const prompts: [RegExp, string][] = [
    [/cashable|released capacity could reduce actual spending/i, 'Cashable share'],
    [/benefit allocation|benefit belongs to this case/i, 'Benefit allocation'],
    [/adoption rate/i, 'Adoption rate'],
    [/automati(?:on|c)|could be automated/i, 'Automation rate'],
    [/exceptions?/i, 'Exception rate'],
    [/implementation cost|initial investment/i, 'Implementation cost'],
    [/annual (?:operating|recurring|licensing) costs?/i, 'Annual recurring cost'],
    [/hourly (?:cost|rate)/i, 'Hourly rate'],
    [/benefit delay|months after investment/i, 'Benefit delay'],
    [/minutes .* each|time per item/i, 'Time per item'],
  ]
  const topics = prompts.filter(([pattern]) => pattern.test(question))
  return topics.length === 1 ? topics[0][1] + ' ' + bare : answer
}

/** Reuse the intake parser's currency, period and percentage rules. Expand explicit
 * corrections only for parsing. Keep the untouched reply for the evidence trail. */
function readings(answer: string, question: string, currency: string) {
  const normalised = contextualise(answer, question)
    .replace(/\b(?:has been |was |is )?(?:revised|corrected|updated|changed|increased|reduced) to\b|\bis now\b|\bshould (?:now )?be\b/gi, 'is')
    .replace(/\b(cashable share|implementation costs?|initial investment|annual recurring costs?|hourly rate|adoption rate|automation rate|exception rate|benefit allocation|annual volume|monthly volume)\s+(?:has (?:changed|increased|fallen|risen) |(?:was |has been )?(?:revised|corrected|updated|changed) )?from\s+([^.!?;\n]{1,24}?)\s+to\s+/gi, '$1 $2 is incorrect. $1 ')
    .replace(/\b(cashable share|adoption rate|automation rate|exception rate|benefit allocation|implementation costs?|initial investment|annual recurring costs?|hourly rate)\s+(?:is\s+)?((?:(?:[£€$]|GBP|EUR|USD|CAD|AUD)\s*)?[\d,.]+\s*%?)\s*(?:,\s*)?(replacing|instead of|rather than|or|not)\s+(?:the )?/gi, '$1 $2. $3 $1 ')
    .replace(/\b((?:earlier |previous )?cashable share(?: of \d+(?:\.\d+)?%)? (?:is|was) (?:incorrect|wrong))[.,;]\s*(?:it (?:is|should be)|the (?:correct )?share is|use)\s+(\d)/gi, '$1. Cashable share $2')
  const offsets = new Map<string, number>()
  return extractOperationalDrivers(normalised, currency).map(finding => {
    const start = normalised.indexOf(finding.quote, offsets.get(finding.quote) ?? 0)
    const end = start + finding.quote.length
    offsets.set(finding.quote, end)
    const before = normalised.slice(Math.max(0, start - 48), start)
    const after = normalised.slice(end, end + 48)
    const withdrawn = /\b(?:replacing|instead of|rather than|not|disregard|ignore)\s+(?:the )?$/i.test(before)
      || /^\s*(?:(?:is|was|has been)\s+)?(?:incorrect|wrong|superseded|withdrawn|replaced|no longer valid)\b/i.test(after)
    return { ...finding, withdrawn }
  })
}

// Reuse the decision room correction rules. Keep the actual answer as the
// source quote when parsing a short reply needed context from the question.
export function reviewFindings(item: OpportunityValueInputs & { id:string; currency:string },
  linked: (DriverSource & Evidence)[]) {
  const result = proposeOperationalDrivers(item, linked, source =>
    readings(source.response, (source as Evidence).question ?? '', item.currency)
      .filter(reading => !reading.withdrawn)
      .map(({key, value, unit, quote}) => ({
        key, value, unit, quote: source.response.includes(quote) ? quote : source.response,
      })))
  const disputes = findFinancialDisputes([item], linked)
  const conflicts = new Set(result.conflicts)
  for (const dispute of disputes) for (const change of dispute.changes) conflicts.add(change.field)
  return { ...result, conflicts: [...conflicts], disputes }
}

function impact(item: Case): FinancialImpact {
  const model = calculateOpportunityValue(item)
  return {
    firstYearNet: model.netValue,
    netAnnualBenefit: model.annualNetBenefitRange.base,
    paybackMonths: model.paybackMonths,
  }
}

function revision(item: Case, changes: DisputedDriver[]) {
  const operational = readOperationalDrivers(item.valueDriverInputs)
  const financial = readFinancialModel(item.valueDriverInputs)
  const revised = { ...item, valueDriverInputs: { ...item.valueDriverInputs } }
  let operationalChange = false
  for (const {field, proposed} of changes) {
    if (proposed === null) continue
    if (field === 'investmentRequiredBase') revised.investmentRequiredBase = proposed
    else if (field in operational) {
      operational[field as keyof OperationalDrivers] = proposed
      operationalChange = true
    } else if (financial) {
      financial[field as keyof FinancialModel] = proposed
      revised.valueDriverInputs.financialModel = financial
    }
  }
  const manualBenefit = operationalChange && revised.valueDriverInputs.useOperationalValue !== true
  if (operationalChange) revised.valueDriverInputs.operationalDrivers = operational
  const calculation = calculateOperationalValue(operational)
  if (operationalChange && !manualBenefit) revised.annualValue = revised.annualValueBase = calculation.grossCashableBenefit
  return { revised, manualBenefit, recalculate: operationalChange && !manualBenefit, calculation }
}

/** This patch is only submitted by an explicit, version-checked human action. */
export function financialRevisionPatch(item: Case, dispute: FinancialDispute) {
  if (item.id !== dispute.opportunityId || !dispute.validationId || dispute.status !== 'conflicting'
    || !dispute.changes.length || dispute.changes.some(change => change.proposed === null)) return null
  const { revised, recalculate, calculation } = revision(item, dispute.changes)
  const gross = calculation.grossCashableBenefit
  const cost = revised.investmentRequiredBase
  return {
    valueDriverInputs: revised.valueDriverInputs,
    ...(recalculate && {
      annualHoursSaved: calculation.releasedHours, annualValue: gross, annualValueBase: gross,
      ...(gross != null && item.annualValueLow != null && gross < item.annualValueLow && { annualValueLow: null }),
      ...(gross != null && item.annualValueHigh != null && gross > item.annualValueHigh && { annualValueHigh: null }),
    }),
    ...(cost != null && cost !== item.investmentRequiredBase && {
      investmentRequired: cost, investmentRequiredBase: cost,
      ...(item.investmentRequiredLow != null && cost < item.investmentRequiredLow && { investmentRequiredLow: null }),
      ...(item.investmentRequiredHigh != null && cost > item.investmentRequiredHigh && { investmentRequiredHigh: null }),
    }),
  }
}

function compare(item: Case, findings: ReturnType<typeof readings>) {
  const operational = readOperationalDrivers(item.valueDriverInputs)
  const financial = readFinancialModel(item.valueDriverInputs)
  const changes: DisputedDriver[] = []
  for (const field of new Set(findings.map(reading => reading.key))) {
    const saved = field === 'investmentRequiredBase' ? calculateOpportunityValue(item).investmentRange.base
      : field in operational ? operational[field as keyof OperationalDrivers] : financial?.[field as keyof FinancialModel]
    if (saved == null) continue
    const matches = findings.filter(reading => reading.key === field)
    const candidates = [...new Set(matches.filter(m => !m.withdrawn).map(m => m.value))]
    const superseded = [...new Set(matches.filter(m => m.withdrawn).map(m => m.value))]
    if (!candidates.some(value => value !== saved) && !superseded.includes(saved)) continue
    const proposed = candidates.length === 1 && !superseded.includes(candidates[0]) ? candidates[0] : null
    changes.push({ field, label: labels[field], saved, proposed, candidates, superseded, unit: matches[0].unit })
  }
  if (!changes.length) return null
  const { revised, manualBenefit } = revision(item, changes)
  const ambiguous = changes.some(change => change.proposed === null)
  return {
    changes, manualBenefit, before: impact(item),
    after: ambiguous ? { firstYearNet: null, netAnnualBenefit: null, paybackMonths: null } : impact(revised),
    status: ambiguous ? 'ambiguous' as const : 'conflicting' as const,
  }
}

/** Each reply is an independent scenario against the saved case. Do not merge
 * unrelated accounts or let their order decide which one is true. */
export function findFinancialDisputes(
  opportunities: readonly Case[], validations: readonly Evidence[], artifacts: readonly Artifact[] = [],
): FinancialDispute[] {
  const cases = new Map(opportunities.map(item => [item.id, item]))
  const sources = new Map(artifacts.map(source => [source.id, source]))
  const disputes: FinancialDispute[] = []
  for (const record of validations) {
    if (!record.opportunityId || !record.response?.trim() || record.subjectType === 'decision'
      || record.status === 'superseded' || record.outcome === 'rejected' || record.outcome === 'not_applicable'
      || record.sourceArtifactActive === false) continue
    const item = cases.get(record.opportunityId)
    if (!item || item.status === 'rejected' || item.status === 'archived' || item.priorityBand === 'do_not_pursue') continue
    const source = record.sourceArtifactId ? sources.get(record.sourceArtifactId) : undefined
    if (source?.status === 'archived') continue
    const currency = item.currency?.trim().toUpperCase() || 'unknown'
    const comparison = compare(item, readings(record.response, record.question ?? '', currency))
    if (!comparison) continue
    disputes.push({
      opportunityId: record.opportunityId, title: item.title || 'Untitled opportunity', currency,
      validationId: record.id ?? null, sourceArtifactId: record.sourceArtifactId ?? null,
      sourceReference: record.sourceReference?.trim() || source?.title || 'Source not recorded',
      quote: record.response, ...comparison,
    })
  }
  return disputes
}
