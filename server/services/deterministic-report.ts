import type { AdvisorResponse } from './openrouter'
import type { ReportContext } from './report-context'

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

function firstNumber(...values: Array<number | null | undefined>) {
  return values.find((value): value is number => value !== null && value !== undefined) ?? null
}

function paybackMonths(benefit: number | null, investment: number | null) {
  return benefit !== null && investment !== null && benefit > 0
    ? Math.round((investment / benefit) * 12 * 100) / 100
    : null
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
  const completeEnoughToApprove = metrics.opportunitiesTotal > 0
    && (readiness?.ready ?? (
      !hasEvidenceGaps && !hasValueGaps && !hasOwnershipGaps
      && !hasSolutionGaps && !hasRoadmapGaps
    ))
    && metrics.approvedOpportunities > 0
    && metrics.roadmapReady >= metrics.opportunitiesTotal
  const recommendation = completeEnoughToApprove
    ? 'approve' as const
    : metrics.opportunitiesTotal > 0 ? 'validate' as const : 'defer' as const
  const range = context.valueRanges
  const currency = range[0]?.currency ?? 'GBP'
  const preparationTasks = [
    ...context.valueRanges.filter((item) => !item.ownerUserId).slice(0, 4).map((item) => ({
      task: `Assign an accountable owner for ${item.title}.`,
      owner: '',
      status: 'open',
      dueDate: '',
    })),
    ...context.valueRanges.filter((item) =>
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
    ...context.evidenceGaps.slice(0, 6).map((gap) => ({
      task: gap.question || `Confirm ${gap.subjectType} evidence.`,
      owner: '',
      status: 'open',
      dueDate: '',
    })),
    ...context.solutionDetail
      .filter((item) => item.implementationSteps.length === 0)
      .slice(0, 3)
      .map((item) => ({
        task: `Define the implementation pathway for ${item.title}, including architecture, prerequisites and controls.`,
        owner: '',
        status: 'open',
        dueDate: '',
      })),
  ].slice(0, 12)
  const risksControls = [
    ...context.evidenceGaps.slice(0, 6).map((gap) => ({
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
    ...context.evidenceGaps.slice(0, 4).map((gap) => gap.question).filter(Boolean),
    ...context.roadmapReadiness.gaps.slice(0, 4).map((gap) => `Close roadmap gap for ${gap.title}.`),
    ...context.valueRanges.filter((item) => !item.valueValidated).slice(0, 3).map((item) =>
      `Validate the value case for ${item.title} with the recorded source and assumptions.`),
  ].slice(0, 10)
  const decisionAsks = metrics.opportunitiesTotal
    ? recommendation === 'approve'
      ? [
        'Approve the prioritised opportunity and its bounded roadmap pilot.',
        'Confirm the accountable sponsor and delivery owner.',
        'Confirm the pilot success measures and target date.',
        'Confirm the investment envelope and value range to use for planning.',
        'Confirm the human control and escalation path before go-live.',
      ]
      : [
        'Confirm which opportunity receives validation capacity next.',
        'Name an owner and due date for each open evidence item.',
        'Confirm the baseline, formula and source for each value range.',
        'Confirm the Microsoft solution hypothesis, prerequisites and licensing.',
        'Agree the first roadmap sequence and the dependency to clear.',
        'Decide whether any opportunity should be deferred or rejected.',
      ]
    : [
      'Defer a portfolio decision until at least one use case is promoted and evidenced.',
      'Nominate a process owner to provide the first source-backed validation.',
      'Set a date for the next evidence review.',
    ]
  const confidence = recommendation === 'approve' && metrics.evidenceConfirmed > 0
    && !hasValueGaps && !hasOwnershipGaps && !hasSolutionGaps && !hasRoadmapGaps
    ? 'high' as const
    : metrics.opportunitiesTotal ? 'medium' as const : 'low' as const
  return {
    recommendation,
    rationale: recommendation === 'approve'
      ? 'The persisted record contains confirmed evidence, an approved opportunity and a ready roadmap.'
      : recommendation === 'validate'
        ? 'The persisted record contains opportunities but one or more evidence, value, ownership or roadmap gaps remain.'
        : 'There is not yet enough persisted assessment material to make a responsible decision.',
    quantifiedOutcome: {
      currency,
      annualValueLow: firstNumber(metrics.totalAnnualValueLow, range[0]?.annualValueLow),
      annualValueBase: firstNumber(metrics.totalAnnualValueBase, metrics.totalAnnualValue),
      annualValueHigh: firstNumber(metrics.totalAnnualValueHigh, range[0]?.annualValueHigh),
      investmentLow: firstNumber(metrics.totalInvestmentRequiredLow, range[0]?.investmentRequiredLow),
      investmentBase: firstNumber(metrics.totalInvestmentRequiredBase, metrics.totalInvestmentRequired),
      investmentHigh: firstNumber(metrics.totalInvestmentRequiredHigh, range[0]?.investmentRequiredHigh),
      paybackMonthsLow: paybackMonths(
        firstNumber(metrics.totalAnnualValueLow, range[0]?.annualValueLow),
        firstNumber(metrics.totalInvestmentRequiredLow, range[0]?.investmentRequiredLow),
      ),
      paybackMonthsBase: paybackMonths(
        firstNumber(metrics.totalAnnualValueBase, metrics.totalAnnualValue),
        firstNumber(metrics.totalInvestmentRequiredBase, metrics.totalInvestmentRequired),
      ),
      paybackMonthsHigh: paybackMonths(
        firstNumber(metrics.totalAnnualValueHigh, range[0]?.annualValueHigh),
        firstNumber(metrics.totalInvestmentRequiredHigh, range[0]?.investmentRequiredHigh),
      ),
    },
    preparationTasks,
    solutionPathway: context.solutionDetail.length
      ? context.solutionDetail.slice(0, 4).map((item) =>
        `${item.title}: ${item.microsoftSolutionArea || 'solution area to confirm'}${item.microsoftProducts.length ? ` (${item.microsoftProducts.join(', ')})` : ''}.`,
      ).join(' ')
      : 'No solution pathway is recorded; confirm the Microsoft fit with the process owner.',
    risksControls,
    nextActions: nextActions.length ? nextActions : ['Confirm the next decision owner and review date.'],
    decisionAsks,
    confidence,
    provenance: [
      'Derived from persisted assessment opportunities, validation records and roadmap initiatives.',
      'Ranges are copied from recorded low/base/high fields; null means not recorded.',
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
  const assessmentLabel = meta.assessmentName ? `${meta.assessmentName}: ` : ''

  const summaryParts = [
    `${assessmentLabel}This report was assembled directly from assessment records because AI-assisted synthesis was unavailable. Every statement below is drawn from persisted opportunities, evidence and roadmap data rather than generated narrative.`,
    metrics.opportunitiesTotal
      ? `${metrics.opportunitiesTotal} opportunities are recorded (${metrics.validatedOpportunities} validated or further, ${metrics.approvedOpportunities} approved).`
      : 'No opportunities have been promoted into the assessment yet.',
    metrics.evidenceTotal
      ? `${metrics.evidenceConfirmed} of ${metrics.evidenceTotal} evidence records are confirmed; ${metrics.evidenceOpen} remain open.`
      : 'No evidence or validation records have been captured yet.',
    metrics.roadmapTotal
      ? `${metrics.roadmapReady} of ${metrics.roadmapTotal} roadmap initiatives are ready or in progress.`
      : 'No roadmap initiatives have been recorded yet.',
  ]
  const executiveSummary = truncate(summaryParts.join(' '), 2400)

  const rankedOpportunities = [...context.valueRanges].sort((a, b) => {
    const aValue = a.annualValue ?? -1
    const bValue = b.annualValue ?? -1
    if (aValue !== bValue) return bValue - aValue
    return a.title < b.title ? -1 : a.title > b.title ? 1 : 0
  })

  const solutionByKey = new Map(
    context.solutionDetail.map((item) => [item.id ?? item.title, item]),
  )
  const evidenceByOpportunityId = new Map<string, string[]>()
  for (const item of context.evidenceAppendix) {
    if (!item.opportunityId) continue
    const references = evidenceByOpportunityId.get(item.opportunityId) ?? []
    references.push(`${item.question || item.evidenceType}: ${truncate(item.response, 200)}${item.sourceReference ? ` [Source: ${item.sourceReference}]` : ''}${item.sourceArtifactId ? ` [Source artifact: ${item.sourceArtifactId}]` : ''} [${item.confidence} confidence]`)
    evidenceByOpportunityId.set(item.opportunityId, references)
  }

  const recommendations = rankedOpportunities.slice(0, 8).map((opportunity) => {
    const solution = solutionByKey.get(opportunity.id ?? opportunity.title)
    const evidenceCount = opportunity.id ? evidenceByOpportunityId.get(opportunity.id)?.length ?? 0 : 0
    const rationaleParts = [
      opportunity.annualValue !== null
        ? `Recorded annual value ${opportunity.currency} ${opportunity.annualValue.toLocaleString('en-GB')}${opportunity.paybackMonths !== null ? ` with an estimated ${opportunity.paybackMonths}-month payback` : ''}.`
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
      confidence: confidenceFromValueConfidence(opportunity.valueConfidence, evidenceCount, opportunity.valueValidated),
    }
  })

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
    ...rankedOpportunities
      .map((opportunity) => solutionByKey.get(opportunity.id ?? opportunity.title))
      .filter((detail): detail is NonNullable<typeof detail> => Boolean(detail?.pilotPlan))
      .slice(0, 3)
      .map((detail) => `Confirm the pilot plan for the Microsoft solution area "${detail.microsoftSolutionArea}": ${truncate(detail.pilotPlan, 200)}`),
    ...context.evidenceGaps.slice(0, 4).map((gap) => gap.question).filter(Boolean),
    ...context.valueRanges.filter((item) => !item.valueValidated).slice(0, 4)
      .map((item) => `What source and baseline will validate the ${item.title} value range?`),
    ...context.valueRanges.filter((item) => !item.ownerUserId).slice(0, 3)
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
    decisionPack: buildDecisionPack(context),
  }
}
