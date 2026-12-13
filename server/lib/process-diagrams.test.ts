import assert from 'node:assert/strict'
import test from 'node:test'
import { orderedActivityNames, processActivities, processDiagrams } from './process-diagrams'
import { buildReportContext } from '../services/report-context'

test('only linked activities are displayed in saved order, preserving the API tie break', () => {
  const activity = { kind: 'activity', parentId: 'process', sortOrder: 0 }
  const entries = [
    { ...activity, name: 'Archive', sortOrder: 3 },
    { ...activity, name: 'Receive' },
    { ...activity, name: 'Outside', parentId: 'other' },
    { ...activity, name: 'Process', kind: 'process' },
    { ...activity, name: 'Assess' },
  ]
  assert.deepEqual(processActivities(entries, 'process').map(item => item.name), ['Receive', 'Assess', 'Archive'])
  assert.deepEqual(processActivities(entries, 'process', ['Assess', 'Receive', 'Assess']).map(item => item.name), ['Assess', 'Receive', 'Archive'])
  assert.equal(entries[0].name, 'Archive')
  assert.deepEqual(processActivities(entries, null), [])
})

test('case diagram and report retain intake order, repeated reviews and later additions on a shared process', () => {
  const item = {
    id: 'case', title: 'Invoice review', currency: 'GBP', status: 'review', valueValidated: false,
    valueConfidence: 'low', valueAssumptions: [], annualValue: null, investmentRequired: null, paybackMonths: null,
    activities: ['Approve', 'Receive', 'Review', 'Archive'],
    provenance: { activitySequence: ['Receive', 'review', 'Removed activity', 'Approve', 'Review'] },
  }
  const expected = ['Receive', 'Review', 'Approve', 'Review', 'Archive']
  assert.deepEqual(processDiagrams(item).current.map(step => step.title), expected)
  const context = buildReportContext({ opportunities: [item], validations: [], roadmap: [], staleDependencies: [], numericClaims: [] })
  assert.deepEqual(context.solutionDetail[0].activities, expected)
  assert.deepEqual(processDiagrams(context.solutionDetail[0]).current.map(step => step.title), expected)
  assert.deepEqual(orderedActivityNames([], item.provenance.activitySequence), [])
})

test('current swimlanes preserve repeated recorded activities, showing only inferred assignments and friction', () => {
  const plan = processDiagrams({
    title: 'Triage',
    activities: ['Shared mailbox', 'Manual review', 'Open case', 'Manual review'],
  })
  assert.deepEqual(
    plan.current.map((item) => item.lane),
    ['Systems', 'People', 'Unassigned', 'People'],
  )
  assert.equal(plan.current[0].basis, 'inferred')
  assert.equal(plan.current[1].friction, true)
  assert.equal(plan.current[2].basis, 'recorded')
  assert.equal(plan.current[3].title, 'Manual review')
})

test('AI proposal includes operator handoff before writeback and keeps proposed controls separate', () => {
  const plan = processDiagrams({
    title: 'Invoice checks',
    solutionRationale: '[Option: ai_assisted] Review extracts',
    systems: ['Accounting'],
    solutionControls: ['Supervisor confirms amount'],
  })
  assert.deepEqual(plan.current, [])
  assert.deepEqual(
    plan.proposed.map((item) => item.lane),
    ['Systems', 'Automation', 'AI', 'People', 'Systems'],
  )
  assert.equal(plan.proposed.at(-2)?.review, true)
  assert.deepEqual(plan.systems, ['Accounting'])
  assert.equal(
    plan.proposed.every((item) => item.basis === 'proposed'),
    true,
  )
  assert.deepEqual(plan.controls, ['Supervisor confirms amount'])
  assert.ok(plan.controlPrompts.length)
})

test('declined and no-intervention cases never propose deployment even with an earlier AI choice', () => {
  for (const item of [
    { priorityBand: 'do_not_pursue' },
    { status: 'rejected' },
    { status: 'deferred' },
    { latestDecision: 'defer' },
    { latestDecision: 'reject' },
    { solutionRationale: '[Option: none]' },
  ]) {
    const plan = processDiagrams({ title: 'Invoice', solutionRationale: '[Option: agent]', ...item })
    assert.equal(plan.choice.id, 'none')
    assert.equal(plan.proposed.length, 0)
    assert.equal(plan.usesAI, false)
    assert.equal(plan.usesAutomation, false)
  }
})

test('current applications and recorded constraints influence generated architecture', () => {
  const existing = processDiagrams({ title: 'Invoice' }, [], { technologyLandscape: 'Business Central' })
  assert.equal(existing.choice.id, 'existing')
  assert.equal(existing.usesAI, false)
  const restricted = processDiagrams({ title: 'Invoice' }, [], { businessConstraints: ['No AI'] })
  assert.equal(restricted.usesAI, false)
  assert.equal(restricted.controls.length, 0)
})
