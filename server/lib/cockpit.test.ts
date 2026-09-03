import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAssessmentCockpit } from './cockpit'

const passingGates = [
  { id: 'opportunities', label: 'Opportunity selected', passed: true, detail: 'ok' },
  { id: 'evidence', label: 'Evidence linked', passed: true, detail: 'ok' },
]

test('reports no blockers and light effort when everything is caught up', () => {
  const result = buildAssessmentCockpit({
    progress: { progress: 90, readiness: 'decision_ready' },
    readiness: { ready: true, gates: passingGates },
    opportunityCount: 3,
    preparationTasks: [{ status: 'complete', dueDate: null }],
    decisionAsks: [],
    today: '2026-01-01',
  })

  assert.equal(result.blockers.length, 0)
  assert.equal(result.effortRemaining.level, 'none')
  assert.deepEqual(result.nextActions, [
    'Every gate has passed. Record a governance decision in the Decision Room.',
  ])
})

test('surfaces failing gates and open work as blockers and next actions', () => {
  const result = buildAssessmentCockpit({
    progress: { progress: 40, readiness: 'building' },
    readiness: {
      ready: false,
      gates: [
        { id: 'ownership', label: 'Owners assigned', passed: false, detail: 'Assign an owner to every opportunity' },
        ...passingGates,
      ],
    },
    opportunityCount: 2,
    preparationTasks: [
      { status: 'open', dueDate: '2025-12-01' },
      { status: 'in_progress', dueDate: null },
    ],
    decisionAsks: [{ status: 'open', dueDate: '2025-11-01' }],
    today: '2026-01-01',
  })

  assert.equal(result.gatesPassed, 2)
  assert.equal(result.gatesTotal, 3)
  assert.equal(result.blockers.some((blocker) => blocker.id === 'ownership'), true)
  assert.equal(result.blockers.some((blocker) => blocker.id === 'preparation_overdue'), true)
  assert.equal(result.blockers.some((blocker) => blocker.id === 'decision_asks_overdue'), true)
  assert.equal(result.preparation.openTasks, 2)
  assert.equal(result.preparation.overdueTasks, 1)
  assert.equal(result.preparation.nextDueDate, '2025-11-01')
  assert.equal(result.effortRemaining.level, 'moderate')
  assert.equal(result.nextActions[0], 'Assign an owner to every opportunity')
})

test('scales effort remaining with the number of open items', () => {
  const manyGates = Array.from({ length: 6 }, (_, index) => ({
    id: `gate-${index}`,
    label: `Gate ${index}`,
    passed: false,
    detail: `Resolve gate ${index}`,
  }))
  const result = buildAssessmentCockpit({
    progress: { progress: 10, readiness: 'not_started' },
    readiness: { ready: false, gates: manyGates },
    opportunityCount: 1,
    preparationTasks: [],
    decisionAsks: [],
    today: '2026-01-01',
  })
  assert.equal(result.effortRemaining.level, 'substantial')
  assert.equal(result.effortRemaining.openItems, 6)
})
