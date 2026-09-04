export interface ReadinessGate {
  id: string
  label: string
  passed: boolean
  detail: string
  scope?: 'assessment' | 'opportunity'
  targetId?: string
  reasonCode?: string
  requiredInputs?: string[]
  permittedActions?: string[]
  dependencies?: string[]
  sourceRevision?: number
}

export interface DecisionReadinessInput {
  opportunities: Array<{
    id: string
    title: string
    ownerUserId?: string | null
    valueValidated?: boolean
    annualValueLow?: number | null
    annualValueBase?: number | null
    annualValueHigh?: number | null
    investmentRequiredLow?: number | null
    investmentRequiredBase?: number | null
    investmentRequiredHigh?: number | null
    valueFormula?: string | null
    valueSource?: string | null
    valueAssumptions?: unknown
    microsoftSolutionArea?: string | null
    microsoftProducts?: unknown
    microsoftCapability?: string | null
    solutionRationale?: string | null
    solutionArchitecture?: string | null
    solutionPrerequisites?: unknown
    solutionControls?: unknown
    licensingConsiderations?: string | null
    implementationConsiderations?: string | null
    pilotPlan?: string | null
    leadershipRationale?: string | null
  }>
  validations: Array<{
    id?: string
    opportunityId?: string | null
    subjectType?: string
    status: string
    outcome: string
    sourceArtifactId?: string | null
    sourceArtifactActive?: boolean
    sourceReference?: string | null
  }>
  roadmap: Array<{
    opportunityId?: string | null
    ownerUserId?: string | null
    targetDate?: string | null
    successMeasures?: unknown
    status: string
  }>
}

const hasText = (value: unknown) =>
  (typeof value === 'string' && value.trim().length > 0)
  || (value instanceof Date && Number.isFinite(value.getTime()))
const hasList = (value: unknown) => Array.isArray(value) && value.some((item) =>
  typeof item === 'string' && item.trim().length > 0,
)
const confirmed = (item: { status: string; outcome: string }) =>
  item.status === 'validated' && item.outcome === 'confirmed'
const hasActiveSourceArtifact = (item: {
  sourceArtifactId?: string | null
  sourceArtifactActive?: boolean
}) => Boolean(item.sourceArtifactId) && item.sourceArtifactActive !== false

/**
 * Centralised gates used by both the Decision Room and governance API. A
 * decision can be discussed with incomplete data, but approval must satisfy
 * every gate. The function is deliberately pure so it remains easy to test.
 */
export function evaluateDecisionReadiness(input: DecisionReadinessInput) {
  const opportunities = input.opportunities
  const evidenceReady = opportunities.length > 0 && opportunities.every((opportunity) =>
    input.validations.some((validation) =>
      validation.opportunityId === opportunity.id
      && confirmed(validation)
      && hasActiveSourceArtifact(validation),
    ),
  )
  const ownersReady = opportunities.length > 0 && opportunities.every((opportunity) =>
    hasText(opportunity.ownerUserId),
  )
  const valueReady = opportunities.length > 0 && opportunities.every((opportunity) =>
    opportunity.valueValidated === true
    && [opportunity.annualValueLow, opportunity.annualValueBase, opportunity.annualValueHigh]
      .every((value) => typeof value === 'number' && Number.isFinite(value))
    && [opportunity.investmentRequiredLow, opportunity.investmentRequiredBase, opportunity.investmentRequiredHigh]
      .every((value) => typeof value === 'number' && Number.isFinite(value))
    && hasText(opportunity.valueFormula)
    && hasText(opportunity.valueSource)
    && hasList(opportunity.valueAssumptions),
  )
  const solutionReady = opportunities.length > 0 && opportunities.every((opportunity) =>
    hasText(opportunity.microsoftSolutionArea)
    && hasList(opportunity.microsoftProducts)
    && hasText(opportunity.microsoftCapability)
    && hasText(opportunity.solutionRationale)
    && hasText(opportunity.solutionArchitecture)
    && hasList(opportunity.solutionPrerequisites)
    && hasList(opportunity.solutionControls)
    && hasText(opportunity.licensingConsiderations)
    && hasText(opportunity.implementationConsiderations)
    && hasText(opportunity.pilotPlan)
    && hasText(opportunity.leadershipRationale),
  )
  const roadmapReady = opportunities.length > 0 && opportunities.every((opportunity) =>
    input.roadmap.some((initiative) =>
      initiative.opportunityId === opportunity.id
      && ['ready', 'in_progress'].includes(initiative.status)
      && hasText(initiative.ownerUserId)
      && hasText(initiative.targetDate)
      && hasList(initiative.successMeasures),
    ),
  )

  const gates: ReadinessGate[] = [
    {
      id: 'opportunities',
      label: 'Opportunity selected',
      passed: opportunities.length > 0,
      detail: opportunities.length ? `${opportunities.length} opportunit${opportunities.length === 1 ? 'y' : 'ies'} in scope` : 'Promote at least one opportunity',
      scope: 'assessment',
      reasonCode: opportunities.length ? undefined : 'opportunity_required',
      requiredInputs: opportunities.length ? [] : ['selected opportunity'],
      permittedActions: ['promote_opportunity'],
    },
    {
      id: 'evidence',
      label: 'Evidence directly linked and confirmed',
      passed: evidenceReady,
      detail: evidenceReady ? 'Every opportunity has a confirmed, source-linked record' : 'Confirm one source-linked validation for each opportunity',
      scope: 'opportunity',
      reasonCode: evidenceReady ? undefined : 'confirmed_source_evidence_required',
      requiredInputs: ['validated evidence record', 'active source artifact'],
      permittedActions: ['attest_validation'],
    },
    {
      id: 'ownership',
      label: 'Accountable owners assigned',
      passed: ownersReady,
      detail: ownersReady ? 'Every opportunity has an accountable owner' : 'Assign an owner to every opportunity',
      scope: 'opportunity',
      reasonCode: ownersReady ? undefined : 'owner_required',
      requiredInputs: ['ownerUserId'],
      permittedActions: ['update_opportunity'],
    },
    {
      id: 'value',
      label: 'Low / base / high value validated',
      passed: valueReady,
      detail: valueReady ? 'Ranges include source, formula and assumptions' : 'Complete all ranges, source, formula and assumptions',
      scope: 'opportunity',
      reasonCode: valueReady ? undefined : 'value_attestation_required',
      requiredInputs: ['value ranges', 'investment ranges', 'formula', 'source', 'assumptions', 'value attestation'],
      permittedActions: ['attest_value'],
    },
    {
      id: 'solution',
      label: 'Microsoft solution pathway complete',
      passed: solutionReady,
      detail: solutionReady ? 'Architecture, prerequisites, controls, licensing and pilot are recorded' : 'Complete the Microsoft pathway before approval',
      scope: 'opportunity',
      reasonCode: solutionReady ? undefined : 'solution_pathway_required',
      requiredInputs: ['solution pathway', 'controls', 'licensing', 'pilot plan', 'leadership rationale'],
      permittedActions: ['update_opportunity'],
    },
    {
      id: 'roadmap',
      label: 'Roadmap ready to execute',
      passed: roadmapReady,
      detail: roadmapReady ? 'Every opportunity has a dated, owned, measurable next move' : 'Add an owned, dated initiative with success measures for every opportunity',
      scope: 'opportunity',
      reasonCode: roadmapReady ? undefined : 'roadmap_ready_required',
      requiredInputs: ['owner', 'target date', 'success measures'],
      permittedActions: ['update_roadmap', 'compose_roadmap'],
    },
  ]
  return {
    ready: gates.every((gate) => gate.passed),
    gates,
    blockers: gates.filter((gate) => !gate.passed).map((gate) => gate.id),
  }
}
