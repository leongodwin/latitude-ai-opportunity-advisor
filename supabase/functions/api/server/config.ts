import { createHash } from 'node:crypto'

// Edge runtime configuration. Privileged values come from server-only secrets;
// the anon key and project URL are the only values the browser receives.
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

const openRouterKey = Deno.env.get('OPENROUTER_API_KEY') ?? ''
const openRouterModel = Deno.env.get('OPENROUTER_MODEL') ?? ''

export const config = {
  nodeEnv: 'production',
  port: 8787,
  databaseSchema: 'latitude' as const,
  databaseCa: undefined,
  databaseUrl: Deno.env.get('SUPABASE_DB_URL') ?? '',
  appOrigin: Deno.env.get('FRONTEND_ORIGIN') ?? 'https://latitude-ai-opportun-uzcm.bolt.host',
  sessionCookieName: 'latitude_session',
  sessionTtlDays: 14,
  ipHashSecret: Deno.env.get('IP_HASH_SECRET') ??
    createHash('sha256').update(`latitude:${serviceKey}`).digest('hex'),
  trustProxy: true,
  logLevel: 'info',
  secureCookies: true,
  openRouter: openRouterKey && openRouterModel
    ? {
        apiKey: openRouterKey,
        model: openRouterModel,
        fallbackModels: (Deno.env.get('OPENROUTER_FALLBACK_MODELS') ?? '')
          .split(',')
          .map((model) => model.trim())
          .filter(Boolean),
        timeoutMs: Number(Deno.env.get('OPENROUTER_TIMEOUT_MS') ?? 12000),
        totalTimeoutMs: Number(Deno.env.get('OPENROUTER_TOTAL_TIMEOUT_MS') ?? 30000),
      }
    : null,
}
