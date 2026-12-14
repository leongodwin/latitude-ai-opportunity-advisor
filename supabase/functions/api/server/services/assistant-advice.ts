import { confirmedEvidence, excludedFromInvestment, financialWarnings } from '../lib/investment-charts.ts'
import { starters, type Advice, type AdviceIntent, type Citation } from '../lib/assistant.ts'
import { interviewAdvice, interviewRoles } from '../lib/interviews.ts'
import { calculatePortfolioPayback, readOperationalDrivers, sharedBenefitPool } from '../lib/opportunity-value.ts'
import { evaluateDecisionReadiness } from '../lib/readiness.ts'
import { buildDeterministicAdvisorReport } from './deterministic-report.ts'
import { describeFinancialDispute, type ReportContext } from './report-context.ts'

type Case = ReportContext['valueRanges'][number]
type Evidence = ReportContext['evidenceAppendix'][number]
const figures = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const money = (value: number | null, currency: string) =>
  value == null || currency === 'unknown' ? 'unknown' : currency + ' ' + figures.format(value)
const percent = (value?: number | null) => value == null ? 'unknown' : figures.format(value * 100) + '%'
const short = (text: string, max = 160) => text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text
const prompts = {
  ...starters, finance: 'Show the financial model', evidence: 'Which sources are confirmed?', roadmap: 'What is on the roadmap?',
}

function topic(intent: AdviceIntent, question: string) {
  if (intent !== 'question') return intent
  if (/\b(challenge|assumptions?|disputes?|risks?|conflicts?)\b/i.test(question)) return 'challenge'
  if (/\b(interview|next question|ask me)\b/i.test(question)) return 'interview'
  if (/\b(missing|gaps?|blockers?|incomplete|what next|ready for|readiness)\b/i.test(question)) return 'gaps'
  if (/\b(top (?:3|three)|rank|prioriti[sz]e|strongest)\b/i.test(question)) return 'rank'
  if (/\b(board|executive|brief|leadership)\b/i.test(question)) return 'brief'
  if (/\b(sources?|evidence|confirmed|citations?|references?)\b/i.test(question)) return 'evidence'
  if (/\b(roadmap|delivery|milestones?|initiatives?|pilot|dependencies)\b/i.test(question)) return 'roadmap'
  if (/\b(solution|products?|technology|microsoft|controls?|licensing)\b/i.test(question)) return 'solution'
  if (/\b(finance|financials?|payback|costs?|value|investment|benefits?|savings?|roi|adoption|how much|model)\b/i.test(question)) return 'finance'
  if (/\b(overview|summary|summari[sz]e|status|progress|problem|decision)\b/i.test(question)) return 'overview'
  return 'unknown'
}

function model(row: Case) {
  const { calculation: c, currency } = row
  const m = c.financialModel
  const payback = c.netValue == null || currency === 'unknown' ? 'unknown'
    : c.paybackMonths == null ? 'no modelled return' : figures.format(c.paybackMonths) + ' months'
  return [
    row.title + ' · ' + (row.valueValidated ? 'validated forecast' : 'provisional forecast'),
    'Annual gross benefit ' + money(c.benefit, currency) + ' · initial investment ' + money(c.investmentRange.base, currency),
    'Annual running costs ' + money(m?.annualRecurringCost ?? null, currency) + ' · adoption ' + percent(m?.adoptionRate)
      + ' · cashable share ' + percent(readOperationalDrivers(row.valueDriverInputs)?.cashableShare)
      + ' · allocation ' + percent(m?.benefitAllocation) + ' · delay ' + (m?.monthsBeforeBenefits == null ? 'unknown' : m.monthsBeforeBenefits + (m.monthsBeforeBenefits === 1 ? ' month' : ' months')),
    'First year net ' + money(c.netValue, currency) + ' · payback ' + payback,
  ].join('\n')
}

function caseCitation(row: Case): Citation {
  const { confirmed, total } = row.validationCoverage
  return {
    label: row.title, caseId: row.id ?? undefined,
    detail: [row.status, row.valueValidated ? 'value validated' : 'provisional value', confirmed + '/' + total + ' evidence records confirmed',
      short(row.valueSource, 90)].filter(Boolean).join(' · '),
  }
}

/** Read the same saved snapshot as the report. Never treat the question as evidence. */
export function assistantAdvice(context: ReportContext, intent: AdviceIntent, caseId?: string, question = '', previousQuestions: string[] = []): Advice {
  const citations: Citation[] = []
  const reply = (lines: string[], ...next: Array<keyof typeof prompts>) => ({
    text: lines.filter(Boolean).join('\n'), citations: citations.slice(0, 6), followUps: next.map(key => prompts[key]),
  })
  // Resolve each requested subject independently so keyword order cannot hide an answer.
  if (intent === 'question') {
    const topics = [
      [/\b(roadmap|delivery|milestones?|schedule|workstreams?)\b/i, 'roadmap', 'Delivery'],
      [/\b(costs?|financial|investment|payback|cashable|adoption|savings?|net value)\b/i, 'financial model', 'Financial model'],
      [/\b(evidence|sources?|citations?)\b/i, 'sources', 'Evidence'],
      [/\b(solution|technology|licensing|controls?)\b/i, 'solution', 'Solution'],
    ] as const
    const parts = topics.filter(([match]) => match.test(question))
    if (parts.length > 1) {
      const results = parts.map(([, prompt, label]) => {
        const part = assistantAdvice(context, 'question', caseId, prompt, previousQuestions)
        citations.push(...part.citations)
        return label + '\n' + part.text
      })
      return reply([results.join('\n\n')], 'gaps', 'brief')
    }
    if (parts.length === 1 && !/interview|challenge|assumptions?|disputes?|risks?|conflicts?/i.test(question)) question = parts[0][1]
  }
  const area = topic(intent, question)
  const selected = context.valueRanges.find(row => row.id === caseId)
  if (caseId && !selected) return reply(['That case is unavailable in this assessment. Select a current case.'])
  if (area === 'interview' && !selected) {
    return reply(['What business problem would you like to tackle? Tell me who handles the work, which systems they use and any volumes, time or costs you know. A rough description is enough.'])
  }
  const rows = selected ? [selected] : context.valueRanges.filter(row => !excludedFromInvestment(row))
  const evidence = context.evidenceAppendix.filter(row => row.subjectType !== 'decision' && (!selected || row.opportunityId === caseId))
  const roadmap = context.roadmapSummary.filter(row => !selected || row.opportunityId === caseId)
  const confirmed = evidence.filter(confirmedEvidence)
  const disputes = context.financialDisputes.filter(row => rows.some(item => item.id === row.opportunityId))
  const evidenceStatus = evidence.length
    ? confirmed.length + ' of ' + evidence.length + ' evidence ' + (evidence.length === 1 ? 'record' : 'records') + ' confirmed against active sources.'
    : 'No evidence records yet.'
  function citeEvidence(item: Evidence) {
    const source = item.sourceArtifactActive === false ? 'Source unavailable'
      : context.sourceArtifacts.find(row => row.id === item.sourceArtifactId)?.title || item.sourceReference || 'Source missing'
    citations.push({ label: item.reference + ' · ' + short(source, 90), caseId: item.opportunityId ?? undefined,
      detail: [confirmedEvidence(item) ? 'Confirmed' : 'Unconfirmed', short(item.question, 90), item.quote && '“' + short(item.quote.text, 100) + '”'].filter(Boolean).join(' · ') })
  }
  if (area === 'evidence') {
    evidence.slice(0, 5).forEach(citeEvidence)
    const sources = selected ? context.sourceArtifacts.filter(item => evidence.some(row => row.sourceArtifactId === item.id)) : context.sourceArtifacts
    if (!evidence.length) sources.slice(0, 3).forEach(item => citations.push({ label: item.title, detail: item.kind }))
    const count = sources.length + (selected ? ' linked' : '') + (sources.length === 1 ? ' source' : ' sources')
    return reply([evidenceStatus, count + (selected ? '.' : ' in the register.'),
      evidence.length > 5 ? 'Showing the first five references from the evidence appendix.' : '',
      confirmed.length < evidence.length || !evidence.length ? 'Check the original passage, link the source and record confidence before confirming evidence.' : ''],
    'gaps', 'interview')
  }
  if (area === 'roadmap') {
    const steps = roadmap.slice(0, 4).map(item => {
      const detail = [item.status.replaceAll('_', ' '), item.ownerName || (item.ownerAssigned ? 'owner assigned' : 'owner missing'),
        item.targetDate || 'target date missing', short(item.successMeasures[0] || 'success measure missing', 90)].join(' · ')
      citations.push({ label: 'Roadmap · ' + item.title, detail, caseId: item.opportunityId ?? undefined })
      return item.title + ' · ' + detail
    })
    return reply([steps.length ? 'Delivery sequence · showing ' + steps.length + ' of ' + roadmap.length
      : 'No initiative recorded. Agree a pilot owner, target date and measurable outcome.', ...steps], 'gaps', 'brief')
  }
  if (!rows.length) {
    const excluded = context.valueRanges.length > 0
    return reply([excluded ? 'All cases are outside the funding request. Review the recorded decisions before reopening a case.'
      : 'What business problem should we solve first, who experiences it and how do you measure its impact today?',
    context.originalProblem && 'Recorded problem · ' + short(context.originalProblem)], 'evidence')
  }
  if (selected && excludedFromInvestment(selected)) {
    citations.push(caseCitation(selected))
    return reply([selected.title + ' sits outside the funding request. Review its status before including it.',
      selected.governanceDecision?.rationale ?? ''], 'evidence', 'roadmap')
  }

  const lead = rows[0]
  const solution = context.solutionDetail.find(item => item.id === lead.id)
  const dispute = disputes[0]
  const conflict = dispute ? 'Conflicting evidence for ' + dispute.title + '. ' + describeFinancialDispute(dispute) : ''
  if (dispute) {
    const record = evidence.find(row => row.id && row.id === dispute.validationId)
    if (record) citeEvidence(record)
  }
  const pool = sharedBenefitPool(lead.valueDriverInputs)
  const warnings = selected ? financialWarnings(context.valueRanges.filter(row =>
    row === lead || (pool && sharedBenefitPool(row.valueDriverInputs) === pool))) : context.financialWarnings
  const warning = warnings.length ? 'Portfolio check · ' + warnings[0] : ''
  if (area === 'interview') {
    const reconcile = 'Which dated source should the case owner use to resolve the difference?'
    const asked = previousQuestions.flatMap(item => item.split('\n'))
    if (dispute && !asked.includes(reconcile)) return reply([conflict, reconcile], 'challenge', 'evidence')
    const role = interviewRoles.find(name => question.toLowerCase().includes(name))
    const linked = evidence.filter(item => item.opportunityId === lead.id && item.sourceArtifactActive !== false
      && !['rejected', 'not_applicable'].includes(item.outcome))
    const item = {
      title: lead.title, currency: lead.currency, desiredOutcome: lead.desiredOutcome,
      valueDriverInputs: lead.valueDriverInputs, investmentRequiredBase: lead.calculation.investmentRange.base,
      solutionControls: solution?.solutionControls, microsoftProducts: solution?.microsoftProducts,
    }
    const sources = linked.map(source => ({ ...source, id: source.id ?? source.reference }))
    const previous = [...asked, ...linked.filter(source => source.response.trim()).map(source => source.question)]
    citations.push(caseCitation(lead))
    for (const nextRole of role ? [role] : interviewRoles) {
      const prompt = interviewAdvice(item, nextRole, sources, previous).questions[0]
      if (prompt) return reply([lead.title + ' · ' + nextRole, prompt], 'gaps', 'evidence')
    }
    return reply(['This interview has covered the available prompts. Review the evidence and outstanding checks.'], 'gaps', 'evidence')
  }
  if (area === 'rank') {
    // Use money only as a tie breaker across a single reconciled currency.
    const comparable = lead.currency !== 'unknown' && !warning && !dispute && rows.every(item => item.currency === lead.currency)
    const score = (item: Case) => Number(item.validationCoverage.confirmed > 0) + Number(item.valueValidated)
    const ranked = [...rows].sort((a, b) => score(b) - score(a)
      || (b.valueScore ?? -1) - (a.valueScore ?? -1) || (b.feasibilityScore ?? -1) - (a.feasibilityScore ?? -1)
      || Number(b.calculation.netValue !== null) - Number(a.calculation.netValue !== null)
      || Number(!!b.ownerUserId) - Number(!!a.ownerUserId)
      || (comparable ? (b.calculation.netValue ?? -Infinity) - (a.calculation.netValue ?? -Infinity) : 0)
      || a.title.localeCompare(b.title, 'en')).slice(0, 3)
    const list = ranked.map((item, index) => {
      citations.push(caseCitation(item))
      return (index + 1) + '. ' + item.title + ' · ' + score(item) + '/2 checks · value ' + (item.valueScore ?? 'unknown')
        + ' · feasibility ' + (item.feasibilityScore ?? 'unknown') + ' · first year net ' + money(item.calculation.netValue, item.currency)
    })
    return reply(['Review order by confirmed evidence and validated value, then value and feasibility scores. Ties favour a complete forecast and an assigned owner.',
      ranked.every(item => !score(item)) ? 'None of these cases has confirmed evidence or an attested forecast. Use this order for validation only.' : '',
      comparable ? 'Higher first year net breaks remaining ties.' : 'Financial amounts are excluded from the ranking where currencies are mixed or figures need reconciliation.',
      ...list, warning, conflict, 'Check the shortlist with the decision owner before funding.'], 'challenge', 'gaps')
  }
  citations.push(caseCitation(lead))
  if (area === 'challenge') {
    const item = rows.find(row => row.id === dispute?.opportunityId)
      ?? rows.find(row => !row.valueValidated || row.calculation.netValueRange.low == null || row.calculation.netValueRange.low < 0) ?? lead
    if (item !== lead) citations.push(caseCitation(item))
    const { financialModel: m, netValueRange } = item.calculation
    const downside = item.annualValueLow == null || item.investmentRequiredHigh == null ? null : netValueRange.low
    return reply([conflict, dispute ? 'Reconcile the figures with the source owner before recalculating.' : '', warning,
      item.title + ' · first year net in the downside scenario ' + money(downside, item.currency)
        + ' against a base forecast of ' + money(netValueRange.base, item.currency) + '.',
      item.assumptions.length ? 'What evidence supports “' + short(item.assumptions[0]) + '”?' : 'Which baseline and source support this estimate?',
      m?.adoptionRate == null ? 'What proportion of users will adopt the change?' : 'How would you verify ' + percent(m.adoptionRate) + ' adoption in a pilot?',
      'Ask Finance how much released time can reduce actual spending.'], 'finance', 'evidence')
  }
  if (area === 'solution') {
    return reply([lead.title, solution?.microsoftProducts.join(', ') || 'No Microsoft product recorded.',
      short(solution?.solutionRationale || 'Review the fit with the process owner.'),
      'Controls · ' + short(solution?.solutionControls.join(', ') || 'unknown'),
      'Licensing · ' + short(solution?.licensingConsiderations || 'unknown')], 'gaps', 'roadmap')
  }
  function forecast() {
    if (rows.length === 1) return [model(lead)]
    const totals = context.currencySummaries.slice(0, 4).map(group => {
      const cases = rows.filter(item => item.currency === group.currency)
      const payback = financialWarnings(rows, group.currency).length ? null : calculatePortfolioPayback(cases).base
      return group.currency + ' · annual benefit ' + money(group.totalAnnualValueBase, group.currency)
        + ' · investment ' + money(group.totalInvestmentRequiredBase, group.currency) + ' · payback '
        + (payback == null ? 'unavailable' : figures.format(payback) + ' months') + ' · ' + group.provisionalCount + ' provisional'
    })
    const more = context.currencySummaries.length - totals.length
    return ['Base forecasts by currency. Annual benefit is shown before adoption.', ...totals,
      more ? 'See Value for the remaining currency groups.' : '']
  }
  if (area === 'finance') {
    if (rows.length > 1) rows.slice(1, 4).forEach(item => citations.push(caseCitation(item)))
    return reply([...forecast(), ...(rows.length > 1 ? rows.slice(0, 6).map(model) : []), warning, conflict, 'Verify assumptions with Finance before relying on these estimates.'], 'challenge', 'evidence')
  }
  const readiness = selected ? evaluateDecisionReadiness({
    opportunities: [{ ...selected, ...solution, id: caseId!, valueAssumptions: selected.assumptions }],
    validations: evidence, roadmap,
  }) : context.decisionReadiness
  const gaps = readiness.gates.filter(gate => !gate.passed).map(gate => {
    const item = rows.find(row => row.id === gate.targetId)
    if (item && item !== lead && !citations.some(citation => citation.caseId === item.id)) citations.push(caseCitation(item))
    return (item ? item.title + ' · ' : '') + short(gate.detail, 200)
  })
  const status = gaps.length ? gaps.length + ' of ' + readiness.gates.length + ' decision checks outstanding.'
    : 'All readiness checks passed. The decision owner must review the funding request.'
  const pending = evidence.find(row => row.status === 'open' || ['partial', 'review'].includes(row.outcome))
  if (area === 'gaps') {
    if (pending && !dispute) citeEvidence(pending)
    return reply([status, !context.originalProblem ? 'Record the original business problem.' : '',
      !context.intendedDecision ? 'Agree the decision requested.' : '', conflict, warning, ...gaps,
      pending?.question && !dispute ? 'Open question · ' + short(pending.question) : ''], 'interview', 'challenge')
  }
  const problem = short(context.originalProblem || lead.description || 'Business problem to confirm.')
  const decision = 'Decision requested · ' + short(context.intendedDecision || 'Confirm the scope and the decision owner.')
  if (area === 'brief') {
    const pack = selected ? null : buildDeterministicAdvisorReport(context).decisionPack
    const step = roadmap.find(row => row.opportunityId === lead.id && !['cancelled', 'complete'].includes(row.status))
    const route = [solution?.microsoftProducts.join(', '), step?.title, step?.targetDate, step?.successMeasures[0]].filter(Boolean).join(' · ')
    const reference = confirmed.find(item => item.opportunityId === lead.id)
    if (reference && reference.id !== dispute?.validationId) citeEvidence(reference)
    const inherited = [context.intendedDecision, context.originalProblem].some(part => part && lead.desiredOutcome.includes(part))
    const focus = (!inherited && lead.desiredOutcome) || solution?.pilotPlan || solution?.solutionRationale || step?.successMeasures[0] || 'Outcome to confirm.'
    const scope = rows.length > 1 ? 'Active cases · ' + rows.map(row => row.title + ' (' + money(row.calculation.investmentRange.base, row.currency) + ' setup)').join(', ') : ''
    return reply(['Board draft for review', problem, decision, scope, lead.title + ' · ' + short(focus),
      ...forecast(), evidenceStatus, route && 'Proposed delivery · ' + short(route, 200), status, warning, conflict,
      pack ? short(pack.rationale, 230) : gaps[0],
      'Next step · ' + short(pack?.decisionAsks[0] || lead.nextStep || 'Confirm the pilot measures with the decision owner.')], 'gaps', 'roadmap')
  }
  return reply([area === 'unknown' ? 'I can help with evidence, value, solution fit and delivery from this assessment.' : '',
    problem, decision, selected ? selected.title : rows.length === 1 ? '1 active opportunity.' : rows.length + ' active opportunities.',
    evidenceStatus, status, warning, conflict, gaps[0]],
  'gaps', 'finance', 'brief')
}
