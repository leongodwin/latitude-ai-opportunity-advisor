// Supabase Edge Function entry: bridges fetch requests onto the ported
// Latitude Express application with mandatory CORS on every response.
import { trustedOrigin } from './server/config.ts'
import { parseCookieHeader } from './shims/express.ts'
import { createApp } from './server/app.ts'

const application = createApp()

const corsHeaders = {
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Max-Age': '86400',
}

function withCors(origin: string | null, headers: Headers) {
  headers.set('Vary', 'Origin')
  headers.set('Cache-Control', 'private, no-store')
  headers.set('Access-Control-Expose-Headers', 'X-Session-Token, Content-Disposition')
  if (trustedOrigin(origin)) headers.set('Access-Control-Allow-Origin', origin)
  for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value)
  return headers
}

interface BridgeRequest {
  method: string
  url: string
  originalUrl: string
  path: string
  headers: Record<string, string>
  params: Record<string, string>
  query: Record<string, string>
  body: unknown
  cookies: Record<string, string>
  ip: string
  log: {
    info(...parts: unknown[]): void
    warn(...parts: unknown[]): void
    error(...parts: unknown[]): void
  }
  get(name: string): string | undefined
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin')
  if (origin !== null && !trustedOrigin(origin)) return new Response(null, { status: 403 })
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: withCors(origin, new Headers()) })
  }

  try {
    const incoming = new URL(request.url)
    const path = incoming.pathname.replace(/^\/functions\/v1(?=\/api\/)/, '')
    const apiPath = path.replace(/^\/api\/api(?=\/|$)/, '/api')
    const query = Object.fromEntries(incoming.searchParams.entries())

    const headers: Record<string, string> = {}
    request.headers.forEach((value, name) => {
      headers[name] = value
    })

    let body: unknown = undefined
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (request.headers.get('content-type')?.startsWith('application/octet-stream')) {
        return Response.json({ error: { code: 'transcription_disabled', message: 'Upload a VTT, SRT or TXT transcript instead.' } }, { status: 503, headers: withCors(origin, new Headers()) })
      }
      const raw = await request.text()
      if (raw.length > 1048576) return new Response(null, { status: 413, headers: withCors(origin, new Headers()) })
      if (raw) {
        try {
          body = JSON.parse(raw)
        } catch {
          body = raw
        }
      }
    }

    const logger = {
      info: (...parts: unknown[]) => console.log('[api]', ...parts.map(String)),
      warn: (...parts: unknown[]) => console.warn('[api]', ...parts.map(String)),
      error: (...parts: unknown[]) => console.error('[api]', ...parts.map(String)),
    }

    const bridgeRequest: BridgeRequest = {
      method: request.method,
      url: apiPath + incoming.search,
      originalUrl: apiPath + incoming.search,
      path: apiPath,
      headers,
      params: {},
      query,
      body,
      cookies: parseCookieHeader(request.headers.get('cookie')),
      ip: (headers['x-forwarded-for'] ?? '').split(',')[0].trim() || '0.0.0.0',
      log: logger,
      get(name: string) {
        return headers[name.toLowerCase()]
      },
    }

    return await bridge(application, bridgeRequest)
  } catch (error) {
    console.error('[api] unhandled', error)
    return new Response(
      JSON.stringify({ error: { code: 'internal_error', message: 'The server could not complete the request' } }),
      {
        status: 500,
        headers: withCors(origin, new Headers({ 'content-type': 'application/json; charset=utf-8' })),
      },
    )
  }
})

type AppLike = (request: BridgeRequest, response: unknown, next: () => void) => void

async function bridge(app: AppLike, request: BridgeRequest): Promise<Response> {
  const { createResponse } = await import('./shims/express.ts')
  const response = createResponse()
  let pendingError: unknown = undefined

  app(request, response, (error?: unknown) => {
    if (error === undefined) {
      if (!response.finished) response.status(404).json({ error: { code: 'not_found', message: 'API route not found' } })
      return
    }
    pendingError = error
    if (!response.finished) {
      response.statusCode = 500
      response.headerBag.set('content-type', 'application/json; charset=utf-8')
      response.chunks.push(
        JSON.stringify({ error: { code: 'internal_error', message: 'The server could not complete the request' } }),
      )
      response.resolve()
    }
  })

  await response.whenFinished

  const headers = withCors(request.headers['origin'] ?? null, new Headers())
  for (const [name, value] of response.headerBag.entries()) headers.set(name, value)
  if (!headers.has('content-type') && response.chunks.length > 0) {
    headers.set('content-type', 'application/json; charset=utf-8')
  }
  for (const cookie of response.cookieBag) headers.append('set-cookie', cookie)

  const parts = response.chunks.map((chunk) =>
    typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk,
  )
  const length = parts.reduce((total, part) => total + part.byteLength, 0)
  const bodyBytes = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    bodyBytes.set(part, offset)
    offset += part.byteLength
  }

  if (pendingError !== undefined) {
    console.error('[api] route error', pendingError)
  }

  return new Response(length > 0 ? bodyBytes : null, {
    status: response.statusCode,
    headers,
  })
}
