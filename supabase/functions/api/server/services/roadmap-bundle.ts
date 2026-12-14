import type { AcceleratorProposalInput } from './accelerators.ts'

export interface RoadmapBundleOpportunity {
  id: string
  title: string
  description: string
  desiredOutcome: string
  ownerUserId: string | null
  priorityBand: string
  status: string
  currency: string
  annualValueBase: number | null
  solutionControls: string[]
  valueAssumptions: string[]
}

function cadenceForDepth(depth: 'rapid' | 'standard' | 'deep') {
  if (depth === 'deep') return 'Monthly governance review'
  if (depth === 'standard') return 'Bi-weekly governance review'
  return 'Pilot checkpoint at start and close'
}

function stageForOpportunity(priorityBand: string) {
  if (priorityBand === 'now') return 'quick_win'
  if (priorityBand === 'later') return 'strategic'
  return 'near_term'
}

function periodForDepth(depth: 'rapid' | 'standard' | 'deep', priorityBand: string) {
  if (priorityBand === 'now') return depth === 'rapid' ? 'Next 30 days' : 'Next 90 days'
  return depth === 'deep' ? 'Sequence with programme dependencies' : 'Timing to confirm'
}

export function buildRoadmapBundleProposals(args: {
  depth: 'rapid' | 'standard' | 'deep'
  opportunities: RoadmapBundleOpportunity[]
  roadmapCoveredOpportunityIds: Iterable<string>
  pilotCoveredOpportunityIds: Iterable<string>
  governanceCoveredOpportunityIds: Iterable<string>
}) {
  const roadmapCovered = new Set(args.roadmapCoveredOpportunityIds)
  const pilotCovered = new Set(args.pilotCoveredOpportunityIds)
  const governanceCovered = new Set(args.governanceCoveredOpportunityIds)

  return args.opportunities
    .filter((opportunity) => opportunity.priorityBand !== 'do_not_pursue' && ['validated', 'modelled', 'prioritised', 'approved'].includes(opportunity.status))
    .flatMap((opportunity) => {
      const proposals: AcceleratorProposalInput[] = []
      const groupKey = `delivery:${opportunity.id}`
      const roadmapKey = `roadmap:${opportunity.id}`
      const pilotKey = `pilot:${opportunity.id}`
      const governanceKey = `governance:${opportunity.id}`
      if (!roadmapCovered.has(opportunity.id)) {
        proposals.push({
          kind: 'roadmap_initiative',
          itemKey: roadmapKey,
          title: `Draft roadmap initiative for ${opportunity.title}`,
          summary: 'Preview the delivery initiative before it becomes a persisted roadmap record.',
          targetType: 'roadmap',
          operation: 'create',
          proposedChanges: {
            opportunityId: opportunity.id,
            ownerUserId: opportunity.ownerUserId,
            title: `Pilot: ${opportunity.title}`,
            description: opportunity.desiredOutcome || opportunity.description,
            stage: stageForOpportunity(opportunity.priorityBand),
            period: periodForDepth(args.depth, opportunity.priorityBand),
            status: 'draft',
            expectedValue: opportunity.annualValueBase,
            currency: opportunity.currency,
            successMeasures: ['Confirm baseline, target outcome, and accountable owner'],
            risks: opportunity.valueAssumptions.slice(0, 3),
            notes: `Generated from a ${opportunity.status} opportunity for ${args.depth} roadmap preview.`,
            originKey: roadmapKey,
          },
          metadata: {
            groupTitle: `Delivery bundle: ${opportunity.title}`,
            relatedGroup: groupKey,
            prerequisiteReasons: [
              opportunity.ownerUserId ? 'Opportunity has an accountable owner.' : 'Owner is unassigned and must be confirmed before launch.',
              opportunity.annualValueBase === null ? 'Value remains unknown; roadmap value is left unset.' : 'Uses the reviewed opportunity value base.',
            ],
            maturityReasons: [`${args.depth} assessment sequencing applied.`],
          },
          group: {
            key: groupKey,
            role: 'roadmap',
            strategy: 'ordered_atomic',
            companionKey: roadmapKey,
          },
        })
      }
      if (!pilotCovered.has(opportunity.id)) {
        proposals.push({
          kind: 'pilot_plan',
          itemKey: pilotKey,
          title: `Draft pilot plan for ${opportunity.title}`,
          summary: 'Preview the bounded pilot plan before it becomes a persisted pilot record.',
          targetType: 'pilot_plan',
          operation: 'create',
          proposedChanges: {
            opportunityId: opportunity.id,
            ownerUserId: opportunity.ownerUserId,
            title: `Pilot plan: ${opportunity.title}`,
            objective: opportunity.desiredOutcome || `Test the delivery hypothesis for ${opportunity.title}.`,
            status: 'draft',
            successMeasures: ['Confirm measurable baseline and pilot exit criteria'],
            notes: 'Pilot scope remains review-only until leadership confirms dates, owner, and measures.',
            roadmapCompanionKey: roadmapKey,
            originKey: pilotKey,
            provenance: {
              source: 'roadmap_bundle',
              depth: args.depth,
            },
          },
          metadata: {
            groupTitle: `Delivery bundle: ${opportunity.title}`,
            relatedGroup: groupKey,
            prerequisiteReasons: ['Pilot depends on the reviewed roadmap initiative companion.'],
          },
          group: {
            key: groupKey,
            role: 'pilot',
            strategy: 'ordered_atomic',
            companionKey: pilotKey,
            dependsOnItemKeys: roadmapCovered.has(opportunity.id) ? [] : [roadmapKey],
          },
        })
      }
      if (!governanceCovered.has(opportunity.id)) {
        proposals.push({
          kind: 'governance_register',
          itemKey: governanceKey,
          title: `Draft governance control for ${opportunity.title}`,
          summary: 'Preview a governance register item before it becomes a persisted control record.',
          targetType: 'governance_register',
          operation: 'create',
          proposedChanges: {
            opportunityId: opportunity.id,
            title: `Governance control: ${opportunity.title}`,
            controlText: opportunity.solutionControls[0] || 'Confirm human review, audit logging, and escalation ownership before live use.',
            ownerUserId: opportunity.ownerUserId,
            reviewCadence: cadenceForDepth(args.depth),
            status: 'draft',
            notes: `Generated from the ${opportunity.status} opportunity record for reviewed adoption planning.`,
            pilotCompanionKey: pilotKey,
            originKey: governanceKey,
            provenance: {
              source: 'roadmap_bundle',
              depth: args.depth,
            },
          },
          metadata: {
            groupTitle: `Delivery bundle: ${opportunity.title}`,
            relatedGroup: groupKey,
            prerequisiteReasons: ['Governance control depends on the reviewed pilot companion when one is selected.'],
          },
          group: {
            key: groupKey,
            role: 'governance',
            strategy: 'ordered_atomic',
            companionKey: governanceKey,
            dependsOnItemKeys: pilotCovered.has(opportunity.id) ? [] : [pilotKey],
          },
        })
      }
      return proposals
    })
}
