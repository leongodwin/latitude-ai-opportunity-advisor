// Exercise the same Vite middleware that Bolt starts, using disposable synthetic data.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = await mkdtemp(join(tmpdir(), 'latitude-preview-'))
const email = randomUUID() + '@example.org'
const password = randomUUID()
Object.assign(process.env, {
  NODE_ENV: 'development', DATABASE_URL: '', DATABASE_SCHEMA: 'public', OPENROUTER_API_KEY: '',
  VITE_API_ORIGIN: '', PGLITE_DATA_DIR: join(root, 'pgdata'), PGLITE_PORT: '55469',
  LOG_LEVEL: 'error', APP_ORIGIN: 'http://localhost:5173',
})
try {
  for (const action of ['register', 'login']) {
    const server = await createServer({ server: { host: '127.0.0.1', port: 5186, strictPort: true } })
    try {
      await server.listen()
      const origin = 'http://127.0.0.1:5186'
      const result = await fetch(origin + '/api/auth/' + action, {
        method: 'POST',
        headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, displayName: 'Bolt tester', organisationName: 'Preview test' }),
      })
      assert.equal(result.status, action === 'register' ? 201 : 200, await result.text())
      const cookie = result.headers.get('set-cookie').split(';')[0]
      const me = await fetch(origin + '/api/auth/me', { headers: { cookie } })
      assert.equal((await me.json()).session.user.email, email)
      console.log(action, 'and session check passed')
    } finally {
      await server.close()
    }
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
