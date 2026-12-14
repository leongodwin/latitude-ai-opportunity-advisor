import assert from 'node:assert/strict'
import test from 'node:test'

test('private Supabase schema protects every migrated table and rejects direct client access', {
  skip: process.env.DATABASE_SCHEMA !== 'latitude' || !/\/latitude_\w*test\b/.test(process.env.DATABASE_URL ?? ''),
}, async t => {
  const { pool } = await import('../db')
  t.after(() => pool.end())
  const { rows } = await pool.query(`
    SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'latitude'
  `)
  assert.ok(rows.length >= 46)
  assert.ok(rows.every(row => row.rowsecurity))
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const access = await pool.query(`SELECT has_schema_privilege($1,'latitude','USAGE') AS allowed`, [role])
    assert.equal(access.rows[0].allowed, false)
  }
  const { rows: publicTables } = await pool.query(`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    AND tablename IN ('users', 'assessments', 'sessions', 'assessment_assistant_turns')
  `)
  assert.equal(publicTables.length, 0)
})
