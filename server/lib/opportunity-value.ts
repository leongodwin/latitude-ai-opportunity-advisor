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
  valueDriverInputs?: Record<string, unknown>
}

export interface FinancialModel {
  annualRecurringCost: number | null
  adoptionRate: number | null
  benefitAllocation: number | null
  monthsBeforeBenefits: number | null
}

/** Labour drivers describe a full year at full adoption. The case model then
 * applies the agreed adoption, benefit allocation, delay and operating costs. */
export interface OperationalDrivers {
  annualVolume: number | null
  minutesPerItem: number | null
  hourlyRate: number | null
  automationRate: number | null
  exceptionRate: number | null
  cashableShare: number | null
}

export const operationalFormula = 'Annual volume × minutes per item ÷ 60 × (1 − exception rate) × automation of eligible work × loaded hourly rate × cashable share'

export function readOperationalDrivers(inputs?: Record<string, unknown>): OperationalDrivers {
  const source = inputs?.operationalDrivers
  const fields = source && typeof source === 'object' && !Array.isArray(source) ? source as Record<string, unknown> : {}
  const read = (key: keyof OperationalDrivers, max = Number.MAX_SAFE_INTEGER) => {
    const value = fields[key]
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null
  }
  return {
    annualVolume: read('annualVolume'),
    minutesPerItem: read('minutesPerItem'),
    hourlyRate: read('hourlyRate'),
    automationRate: read('automationRate', 1),
    exceptionRate: read('exceptionRate', 1),
    cashableShare: read('cashableShare', 1),
  }
}

export function calculateOperationalValue(drivers: Partial<OperationalDrivers>) {
  const { annualVolume, minutesPerItem, hourlyRate, automationRate, exceptionRate, cashableShare } =
    readOperationalDrivers({ operationalDrivers: drivers })
  const annualHours = annualVolume === null || minutesPerItem === null ? null : annualVolume * minutesPerItem / 60
  const releasedHours = annualHours === null || automationRate === null || exceptionRate === null
    ? null : annualHours * (1 - exceptionRate) * automationRate
  const capacityValue = releasedHours === null || hourlyRate === null ? null : releasedHours * hourlyRate
  const grossCashableBenefit = capacityValue === null || cashableShare === null ? null : capacityValue * cashableShare
  const rounded = (n: number | null) => n === null ? null : Math.round(n * 100) / 100
  return {
    annualHours: rounded(annualHours),
    releasedHours: rounded(releasedHours),
    capacityValue: rounded(capacityValue),
    grossCashableBenefit: rounded(grossCashableBenefit),
  }
}

export function operationalValueMatches(record: OpportunityValueInputs & { annualHoursSaved?: number | null, valueFormula?: string }) {
  if (record.valueDriverInputs?.useOperationalValue !== true) return true
  const calculated = calculateOperationalValue(readOperationalDrivers(record.valueDriverInputs))
  return (record.annualValue ?? null) === calculated.grossCashableBenefit
    && (record.annualValueBase ?? null) === calculated.grossCashableBenefit
    && (record.annualHoursSaved ?? null) === calculated.releasedHours
    && record.valueFormula === operationalFormula
}

export type DriverKey = keyof OperationalDrivers | keyof FinancialModel | 'investmentRequiredBase'
export interface OperationalFinding {
  key: DriverKey
  value: number
  quote: string
  unit: string
}

/** Return candidates, including contradictory ones, for human review. Preserve
 * the verbatim quote even when changing monthly counts or percentages to rates. */
export function extractOperationalDrivers(text: string, currency = 'GBP'): OperationalFinding[] {
  const findings: OperationalFinding[] = []
  const amount = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`
  const lead = String.raw`(?:\s*(?:is|of|at|=|:|was|will be|are))?\s*`
  const parse = (s: string) => Number(s.replaceAll(',', ''))
  const moneyUnits: Record<string, string> = { '£': 'GBP', '€': 'EUR', '$': 'USD' }
  const money = '(GBP|USD|EUR|CAD|AUD|£|€|\\$)\\s*(' + amount + ')(?!\\w|[.,]\\d)'
  const run = (pattern: string, key: DriverKey, unit: string, convert: (match: RegExpMatchArray) => number | null) => {
    for (const match of text.matchAll(new RegExp(pattern, 'gi'))) {
      if (key === 'minutesPerItem') {
        // A saving or future target is not a second measurement of current time.
        const start = match.index ?? 0
        const before = text.slice(Math.max(0, start - 90), start)
        const after = text.slice(start + match[0].length, start + match[0].length + 48)
        if (/\b(?:sav(?:e[sd]?|ing[s]?)|reduction|reduce(?:d)? by|cut by|target(?:ing)?|aim for|down to|reduce to|goal)(?:\s+(?:of|is|to|about|approximately|up to|around|an estimated))?\s*[:=]?\s*$/i.test(before)
          || /^\s*(?:of\s+)?(?:saved|savings?|reduction|faster|less|avoided|time saved)\b/i.test(after)
          || /\bfrom\s+\d+(?:\.\d+)?\s*(?:min(?:ute)?s?)?\s+to\s*$/i.test(before)) continue
      }
      const value = convert(match)
      if (value === null || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) continue
      if (unit === 'fraction' && value > 1) continue
      if (key === 'monthsBeforeBenefits' && value > 120) continue
      findings.push({ key, value, quote: match[0], unit })
    }
  }
  const monetaryAmount = (match: RegExpMatchArray) => {
    const symbol = match[1].toUpperCase()
    return (moneyUnits[symbol] ?? symbol) === currency.toUpperCase() ? parse(match[2]) : null
  }
  const quantity = '(?<![\\d,.-])(' + amount + ')'
  const countUnit = '(?:invoices?|requests?|tickets?|cases?|transactions?|orders?|records?|documents?|emails?|applications?|items?|calls?|claims?|reports?|queries|enquiries|payments?|forms?)'
  run(quantity + '\\s+' + countUnit + '\\s*(?:(?:a|per|each|every|/|an)\\s*)(month|year|annum)\\b',
    'annualVolume', 'items/year', m => parse(m[1]) * (m[2].toLowerCase() === 'month' ? 12 : 1))
  run('\\b(annual|monthly) (?:transaction |invoice |case )?volume' + lead + '(' + amount + ')',
    'annualVolume', 'items/year', m => parse(m[2]) * (m[1].toLowerCase() === 'monthly' ? 12 : 1))
  run(quantity + '\\s*(?:minutes?|mins?)\\s*(?:each|(?:per|/|an?)\\s*' + countUnit + ')\\b',
    'minutesPerItem', 'minutes/item', m => parse(m[1]))
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
  run('\\b(?:each(?: ' + countUnit + ')? takes?|processing time(?: per ' + countUnit + ')?|time per ' + countUnit + ')' + lead
    + '(?:about |approximately |around )?(' + amount + '|' + words.join('|') + ')\\s*(?:minutes?|mins?)\\b',
    'minutesPerItem', 'minutes/item', m => Number.isFinite(parse(m[1])) ? parse(m[1]) : words.indexOf(m[1].toLowerCase()))
  run(money + '\\s*(?:per\\s*|/\\s*|an\\s+)(?:hour|hr|h)\\b', 'hourlyRate', currency + '/hour', monetaryAmount)
  run('\\b(?:loaded )?hourly (?:rate|cost)' + lead + money, 'hourlyRate', currency + '/hour', monetaryAmount)
  run('\\b(?:annual (?:operating|recurring|licensing) costs?|recurring annual costs?)' + lead + money, 'annualRecurringCost', currency + '/year', monetaryAmount)
  run('\\b(?:(?:initial|upfront|one.off) investment|implementation costs?)' + lead + money, 'investmentRequiredBase', currency, monetaryAmount)
  run('\\b(?:benefits? (?:start|begin)(?:s)? after|benefit (?:start )?delay)' + lead + '(' + amount + ')\\s*months?\\b',
    'monthsBeforeBenefits', 'months', m => parse(m[1]))
  for (const [key, label] of [
    ['automationRate', 'automation(?: rate| potential| of eligible work)?'],
    ['exceptionRate', 'exceptions?(?: rate)?'],
    ['adoptionRate', 'adoption(?: rate)?'],
    ['benefitAllocation', 'benefit allocation'],
    ['cashableShare', 'cashable(?: share| savings)?'],
  ] as const) {
    run('\\b' + label + lead + '(' + amount + ')\\s*%', key, 'fraction', m => parse(m[1]) / 100)
    run(quantity + '\\s*%\\s*' + label + '\\b', key, 'fraction', m => parse(m[1]) / 100)
  }
  return findings
}

export interface DriverSource {
  id: string
  response: string
  sourceReference: string
  sourceArtifactId?: string | null
  outcome: string
  status: string
}

/** Derive a single draft without silently displacing saved assumptions or
 * choosing between conflicting accounts. The editor shows conflicts inline. */
export function proposeOperationalDrivers(
  current: OpportunityValueInputs & { currency?: string },
  sources: DriverSource[],
  extract: (source: DriverSource) => OperationalFinding[] = source => extractOperationalDrivers(source.response, current.currency),
) {
  const candidates = sources
    .filter(item => item.status !== 'superseded' && !['rejected', 'not_applicable'].includes(item.outcome))
    .flatMap(source => extract(source).map(item => ({
      ...item, validationId: source.id, sourceArtifactId: source.sourceArtifactId ?? null, reference: source.sourceReference,
    })))
  const operational = readOperationalDrivers(current.valueDriverInputs)
  const financial: FinancialModel = readFinancialModel(current.valueDriverInputs) ?? {
    annualRecurringCost: null, adoptionRate: null, benefitAllocation: null, monthsBeforeBenefits: null,
  }
  const conflicts = new Set<DriverKey>()
  const applied: typeof candidates = []
  let investment: number | null = null
  for (const key of new Set(candidates.map(item => item.key))) {
    const records = candidates.filter(item => item.key === key)
    const value = records[0].value
    const previous = key === 'investmentRequiredBase'
      ? current.investmentRequiredBase ?? current.investmentRequired
      : key in operational ? operational[key as keyof OperationalDrivers] : financial[key as keyof FinancialModel]
    if (records.some(item => item.value !== value) || (previous != null && previous !== value)) {
      conflicts.add(key)
      continue
    }
    if (previous != null) continue
    if (key === 'investmentRequiredBase') investment = value
    else if (key in operational) operational[key as keyof OperationalDrivers] = value
    else financial[key as keyof FinancialModel] = value
    applied.push(records[0])
  }
  const previousLinks = current.valueDriverInputs?.driverSources
  const links = previousLinks && typeof previousLinks === 'object' && !Array.isArray(previousLinks) ? previousLinks : {}
  const inputs = {
    ...current.valueDriverInputs,
    operationalDrivers: operational,
    financialModel: financial,
    driverSources: { ...links, ...Object.fromEntries(applied.map(item => [item.key, item])) },
  }
  return { inputs, investment, candidates, conflicts: [...conflicts], applied }
}

export interface OpportunityValueRange {
  low: number | null
  base: number | null
  high: number | null
}

export interface OpportunityValueCalculation {
  benefit: number | null
  benefitRange: OpportunityValueRange
  investmentRange: OpportunityValueRange
  netValue: number | null
  netValueRange: OpportunityValueRange
  paybackMonths: number | null
  paybackMonthsRange: OpportunityValueRange
  confidenceAdjustedValue: number | null
  confidenceAdjustedValueRange: OpportunityValueRange
  annualNetBenefitRange: OpportunityValueRange
  financialModel: FinancialModel | null
  missingInputs: string[]
}

export function readFinancialModel(inputs?: Record<string, unknown>): FinancialModel | null {
  const model = inputs?.financialModel
  if (!model || typeof model !== 'object' || Array.isArray(model)) return null
  const values = model as Record<string, unknown>
  const number = (key: string, max = Number.MAX_VALUE) => {
    const value = values[key]
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null
  }
  return {
    annualRecurringCost: number('annualRecurringCost'),
    adoptionRate: number('adoptionRate', 1),
    benefitAllocation: number('benefitAllocation', 1),
    monthsBeforeBenefits: number('monthsBeforeBenefits', 120),
  }
}

export function hasCompleteFinancialModel(inputs?: Record<string, unknown>) {
  const model = readFinancialModel(inputs)
  return model !== null && Object.values(model).every((value) => value !== null)
}

type FinancialInputs = Omit<OpportunityValueInputs, 'valueConfidence'>

/** A legacy attestation flag alone does not verify today's financial assumptions. */
export function hasAttestedFinancialModel(inputs: FinancialInputs & { valueValidated?: boolean }) {
  const ordered = (low?: number | null, base?: number | null, high?: number | null) =>
    low != null && base != null && high != null && [low, base, high].every(Number.isFinite)
    && 0 <= low && low <= base && base <= high
  return inputs.valueValidated === true
    && hasCompleteFinancialModel(inputs.valueDriverInputs)
    && ordered(inputs.annualValueLow, inputs.annualValueBase, inputs.annualValueHigh)
    && ordered(inputs.investmentRequiredLow, inputs.investmentRequiredBase, inputs.investmentRequiredHigh)
    && (inputs.valueDriverInputs?.useOperationalValue !== true
      || calculateOperationalValue(readOperationalDrivers(inputs.valueDriverInputs)).grossCashableBenefit === inputs.annualValueBase)
}

/** A missing forecast is an input gap. Only known losses or no return require an exception. */
export function requiresStrategicJustification(inputs: FinancialInputs) {
  const { netValue, paybackMonths } = calculateOpportunityValue(inputs)
  return netValue !== null && (netValue < 0 || paybackMonths === null)
}

export function hasStrategicJustification(inputs: FinancialInputs) {
  const justification = inputs.valueDriverInputs?.strategicJustification
  return typeof justification === 'string' && justification.trim().length > 0
}

export function sharedBenefitPool(inputs?: Record<string, unknown>) {
  return typeof inputs?.benefitPool === 'string' ? inputs.benefitPool.trim().replace(/\s+/g, ' ').toLowerCase() : ''
}

export function summariseBenefitPools(cases: Array<{
  currency: string
  valueDriverInputs?: Record<string, unknown>
  valueValidated: boolean
}>) {
  const groups = new Map<string, { currencies: Set<string>, count: number, claimed: number, attested: number, missing: number }>()
  for (const item of cases) {
    const label = sharedBenefitPool(item.valueDriverInputs)
    if (!label) continue
    const group = groups.get(label) ?? { currencies: new Set<string>(), count: 0, claimed: 0, attested: 0, missing: 0 }
    group.count++
    group.currencies.add(item.currency)
    const share = readFinancialModel(item.valueDriverInputs)?.benefitAllocation
    if (share == null) group.missing++
    else {
      group.claimed += share
      if (item.valueValidated) group.attested += share
    }
    groups.set(label, group)
  }
  return Array.from(groups, ([label, group]) => ({
    label,
    ...group,
    overAllocated: group.claimed > 1 + 1e-10,
    currencyMismatch: group.currencies.size > 1,
  }))
}

/** A rate multiplied by a currency amount can leave a floating point residual
 * at exact break-even. Do not treat that residual as future cash income. */
export function cashDifference(benefit: number, cost: number) {
  const difference = benefit - cost
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(benefit), Math.abs(cost))
  return Math.abs(difference) <= tolerance ? 0 : difference
}

export function projectCashFlow(inputs: OpportunityValueInputs, years = 3) {
  const calculation = calculateOpportunityValue(inputs)
  const model = calculation.financialModel
  const investment = calculation.investmentRange.base
  const benefit = calculation.benefit
  // Forecasts require explicit realisation and operating costs, including recorded zeroes.
  if (!model || calculation.missingInputs.length || investment === null || benefit === null) return null
  const annualBenefit = benefit * model.adoptionRate! * model.benefitAllocation!
  return Array.from({ length: years }, (_, index) => {
    const benefitMonths = Math.max(0, Math.min(12, (index + 1) * 12 - model.monthsBeforeBenefits!))
    const realisedBenefit = annualBenefit * benefitMonths / 12
    const cost = model.annualRecurringCost! + (index === 0 ? investment : 0)
    return { year: index + 1, benefit: realisedBenefit, cost, net: cashDifference(realisedBenefit, cost) }
  })
}

/** Earliest break even with each case's own benefit start date and operating costs. */
export function calculatePortfolioPayback(inputs: FinancialInputs[]) {
  const calculations = inputs.map(calculateOpportunityValue)
  const scenario = (benefitKey: keyof OpportunityValueRange, investmentKey: keyof OpportunityValueRange) => {
    const cases = []
    let balance = 0
    for (const calculation of calculations) {
      const benefit = calculation.benefitRange[benefitKey]
      const investment = calculation.investmentRange[investmentKey]
      const model = calculation.financialModel
      if (benefit === null || investment === null || !model || calculation.missingInputs.length) return null
      balance -= investment
      cases.push({
        realised: benefit * model.adoptionRate! * model.benefitAllocation!,
        cost: model.annualRecurringCost!,
        start: model.monthsBeforeBenefits!,
      })
    }
    const starts = [...new Set([0, ...cases.map((item) => item.start)])].sort((a, b) => a - b)
    const costs = cases.reduce((sum, item) => sum + item.cost, 0)
    for (let index = 0; index < starts.length; index += 1) {
      const start = starts[index]
      const end = starts[index + 1] ?? Infinity
      const benefits = cases.reduce((sum, item) => start >= item.start ? sum + item.realised : sum, 0)
      const rate = cashDifference(benefits, costs) / 12
      const months = rate > 0 ? -balance / rate : Infinity
      if (rate > 0 && months <= end - start) return Math.round((start + months) * 100) / 100
      if (Number.isFinite(end)) balance += rate * (end - start)
    }
    return null
  }
  return { low: scenario('high', 'low'), base: scenario('base', 'base'), high: scenario('low', 'high') }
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
  // Point estimates are a legacy alternative to a range. Partial ranges stay partial.
  if (low == null && base == null && high == null) return { low: value, base: value, high: value }
  return { low: low ?? null, base: base ?? null, high: high ?? null }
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
  const financialModel = readFinancialModel(inputs.valueDriverInputs)
  const missingInputs = financialModel
    ? Object.entries(financialModel).filter(([, value]) => value === null).map(([key]) => key)
    : ['financialModel']
  const realised = (benefit: number | null) =>
    benefit !== null && financialModel && financialModel.adoptionRate !== null && financialModel.benefitAllocation !== null
      ? benefit * financialModel.adoptionRate * financialModel.benefitAllocation : null
  const recurringCost = financialModel?.annualRecurringCost ?? null
  const delay = financialModel?.monthsBeforeBenefits ?? null
  const annualNet = (benefit: number | null) => {
    const annual = realised(benefit)
    return annual === null || recurringCost === null ? null : cashDifference(annual, recurringCost)
  }
  const firstYearNet = (benefit: number | null, investment: number | null) => {
    const annual = realised(benefit)
    return annual === null || investment === null || recurringCost === null || delay === null
      ? null : cashDifference(annual * Math.max(0, 12 - delay) / 12, recurringCost + investment)
  }
  const modelPayback = (benefit: number | null, investment: number | null) => {
    const net = annualNet(benefit)
    if (net === null || net <= 0 || investment === null || delay === null || recurringCost === null) return null
    return payback(net, investment + (net + recurringCost) * delay / 12)
  }
  // Downside combines low benefit with high investment. Payback low means shortest.
  const netValueRange = {
    low: firstYearNet(benefits.low, investments.high),
    base: firstYearNet(benefits.base, investments.base),
    high: firstYearNet(benefits.high, investments.low),
  }
  const paybackMonthsRange = {
    low: modelPayback(benefits.high, investments.low),
    base: modelPayback(benefits.base, investments.base),
    high: modelPayback(benefits.low, investments.high),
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
    investmentRange: investments,
    netValue: netValueRange.base,
    netValueRange,
    paybackMonths: paybackMonthsRange.base,
    paybackMonthsRange,
    confidenceAdjustedValue: confidenceAdjustedValueRange.base,
    confidenceAdjustedValueRange,
    annualNetBenefitRange: { low: annualNet(benefits.low), base: annualNet(benefits.base), high: annualNet(benefits.high) },
    financialModel,
    missingInputs,
  }
}
