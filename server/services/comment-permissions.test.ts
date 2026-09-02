import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canUpdateCommentStatus } from './comment-permissions'

test('participants can resolve and reopen their own comments', () => {
  assert.equal(
    canUpdateCommentStatus('participant', 'participant-user', 'participant-user'),
    true,
  )
})

test('participants cannot change another author comment status', () => {
  assert.equal(
    canUpdateCommentStatus('participant', 'owner-user', 'participant-user'),
    false,
  )
})

test('assessment editors can change any comment status', () => {
  for (const role of ['owner', 'admin', 'consultant'] as const) {
    assert.equal(canUpdateCommentStatus(role, 'participant-user', 'editor-user'), true)
  }
})
