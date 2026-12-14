import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg'
import { config } from './config'

export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<R>>
}

export let pool = new Pool({
  connectionString:
    config.databaseUrl !== 'embedded-pglite'
      ? config.databaseUrl
      : undefined,
  options: config.databaseSchema === 'latitude' ? '-c search_path=latitude,extensions' : undefined,
  max: config.databaseSchema === 'latitude' ? 5 : 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: config.nodeEnv === 'production' ? { rejectUnauthorized: true, ca: config.databaseCa } : false,
})

export function recreatePoolWithConnectionString(connectionString: string) {
  const oldPool = pool
  pool = new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: config.nodeEnv === 'production' ? { rejectUnauthorized: true, ca: config.databaseCa } : false,
  })
  attachPoolErrorHandler(pool)
  void oldPool.end().catch(() => undefined)
}

function attachPoolErrorHandler(target: Pool) {
  target.on('error', (error) => {
    console.error('Unexpected PostgreSQL pool error', error)
  })
}
attachPoolErrorHandler(pool)

export async function withTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await operation(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
