import { createServer } from 'node:http'
import { createApp } from './app'
import { config } from './config'
import { pool, recreatePoolWithConnectionString } from './db'
import { runMigrations } from './migrate'
import { closeEmbeddedPostgres, startEmbeddedPostgres } from './lib/pglite-server'
import { reclaimExpiredReportJobs } from './services/report-jobs'
import { refreshWatchedPacks } from './services/working-pack'

const server = createServer(createApp())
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

async function bootstrap() {
  if (config.databaseUrl === 'embedded-pglite') {
    const embeddedUrl = await startEmbeddedPostgres()
    recreatePoolWithConnectionString(embeddedUrl)
  }
  await runMigrations({ closePool: false })

  server.listen(config.port, '0.0.0.0', () => {
    console.log(`Latitude API listening on port ${config.port}`)
    reclaimExpiredReportJobs().catch((err) => {
      console.error('Failed to reclaim expired report jobs on startup', err)
    })
  })
}

void bootstrap().catch((error) => {
  console.error('Server bootstrap failed', error)
  process.exit(1)
})

async function shutdown(signal: string) {
  clearInterval(refreshTimer)
  console.log(`${signal} received; closing server`)
  server.close(async (error) => {
    await pool.end()
    await closeEmbeddedPostgres()
    if (error) {
      console.error('Server shutdown failed', error)
      process.exitCode = 1
    }
  })
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))
