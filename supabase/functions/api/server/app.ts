import cookieParser from 'cookie-parser'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import pino from 'pino'
import pinoHttp from 'pino-http'
import { config } from './config.ts'
import { pool } from './db.ts'
import { errorHandler, asyncHandler, allowAppOrigin, requireTrustedOrigin } from './lib/http.ts'
import { assistantRouter } from './routes/assistant.ts'
import { assessmentRouter } from './routes/assessments.ts'
import { advisorRouter } from './routes/advisor.ts'
import { acceleratorRouter } from './routes/accelerators.ts'
import { authRouter } from './routes/auth.ts'
import { collaborationRouter } from './routes/collaboration.ts'
import { deliveryRouter } from './routes/delivery.ts'
import { discoveryRouter } from './routes/discovery.ts'
import { integrationRouter } from './routes/integrations.ts'
import { knowledgeRouter } from './routes/knowledge.ts'
import { organisationRouter } from './routes/organisations.ts'
import { reportRouter } from './routes/reports.ts'
import { telemetryRouter } from './routes/telemetry.ts'
import { trustRouter } from './routes/trust.ts'
import { inboxRouter } from './routes/inbox.ts'
import { interviewsRouter } from './routes/interviews.ts'

export function createApp() {
  const app = express()
  const logger = pino({
    level: config.logLevel,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
  })

  app.set('trust proxy', config.trustProxy)
  app.disable('x-powered-by')
  app.use(pinoHttp({ logger }))
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  )
  app.use(allowAppOrigin)
  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 240,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        error: {
          code: 'rate_limited',
          message: 'Too many requests. Wait one minute, then try again.',
        },
      },
    }),
  )
  app.use(requireTrustedOrigin)

  app.get(
    '/api/health',
    asyncHandler(async (_request, response) => {
      await pool.query('SELECT 1')
      response.json({ status: 'ok' })
    }),
  )
  app.use('/api/auth', authRouter)
  app.use('/api', organisationRouter)
  app.use('/api', inboxRouter)
  app.use('/api', interviewsRouter)
  app.use('/api', assistantRouter)
  app.use('/api', acceleratorRouter)
  app.use('/api', assessmentRouter)
  app.use('/api', knowledgeRouter)
  app.use('/api', collaborationRouter)
  app.use('/api', deliveryRouter)
  app.use('/api', discoveryRouter)
  app.use('/api', advisorRouter)
  app.use('/api', reportRouter)
  app.use('/api', integrationRouter)
  app.use('/api', telemetryRouter)
  app.use('/api', trustRouter)

  app.use('/api/*path', (_request, response) => {
    response.status(404).json({
      error: { code: 'not_found', message: 'API route not found' },
    })
  })
  app.use(errorHandler)

  return app
}
