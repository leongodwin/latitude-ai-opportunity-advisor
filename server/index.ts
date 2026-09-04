import { createServer } from 'node:http'
import { createApp } from './app'
import { config } from './config'
import { pool } from './db'
import { reclaimExpiredReportJobs } from './services/report-jobs'

const server = createServer(createApp())

server.listen(config.port, '0.0.0.0', () => {
  console.log(`Latitude API listening on port ${config.port}`)
  reclaimExpiredReportJobs().catch((err) => {
    console.error('Failed to reclaim expired report jobs on startup', err)
  })
})

async function shutdown(signal: string) {
  console.log(`${signal} received; closing server`)
  server.close(async (error) => {
    await pool.end()
    if (error) {
      console.error('Server shutdown failed', error)
      process.exitCode = 1
    }
  })
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))
