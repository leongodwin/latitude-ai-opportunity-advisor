import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from './config'
import { pool } from './db'

const migrationDirectory = fileURLToPath(
  new URL('./migrations', import.meta.url),
)

export async function runMigrations(options?: { closePool?: boolean }) {
  const closePool = options?.closePool ?? true
  if (closePool && config.databaseUrl === 'embedded-pglite') {
    throw new Error('Preview migrations run inside npm run dev. Set DATABASE_URL for standalone migration.')
  }
  const client = await pool.connect()
  try {
    if (config.databaseSchema === 'latitude') {
      // Only use a dedicated schema. Never fall through to the extensions schema.
      await client.query('CREATE SCHEMA IF NOT EXISTS latitude')
      await client.query('REVOKE ALL ON SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role')
      const result = await client.query('SELECT current_schema() AS name')
      if (result.rows[0]?.name !== 'latitude') throw new Error('Missing private Latitude schema')
      for (const extension of ['citext', 'pgcrypto']) {
        await client.query(`CREATE EXTENSION IF NOT EXISTS ${extension} WITH SCHEMA extensions`)
      }
    }
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const files = (await readdir(migrationDirectory))
      .filter((file) => file.endsWith('.sql'))
      .sort()

    for (const filename of files) {
      const exists = await client.query<{ filename: string }>(
        'SELECT filename FROM schema_migrations WHERE filename = $1',
        [filename],
      )
      if (exists.rowCount) continue

      const sql = await readFile(join(migrationDirectory, filename), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1)',
          [filename],
        )
        await client.query('COMMIT')
        console.log(`Applied migration ${filename}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
    if (config.databaseSchema === 'latitude') {
      // The API owns its tables. No direct client access, even if the schema is later exposed.
      await client.query(`
        REVOKE ALL ON ALL TABLES IN SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
        REVOKE ALL ON ALL FUNCTIONS IN SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
        DO $rls$ DECLARE obj record;
        BEGIN
          FOR obj IN SELECT tablename FROM pg_tables WHERE schemaname = 'latitude' LOOP
            EXECUTE format('ALTER TABLE latitude.%I ENABLE ROW LEVEL SECURITY', obj.tablename);
          END LOOP;
        END $rls$;
      `)
    }
  } finally {
    client.release()
    if (closePool) {
      await pool.end()
    }
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() ?? '')

if (isDirectRun) {
  runMigrations().catch((error) => {
    console.error('Migration failed', error)
    process.exitCode = 1
  })
}
