import assert from 'node:assert/strict'
import test from 'node:test'
import { apiRequest, activitySnapshot, registerOpenDraft } from '../../src/lib/api'

test('a save elsewhere cannot hide an unsaved draft or a conflicting edit', async () => {
  const release = registerOpenDraft()
  const conflict = registerOpenDraft(true)
  assert.equal(activitySnapshot().status,'conflict')
  conflict()
  assert.equal(activitySnapshot().status,'dirty')
  const fetch = globalThis.fetch
  try {
    globalThis.fetch=async()=>new Response(null,{status:204})
    await apiRequest('/test',{method:'PATCH'})
    assert.equal(activitySnapshot().status,'dirty')
    release()
    assert.equal(activitySnapshot().status,'saved')
    globalThis.fetch=async()=>new Response(null,{status:404})
    await assert.rejects(apiRequest('/test'))
    assert.equal(activitySnapshot().status,'saved')
  }finally{
    globalThis.fetch=fetch
    release()
  }
})
