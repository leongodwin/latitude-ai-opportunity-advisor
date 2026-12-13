import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultProcessStarterPack,
  planStarterPackActivities,
} from './process-starter-pack'

test('default process starter pack is a reviewable route seed', () => {
  assert.equal(defaultProcessStarterPack.functionName, 'Finance')
  assert.equal(defaultProcessStarterPack.processName, 'Accounts payable')
  assert.ok(defaultProcessStarterPack.activities.length >= 2)
  assert.ok(defaultProcessStarterPack.evidencePrompts.length >= 1)
})

test('creates only activities that are not already present, case-insensitively', () => {
  const plan = planStarterPackActivities(
    [
      { name: 'Receive invoice', description: 'Shared mailbox intake' },
      { name: 'validate supplier details' },
      { name: 'Match to purchase order' },
    ],
    [{ id: 'a1', name: 'Validate Supplier Details' }],
  )

  assert.equal(plan.alreadyPresent, 1)
  assert.deepEqual(plan.toCreate.map((item) => item.name), [
    'Receive invoice',
    'Match to purchase order',
  ])
})

test('de-duplicates repeated activity names within the same request', () => {
  const plan = planStarterPackActivities(
    [{ name: 'Receive invoice' }, { name: 'receive invoice' }],
    [],
  )

  assert.equal(plan.toCreate.length, 1)
  assert.equal(plan.alreadyPresent, 0)
})

test('new activities keep the supplied order and append to the last existing position', () => {
  const steps = defaultProcessStarterPack.activities
  const fresh = planStarterPackActivities(steps, [])
  assert.deepEqual(fresh.toCreate.map(item => item.sortOrder), [1, 2, 3, 4])
  assert.deepEqual(fresh.toCreate.map(item => item.name), steps.map(item => item.name))
  const extended = planStarterPackActivities([steps[0], steps[1], steps[1], steps[2], steps[3]], [
    { id: 'first', name: steps[0].name, sortOrder: 20 },
    { id: 'earlier', name: 'Request received', sortOrder: 5 },
  ])
  assert.deepEqual(extended.toCreate.map(item => item.sortOrder), [21, 22, 23])
  assert.equal(extended.alreadyPresent, 1)
})

test('ignores blank activity names', () => {
  const plan = planStarterPackActivities([{ name: '   ' }], [])
  assert.deepEqual(plan.toCreate, [])
  assert.equal(plan.alreadyPresent, 0)
})

test('applying the same starter pack twice creates nothing new the second time', () => {
  const requested = [{ name: 'Receive invoice' }, { name: 'Extract invoice information' }]
  const firstPass = planStarterPackActivities(requested, [])
  assert.equal(firstPass.toCreate.length, 2)

  const secondPass = planStarterPackActivities(
    requested,
    firstPass.toCreate.map((item, index) => ({ id: `id-${index}`, name: item.name })),
  )
  assert.equal(secondPass.toCreate.length, 0)
  assert.equal(secondPass.alreadyPresent, 2)
})
