import assert from 'node:assert/strict'
import test from 'node:test'
import { buildRoadmapBundleProposals } from './roadmap-bundle'

test('buildRoadmapBundleProposals drafts roadmap, pilot and governance items', () => {
  const proposals = buildRoadmapBundleProposals({
    depth: 'standard',
    opportunities: [{
      id: 'opp-1',
      title: 'Automate intake',
      description: 'Automate intake',
      desiredOutcome: 'Reduce manual triage',
      ownerUserId: 'user-1',
      priorityBand: 'now',
      status: 'validated',
      currency: 'GBP',
      annualValueBase: 45000,
      solutionControls: ['Human review of exceptions'],
      valueAssumptions: ['Baseline to confirm'],
    }],
    roadmapCoveredOpportunityIds: [],
    pilotCoveredOpportunityIds: [],
    governanceCoveredOpportunityIds: [],
  })

  assert.equal(proposals.length, 3)
  assert.ok(proposals.some((proposal) => proposal.targetType === 'roadmap'))
  assert.ok(proposals.some((proposal) => proposal.targetType === 'pilot_plan'))
  assert.ok(proposals.some((proposal) => proposal.targetType === 'governance_register'))
})
