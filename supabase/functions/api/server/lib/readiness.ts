import { hasAttestedFinancialModel, hasStrategicJustification, requiresStrategicJustification } from './opportunity-value.ts'
import { confirmedEvidence, excludedFromInvestment, financialIssues, type EvidenceReference } from './investment-charts.ts'
import { findFinancialDisputes } from './financial-disputes.ts'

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
    currency?: string
    priorityBand?: string
    status?: string
    latestDecision?: string | null
    ownerUserId?: string | null
    valueValidated?: boolean
    annualValue?: number | null
    annualValueLow?: number | null
    annualValueBase?: number | null
    annualValueHigh?: number | null
    investmentRequired?: number | null
    investmentRequiredLow?: number | null
    investmentRequiredBase?: number | null
    investmentRequiredHigh?: number | null
    valueFormula?: string | null
    valueSource?: string | null
    valueAssumptions?: unknown
    valueDriverInputs?: Record<string, unknown>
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
  validations: EvidenceReference[]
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

/**
 * Centralised gates used by both the Decision Room and governance API. A
 * decision can be discussed with incomplete data, but approval must satisfy
 * every gate. The function is deliberately pure so it remains easy to test.
 */
export function evaluateDecisionReadiness(input: DecisionReadinessInput) {
  const opportunities = input.opportunities
    .filter(item => !excludedFromInvestment(item))
    .map(item => ({ ...item, currency: item.currency ?? '' }))
  const issues = financialIssues(opportunities)
  const disputes = findFinancialDisputes(opportunities, input.validations)
  const exceptions = opportunities.filter(requiresStrategicJustification)
  const missingJustification = exceptions.find(item => !hasStrategicJustification(item))
  const firstMissing = (complete: (item: typeof opportunities[number]) => boolean) =>
    opportunities.find(item => !complete(item))?.id
  const evidenceIds = new Set(input.validations.filter(confirmedEvidence).map(item => item.opportunityId))
  const missingEvidence = firstMissing(item => evidenceIds.has(item.id))
  const missingOwner = firstMissing(item => hasText(item.ownerUserId))
  const missingValue = firstMissing(opportunity =>
    hasAttestedFinancialModel(opportunity)
    && hasText(opportunity.valueFormula)
    && hasText(opportunity.valueSource)
    && hasList(opportunity.valueAssumptions),
  )
  function missingSolutionFields(item:typeof opportunities[number]) {
    return [
      ['solution area',hasText(item.microsoftSolutionArea)], ['products',hasList(item.microsoftProducts)],
      ['capability',hasText(item.microsoftCapability)], ['solution rationale',hasText(item.solutionRationale)],
      ['architecture',hasText(item.solutionArchitecture)], ['prerequisites',hasList(item.solutionPrerequisites)],
      ['controls',hasList(item.solutionControls)], ['licensing',hasText(item.licensingConsiderations)],
      ['implementation',hasText(item.implementationConsiderations)], ['pilot plan',hasText(item.pilotPlan)],
      ['leadership rationale',hasText(item.leadershipRationale)],
    ].flatMap(([label,complete])=>complete?[]:[String(label)])
  }
  const incompleteSolution=opportunities.find(item=>missingSolutionFields(item).length>0)
  const missingSolution=incompleteSolution?.id
  const solutionGaps=incompleteSolution?missingSolutionFields(incompleteSolution):[]
  const missingRoadmap = firstMissing(opportunity =>
    input.roadmap.some((initiative) =>
      initiative.opportunityId === opportunity.id
      && ['ready', 'in_progress'].includes(initiative.status)
      && hasText(initiative.ownerUserId)
      && hasText(initiative.targetDate)
      && hasList(initiative.successMeasures),
    ),
  )
  const planned=missingRoadmap && input.roadmap.find(item=>item.opportunityId===missingRoadmap && item.status!=='cancelled')
  const roadmapDetail=planned
    ? [!hasText(planned.ownerUserId) && 'owner',!hasText(planned.targetDate) && 'target date',!hasList(planned.successMeasures) && 'success measures'].filter(Boolean).join(', ')
    : ''
  const evidenceReady = opportunities.length > 0 && !missingEvidence
  const ownersReady = opportunities.length > 0 && !missingOwner
  const valueReady = opportunities.length > 0 && !missingValue && !issues.length
  const solutionReady = opportunities.length > 0 && !missingSolution
  const roadmapReady = opportunities.length > 0 && !missingRoadmap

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
      detail: evidenceReady ? 'Every opportunity has a confirmed, source-linked record' : 'Confirm a record with an active source and a confidence rating for each opportunity',
      scope: 'opportunity',
      targetId: missingEvidence,
      reasonCode: evidenceReady ? undefined : 'confirmed_source_evidence_required',
      requiredInputs: ['validated evidence record', 'active source artifact', 'confidence rating'],
      permittedActions: ['attest_validation'],
    },
    {
      id: 'ownership',
      label: 'Accountable owners assigned',
      passed: ownersReady,
      detail: ownersReady ? 'Every opportunity has an accountable owner' : 'Assign an owner to every opportunity',
      scope: 'opportunity',
      targetId: missingOwner,
      reasonCode: ownersReady ? undefined : 'owner_required',
      requiredInputs: ['ownerUserId'],
      permittedActions: ['update_opportunity'],
    },
    {
      id: 'value',
      label: 'Low / base / high value validated',
      passed: valueReady,
      detail: issues.length ? issues.map(issue => issue.detail).join(' ')
        : valueReady ? 'Financial models and ranges are complete and attested'
        : 'Confirm costs, adoption, allocation and delay. Complete the ranges, source, formula and assumptions, then attest the value.',
      scope: 'opportunity',
      targetId: issues[0]?.targetId ?? missingValue,
      reasonCode: issues.length ? 'portfolio_values_unreconciled' : valueReady ? undefined : 'value_attestation_required',
      requiredInputs: ['currency', 'value ranges', 'investment ranges', 'financial model', 'formula', 'source', 'assumptions', 'value attestation'],
      permittedActions: ['update_opportunity', 'attest_value'],
    },
    {
      id: 'solution',
      label: 'Microsoft solution pathway complete',
      passed: solutionReady,
      detail: solutionReady ? 'Architecture, prerequisites, controls, licensing and pilot are recorded' : `Complete the missing solution fields · ${solutionGaps.join(', ')}`,
      scope: 'opportunity',
      targetId: missingSolution,
      reasonCode: solutionReady ? undefined : 'solution_pathway_required',
      requiredInputs: solutionGaps,
      permittedActions: ['update_opportunity'],
    },
    {
      id: 'roadmap',
      label: 'Roadmap ready to execute',
      passed: roadmapReady,
      detail: roadmapReady ? 'Every opportunity has a dated, owned, measurable next move' :
        !planned ? 'Plan an initiative with an owner, target date and success measures.'
        : roadmapDetail ? 'Complete the initiative · '+roadmapDetail+'.'
        : 'The initiative is '+planned.status.replaceAll('_',' ')+'. Review delivery conditions before marking it ready.',
      scope: 'opportunity',
      targetId: missingRoadmap,
      reasonCode: roadmapReady ? undefined : 'roadmap_ready_required',
      requiredInputs: ['owner', 'target date', 'success measures'],
      permittedActions: ['update_roadmap', 'compose_roadmap'],
    },
  ]
  // Nothing is eligible to fund. Do not manufacture five missing fields for an excluded case.
  if (!opportunities.length) {
    const gate=gates[0]
    if(input.opportunities.length) {
      gate.label='No active funding request'
      gate.detail='Excluded cases remain in the record. Review a deferred case before returning it to the funding request.'
    }
    return {ready:false,gates:[gate],blockers:[gate.id]}
  }
  if (disputes.length) {
    const disputed = opportunities.find(item => disputes.some(dispute => dispute.opportunityId === item.id))!
    const fields = disputes.filter(item => item.opportunityId === disputed.id).flatMap(item => item.changes.map(change => change.label))
    gates.push({
      id: 'financial_disputes',
      label: 'Conflicting financial evidence resolved',
      passed: false,
      detail: `Resolve conflicting evidence for ${disputed.title} (${[...new Set(fields)].join(', ')}) before approval.`,
      scope: 'opportunity',
      targetId: disputed.id,
      reasonCode: 'financial_dispute_unresolved',
      requiredInputs: ['reconciled financial evidence'],
      permittedActions: ['attest_validation', 'update_opportunity'],
    })
  }
  if (exceptions.length) {
    gates.push({
      id: 'strategic_justification',
      label: 'Strategic justification recorded',
      passed: !missingJustification,
      detail: missingJustification
        ? `Explain why ${missingJustification.title} should proceed despite a first year loss or no payback.`
        : 'The strategic reason for accepting a first year loss or no payback is recorded.',
      scope: 'opportunity',
      targetId: missingJustification?.id,
      reasonCode: missingJustification ? 'strategic_justification_required' : undefined,
      requiredInputs: ['valueDriverInputs.strategicJustification'],
      permittedActions: ['update_opportunity'],
    })
  }
  return {
    ready: gates.every((gate) => gate.passed),
    gates,
    blockers: gates.filter((gate) => !gate.passed).map((gate) => gate.id),
  }
}
