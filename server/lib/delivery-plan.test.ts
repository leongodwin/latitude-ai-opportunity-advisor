import test from 'node:test'
import assert from 'node:assert/strict'
import { deliveryPlan, type ProgrammeCase } from './delivery-plan'

const sample: ProgrammeCase = {
  id: '1',
  title: 'Invoice handling',
  ownerUserId: 'owner',
  desiredOutcome: 'Reduce rework',
  solutionPrerequisites: ['Access'],
  solutionControls: ['Check'],
  microsoftProducts: ['Excel'],
  priorityBand: 'now',
  status: 'review',
  pilotPlan: 'Trial',
  processKnowledgeId: 'p',
  currency: 'GBP',
  valueValidated: false,
  annualValueBase: 400,
  version: 1,
}
test('only shared owners or processes consume each other’s capacity when parallel lanes are free', () => {
  const plan = deliveryPlan(
    [
      sample,
      { ...sample, id: '2', processKnowledgeId: null },
      { ...sample, id: '3', ownerUserId: 'other', processKnowledgeId: 'q' },
      { ...sample, id: '4', priorityBand: 'do_not_pursue' },
      { ...sample, id: '5', solutionRationale: '[Option: none]\nMaintain current process' },
    ],
    '2028-02-20',
    10,
    3,
  )
  assert.equal(plan.length, 3)
  assert.equal(plan[1].startDate, '2028-03-01')
  assert.deepEqual(plan[1].dependencies, ['1'])
  assert.equal(plan[2].startDate, '2028-02-20')
  assert.equal(plan[1].review, '2028-04-09')
  assert.ok(plan[0].prerequisites.some((text) => text.includes('financial')))
})
