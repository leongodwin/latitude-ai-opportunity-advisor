import { createServer } from 'node:http'
import { createApp } from './app'
import { config } from './config'
import { pool } from './db'

const server = createServer(createApp())

server.listen(config.port, '0.0.0.0', () => {
  console.log(`Latitude API listening on port ${config.port}`)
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
