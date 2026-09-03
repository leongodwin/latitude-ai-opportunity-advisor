export type RoadmapStage = 'quick_win' | 'near_term' | 'strategic' | 'monitor'

export interface ComposerOpportunityInput {
  id: string
  title: string
  description: string
  desiredOutcome: string
  priorityBand: string
  status: string
  ownerUserId: string | null
  annualValue: number | null
  currency: string
  valueAssumptions: string[]
}

export interface RoadmapInitiativeDraft {
  opportunityId: string
  title: string
  description: string
  stage: RoadmapStage
  period: string
  status: 'draft'
  expectedValue: number | null
  currency: string
  ownerUserId: string | null
  successMeasures: string[]
  risks: string[]
  notes: string
}

const roadmapReadyStatuses = new Set(['approved', 'prioritised'])

/**
 * Drafts a pilot roadmap initiative for every approved or prioritised
 * opportunity that does not already have one. The heuristic mirrors the
 * one previously duplicated in the roadmap stage UI: stage and period come
 * from the opportunity's priority band, success measures and risks are left
 * as explicit placeholders/assumptions rather than invented facts, so a
 * consultant still confirms owner, timing and measures before the
 * initiative leaves draft status.
 */
export function composeRoadmapDrafts(
  opportunities: ComposerOpportunityInput[],
  opportunityIdsWithRoadmap: Iterable<string>,
): RoadmapInitiativeDraft[] {
  const covered = new Set(opportunityIdsWithRoadmap)
  return opportunities
    .filter((opportunity) => roadmapReadyStatuses.has(opportunity.status) && !covered.has(opportunity.id))
    .map((opportunity) => ({
      opportunityId: opportunity.id,
      title: `Pilot: ${opportunity.title}`,
      description: opportunity.desiredOutcome || opportunity.description,
      stage: opportunity.priorityBand === 'now'
        ? 'quick_win'
        : opportunity.priorityBand === 'later'
          ? 'strategic'
          : 'near_term',
      period: opportunity.priorityBand === 'now' ? 'Next 90 days' : 'Timing to confirm',
      status: 'draft',
      expectedValue: opportunity.annualValue,
      currency: opportunity.currency,
      ownerUserId: opportunity.ownerUserId,
      successMeasures: ['Confirm measurable baseline and target outcome'],
      risks: opportunity.valueAssumptions.slice(0, 2),
      notes: 'Composed from an approved production opportunity; confirm owner, timing and dependencies.',
    }))
}

export interface DecisionAskDraft {
  ask: string
  source: 'gate_composer'
}

/**
 * Drafts one decision ask per failing readiness gate, phrased from the
 * gate's own label and detail so nothing is asserted beyond what the gate
 * already reports. Skips gates that already have a matching open ask so
 * composing repeatedly is idempotent.
 */
export function composeDecisionAskDrafts(
  gates: Array<{ passed: boolean; label: string; detail: string }>,
  existingOpenAsks: Iterable<string>,
): DecisionAskDraft[] {
  const existing = new Set(
    Array.from(existingOpenAsks, (ask) => ask.trim().toLowerCase()),
  )
  return gates
    .filter((gate) => !gate.passed)
    .map((gate) => `${gate.label}: ${gate.detail}`)
    .filter((ask) => !existing.has(ask.trim().toLowerCase()))
    .map((ask) => ({ ask, source: 'gate_composer' as const }))
}
