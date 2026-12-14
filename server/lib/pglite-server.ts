import { rename } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const PGDATA_PATH = process.env.PGLITE_DATA_DIR ?? './pgdata-latitude'
const PGHOST = '127.0.0.1'
const PGPORT = Number(process.env.PGLITE_PORT ?? 54329)

let stopEmbeddedPostgres: (() => Promise<void>) | null = null

async function createDatabase() {
  try {
    return await PGlite.create(PGDATA_PATH, {
      extensions: { citext, pgcrypto },
    })
  } catch (error) {
    const backupPath = `${PGDATA_PATH}.recovery-${Date.now()}`
    await rename(PGDATA_PATH, backupPath)
    console.warn(`Embedded database recovery created ${backupPath}`)
    return PGlite.create(PGDATA_PATH, {
      extensions: { citext, pgcrypto },
    }).catch(() => { throw error })
  }
}

export async function startEmbeddedPostgres(): Promise<string> {
  const db = await createDatabase()
  const server = new PGLiteSocketServer({ db, host: PGHOST, port: PGPORT })
  await server.start()

  stopEmbeddedPostgres = async () => {
    await server.stop()
    await db.close()
    stopEmbeddedPostgres = null
  }

  console.log(`Embedded Postgres (PGlite) listening on ${PGHOST}:${PGPORT}`)
  return `postgres://latitude:latitude@${PGHOST}:${PGPORT}/latitude`
}

export async function closeEmbeddedPostgres() {
  await stopEmbeddedPostgres?.()
}
