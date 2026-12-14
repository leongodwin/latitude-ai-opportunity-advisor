import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'
import request from 'supertest'
import { allowAppOrigin, requireTrustedOrigin } from './http'
import { config } from '../config'
import { isLatitudeOrigin } from '../../supabase/functions/api/origins'
import { apiTransport, resolveApiOrigin } from '../../src/lib/apiTransport'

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

test('custom and Bolt sites use the same hosted session, assistant and export routes', async t => {
  const send = t.mock.method(globalThis, 'fetch', async () => new Response())
  for (const origin of ['https://latitude.graspai.co.uk', 'https://latitude-ai-opportun-uzcm.bolt.host']) {
    assert.equal(isLatitudeOrigin(origin), true)
    for (const path of ['/api/auth/me', '/api/assistant', '/api/reports/export']) {
      await apiTransport(path, {}, resolveApiOrigin(origin))
      const [url, options] = send.mock.calls.at(-1)!.arguments
      assert.equal(url, 'https://imlsmzmqyepojfzsemyh.supabase.co/functions/v1/api' + path)
      assert.equal(options?.credentials, 'include')
    }
  }
})

test('edge trusts exact origins only and local deployments retain their own API', () => {
  for (const origin of ['null', '', 'http://latitude.graspai.co.uk', 'https://latitude.graspai.co.uk.invalid',
    'https://latitude.graspai.co.uk:444', 'https://other.bolt.host', 'http://localhost:5173']) {
    assert.equal(isLatitudeOrigin(origin), false)
    assert.equal(resolveApiOrigin(origin), '')
  }
  assert.equal(isLatitudeOrigin(null), false)
  assert.equal(isLatitudeOrigin(undefined), false)
  assert.equal(isLatitudeOrigin('https://preview.example.org', 'https://preview.example.org'), true)
  assert.equal(resolveApiOrigin('http://localhost:5173', 'https://api.example.org/'), 'https://api.example.org')
})
