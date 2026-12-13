import test from 'node:test'
import assert from 'node:assert/strict'
import { day, programmeTimeline, measureComparison, pilotMilestones } from './programme'

const pilot = {
  id: 'a',
  title: 'Invoice review',
  status: 'draft',
  ownerUserId: 'owner',
  startDate: '2028-02-28',
  targetDate: '2028-03-01',
  sequence: 1,
}

test('schedule handles leap days, dependency order, overlaps and absent dependencies', () => {
  const delivery = {
    ...pilot,
    id: 'b',
    title: 'Launch',
    sequence: 2,
    startDate: '2028-02-29',
    targetDate: '2028-03-03',
    dependencyIds: ['a', 'missing'],
  }
  const { rows, first, last } = programmeTimeline([delivery, pilot])
  assert.equal(first, day('2028-02-28'))
  assert.equal(last, day('2028-03-03'))
  assert.equal(rows[0].end, 50)
  assert.equal(rows[1].start, 25)
  assert.deepEqual(rows[0].dependents, ['b'])
  assert.deepEqual(rows[1].overlaps, ['Invoice review'])
  assert.deepEqual(rows[1].gaps, ['Starts before Invoice review is due', 'Missing dependency'])
})

test('invalid, missing and cancelled dates never imply a delivery duration', () => {
  const invalid = { ...pilot, id: 'b', startDate: '2028-04-01' }
  const cancelled = { ...pilot, id: 'c', status: 'cancelled', targetDate: '2037-03-04' }
  const timeline = programmeTimeline([{ ...pilot, startDate: null }, invalid, cancelled])
  assert.equal(timeline.first, timeline.last)
  assert.equal(timeline.rows[0].end, 50)
  assert.equal(timeline.rows[1].end, null)
  assert.equal(timeline.rows[2].end, null)
  assert.equal(day('2027-02-29'), null)
  assert.equal(day('2028-02-29T00:00:00.000Z'), day('2028-02-29'))
  assert.equal(programmeTimeline([]).first, null)
})

test('cycles and unavailable owners are flagged without inventing dates', () => {
  const a = { ...pilot, ownerUserId: null, dependencyIds: ['b'] }
  const b = { ...pilot, id: 'b', dependencyIds: ['a'] }
  const rows = programmeTimeline([a, b]).rows
  assert.ok(rows.every((row) => row.gaps.includes('Dependency cycle')))
  assert.ok(rows[0].gaps.includes('Owner missing'))
})

test('only supported milestones are shown and outdated proposal dates are flagged', () => {
  const plan = {
    ...pilot,
    review: '2028-04-01',
    milestones: [{ date: '2028-02-29', label: 'Check data' }, { date: '2028-02-31', label: 'Invalid' }, null],
  }
  const data = { ...pilot, version: 1, provenance: { source: 'delivery_programme', plan } }
  assert.equal(pilotMilestones(data)?.milestones.length, 2)
  assert.equal(pilotMilestones(data)?.changed, false)
  assert.equal(pilotMilestones({ ...data, startDate: '2028-03-01' })?.changed, true)
  assert.equal(pilotMilestones({ ...data, provenance: {} }), null)
})

test('numeric comparisons keep negative and zero results, units and direction', () => {
  const measure = {
    measure: 'Change',
    unit: '%',
    baseline: '10%',
    target: '0',
    observed: '-10',
    observedOn: '2025-03-01',
    sourceArtifactId: 'active-source',
    direction: 'lower' as const,
  }
  const comparison = measureComparison(measure)
  assert.equal(comparison.achieved, true)
  assert.equal(comparison.zero, 50)
  assert.deepEqual(
    comparison.fields.map((field) => field.position),
    [100, 50, 0],
  )
  assert.equal(measureComparison({ ...measure, direction: 'higher' }).achieved, false)
  assert.equal(measureComparison({ ...measure, observed: '0', direction: 'exact' }).achieved, true)
  for (const patch of [
    { sourceArtifactId: undefined },
    { observedOn: '2099-01-01' },
    { baselineOn: '2025-03-02' },
    { observed: '' },
    { unit: '' },
    { direction: undefined },
    { observedOn: null },
    { observed: 'Unclear' },
  ]) {
    assert.equal(measureComparison({ ...measure, ...patch }).achieved, null)
  }
})
