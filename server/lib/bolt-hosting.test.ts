import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'
import request from 'supertest'
import { allowAppOrigin, requireTrustedOrigin } from './http'
import { config } from '../config'
import { apiTransport } from '../../src/lib/apiTransport'

const app = express()
app.use(allowAppOrigin, requireTrustedOrigin)
app.post('/api/test', (_, response) => { response.sendStatus(204) })

test('Bolt API preflights allow only the configured frontend with credentials', async () => {
  await request(app).options('/api/test').set('Origin', config.appOrigin)
    .expect(204).expect('Access-Control-Allow-Origin', config.appOrigin)
    .expect('Access-Control-Allow-Credentials', 'true')
    .expect('Access-Control-Allow-Headers', 'Content-Type')
  const response = await request(app).options('/api/test').set('Origin', 'https://unknown.invalid')
  assert.equal(response.headers['access-control-allow-origin'], undefined)
  await request(app).post('/api/test').set('Origin', config.appOrigin).set('Sec-Fetch-Site', 'same-site').expect(204)
  await request(app).post('/api/test').set('Origin', 'https://unknown.invalid').set('Sec-Fetch-Site', 'same-site').expect(403)
  await request(app).post('/api/test').set('Origin', config.appOrigin).set('Sec-Fetch-Site', 'cross-site').expect(403)
})

test('Bolt JSON and binary requests use the same API transport and reject unsafe destinations', async t => {
  const send = t.mock.method(globalThis, 'fetch', async () => new Response())
  await apiTransport('/api/auth/me', {}, '')
  await apiTransport('/api/reports/export', { method: 'POST' }, 'https://api.example.org')
  assert.equal(send.mock.calls[0].arguments[1]?.credentials, 'same-origin')
  assert.equal(send.mock.calls[1].arguments[0], 'https://api.example.org/api/reports/export')
  assert.equal(send.mock.calls[1].arguments[1]?.credentials, 'include')
  await apiTransport('/api/auth/me', {}, 'https://example.supabase.co')
  assert.equal(send.mock.calls[2].arguments[0], 'https://example.supabase.co/functions/v1/api/api/auth/me')
  assert.equal(send.mock.calls[0].arguments[0], '/api/auth/me')
  assert.throws(() => apiTransport('//other.org/api/auth/me'))
  assert.throws(() => apiTransport('/api/auth/me', {}, 'http://api.example.org'))
  assert.throws(() => apiTransport('/api/auth/me', {}, 'https://token@api.example.org'))
})
