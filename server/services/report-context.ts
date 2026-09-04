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
  id?: string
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
  totalAnnualValue: number
  totalAnnualValueLow: number
  totalAnnualValueBase: number
  totalAnnualValueHigh: number
  totalInvestmentRequired: number
  totalInvestmentRequiredLow: number
  totalInvestmentRequiredBase: number
  totalInvestmentRequiredHigh: number
  validatedAnnualValue: number
  provisionalAnnualValue: number
}

type ValidationContextRow = {
  id?: string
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
  id: string
  opportunityId?: string | null
  title: string
  status: string
  stage?: string
  sequence?: number
  ownerUserId?: string | null
  targetDate?: string | null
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
}
type CollaborationNoteContextRow = {
  body: string
  status: string
}
import { evaluateDecisionReadiness } from '../lib/readiness'

const numberOrNull = (value: number | string | null | undefined) =>
  value === null || value === undefined ? null : Number(value)

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const unique = (values: string[]) => [...new Set(values.filter(Boolean))]

export function buildReportContext(input: {
  organisationProfile?: OrganisationProfileRow | null
  opportunities: OpportunityContextRow[]
  validations: ValidationContextRow[]
  roadmap: RoadmapContextRow[]
  numericClaims: NumericClaimContextRow[]
  staleDependencies: StaleDependencyContextRow[]
  sourceArtifacts?: SourceArtifactContextRow[]
  collaborationNotes?: CollaborationNoteContextRow[]
}) {
  const profile = input.organisationProfile ?? null
  const opportunityStatuses = Object.fromEntries(
    [...new Set(input.opportunities.map((item) => item.status))].sort().map((status) => [
      status,
      input.opportunities.filter((item) => item.status === status).length,
    ]),
  )
  const value = (field: 'annualValue' | 'investmentRequired') =>
    input.opportunities
      .map((item) => numberOrNull(item[field]))
      .filter((item): item is number => item !== null)
  const sum = (values: number[]) => values.reduce((total, item) => total + item, 0)
  const sumRange = (
    field: 'annualValueLow' | 'annualValueBase' | 'annualValueHigh' |
      'investmentRequiredLow' | 'investmentRequiredBase' | 'investmentRequiredHigh',
    fallback: 'annualValue' | 'investmentRequired',
  ) => sum(input.opportunities.map((item) =>
    numberOrNull(item[field]) ?? numberOrNull(item[fallback]),
  ).filter((item): item is number => item !== null))
  const confirmedEvidence = input.validations.filter(
    (item) => item.status === 'validated' || item.outcome === 'confirmed',
  ).length
  const openEvidence = input.validations.filter(
    (item) => item.status === 'open' || ['partial', 'review'].includes(item.outcome),
  ).length

  const currencies = [...new Set(input.opportunities.map((item) => (item.currency?.trim() || 'GBP')))].sort()
  const isMixedCurrency = currencies.length > 1

  const currencySummaries: CurrencyFinancialSummary[] = currencies.map((curr) => {
    const opps = input.opportunities.filter((item) => (item.currency?.trim() || 'GBP') === curr)
    const val = (field: 'annualValue' | 'investmentRequired') =>
      opps.map((item) => numberOrNull(item[field])).filter((item): item is number => item !== null)
    const sumRangeForCurr = (
      field: 'annualValueLow' | 'annualValueBase' | 'annualValueHigh' |
        'investmentRequiredLow' | 'investmentRequiredBase' | 'investmentRequiredHigh',
      fallback: 'annualValue' | 'investmentRequired',
    ) => sum(opps.map((item) => numberOrNull(item[field]) ?? numberOrNull(item[fallback])).filter((item): item is number => item !== null))

    const validatedOpps = opps.filter((item) => item.valueValidated)
    const provisionalOpps = opps.filter((item) => !item.valueValidated)

    return {
      currency: curr,
      opportunityCount: opps.length,
      validatedCount: validatedOpps.length,
      provisionalCount: provisionalOpps.length,
      totalAnnualValue: sum(val('annualValue')),
      totalAnnualValueLow: sumRangeForCurr('annualValueLow', 'annualValue'),
      totalAnnualValueBase: sumRangeForCurr('annualValueBase', 'annualValue'),
      totalAnnualValueHigh: sumRangeForCurr('annualValueHigh', 'annualValue'),
      totalInvestmentRequired: sum(val('investmentRequired')),
      totalInvestmentRequiredLow: sumRangeForCurr('investmentRequiredLow', 'investmentRequired'),
      totalInvestmentRequiredBase: sumRangeForCurr('investmentRequiredBase', 'investmentRequired'),
      totalInvestmentRequiredHigh: sumRangeForCurr('investmentRequiredHigh', 'investmentRequired'),
      validatedAnnualValue: sum(validatedOpps.map((item) => numberOrNull(item.annualValueBase) ?? numberOrNull(item.annualValue) ?? 0)),
      provisionalAnnualValue: sum(provisionalOpps.map((item) => numberOrNull(item.annualValueBase) ?? numberOrNull(item.annualValue) ?? 0)),
    }
  })

  const valueRanges = input.opportunities.map((opportunity) => {
    const claims = input.numericClaims.filter((claim) => {
      const fieldPath = claim.fieldPath.toLowerCase()
      return fieldPath.includes(opportunity.title.toLowerCase())
        || (opportunity.id !== undefined && fieldPath.includes(opportunity.id.toLowerCase()))
    })
    return {
      id: opportunity.id ?? null,
      title: opportunity.title,
      currency: opportunity.currency,
      annualValue: numberOrNull(opportunity.annualValue),
      annualValueLow: numberOrNull(opportunity.annualValueLow),
      annualValueBase: numberOrNull(opportunity.annualValueBase),
      annualValueHigh: numberOrNull(opportunity.annualValueHigh),
      investmentRequired: numberOrNull(opportunity.investmentRequired),
      investmentRequiredLow: numberOrNull(opportunity.investmentRequiredLow),
      investmentRequiredBase: numberOrNull(opportunity.investmentRequiredBase),
      investmentRequiredHigh: numberOrNull(opportunity.investmentRequiredHigh),
      paybackMonths: numberOrNull(opportunity.paybackMonths),
      valueConfidence: opportunity.valueConfidence,
      valueValidated: opportunity.valueValidated,
      ownerUserId: opportunity.ownerUserId ?? null,
      valueFormula: opportunity.valueFormula ?? '',
      valueSource: opportunity.valueSource ?? '',
      valueDriverInputs: opportunity.valueDriverInputs ?? {},
      validationCoverage: (() => {
        const records = input.validations.filter((item) =>
          item.opportunityId === opportunity.id,
        )
        const confirmed = records.filter((item) =>
          item.status === 'validated' || item.outcome === 'confirmed',
        ).length
        return {
          total: records.length,
          confirmed,
          percent: records.length ? Math.round((confirmed / records.length) * 100) : 0,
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

  const solutionDetail = input.opportunities
    .filter((opportunity) =>
      Boolean(
        opportunity.microsoftSolutionArea
        || opportunity.microsoftCapability
        || list(opportunity.microsoftProducts).length,
      ))
    .map((opportunity) => ({
      id: opportunity.id ?? null,
      title: opportunity.title,
      priorityBand: opportunity.priorityBand ?? 'unscored',
      microsoftSolutionArea: opportunity.microsoftSolutionArea ?? '',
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

  const evidenceGaps = input.validations
    .filter((item) => item.status === 'open' || ['partial', 'review'].includes(item.outcome))
    .map((item) => ({
      subjectType: item.subjectType,
      opportunityId: item.opportunityId ?? null,
      question: item.question,
      response: item.response,
      outcome: item.outcome,
    }))
    .sort((a, b) => compare(`${a.subjectType}:${a.question}`, `${b.subjectType}:${b.question}`))

  const evidenceAppendix = input.validations
    .map((item) => ({
      subjectType: item.subjectType,
      opportunityId: item.opportunityId ?? null,
      question: item.question,
      response: item.response,
      outcome: item.outcome,
      status: item.status,
      evidenceType: item.evidenceType ?? 'other',
      sourceReference: item.sourceReference ?? '',
      sourceArtifactId: item.sourceArtifactId ?? null,
      confidence: item.confidence ?? 'unverified',
      provenance: item.provenance ?? 'organisation',
      observedOn: item.observedOn ?? null,
    }))
    .sort((a, b) => compare(`${a.subjectType}:${a.question}`, `${b.subjectType}:${b.question}`))

  const decisions = input.validations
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
      title: item.title,
      stage: item.stage ?? '',
      sequence: item.sequence ?? 0,
      status: item.status,
      ownerAssigned: Boolean(item.ownerUserId),
      expectedValue: numberOrNull(item.expectedValue ?? null),
      currency: item.currency ?? '',
      dependencyCount: item.dependencyIds?.length ?? 0,
      targetDate: item.targetDate ?? null,
      successMeasures: list(item.successMeasures),
      risks: list(item.risks),
      dependencyIds: item.dependencyIds ?? [],
    }))
    .sort((a, b) => compare(a.title, b.title))

  const decisionReadiness = evaluateDecisionReadiness({
    opportunities: input.opportunities.map((item) => ({
      id: item.id ?? item.title,
      title: item.title,
      ownerUserId: item.ownerUserId,
      valueValidated: item.valueValidated,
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
    validations: input.validations.map((item) => ({
      opportunityId: item.opportunityId,
      status: item.status,
      outcome: item.outcome,
      sourceArtifactId: item.sourceArtifactId,
      sourceArtifactActive: item.sourceArtifactActive,
      sourceReference: item.sourceReference,
    })),
    roadmap: input.roadmap.map((item) => ({
      opportunityId: item.opportunityId,
      ownerUserId: item.ownerUserId,
      targetDate: item.targetDate,
      successMeasures: item.successMeasures,
      status: item.status,
    })),
  })

  const materialRisks = [
    ...evidenceGaps.map((gap) => ({
      id: `evidence:${gap.opportunityId ?? gap.subjectType}:${gap.question}`,
      title: `${gap.subjectType} evidence is not closed`,
      description: gap.response || 'The assessment contains an open evidence item.',
      impact: 'Approval could rely on an unverified process or outcome.',
      likelihood: 'medium' as const,
      severity: 'high' as const,
      mitigation: gap.question || 'Assign a reviewer, capture the source and record the outcome.',
      ownerUserId: null,
      evidenceReferences: [gap.question, gap.response].filter(Boolean),
      status: 'open' as const,
    })),
    ...input.opportunities.filter((item) => !item.valueValidated && (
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
      evidenceReferences: list(item.valueAssumptions),
      status: 'open' as const,
    })),
    ...input.opportunities.filter((item) => !item.ownerUserId).map((item) => ({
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
    ...input.opportunities.filter((item) =>
      !item.microsoftSolutionArea && !list(item.microsoftProducts).length && !item.microsoftCapability,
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

  return {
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
      opportunitiesTotal: input.opportunities.length,
      opportunitiesByStatus: opportunityStatuses,
      validatedOpportunities: input.opportunities.filter((item) => ['validated', 'modelled', 'prioritised', 'approved'].includes(item.status)).length,
      approvedOpportunities: input.opportunities.filter((item) => item.status === 'approved').length,
      isMixedCurrency,
      primaryCurrency: currencies[0] ?? 'GBP',
      currencySummaries,
      totalAnnualValue: sum(value('annualValue')),
      totalAnnualValueLow: sumRange('annualValueLow', 'annualValue'),
      totalAnnualValueBase: sumRange('annualValueBase', 'annualValue'),
      totalAnnualValueHigh: sumRange('annualValueHigh', 'annualValue'),
      totalInvestmentRequired: sum(value('investmentRequired')),
      totalInvestmentRequiredLow: sumRange('investmentRequiredLow', 'investmentRequired'),
      totalInvestmentRequiredBase: sumRange('investmentRequiredBase', 'investmentRequired'),
      totalInvestmentRequiredHigh: sumRange('investmentRequiredHigh', 'investmentRequired'),
      evidenceTotal: input.validations.length,
      evidenceConfirmed: confirmedEvidence,
      evidenceOpen: openEvidence,
      roadmapTotal: input.roadmap.length,
      roadmapReady: readyRoadmap.length,
    },
    currencySummaries,
    isMixedCurrency,
    valueRanges,
    solutionDetail,
    materialRisks,
    evidenceGaps,
    evidenceAppendix,
    decisions,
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
      })),
    collaborationNotes: (input.collaborationNotes ?? [])
      .map((item) => ({ body: item.body, status: item.status }))
      .sort((a, b) => compare(a.body, b.body)),
  }
}

export type ReportContext = ReturnType<typeof buildReportContext>
