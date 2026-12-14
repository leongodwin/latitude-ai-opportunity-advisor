import pg from 'pg'

export interface Queryable {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<pg.QueryResult<R>>
}

// The transaction pooler (port 6543) cannot keep session-level settings, so the
// private-schema search path is re-applied on every acquired connection.
function resolveDatabaseUrl(): string {
  const raw = Deno.env.get('SUPABASE_DB_URL') ?? ''
  if (!raw) throw new Error('SUPABASE_DB_URL is not configured')
  const url = new URL(raw)
  if (url.port === '6543') url.port = '5432'
  return url.toString()
}

type Client = pg.PoolClient

class LatitudePool {
  private inner: pg.Pool

  constructor() {
    this.inner = new pg.Pool({
      connectionString: resolveDatabaseUrl(),
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: { rejectUnauthorized: false },
      options: '-c search_path=latitude,extensions',
    })
    this.inner.on('error', (error) => {
      console.error('Unexpected PostgreSQL pool error', error)
    })
    this.inner.on('connect', (client) => {
      void client.query('SET search_path TO latitude, extensions')
    })
  }

  async query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<pg.QueryResult<R>> {
    return this.inner.query<R>(text, values as unknown[])
  }

  async connect(): Promise<Client> {
    const client = await this.inner.connect()
    try {
      await client.query('SET search_path TO latitude, extensions')
    } catch (error) {
      client.release()
      throw error
    }
    return client
  }
}

export const pool = new LatitudePool()

export async function withTransaction<T>(
  operation: (client: Queryable) => Promise<T>,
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
