import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createSessionToken,
  hashIpAddress,
  hashPassword,
  hashToken,
  verifyPassword,
} from './security'

test('passwords use a verifiable one-way Argon2id hash', async () => {
  const password = 'correct horse battery staple'
  const hash = await hashPassword(password)

  assert.match(hash, /^\$argon2id\$/)
  assert.equal(await verifyPassword(hash, password), true)
  assert.equal(await verifyPassword(hash, 'wrong password'), false)
})

test('session tokens are random and persisted only as deterministic hashes', () => {
  const first = createSessionToken()
  const second = createSessionToken()

  assert.notEqual(first, second)
  assert.equal(hashToken(first), hashToken(first))
  assert.notEqual(hashToken(first), first)
})

test('IP addresses are pseudonymised with a keyed hash', () => {
  const secret = 'a-development-secret-that-is-long-enough'
  assert.equal(hashIpAddress(undefined, secret), null)
  assert.equal(hashIpAddress('127.0.0.1', secret), hashIpAddress('127.0.0.1', secret))
  assert.notEqual(hashIpAddress('127.0.0.1', secret), hashIpAddress('127.0.0.2', secret))
})
