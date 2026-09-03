import assert from 'node:assert/strict'
import test from 'node:test'
import { composeDecisionAskDrafts, composeRoadmapDrafts } from './roadmap-composer'

const opportunity = {
  id: 'opp-1',
  title: 'Automate intake',
  description: 'Manual intake today',
  desiredOutcome: 'Faster intake with fewer errors',
  priorityBand: 'now',
  status: 'approved',
  ownerUserId: 'user-1',
  annualValue: 12000,
  currency: 'GBP',
  valueAssumptions: ['Assumption one', 'Assumption two', 'Assumption three'],
}

test('drafts a pilot initiative for an approved opportunity without a roadmap', () => {
  const drafts = composeRoadmapDrafts([opportunity], [])
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].title, 'Pilot: Automate intake')
  assert.equal(drafts[0].stage, 'quick_win')
  assert.equal(drafts[0].period, 'Next 90 days')
  assert.equal(drafts[0].risks.length, 2)
})

test('skips opportunities that already have a roadmap initiative', () => {
  const drafts = composeRoadmapDrafts([opportunity], ['opp-1'])
  assert.equal(drafts.length, 0)
})

test('skips opportunities that are not yet approved or prioritised', () => {
  const drafts = composeRoadmapDrafts([{ ...opportunity, status: 'candidate' }], [])
  assert.equal(drafts.length, 0)
})

test('maps later priority to a strategic stage with timing to confirm', () => {
  const drafts = composeRoadmapDrafts([{ ...opportunity, priorityBand: 'later' }], [])
  assert.equal(drafts[0].stage, 'strategic')
  assert.equal(drafts[0].period, 'Timing to confirm')
})

test('drafts one decision ask per failing gate and dedupes against open asks', () => {
  const gates = [
    { passed: false, label: 'Owners assigned', detail: 'Assign an owner to every opportunity' },
    { passed: true, label: 'Evidence linked', detail: 'ok' },
    { passed: false, label: 'Roadmap ready', detail: 'Add a dated initiative' },
  ]
  const drafts = composeDecisionAskDrafts(gates, ['Owners assigned: Assign an owner to every opportunity'])
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].ask, 'Roadmap ready: Add a dated initiative')
  assert.equal(drafts[0].source, 'gate_composer')
})
