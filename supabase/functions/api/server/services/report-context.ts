import { compositionCharts } from '../lib/composition-chart.ts'
import { capacityCharts } from '../lib/capacity-chart.ts'
import { dependencyCharts } from '../lib/dependency-chart.ts'
import { realisationCharts } from '../lib/realisation-chart.ts'
import { adoptionCharts } from '../lib/adoption-chart.ts'
import { sensitivityCharts } from '../lib/sensitivity-chart.ts'
import { confidenceCharts } from '../lib/confidence-chart.ts'
import type { ChartPlan, ChartInput, ChartExhibit } from '../lib/chart-contract.ts'
import { effortCharts } from '../lib/effort-chart.ts'
import { maturityCharts } from '../lib/maturity-charts.ts'
type OrganisationProfileRow = {
  id?: string
  name?: string | null
  industry?: string | null
  employeeCount?: number | string | null
  profileVersion?: number | string | null
  updatedAt?: string | null
  profileSummary?: string | null
  operatingModel?: string | null
  primaryLocation?: string | null
  annualRevenueBand?: string | null
  technologyLandscape?: string | null
  strategicPriorities?: unknown
  businessConstraints?: unknown
  microsoftContext?: unknown
  aiMaturity?: number | string | null
  dataMaturity?: number | string | null
  automationMaturity?: number | string | null
  governanceMaturity?: number | string | null
  maturityNotes?: string | null
}

type OpportunityContextRow = {
  functionName?: string | null
  annualHoursSaved?: number | string | null
  readinessScore?: number | string | null
  updatedAt?: string | Date | null
  activities?:string[]
  systems?:string[]
  provenance?:Record<string,unknown>
  opportunityType?:string|null
  id?: string
  description?: string
  desiredOutcome?: string
  nextStep?: string
  feasibilityScore?: number | string | null
  valueScore?: number | string | null
  discoveryItemId?: string | null
  processKnowledgeId?: string | null
  ownerUserId?: string | null
  title: string
  currency: string
  annualValue: number | string | null
  annualValueLow?: number | string | null
  annualValueBase?: number | string | null
  annualValueHigh?: number | string | null
  investmentRequired: number | string | null
  investmentRequiredLow?: number | string | null
  investmentRequiredBase?: number | string | null
  investmentRequiredHigh?: number | string | null
  paybackMonths: number | string | null
  valueConfidence: string
  valueValidated: boolean
  valueAssumptions: unknown
  valueDriverInputs?: unknown
  valueFormula?: string
  valueSource?: string
  status: string
  priorityBand?: string
  microsoftSolutionArea?: string
  microsoftProducts?: unknown
  microsoftCapability?: string
  solutionRationale?: string
  solutionConfidence?: string
  solutionArchitecture?: string
  solutionPrerequisites?: unknown
  solutionControls?: unknown
  licensingConsiderations?: string
  implementationConsiderations?: string
  pilotPlan?: string
  leadershipRationale?: string
}

export interface CurrencyFinancialSummary {
  currency: string
  opportunityCount: number
  validatedCount: number
  provisionalCount: number
  totalAnnualValue: number | null
  totalAnnualValueLow: number | null
  totalAnnualValueBase: number | null
  totalAnnualValueHigh: number | null
  totalInvestmentRequired: number | null
  totalInvestmentRequiredLow: number | null
  totalInvestmentRequiredBase: number | null
  totalInvestmentRequiredHigh: number | null
  validatedAnnualValue: number | null
  provisionalAnnualValue: number | null
}

type ValidationContextRow = {
  updatedAt?: string | Date | null
  id?: string
  version?: number
  proposedQuote?: string | null
  knowledgeItemId?: string | null
  discoveryItemId?: string | null
  subjectType: string
  question: string
  response: string
  outcome: string
  status: string
  opportunityId?: string | null
  evidenceType?: string
  sourceReference?: string
  sourceArtifactId?: string | null
  sourceArtifactActive?: boolean
  confidence?: string
  provenance?: string
  observedOn?: string | null
}

type RoadmapContextRow = {
  ownerName?:string|null
  id: string
  opportunityId?: string | null
  title: string
  status: string
  stage?: string
  sequence?: number
  ownerUserId?: string | null
  targetDate?: string | null
  startDate?: string | null
  expectedValue?: number | string | null
  currency?: string
  successMeasures: unknown
  dependencyIds?: string[]
  risks?: unknown
  notes?: string
}

type NumericClaimContextRow = {
  fieldPath: string
  claimedValue: number | string
  unit: string
  lowerBound: number | string | null
  upperBound: number | string | null
  validationStatus: string
}

type StaleDependencyContextRow = {
  dependentType: string
  dependentId: string
  dependsOnType: string
  dependsOnId: string
  staleSince: string | null
}
type SourceArtifactContextRow = {
  id: string
  kind: string
  title: string
  uri?: string
  status?: string
  version?: number
  capturedAt?: string | null
  contributor?: string
  capturedText?: string
}
type GovernanceDecisionRow = {
  id: string
  opportunityId?: string | null
  decision: 'approve' | 'validate' | 'defer' | 'reject'
  rationale: string
  createdAt: string
  decidedByName?: string | null
}
type CollaborationNoteContextRow = {
  body: string
  status: string
}
import { evaluateDecisionReadiness } from '../lib/readiness.ts'
import { orderedActivityNames } from '../lib/process-diagrams.ts'
import { calculateOpportunityValue, hasAttestedFinancialModel } from '../lib/opportunity-value.ts'
import { confirmedEvidence, excludedFromInvestment, investmentCurrency, summariseInvestment } from '../lib/investment-charts.ts'
import { evidenceReference, linkedEvidenceReference, locateEvidenceQuote } from '../lib/evidence-trail.ts'
import { latestDecisionFor, withLatestDecision } from '../lib/governance.ts'
import { findFinancialDisputes, formatDisputeValue, type FinancialDispute } from '../lib/financial-disputes.ts'

const numberOrNull = (value: number | string | null | undefined) =>
  value == null || String(value).trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value)

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const unique = (values: string[]) => [...new Set(values.filter(Boolean))]

export function describeFinancialDispute(dispute: FinancialDispute) {
  const differences = dispute.changes.map(change => {
    const previous = formatDisputeValue(change.saved, change.unit)
    const proposed = change.proposed == null ? 'needs clarification' : formatDisputeValue(change.proposed, change.unit)
    return `${change.label} · saved model ${previous}, alternative evidence ${proposed}`
  })
  return differences.join('. ') + '.'
}

export function buildReportContext(input: {
  chartPlan?: ChartPlan
  originalProblem?: string | null
  intendedDecision?: string | null
  scopeExclusions?: string[] | null
  recordedActions?: Array<{kind:'task'|'ask';text:string;owner:string;dueDate:string;status:string}>
  pilots?:import('../lib/programme').ProgrammePilot[]
  organisationProfile?: OrganisationProfileRow | null
  opportunities: OpportunityContextRow[]
  validations: ValidationContextRow[]
  roadmap: RoadmapContextRow[]
  numericClaims: NumericClaimContextRow[]
  staleDependencies: StaleDependencyContextRow[]
  sourceArtifacts?: SourceArtifactContextRow[]
  governanceDecisions?: GovernanceDecisionRow[]
  collaborationNotes?: CollaborationNoteContextRow[]
}) {
  const profile = input.organisationProfile ?? null
  const governanceDecisions = (input.governanceDecisions ?? []).map(row => ({
    id: row.id, opportunityId: row.opportunityId ?? null, decision: row.decision, rationale: row.rationale,
    createdAt: row.createdAt, decidedByName: row.decidedByName ?? null,
  }))
  const sources = new Map((input.sourceArtifacts ?? []).filter(item => item.status !== 'archived').map(item => [item.id, item]))
  const portfolioDecision = latestDecisionFor(null, governanceDecisions)
  const validations = input.validations.map(item => item.sourceArtifactId && input.sourceArtifacts
    ? { ...item, sourceArtifactActive: item.sourceArtifactActive !== false && sources.has(item.sourceArtifactId) }
    : item)
  const opportunities = input.opportunities.map(item => {
    const row = withLatestDecision(item, governanceDecisions)
    const approval = row.governanceDecision ?? portfolioDecision
    const changed = (date?: string | Date | null) => date && approval
      && new Date(date).getTime() > new Date(approval.createdAt).getTime()
    const staleApproval = !excludedFromInvestment(row) && (
      (row.status === 'approved' && approval?.decision !== 'approve')
      || (approval?.decision === 'approve' && (row.status !== 'approved' || !!changed(row.updatedAt)
        || validations.some(record => record.opportunityId === row.id && changed(record.updatedAt))))
    )
    return { ...row, staleApproval, status: staleApproval ? 'review' : row.status }
  })
  const opportunityStatuses = Object.fromEntries(
    [...new Set(opportunities.map((item) => item.status))].sort().map((status) => [
      status,
      opportunities.filter((item) => item.status === status).length,
    ]),
  )
  const evidenceRecords = validations.filter(item => item.subjectType !== 'decision')
  const confirmedCount = evidenceRecords.filter(confirmedEvidence).length

  const valueRanges = opportunities.map((opportunity) => {
    const claims = input.numericClaims.filter((claim) => {
      const fieldPath = claim.fieldPath.toLowerCase()
      return fieldPath.includes(opportunity.title.toLowerCase())
        || (opportunity.id !== undefined && fieldPath.includes(opportunity.id.toLowerCase()))
    })
    const financialInputs = {
      annualValue: numberOrNull(opportunity.annualValue),
      annualValueLow: numberOrNull(opportunity.annualValueLow),
      annualValueBase: numberOrNull(opportunity.annualValueBase),
      annualValueHigh: numberOrNull(opportunity.annualValueHigh),
      investmentRequired: numberOrNull(opportunity.investmentRequired),
      investmentRequiredLow: numberOrNull(opportunity.investmentRequiredLow),
      investmentRequiredBase: numberOrNull(opportunity.investmentRequiredBase),
      investmentRequiredHigh: numberOrNull(opportunity.investmentRequiredHigh),
      valueDriverInputs: opportunity.valueDriverInputs && typeof opportunity.valueDriverInputs === 'object'
        ? opportunity.valueDriverInputs as Record<string, unknown> : {},
    }
    const calculation = calculateOpportunityValue(financialInputs)
    return {
      id: opportunity.id ?? null,
      title: opportunity.title,
      description: opportunity.description ?? '',
      desiredOutcome: opportunity.desiredOutcome ?? '',
      nextStep: opportunity.nextStep ?? '',
      status: opportunity.status,
      recordedStatus: opportunity.recordedStatus,
      governanceDecision: opportunity.governanceDecision,
      staleApproval: opportunity.staleApproval,
      priorityBand: opportunity.priorityBand ?? 'unscored',
      feasibilityScore: numberOrNull(opportunity.feasibilityScore),
      valueScore: numberOrNull(opportunity.valueScore),
      calculation,
      currency: investmentCurrency(opportunity.currency),
      ...financialInputs,
      paybackMonths: calculation.paybackMonths,
      valueConfidence: opportunity.valueConfidence,
      valueValidated: hasAttestedFinancialModel({ ...financialInputs, valueValidated: opportunity.valueValidated }),
      ownerUserId: opportunity.ownerUserId ?? null,
      valueFormula: opportunity.valueFormula ?? '',
      valueSource: opportunity.valueSource ?? '',
      validationCoverage: (() => {
        const records = evidenceRecords.filter((item) =>
          !!opportunity.id && item.opportunityId === opportunity.id,
        )
        const count = records.filter(confirmedEvidence).length
        return {
          total: records.length,
          confirmed: count,
          percent: records.length ? Math.round((count / records.length) * 100) : 0,
        }
      })(),
      assumptions: list(opportunity.valueAssumptions),
      explicitRanges: claims.map((claim) => ({
        fieldPath: claim.fieldPath,
        claimedValue: Number(claim.claimedValue),
        unit: claim.unit,
        lowerBound: numberOrNull(claim.lowerBound),
        upperBound: numberOrNull(claim.upperBound),
        validationStatus: claim.validationStatus,
      })),
    }
  })

  const financialDisputes = findFinancialDisputes(valueRanges, validations, input.sourceArtifacts)
  const disputedIds = new Set(financialDisputes.map(dispute => dispute.opportunityId))
  for (const row of valueRanges) {
    if (row.id && disputedIds.has(row.id)) row.valueValidated = false
  }
  const { currencySummaries, single, isMixedCurrency, warnings: financialWarnings } = summariseInvestment(valueRanges)
  const solutionDetail = opportunities
    .filter((opportunity) =>
      Boolean(
        opportunity.microsoftSolutionArea
        || opportunity.solutionRationale || opportunity.activities?.length
        || opportunity.microsoftCapability
        || list(opportunity.microsoftProducts).length,
      ))
    .map((opportunity) => ({
      id: opportunity.id ?? null,
      title: opportunity.title,
      priorityBand: opportunity.priorityBand ?? 'unscored',
      microsoftSolutionArea: opportunity.microsoftSolutionArea ?? '',
      description:opportunity.description ?? '',
      desiredOutcome:opportunity.desiredOutcome ?? '',
      opportunityType:opportunity.opportunityType ?? null,
      status:opportunity.status,
      recordedStatus:opportunity.recordedStatus,
      governanceDecision:opportunity.governanceDecision,
      provenance:{sharedFacts:opportunity.provenance?.sharedFacts ?? {}},
      activities: orderedActivityNames(list(opportunity.activities), opportunity.provenance?.activitySequence),
      systems:list(opportunity.systems),
      microsoftProducts: list(opportunity.microsoftProducts),
      microsoftCapability: opportunity.microsoftCapability ?? '',
      solutionRationale: opportunity.solutionRationale ?? '',
      solutionConfidence: opportunity.solutionConfidence ?? 'unvalidated',
      solutionArchitecture: opportunity.solutionArchitecture ?? '',
      solutionPrerequisites: list(opportunity.solutionPrerequisites),
      solutionControls: list(opportunity.solutionControls),
      licensingConsiderations: opportunity.licensingConsiderations ?? '',
      implementationConsiderations: opportunity.implementationConsiderations ?? '',
      pilotPlan: opportunity.pilotPlan ?? '',
      leadershipRationale: opportunity.leadershipRationale ?? '',
      implementationSteps: unique([
        opportunity.solutionArchitecture ? `Confirm the target architecture: ${opportunity.solutionArchitecture}` : '',
        ...list(opportunity.solutionPrerequisites).map((item) => `Resolve prerequisite: ${item}`),
        opportunity.implementationConsiderations ? `Plan delivery: ${opportunity.implementationConsiderations}` : '',
        opportunity.pilotPlan ? `Run the bounded pilot: ${opportunity.pilotPlan}` : '',
        ...list(opportunity.solutionControls).map((item) => `Validate control: ${item}`),
      ]),
    }))

  const evidenceGaps = evidenceRecords
    .filter((item) => item.status === 'open' || ['partial', 'review'].includes(item.outcome)
      || (item.outcome === 'confirmed' && !confirmedEvidence(item)))
    .map((item) => ({
      validationId: item.id ?? null,
      subjectType: item.subjectType,
      opportunityId: item.opportunityId ?? null,
      question: item.question,
      response: item.response,
      outcome: item.outcome,
    }))
    .sort((a, b) => compare(`${a.subjectType}:${a.question}`, `${b.subjectType}:${b.question}`))

  // Retain only a verified passage in the snapshot. Entire source documents stay in the source register.
  const evidenceAppendix = validations
    .map((item) => ({
      id: item.id ?? null,
      version: item.version ?? null,
      quote: item.sourceArtifactId && item.sourceArtifactActive !== false
        ? locateEvidenceQuote(sources.get(item.sourceArtifactId)?.capturedText, item.response, item.proposedQuote) : null,
      subjectType: item.subjectType,
      opportunityId: item.opportunityId ?? null,
      question: item.question,
      response: item.response,
      outcome: item.outcome,
      status: item.status,
      evidenceType: item.evidenceType ?? 'other',
      sourceReference: item.sourceReference ?? '',
      sourceArtifactId: item.sourceArtifactId ?? null,
      sourceArtifactActive: item.sourceArtifactActive,
      confidence: item.confidence ?? (confirmedEvidence(item) ? 'low' : 'unverified'),
      provenance: item.provenance ?? 'organisation',
      observedOn: item.observedOn ?? null,
    }))
    .sort((a, b) => compare(`${a.subjectType}:${a.question}:${a.id}`, `${b.subjectType}:${b.question}:${b.id}`))
    .map((record, index) => ({ ...record, reference: evidenceReference(record.id, index + 1) }))

  const decisions = validations
    .filter((item) => item.subjectType === 'decision')
    .map((item) => ({
      opportunityId: item.opportunityId ?? null,
      question: item.question,
      response: item.response,
      outcome: item.outcome,
      status: item.status,
      confidence: item.confidence ?? 'unverified',
    }))
    .sort((a, b) => compare(a.question, b.question))

  const roadmapGaps = input.roadmap
    .filter((item) => !item.ownerUserId || !item.targetDate || !list(item.successMeasures).length || item.status === 'blocked')
    .map((item) => ({
      id: item.id,
      title: item.title,
      status: item.status,
      missing: [
        !item.ownerUserId ? 'owner' : null,
        !item.targetDate ? 'targetDate' : null,
        !list(item.successMeasures).length ? 'successMeasures' : null,
        item.status === 'blocked' ? 'blocked' : null,
      ].filter((item): item is string => item !== null),
    }))
    .sort((a, b) => compare(a.title, b.title))
  const readyRoadmap = input.roadmap.filter((item) =>
    (item.status === 'ready' || item.status === 'in_progress')
    && Boolean(item.ownerUserId)
    && Boolean(item.targetDate)
    && list(item.successMeasures).length > 0,
  )

  const roadmapSummary = input.roadmap
    .map((item) => ({
      id: item.id,
      opportunityId: item.opportunityId ?? null,
      startDate: item.startDate ?? null,
      title: item.title,
      stage: item.stage ?? '',
      sequence: item.sequence ?? 0,
      status: item.status,
      ownerAssigned: Boolean(item.ownerUserId),
      ownerName:item.ownerName ?? null,
      ownerUserId:item.ownerUserId ?? null,
      notes:item.notes ?? '',
      expectedValue: numberOrNull(item.expectedValue ?? null),
      currency: item.currency ?? '',
      dependencyCount: item.dependencyIds?.length ?? 0,
      targetDate: item.targetDate ?? null,
      successMeasures: list(item.successMeasures),
      risks: list(item.risks),
      dependencyIds: item.dependencyIds ?? [],
    }))
    .sort((a, b) => a.sequence-b.sequence || compare(a.title, b.title))

  const decisionReadiness = evaluateDecisionReadiness({
    opportunities: opportunities.map((item) => ({
      id: item.id ?? item.title,
      title: item.title,
      currency: investmentCurrency(item.currency),
      priorityBand: item.priorityBand,
      status: item.status,
      ownerUserId: item.ownerUserId,
      valueValidated: item.valueValidated,
      valueDriverInputs: item.valueDriverInputs as Record<string, unknown> | undefined,
      annualValue: numberOrNull(item.annualValue),
      investmentRequired: numberOrNull(item.investmentRequired),
      annualValueLow: numberOrNull(item.annualValueLow),
      annualValueBase: numberOrNull(item.annualValueBase),
      annualValueHigh: numberOrNull(item.annualValueHigh),
      investmentRequiredLow: numberOrNull(item.investmentRequiredLow),
      investmentRequiredBase: numberOrNull(item.investmentRequiredBase),
      investmentRequiredHigh: numberOrNull(item.investmentRequiredHigh),
      valueFormula: item.valueFormula,
      valueSource: item.valueSource,
      valueAssumptions: item.valueAssumptions,
      microsoftSolutionArea: item.microsoftSolutionArea,
      microsoftProducts: item.microsoftProducts,
      microsoftCapability: item.microsoftCapability,
      solutionRationale: item.solutionRationale,
      solutionArchitecture: item.solutionArchitecture,
      solutionPrerequisites: item.solutionPrerequisites,
      solutionControls: item.solutionControls,
      licensingConsiderations: item.licensingConsiderations,
      implementationConsiderations: item.implementationConsiderations,
      pilotPlan: item.pilotPlan,
      leadershipRationale: item.leadershipRationale,
    })),
    validations,
    roadmap: input.roadmap.map((item) => ({
      opportunityId: item.opportunityId,
      ownerUserId: item.ownerUserId,
      targetDate: item.targetDate,
      successMeasures: item.successMeasures,
      status: item.status,
    })),
  })

  const materialRisks = [
    ...financialDisputes.map(dispute => ({
      id: `dispute:${dispute.opportunityId}:${dispute.validationId}`,
      title: `Conflicting financial evidence for ${dispute.title}`,
      description: describeFinancialDispute(dispute),
      impact: 'The recorded costs or benefits may change the investment decision.',
      likelihood: 'high' as const,
      severity: 'high' as const,
      mitigation: 'Reconcile the source with the case owner and recalculate the forecast before committing funds.',
      ownerUserId: valueRanges.find(row => row.id === dispute.opportunityId)?.ownerUserId ?? null,
      evidenceReferences: [linkedEvidenceReference(evidenceAppendix, dispute.validationId), dispute.sourceReference, dispute.quote]
        .filter((text): text is string => !!text),
      status: 'open' as const,
    })),
    ...opportunities.filter(item => item.staleApproval).map(item => ({
      id: `governance:${item.id ?? item.title}`,
      title: `Approval needs review for ${item.title}`,
      description: 'There is no current approval covering this version of the case and its evidence.',
      impact: 'The previous decision may no longer apply.',
      likelihood: 'medium' as const,
      severity: 'high' as const,
      mitigation: 'Review the changes and record a fresh decision.',
      ownerUserId: item.ownerUserId ?? null,
      evidenceReferences: [],
      status: 'open' as const,
    })),
    ...financialWarnings.map((description, index) => ({
      id: 'portfolio:' + index,
      title: 'Portfolio value requires reconciliation',
      description,
      impact: 'The portfolio benefit and payback cannot be established.',
      likelihood: 'high' as const,
      severity: 'high' as const,
      mitigation: 'Confirm the currency and the share of each shared benefit with its accountable owner.',
      ownerUserId: null,
      evidenceReferences: [],
      status: 'open' as const,
    })),
    ...evidenceGaps.map((gap) => ({
      id: `evidence:${gap.opportunityId ?? gap.subjectType}:${gap.question}`,
      title: `${gap.subjectType} evidence is not closed`,
      description: gap.response || 'The assessment contains an open evidence item.',
      impact: 'Approval could rely on an unverified process or outcome.',
      likelihood: 'medium' as const,
      severity: 'high' as const,
      mitigation: gap.question || 'Assign a reviewer, capture the source and record the outcome.',
      ownerUserId: null,
      evidenceReferences: [linkedEvidenceReference(evidenceAppendix, gap.validationId), gap.question, gap.response]
        .filter((text): text is string => !!text),
      status: 'open' as const,
    })),
    ...valueRanges.filter((item) => !excludedFromInvestment(item) && !item.valueValidated && (
      numberOrNull(item.annualValue) !== null || numberOrNull(item.annualValueBase) !== null
    )).map((item) => ({
      id: `value:${item.id ?? item.title}`,
      title: `Value case for ${item.title} is not validated`,
      description: 'A value estimate is present but has not been confirmed against a source.',
      impact: 'The investment case may be overstated or use an inconsistent baseline.',
      likelihood: 'medium' as const,
      severity: 'high' as const,
      mitigation: 'Confirm the baseline, formula, range and source with the accountable owner.',
      ownerUserId: item.ownerUserId ?? null,
      evidenceReferences: item.assumptions,
      status: 'open' as const,
    })),
    ...opportunities.filter((item) => !excludedFromInvestment(item) && !item.ownerUserId).map((item) => ({
      id: `owner:${item.id ?? item.title}`,
      title: `${item.title} has no accountable owner`,
      description: 'No owner is recorded for the opportunity.',
      impact: 'Validation and delivery can stall without accountability.',
      likelihood: 'high' as const,
      severity: 'high' as const,
      mitigation: 'Name an accountable owner before approval.',
      ownerUserId: null,
      evidenceReferences: [],
      status: 'open' as const,
    })),
    ...opportunities.filter((item) =>
      !excludedFromInvestment(item) && !item.microsoftSolutionArea && !list(item.microsoftProducts).length && !item.microsoftCapability,
    ).map((item) => ({
      id: `solution:${item.id ?? item.title}`,
      title: `Solution fit for ${item.title} is not mapped`,
      description: 'No Microsoft solution area, product or capability is recorded.',
      impact: 'Feasibility, controls and licensing cannot yet be reviewed.',
      likelihood: 'medium' as const,
      severity: 'medium' as const,
      mitigation: 'Confirm the solution hypothesis, prerequisites and licensing implications.',
      ownerUserId: item.ownerUserId ?? null,
      evidenceReferences: [],
      status: 'open' as const,
    })),
    ...roadmapGaps.map((gap) => ({
      id: `roadmap:${gap.id}`,
      title: `Roadmap readiness gap for ${gap.title}`,
      description: `The initiative is ${gap.status}; required delivery detail is missing.`,
      impact: 'The next move cannot be sequenced or governed reliably.',
      likelihood: 'medium' as const,
      severity: gap.missing.includes('blocked') ? 'high' as const : 'medium' as const,
      mitigation: `Complete: ${gap.missing.join(', ') || 'readiness detail'}.`,
      ownerUserId: null,
      evidenceReferences: [],
      status: gap.status === 'blocked' ? 'blocked' as const : 'open' as const,
    })),
    ...input.staleDependencies.filter((item) => item.staleSince !== null).map((item) => ({
      id: `stale:${item.dependentId}:${item.dependsOnId}`,
      title: 'A roadmap dependency is stale',
      description: `${item.dependentType} ${item.dependentId} depends on ${item.dependsOnType} ${item.dependsOnId}.`,
      impact: 'Sequencing may be based on an outdated source or proposal.',
      likelihood: 'medium' as const,
      severity: 'medium' as const,
      mitigation: 'Refresh the dependency and review affected decisions before approval.',
      ownerUserId: null,
      evidenceReferences: [item.dependsOnId],
      status: 'open' as const,
    })),
  ].sort((a, b) => {
    const rank = { high: 0, medium: 1, low: 2 }
    return rank[a.severity] - rank[b.severity] || compare(a.title, b.title)
  })

  const chartInput: ChartInput = {
    plan: input.chartPlan ?? {},
    initiatives: input.roadmap,
    sources: [...sources.values()].filter(item => !item.status || item.status === 'active'),
    profile: {
      aiMaturity: numberOrNull(profile?.aiMaturity),
      dataMaturity: numberOrNull(profile?.dataMaturity),
      automationMaturity: numberOrNull(profile?.automationMaturity),
      governanceMaturity: numberOrNull(profile?.governanceMaturity),
      maturityNotes: profile?.maturityNotes ?? '',
    },
    opportunities: opportunities.map((item, index) => ({
      ...item, id: item.id ?? `unlinked-${index}`, functionName: item.functionName ?? '',
      annualValue: numberOrNull(item.annualValue), annualHoursSaved: numberOrNull(item.annualHoursSaved),
      annualValueLow: numberOrNull(item.annualValueLow), annualValueBase: numberOrNull(item.annualValueBase),
      annualValueHigh: numberOrNull(item.annualValueHigh), readinessScore: numberOrNull(item.readinessScore),
      investmentRequired: numberOrNull(item.investmentRequired),
      investmentRequiredLow: numberOrNull(item.investmentRequiredLow),
      investmentRequiredBase: numberOrNull(item.investmentRequiredBase),
      investmentRequiredHigh: numberOrNull(item.investmentRequiredHigh),
      valueDriverInputs: item.valueDriverInputs && typeof item.valueDriverInputs === 'object'
        ? item.valueDriverInputs as Record<string, unknown> : {},
    })),
    validations,
  }
  const chartExhibits: ChartExhibit[] = [
    ...effortCharts(chartInput), ...compositionCharts(chartInput), ...maturityCharts(chartInput),
    ...confidenceCharts(chartInput), ...sensitivityCharts(chartInput), ...adoptionCharts(chartInput),
    ...dependencyCharts(chartInput), ...realisationCharts(chartInput), ...capacityCharts(chartInput),
  ]
  return {
    ...(chartExhibits.length ? { chartExhibits } : {}),
    originalProblem: input.originalProblem?.trim() ?? '',
    intendedDecision: input.intendedDecision?.trim() ?? '',
    scopeExclusions: unique(list(input.scopeExclusions).map(text => text.trim())),
    financialDisputes,
    baseline: {
      id: profile?.id ?? null,
      name: profile?.name ?? '',
      industry: profile?.industry ?? '',
      employeeCount: numberOrNull(profile?.employeeCount ?? null),
      profileVersion: numberOrNull(profile?.profileVersion ?? null),
      updatedAt: profile?.updatedAt ?? null,
      profileSummary: profile?.profileSummary ?? '',
      operatingModel: profile?.operatingModel ?? '',
      primaryLocation: profile?.primaryLocation ?? '',
      annualRevenueBand: profile?.annualRevenueBand ?? '',
      technologyLandscape: profile?.technologyLandscape ?? '',
      strategicPriorities: list(profile?.strategicPriorities),
      businessConstraints: list(profile?.businessConstraints),
      microsoftContext: profile?.microsoftContext && typeof profile.microsoftContext === 'object'
        ? profile.microsoftContext
        : {},
      aiMaturity: numberOrNull(profile?.aiMaturity ?? null),
      dataMaturity: numberOrNull(profile?.dataMaturity ?? null),
      automationMaturity: numberOrNull(profile?.automationMaturity ?? null),
      governanceMaturity: numberOrNull(profile?.governanceMaturity ?? null),
      maturityNotes: profile?.maturityNotes ?? '',
    },
    decisionRoomMetrics: {
      opportunitiesTotal: opportunities.length,
      opportunitiesByStatus: opportunityStatuses,
      validatedOpportunities: opportunities.filter((item) => !excludedFromInvestment(item) && ['validated', 'modelled', 'prioritised', 'approved'].includes(item.status)).length,
      approvedOpportunities: opportunities.filter((item) => !excludedFromInvestment(item) && item.status === 'approved').length,
      isMixedCurrency,
      primaryCurrency: isMixedCurrency ? 'mixed' : single?.currency ?? 'unknown',
      currencySummaries,
      totalAnnualValue: single?.totalAnnualValue ?? null,
      totalAnnualValueLow: single?.totalAnnualValueLow ?? null,
      totalAnnualValueBase: single?.totalAnnualValueBase ?? null,
      totalAnnualValueHigh: single?.totalAnnualValueHigh ?? null,
      totalInvestmentRequired: single?.totalInvestmentRequired ?? null,
      totalInvestmentRequiredLow: single?.totalInvestmentRequiredLow ?? null,
      totalInvestmentRequiredBase: single?.totalInvestmentRequiredBase ?? null,
      totalInvestmentRequiredHigh: single?.totalInvestmentRequiredHigh ?? null,
      evidenceTotal: evidenceRecords.length,
      evidenceConfirmed: confirmedCount,
      evidenceOpen: evidenceGaps.length,
      roadmapTotal: input.roadmap.length,
      roadmapReady: readyRoadmap.length,
    },
    currencySummaries,
    financialWarnings,
    isMixedCurrency,
    valueRanges,
    solutionDetail,
    materialRisks,
    evidenceGaps,
    evidenceAppendix,
    decisions,
    governanceDecisions,
    roadmapReadiness: {
      total: input.roadmap.length,
      ready: input.roadmap.filter((item) => item.status === 'ready').length,
      inProgress: input.roadmap.filter((item) => item.status === 'in_progress').length,
      blocked: input.roadmap.filter((item) => item.status === 'blocked').length,
      complete: input.roadmap.filter((item) => item.status === 'complete').length,
      readinessPercent: input.roadmap.length ? Math.round((readyRoadmap.length / input.roadmap.length) * 100) : 0,
      gaps: roadmapGaps,
    },
    roadmapSummary,
    pilots:input.pilots ?? [],
    recordedActions:input.recordedActions ?? [],
    decisionReadiness,
    staleDependencyWarnings: input.staleDependencies
      .filter((item) => item.staleSince !== null)
      .sort((a, b) => compare(`${a.staleSince}:${a.dependentId}`, `${b.staleSince}:${b.dependentId}`))
      .map((item) => ({
        ...item,
        warning: `${item.dependentType} ${item.dependentId} depends on stale ${item.dependsOnType} ${item.dependsOnId}`,
      })),
    sourceArtifacts: (input.sourceArtifacts ?? [])
      .filter((item) => item.status !== 'archived')
      .sort((a, b) => compare(a.title, b.title))
      .map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        uri: item.uri ?? '',
        version: item.version ?? null,
        capturedAt: item.capturedAt ?? null,
        contributor: item.contributor ?? '',
      })),
    collaborationNotes: (input.collaborationNotes ?? [])
      .map((item) => ({ body: item.body, status: item.status }))
      .sort((a, b) => compare(a.body, b.body)),
  }
}

export type ReportContext = ReturnType<typeof buildReportContext>
