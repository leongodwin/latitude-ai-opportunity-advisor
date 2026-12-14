import test from 'node:test'
import assert from 'node:assert/strict'
import { opportunityWrites, changedReads, sharedReads, viewReads } from '../../src/lib/workspaceReads'

const org = '/api/organisations/north'
const scope = org + '/assessments/pilot'

test('concurrent GETs share work, but later reads and different paths are fresh', async () => {
  const requests = sharedReads()
  let starts = 0
  const load = async () => ++starts
  const results = await Promise.all([
    requests.get(scope, load), requests.get(scope, load),
    requests.get(scope + '?page=2', load), requests.get(org, load),
  ])
  assert.deepEqual(results, [1, 1, 2, 3])
  assert.equal(await requests.get(scope, load), 4)
})

test('a late response cannot displace the newer request after invalidation', async () => {
  const requests = sharedReads()
  let first!: (value: number) => void
  let next!: (value: number) => void
  const old = requests.get(scope, () => new Promise<number>(resolve => { first = resolve }))
  requests.clear()
  const current = requests.get(scope, () => new Promise<number>(resolve => { next = resolve }))
  first(1)
  await old
  assert.equal(requests.get(scope, async () => 3), current)
  next(2)
  assert.equal(await current, 2)
})

test('the decision view rechecks only affected reads and releases failed reads for retry', async () => {
  const view = viewReads(scope)
  const requested: string[] = []
  async function render() {
    requested.length = 0
    const keys = ['opportunities', 'validations', 'roadmap', 'source-artifacts', 'numeric-claims', 'governance-decisions', 'cockpit']
    await Promise.all(keys.map(key => view.read(key, async () => requested.push(key))))
    return requested.slice()
  }
  assert.equal((await render()).length, 7)
  assert.deepEqual(await render(), [])
  view.invalidate(scope + '/inbox/sources')
  assert.deepEqual(await render(), ['source-artifacts'])
  view.invalidate(scope + '/inbox/apply')
  assert.deepEqual(await render(), ['opportunities', 'validations', 'cockpit'])
  view.invalidate(scope + '/interviews/abc/answer')
  assert.deepEqual(await render(), ['validations', 'source-artifacts', 'cockpit'])
  view.invalidate(scope + '/governance-decisions')
  assert.deepEqual(await render(), ['opportunities', 'governance-decisions', 'cockpit'])
  view.invalidate(scope + '/delivery/programme')
  assert.deepEqual(await render(), ['roadmap', 'cockpit'])
  view.invalidate(scope + '/opportunities/123')
  await assert.rejects(view.read('opportunities', async () => { throw new Error('offline') }))
  assert.deepEqual(await render(), ['opportunities', 'cockpit'])
})

test('unrelated scopes stay isolated and unknown writes fail safe', () => {
  assert.deepEqual(changedReads(scope, scope + '2/opportunities'), [])
  assert.deepEqual(changedReads(scope, '/api/organisations/south/assessments/pilot/roadmap'), [])
  assert.deepEqual(changedReads(scope, scope + '/interviews'), ['interviews'])
  assert.ok(changedReads(scope, org + '/knowledge/123').includes('knowledge'))
  assert.ok(changedReads(scope, scope + '/validations/123/attest').includes('progress'))
  assert.equal(changedReads(scope, scope + '/new-route'), 'all')
  assert.equal(changedReads(scope, scope), 'all')
})

test('decision reads wait for the latest case save without blocking other assessments', async () => {
  const writes = opportunityWrites()
  let finish!: () => void
  let version = 3
  const save = writes.track(scope + '/opportunities/a', new Promise<void>(resolve => {
    finish = () => { version++; resolve() }
  }))
  const read = (path: string) => writes.beforeRead(path, async () => version)
  const decision = read(scope + '/opportunities')
  assert.equal(await read(org + '/assessments/other/opportunities'), 3)
  finish()
  await save
  assert.equal(await decision, 4)
})

test('a rejected write releases the decision read and still reports the error', async () => {
  const writes = opportunityWrites()
  const save = writes.track(scope + '/opportunities/b', Promise.reject(new Error('conflict')))
  const read = writes.beforeRead(scope + '/cockpit', async () => 'latest')
  await assert.rejects(save, /conflict/)
  assert.equal(await read, 'latest')
})
