import { createServer } from 'node:http'
import { basename } from 'node:path'
import { createApp } from './app'
import { config } from './config'
import { pool, recreatePoolWithConnectionString } from './db'
import { runMigrations } from './migrate'
import { closeEmbeddedPostgres, startEmbeddedPostgres } from './lib/pglite-server'
import { reclaimExpiredReportJobs } from './services/report-jobs'
import { refreshWatchedPacks } from './services/working-pack'

const application = createApp()
const server = createServer(application)
let refreshing = false
const refreshTimer = setInterval(async () => {
  if (refreshing) return
  refreshing = true
  try {
    await refreshWatchedPacks()
  } catch (error) {
    console.error('Could not check for pack changes', error)
  } finally {
    refreshing = false
  }
}, 30_000)
refreshTimer.unref()

export async function startApplication(options: { listen?: boolean } = {}) {
  if (config.databaseUrl === 'embedded-pglite') {
    const embeddedUrl = await startEmbeddedPostgres()
    recreatePoolWithConnectionString(embeddedUrl)
  }
  if (config.nodeEnv !== 'production') await runMigrations({ closePool: false })
  else {
    const { rows } = await pool.query('SELECT current_schema() AS name')
    if (rows[0]?.name !== config.databaseSchema) throw new Error('Unexpected application schema')
    await pool.query('SELECT 1 FROM assessment_assistant_turns LIMIT 0')
  }

  if (options.listen !== false) {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(config.port, '0.0.0.0', () => {
        server.removeListener('error', reject)
        console.log(`Latitude API listening on port ${config.port}`)
        resolve()
      })
    })
  }
  reclaimExpiredReportJobs().catch((err) => {
    console.error('Failed to reclaim expired report jobs on startup', err)
  })
  return application
}

if (['index.ts', 'index.js'].includes(basename(process.argv[1] ?? ''))) {
  void startApplication().catch((error) => {
    console.error('Server bootstrap failed', error)
    process.exit(1)
  })
}

export async function closeApplication() {
  clearInterval(refreshTimer)
  if (server.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
      server.closeIdleConnections()
    })
  }
  await pool.end()
  await closeEmbeddedPostgres()
}

if (['index.ts', 'index.js'].includes(basename(process.argv[1] ?? ''))) {
  process.once('SIGINT', () => void closeApplication())
  process.once('SIGTERM', () => void closeApplication())
}
