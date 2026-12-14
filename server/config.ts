import { config as loadEnvironment } from 'dotenv'
import { z } from 'zod'

loadEnvironment({ path: '.env.local', quiet: true })
loadEnvironment({ quiet: true })

const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true')

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL: z.string().optional(),
    DATABASE_SCHEMA: z.enum(['public', 'latitude']).default('public'),
    DATABASE_CA_CERT: z.string().optional(),
    APP_ORIGIN: z.string().url().optional(),
    SESSION_COOKIE_NAME: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('latitude_session'),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(14),
    IP_HASH_SECRET: z.string().min(32).optional(),
    TRUST_PROXY: booleanString,
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    OPENROUTER_API_KEY: z.preprocess(value => value === '' ? undefined : value, z.string().min(20).optional()),
    OPENROUTER_MODEL: z.string().min(2).optional(),
    OPENROUTER_FALLBACK_MODELS: z.string().optional(),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(45000).default(12000),
    OPENROUTER_TOTAL_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(30000),
  })
  .superRefine((value, context) => {
    // A synced Docker template in the in-browser Bolt runtime cannot reach a laptop database.
    if (!value.DATABASE_URL || (process.versions.webcontainer && value.NODE_ENV === 'development' &&
      value.DATABASE_URL === 'postgres://latitude:latitude@localhost:5432/latitude')) {
      value.DATABASE_URL = 'embedded-pglite'
    }
    if (value.NODE_ENV !== 'development' && value.DATABASE_URL === 'embedded-pglite') {
      context.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'A PostgreSQL connection is required outside preview' })
    }
    if (value.NODE_ENV === 'production' && value.DATABASE_URL !== 'embedded-pglite') {
      const url = z.string().url().safeParse(value.DATABASE_URL).success ? new URL(value.DATABASE_URL) : null
      if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
          [...url.searchParams.keys()].some(k => /^(ssl|options)/i.test(k))) {
        context.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'Use a PostgreSQL URL without SSL or options overrides' })
      }
    }
    if (value.NODE_ENV === 'production' && value.DATABASE_SCHEMA === 'public' &&
        /\.supabase\.(co|com)(:|\/|$)/i.test(value.DATABASE_URL)) {
      context.addIssue({ code: 'custom', path: ['DATABASE_SCHEMA'], message: 'Use the private latitude schema on Supabase' })
    }
    if (!value.APP_ORIGIN && value.NODE_ENV !== 'production') {
      value.APP_ORIGIN = `http://localhost:${process.env.VITE_PORT ?? 5173}`
    }
    if (!value.IP_HASH_SECRET || /^(replace-with-|development-only-)/.test(value.IP_HASH_SECRET)) {
      if (value.NODE_ENV === 'production') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['IP_HASH_SECRET'],
          message: 'IP_HASH_SECRET is required in production',
        })
      } else {
        value.IP_HASH_SECRET = 'development-only-ip-hash-secret-0123456789'
      }
    }
    if (
      value.NODE_ENV === 'production' &&
      (!value.APP_ORIGIN?.startsWith('https://') || !z.string().url().safeParse(value.APP_ORIGIN).success || new URL(value.APP_ORIGIN).origin !== value.APP_ORIGIN)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['APP_ORIGIN'],
        message: 'Production APP_ORIGIN must use HTTPS',
      })
    }
    if (value.OPENROUTER_API_KEY && !value.OPENROUTER_MODEL) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OPENROUTER_MODEL'],
        message: 'OPENROUTER_MODEL is required when OPENROUTER_API_KEY is set',
      })
    }
  })

// Test commands can run in a worktree whose dotenv files contain live provider keys.
const environment = process.env.NODE_ENV === 'test'
  ? { ...process.env, OPENROUTER_API_KEY: undefined, OPENROUTER_MODEL: undefined }
  : process.env
const parsed = configSchema.safeParse(environment)

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join(', ')
  throw new Error(`Invalid server configuration: ${details}`)
}

export const config = {
  nodeEnv: parsed.data.NODE_ENV,
  port: parsed.data.PORT,
  databaseSchema: parsed.data.DATABASE_SCHEMA,
  databaseCa: parsed.data.DATABASE_CA_CERT?.replace(/\\n/g, '\n'),
  databaseUrl: parsed.data.DATABASE_URL ?? 'embedded-pglite',
  appOrigin: parsed.data.APP_ORIGIN ?? 'http://localhost:5173',
  sessionCookieName: parsed.data.SESSION_COOKIE_NAME,
  sessionTtlDays: parsed.data.SESSION_TTL_DAYS,
  ipHashSecret: parsed.data.IP_HASH_SECRET ?? 'development-only-ip-hash-secret-0123456789',
  trustProxy: parsed.data.TRUST_PROXY,
  logLevel: parsed.data.LOG_LEVEL,
  secureCookies: parsed.data.NODE_ENV === 'production',
  openRouter: parsed.data.OPENROUTER_API_KEY && parsed.data.OPENROUTER_MODEL
    ? {
        apiKey: parsed.data.OPENROUTER_API_KEY,
        model: parsed.data.OPENROUTER_MODEL,
        fallbackModels: (parsed.data.OPENROUTER_FALLBACK_MODELS ?? '')
          .split(',')
          .map((model) => model.trim())
          .filter(Boolean),
        timeoutMs: parsed.data.OPENROUTER_TIMEOUT_MS,
        totalTimeoutMs: parsed.data.OPENROUTER_TOTAL_TIMEOUT_MS,
      }
    : null,
}
