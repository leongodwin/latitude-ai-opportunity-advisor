import { calculatePortfolioPayback, requiresStrategicJustification } from '../lib/opportunity-value.ts'
import { excludedFromInvestment, summariseInvestment } from '../lib/investment-charts.ts'
import { latestDecisionFor } from '../lib/governance.ts'
import { evidenceReference } from '../lib/evidence-trail.ts'
import { formatDisputeValue } from '../lib/financial-disputes.ts'
import type { AdvisorResponse } from './openrouter.ts'
import { describeFinancialDispute, type ReportContext } from './report-context.ts'

const confidenceFromValueConfidence = (
  value: string,
  evidenceCount = 0,
  valueValidated = false,
): 'high' | 'medium' | 'low' => {
  if (value === 'high') return evidenceCount > 0 && valueValidated ? 'high' : 'medium'
  if (value === 'medium') return 'medium'
  return 'low'
}

function truncate(text: string, maxLength: number) {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text
}

function disputeSummary(dispute: ReportContext['financialDisputes'][number]) {
  const { before, after, currency } = dispute
  const impact = before.firstYearNet != null && after.firstYearNet != null
    ? ` First year net would change from ${formatDisputeValue(before.firstYearNet, currency)} to ${formatDisputeValue(after.firstYearNet, currency)}.` : ''
  return `Conflicting evidence for ${dispute.title}. ${describeFinancialDispute(dispute)}${impact} The proposed inputs need review.`
}

function buildDecisionPack(context: ReportContext) {
  const metrics = context.decisionRoomMetrics
  const readiness = context.decisionReadiness
  const hasEvidenceGaps = readiness
    ? readiness.blockers.includes('evidence')
    : context.evidenceGaps.length > 0
  const hasValueGaps = readiness
    ? readiness.blockers.includes('value')
    : context.valueRanges.some((item) => !item.valueValidated)
  const hasOwnershipGaps = readiness
    ? readiness.blockers.includes('ownership')
    : context.valueRanges.some((item) => !item.ownerUserId)
  const hasRoadmapGaps = readiness
    ? readiness.blockers.includes('roadmap')
    : context.roadmapReadiness.gaps.length > 0
  const hasSolutionGaps = readiness
    ? readiness.blockers.includes('solution')
    : context.solutionDetail.length < metrics.opportunitiesTotal
  const range = context.valueRanges.filter(item => !excludedFromInvestment(item))
  const deferred = context.valueRanges.filter(item => item.status === 'deferred')
  const portfolioDecision = latestDecisionFor(null, context.governanceDecisions ?? [])
  const portfolioHeld = portfolioDecision?.decision === 'defer' || portfolioDecision?.decision === 'reject'
  const disputes = context.financialDisputes ?? []
  const activeDisputes = disputes.filter(dispute => range.some(item => item.id === dispute.opportunityId))
  const loss = range.find(item => requiresStrategicJustification(item) || item.calculation.netValue === 0)
  const staleApproval = range.find(item => item.staleApproval)
  const staleDependencies = context.staleDependencyWarnings?.length > 0
  const { single, isMixedCurrency, warnings } = summariseInvestment(range)
  const completeEnoughToApprove = range.length > 0 && range.every(item => item.status === 'approved'
    && (item.governanceDecision ?? portfolioDecision)?.decision === 'approve')
    && (!portfolioDecision || portfolioDecision.decision === 'approve')
    && !loss && !activeDisputes.length && !staleApproval && !staleDependencies
    && !warnings.length
    && (readiness?.ready ?? (
      !hasEvidenceGaps && !hasValueGaps && !hasOwnershipGaps
      && !hasSolutionGaps && !hasRoadmapGaps
    ))
    && metrics.approvedOpportunities > 0
    && metrics.roadmapReady >= range.length
  const recommendation = completeEnoughToApprove
    ? 'approve' as const
    : range.length > 0 && !portfolioHeld ? 'validate' as const : 'defer' as const
  const disputed = activeDisputes[0] ?? (!range.length ? disputes[0] : undefined)
  const disputeAction = disputed
    ? `Reconcile ${disputed.changes.map(change => change.label.toLowerCase()).join(' and ')} for ${disputed.title} with the source owner. Recalculate the forecast before funding.`
    : ''
  const approvalReview = staleApproval
    ? `The current version of ${staleApproval.title} has no matching approval. Review the updated evidence and record a fresh decision.`
    : staleDependencies ? 'Review the stale dependencies and reconfirm the decision before committing funds.' : ''
  const lossReview = loss
    ? `${loss.title} ${loss.calculation.paybackMonths === null ? 'has no modelled payback' : 'has a nonpositive first year net return'}. ${loss.status === 'approved' ? 'Leadership recorded approval. ' : ''}Review the strategic case and the cost of proceeding.`
    : ''
  const deferredSummary = deferred.map(item =>
    `Funding for ${item.title} is deferred. ${item.governanceDecision?.rationale ?? ''}`.trim()).join(' ')
  const portfolioSummary = portfolioDecision && portfolioDecision.decision !== 'approve'
    ? `Leadership ${portfolioHeld ? portfolioDecision.decision === 'reject' ? 'rejected' : 'deferred' : 'requested validation of'} the portfolio proposal. ${portfolioDecision.rationale}`
    : ''
  const reviewReasons = [
    portfolioSummary,
    range.length ? '' : deferredSummary,
    disputed ? disputeSummary(disputed) : '',
    lossReview,
    approvalReview,

  ].filter(Boolean)
  const rationale = recommendation === 'approve'
    ? 'The evidence and recorded approvals support the active cases. Confirm the funding limits and pilot measures.'
    : recommendation === 'validate'
      ? readiness?.gates.filter(gate=>!gate.passed).slice(0,2).map(gate=>gate.detail).join('. ')
        || 'Confirm the proposed investment and delivery commitments with the accountable decision maker.'
      : metrics.opportunitiesTotal
        ? 'All recorded opportunities are excluded from investment.'
        : 'Agree the business problem and record evidence before requesting investment.'
  const priorityAction = disputeAction || lossReview || approvalReview || (!range.length && deferred.length
    ? 'Agree what evidence would justify reopening the deferred case and who will provide it.'
    : portfolioHeld ? 'Maintain the recorded funding decision until leadership requests another review.' : '')
  const disputedIds = new Set(disputes.map(dispute => dispute.opportunityId))
  const gaps = context.evidenceGaps.filter(item => !item.opportunityId || !disputedIds.has(item.opportunityId))
  const payback = !single || warnings.length ? null : calculatePortfolioPayback(range)
  const currency = isMixedCurrency ? 'mixed' : single?.currency ?? 'unknown'
  const preparationTasks = [
    ...(priorityAction ? [{ task: truncate(priorityAction, 400), owner: '', status: 'open', dueDate: '' }] : []),
    ...warnings.map(warning => ({ task: warning + ' Reconcile the inputs before sign off.', owner: '', status: 'open', dueDate: '' })),
    ...range.filter((item) => !item.ownerUserId).slice(0, 4).map((item) => ({
      task: `Assign an accountable owner for ${item.title}.`,
      owner: '',
      status: 'open',
      dueDate: '',
    })),
    ...range.filter((item) =>
      !item.valueValidated
      || item.annualValueLow === null
      || item.annualValueBase === null
      || item.annualValueHigh === null
      || item.investmentRequiredLow === null
      || item.investmentRequiredBase === null
      || item.investmentRequiredHigh === null
      || !item.valueFormula
      || !item.valueSource
      || item.assumptions.length === 0,
    ).slice(0, 4).map((item) => ({
      task: `Quantify and source the value case for ${item.title}.`,
      owner: item.ownerUserId ?? '',
      status: 'open',
      dueDate: '',
    })),
    ...context.roadmapReadiness.gaps.slice(0, 6).map((gap) => ({
      task: `Complete ${gap.title}: ${gap.missing.join(', ') || 'readiness detail'}.`,
      owner: '',
      status: gap.status,
      dueDate: '',
    })),
    ...gaps.slice(0, 6).map((gap) => ({
      task: gap.question || `Confirm ${gap.subjectType} evidence.`,
      owner: '',
      status: 'open',
      dueDate: '',
    })),
    ...context.solutionDetail
      .filter((item) => !excludedFromInvestment(item) && item.implementationSteps.length === 0)
      .slice(0, 3)
      .map((item) => ({
        task: `Define the implementation pathway for ${item.title}, including architecture, prerequisites and controls.`,
        owner: '',
        status: 'open',
        dueDate: '',
      })),
  ].slice(0, 12)
  const risksControls = [
    ...disputes.map(item => ({ risk: truncate(disputeSummary(item), 400), control: 'Verify the proposed inputs and recalculate the forecast.' })),
    ...warnings.map(risk => ({ risk, control: 'Confirm the currency and share attributable to each opportunity.' })),
    ...gaps.slice(0, 6).map((gap) => ({
      risk: `${gap.subjectType} evidence remains ${gap.outcome}.`,
      control: gap.question || 'Assign an accountable reviewer and capture the source.',
    })),
    ...context.solutionDetail.flatMap((detail) =>
      detail.solutionControls.slice(0, 2).map((control) => ({
        risk: `Operating control required for ${detail.title}.`,
        control,
      }))),
  ].slice(0, 10)
  const nextActions = [
    ...[priorityAction].filter(Boolean),
    ...gaps.slice(0, 4).map((gap) => gap.question).filter(Boolean),
    ...context.roadmapReadiness.gaps.slice(0, 4).map((gap) => `Close roadmap gap for ${gap.title}.`),
    ...range.filter((item) => !item.valueValidated).slice(0, 3).map((item) =>
      `Validate the value case for ${item.title} with the recorded source and assumptions.`),
  ].slice(0, 10).map(item => truncate(item, 500))
  const intended = context.intendedDecision
  const primaryAsk = disputed
    ? 'Who will verify the conflicting figures and set a date to review the revised forecast?'
    : loss ? 'Does the strategic benefit justify the projected financial result?'
    : approvalReview ? 'Who will review the changes and record a current decision?'
    : portfolioHeld || (!range.length && deferred.length)
      ? 'What evidence would justify reopening the funding decision?'
      : intended || `What needs verification before funding ${range[0]?.title ?? 'the proposed work'}?`
  const decisionAsks = range.length
    ? recommendation === 'approve'
      ? [
        intended || `Confirm the scope and funding limit for ${range[0].title}.`,
        'Confirm the accountable sponsor and delivery owner.',
        'Confirm the pilot success measures and target date.',
        'Confirm the investment envelope and value range to use for planning.',
        'Confirm the human control and escalation path before go-live.',
      ]
      : [
        primaryAsk,
        'Name an owner and due date for each open evidence item.',
        'Confirm the baseline, formula and source for each value range.',
        'Confirm the Microsoft solution hypothesis, prerequisites and licensing.',
        'Agree the first roadmap sequence and the dependency to clear.',
      ]
    : (!range.length && deferred.length) || portfolioHeld ? [primaryAsk]
    : metrics.opportunitiesTotal ? ['Retain the excluded cases for reference.'] : [
      'Defer a portfolio decision until at least one use case is promoted and evidenced.',
      'Nominate a process owner to provide the first source-backed validation.',
      'Set a date for the next evidence review.',
    ]
  const confidence = recommendation === 'approve' && metrics.evidenceConfirmed > 0
    && !hasValueGaps && !hasOwnershipGaps && !hasSolutionGaps && !hasRoadmapGaps
    ? 'high' as const
    : range.length && !priorityAction ? 'medium' as const : 'low' as const
  const tasks = (context.recordedActions ?? []).filter(item=>item.kind==='task')
  const asks = (context.recordedActions ?? []).filter(item=>item.kind==='ask' && item.status === 'open')
  const recordedAsks = asks.map(item => [item.text,item.owner,item.status,item.dueDate].filter(Boolean).join(' · '))
  const liveAsks = recordedAsks.length && recommendation !== 'defer'
    ? recordedAsks.map(text => priorityAction ? `On hold for review · ${text}` : text)
    : decisionAsks
  return {
    recommendation,
    rationale: truncate([
      ...(range.length && !portfolioHeld && deferred.length ? ['Active funding request · ' + range.map(item => item.title).join(', ') + '.'] : []),
      ...reviewReasons,
      ...(recommendation === 'approve' || !reviewReasons.length ? [rationale] : []),
      ...(intended ? [`The original decision was “${intended}”.`] : []),
      ...(context.scopeExclusions?.length ? [`The scope excludes ${context.scopeExclusions.join(', ')}.`] : []),
    ].join(' '), 1200),
    quantifiedOutcome: {
      currency,
      annualValueLow: single?.totalAnnualValueLow ?? null,
      annualValueBase: single?.totalAnnualValueBase ?? null,
      annualValueHigh: single?.totalAnnualValueHigh ?? null,
      investmentLow: single?.totalInvestmentRequiredLow ?? null,
      investmentBase: single?.totalInvestmentRequiredBase ?? null,
      investmentHigh: single?.totalInvestmentRequiredHigh ?? null,
      paybackMonthsLow: payback?.low ?? null,
      paybackMonthsBase: payback?.base ?? null,
      paybackMonthsHigh: payback?.high ?? null,
    },
    preparationTasks: tasks.length ? tasks.map(({text,owner,dueDate,status})=>({task:text,owner,dueDate,status})) : preparationTasks,
    solutionPathway: context.solutionDetail.length
      ? context.solutionDetail.slice(0, 4).map((item) =>
        `${item.title}: ${item.microsoftSolutionArea || 'solution area to confirm'}${item.microsoftProducts.length ? ` (${item.microsoftProducts.join(', ')})` : ''}.`,
      ).join(' ')
      : 'No solution pathway is recorded; confirm the Microsoft fit with the process owner.',
    risksControls,
    nextActions: nextActions.length ? nextActions : ['Confirm the next decision owner and review date.'],
    decisionAsks: liveAsks.slice(0, 8).map(text => truncate(text, 500)),
    confidence,
    provenance: [
      'Derived from persisted assessment opportunities, validation records and roadmap initiatives.',
      'Investment totals exclude deferred, rejected, archived and do not pursue cases. Their original figures remain available for reference.',
      'Annual totals count each named shared benefit according to its allocated share before adoption. Incomplete totals are withheld.',
      ...(isMixedCurrency ? ['Review each currency separately. Combined financial figures require a common currency.'] : []),
      ...warnings.slice(0, 4),
      'Confidence is capped when evidence, value validation, solution detail, ownership or roadmap readiness is incomplete.',
    ],
  }
}

/**
 * Builds a leadership-ready report directly from persisted assessment
 * records, with no AI synthesis. Used when OpenRouter is unreachable, returns
 * an empty response, or fails structured validation, so report generation
 * never becomes unusable purely because the AI provider is unavailable.
 */
export function buildDeterministicAdvisorReport(
  context: ReportContext,
  meta: { assessmentName?: string } = {},
): AdvisorResponse {
  const metrics = context.decisionRoomMetrics
  const lead = context.valueRanges.find(item => !excludedFromInvestment(item) && item.description)
  const decisionPack = buildDecisionPack(context)

  const summaryParts = [
    decisionPack.rationale,
    lead ? `${lead.title} — ${truncate(lead.description, 320)}` : meta.assessmentName || '',
    metrics.opportunitiesTotal
      ? `${metrics.approvedOpportunities} of ${metrics.opportunitiesTotal} recorded opportunities have approval.`
      : 'No opportunities have been promoted into the assessment yet.',
    metrics.evidenceTotal
      ? `${metrics.evidenceConfirmed} of ${metrics.evidenceTotal} evidence records are confirmed against a source. ${metrics.evidenceOpen} remain open.`
      : 'No evidence or validation records have been captured yet.',
    metrics.roadmapTotal
      ? `${metrics.roadmapReady} of ${metrics.roadmapTotal} roadmap initiatives are ready or in progress.`
      : 'No roadmap initiatives have been recorded yet.',
  ]
  const executiveSummary = truncate(summaryParts.filter(Boolean).map(part=>/[.!?]$/.test(part)?part:part+'.').join(' '), 2400)

  const rankedOpportunities = context.valueRanges.filter(item => !excludedFromInvestment(item)).sort((a, b) => {
    if (a.currency !== b.currency) return a.currency.localeCompare(b.currency)
    const aValue = a.calculation.benefit ?? -1
    const bValue = b.calculation.benefit ?? -1
    if (aValue !== bValue) return bValue - aValue
    return a.title < b.title ? -1 : a.title > b.title ? 1 : 0
  })

  const solutionByKey = new Map(
    context.solutionDetail.map((item) => [item.id ?? item.title, item]),
  )
  const evidenceByOpportunityId = new Map<string, string[]>()
  for (const [index, item] of context.evidenceAppendix.entries()) {
    if (!item.opportunityId) continue
    const references = evidenceByOpportunityId.get(item.opportunityId) ?? []
    const reference = evidenceReference(item.id, index + 1)
    const source = item.sourceArtifactActive === false ? 'Source unavailable' : item.sourceReference
    references.push(`${reference} · ${item.question || item.evidenceType} ${truncate(item.response, 200)}${source ? ` [${source}]` : ''} [${item.confidence} confidence]`)
    evidenceByOpportunityId.set(item.opportunityId, references)
  }

  const recommendations = rankedOpportunities.slice(0, 8).map((opportunity) => {
    const solution = solutionByKey.get(opportunity.id ?? opportunity.title)
    const evidenceCount = opportunity.validationCoverage.confirmed
    const dispute = context.financialDisputes?.find(item => item.opportunityId === opportunity.id)
    const rationaleParts = [
      ...(dispute ? [disputeSummary(dispute)] : []),
      opportunity.calculation.benefit !== null
        ? `Recorded annual value ${opportunity.currency} ${opportunity.calculation.benefit.toLocaleString('en-GB')}${opportunity.paybackMonths !== null ? ` with an estimated ${opportunity.paybackMonths}-month payback` : ''}.`
        : 'No annual value has been quantified yet.',
      solution?.microsoftSolutionArea
        ? `Microsoft solution hypothesis: ${solution.microsoftSolutionArea}${solution.microsoftProducts.length ? ` (${solution.microsoftProducts.join(', ')})` : ''}.`
        : 'No Microsoft solution has been mapped yet.',
      solution?.implementationSteps.length
        ? `Implementation path: ${solution.implementationSteps.slice(0, 4).join(' ')}`
        : 'Implementation steps are not yet recorded; confirm architecture, prerequisites and controls before approval.',
    ]
    const evidence = [
      ...opportunity.assumptions.map((item) => `Assumption: ${item}`),
      ...(opportunity.id ? evidenceByOpportunityId.get(opportunity.id) ?? [] : []),
    ].slice(0, 8)
    return {
      title: opportunity.title,
      rationale: truncate(rationaleParts.join(' '), 1000),
      evidence: evidence.length ? evidence : ['No evidence has been attached to this opportunity yet.'],
      confidence: dispute || opportunity.staleApproval ? 'low' as const
        : confidenceFromValueConfidence(opportunity.valueConfidence, evidenceCount, opportunity.valueValidated),
    }
  })

  if (!recommendations.length && context.valueRanges.length) {
    recommendations.push({
      title: 'No investment proposed',
      rationale: truncate(decisionPack.rationale, 1000),
      evidence: context.valueRanges.slice(0, 8).map(item => `${item.title} · ${item.priorityBand === 'do_not_pursue' ? 'do not pursue' : item.status}`),
      confidence: 'low',
    })
  }
  if (!recommendations.length) {
    recommendations.push({
      title: 'Populate opportunities before the next leadership review',
      rationale: 'No opportunities or evidence were recorded for this assessment at generation time, so no evidence-backed recommendation can be made yet.',
      evidence: [
        context.baseline.profileSummary
          ? `Organisation profile: ${truncate(context.baseline.profileSummary, 300)}`
          : 'No organisation profile has been recorded yet.',
      ],
      confidence: 'low',
    })
  }

  const risks = context.materialRisks
    .slice(0, 12)
    .map((risk) => `${risk.title} (${risk.severity}): ${truncate(risk.description, 180)} Mitigation: ${truncate(risk.mitigation, 180)}`)

  const nextQuestions = [
    ...(context.financialDisputes ?? []).map(item =>
      `Which source confirms the correct ${item.changes.map(change => change.label.toLowerCase()).join(' and ')} for ${item.title}?`),
    ...context.valueRanges.filter(item => item.status === 'deferred')
      .map(item => `What evidence must change before leadership can reconsider ${item.title}?`),
    ...rankedOpportunities
      .map((opportunity) => solutionByKey.get(opportunity.id ?? opportunity.title))
      .filter((detail): detail is NonNullable<typeof detail> => Boolean(detail?.pilotPlan))
      .slice(0, 3)
      .map((detail) => `Confirm the pilot plan for the Microsoft solution area "${detail.microsoftSolutionArea}": ${truncate(detail.pilotPlan, 200)}`),
    ...context.evidenceGaps.filter(gap => !context.financialDisputes?.some(item => item.opportunityId === gap.opportunityId))
      .slice(0, 4).map((gap) => gap.question).filter(Boolean),
    ...rankedOpportunities.filter((item) => !item.valueValidated).slice(0, 4)
      .map((item) => `What source and baseline will validate the ${item.title} value range?`),
    ...rankedOpportunities.filter((item) => !item.ownerUserId).slice(0, 3)
      .map((item) => `Who is accountable for validating and delivering ${item.title}?`),
    ...context.roadmapReadiness.gaps.slice(0, 4)
      .map((gap) => `What must be true to sequence "${gap.title}" as ${gap.status === 'blocked' ? 'unblocked' : 'ready'}?`),
  ].filter((question, index, all) => question && all.indexOf(question) === index).slice(0, 12)

  return {
    executiveSummary,
    recommendations,
    risks: risks.length ? risks : ['No unresolved risks were recorded in the assessment evidence.'],
    materialRisks: context.materialRisks,
    nextQuestions: nextQuestions.length
      ? nextQuestions
      : ['Confirm which opportunity should be validated next with the process owner.'],
    decisionPack,
  }
}
