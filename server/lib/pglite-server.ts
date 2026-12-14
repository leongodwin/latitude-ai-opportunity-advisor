import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const PGDATA_PATH = process.env.PGLITE_DATA_DIR ?? './pgdata-latitude'
const PGHOST = '127.0.0.1'
const PGPORT = Number(process.env.PGLITE_PORT ?? 54329)

export async function startEmbeddedPostgres(): Promise<string> {
  const db = await PGlite.create(PGDATA_PATH, {
    extensions: { citext, pgcrypto },
  })
  const server = new PGLiteSocketServer({ db, host: PGHOST, port: PGPORT })
  await server.start()

  const stop = async () => {
    await server.stop()
    await db.close()
  }
  process.once('SIGINT', () => void stop())
  process.once('SIGTERM', () => void stop())

  console.log(`Embedded Postgres (PGlite) listening on ${PGHOST}:${PGPORT}`)
  return `postgres://latitude:latitude@${PGHOST}:${PGPORT}/latitude`
}
