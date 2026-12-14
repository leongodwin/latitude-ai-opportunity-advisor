import assert from 'node:assert/strict'
import test from 'node:test'
import { shouldReloadAssets } from '../../src/lib/deploymentRecovery'

const expired = 'TypeError: Failed to fetch dynamically imported module: /assets/Workspace-old.js'
function tab() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
}

test('an expired deployment reloads once and cannot cause a reload loop', () => {
  const storage = tab()
  assert.equal(shouldReloadAssets(expired, false, storage, 100), true)
  assert.equal(shouldReloadAssets(expired, false, storage, 150), false)
  assert.equal(shouldReloadAssets('Unable to preload CSS for /assets/a.css', false, storage, 60200), true)
})
test('drafts, failed saves, unrelated errors and blocked storage prevent automatic reload', () => {
  assert.equal(shouldReloadAssets(expired, true, tab()), false)
  assert.equal(shouldReloadAssets('Cannot read properties of undefined', false, tab()), false)
  assert.equal(shouldReloadAssets(expired, false, { ...tab(), setItem() { throw Error() } }), false)
})
