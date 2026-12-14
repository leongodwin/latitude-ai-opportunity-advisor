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
    process.env.DATABASE_URL && process.env.DATABASE_URL !== 'embedded-pglite'
      ? process.env.DATABASE_URL
      : undefined,
  max: 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: config.nodeEnv === 'production' ? { rejectUnauthorized: true } : false,
})

export function recreatePoolWithConnectionString(connectionString: string) {
  const oldPool = pool
  pool = new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: config.nodeEnv === 'production' ? { rejectUnauthorized: true } : false,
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
