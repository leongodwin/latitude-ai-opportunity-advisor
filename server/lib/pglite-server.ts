import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { Duplex } from 'node:stream'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

const PGDATA_PATH = process.env.PGLITE_DATA_DIR ?? './.tmp/bolt-preview/pgdata'
let embedded: PGlite | undefined

// pg normally sends protocol messages over TCP. In a WebContainer pass them
// straight to the WASM engine so the preview never needs a second listening port.
class PreviewStream extends Duplex {
  constructor(private readonly db: PGlite) { super() }
  connect() { queueMicrotask(() => this.emit('connect')) }
  setNoDelay() { return this }
  setKeepAlive() { return this }
  ref() { return this }
  unref() { return this }
  _read() { /* Responses arrive when pg writes a query. */ }
  _write(chunk: Buffer, _: BufferEncoding, done: (err?: Error | null) => void) {
    // Terminate closes the client stream, while the engine lives until preview shutdown.
    if (chunk.length === 5 && chunk[0] === 0x58) {
      this.push(null)
      done()
      return
    }
    this.db.runExclusive(() => this.db.execProtocolRawStream(chunk, {
      onRawData: bytes => { this.push(Buffer.from(bytes)) },
    })).then(() => done(), done)
  }
  _final(done: () => void) {
    this.push(null)
    done()
  }
}

export async function startEmbeddedPostgres() {
  await mkdir(dirname(PGDATA_PATH), { recursive: true })
  const db = await PGlite.create(PGDATA_PATH, { extensions: { citext, pgcrypto } })
  embedded = db
  console.log('Latitude embedded preview database ready')
  return () => new PreviewStream(db)
}

export async function closeEmbeddedPostgres() {
  await embedded?.close()
  embedded = undefined
}
