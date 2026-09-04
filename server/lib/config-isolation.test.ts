import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

function providerConfigured(nodeEnv: 'test' | 'development') {
  const result = spawnSync(process.execPath, [
    '--import', 'tsx', '--input-type=module', '-e',
    "const {config}=await import('./server/config.ts'); console.log(JSON.stringify({enabled:config.openRouter!==null}));",
  ], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      DATABASE_URL: 'postgresql://localhost/latitude_config_test',
      APP_ORIGIN: 'http://localhost:5174',
      IP_HASH_SECRET: 'synthetic-configuration-test-secret-only',
      OPENROUTER_API_KEY: 'synthetic-key-that-must-never-be-used',
      OPENROUTER_MODEL: 'synthetic/test-model',
    },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  const parsed: unknown = JSON.parse(result.stdout.trim())
  assert.ok(typeof parsed === 'object' && parsed !== null && 'enabled' in parsed)
  return parsed.enabled
}

test('test mode cannot inherit a paid provider from worktree environment configuration', () => {
  assert.equal(providerConfigured('test'), false)
})

test('provider isolation leaves explicit development configuration unchanged without calling it', () => {
  assert.equal(providerConfigured('development'), true)
})
