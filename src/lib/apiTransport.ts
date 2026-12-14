/// <reference types="vite/client" />
// The API lives in a hosted server function on the project's Supabase instance.
// Requests carry the session token as an Authorization bearer header, with the
// HttpOnly cookie kept as the primary store where third-party cookies work.
const env = (import.meta.env ?? {}) as Record<string, string | undefined>
const hostedOrigin = (env.VITE_API_ORIGIN ?? env.VITE_SUPABASE_URL ?? '').replace(/\/$/, '')
const tokenStorageKey = 'latitude-session-token'
const hasStorage = typeof window !== 'undefined' && Boolean(window.localStorage)

export function storeSessionToken(token: string | null) {
  if (!hasStorage) return
  if (token) window.localStorage.setItem(tokenStorageKey, token)
  else window.localStorage.removeItem(tokenStorageKey)
}

function sessionToken(): string | null {
  return hasStorage ? window.localStorage.getItem(tokenStorageKey) : null
}

export function apiTransport(path: string, options: RequestInit = {}, base = hostedOrigin) {
  if (!path.startsWith('/api/') || path.includes('\\')) throw new Error('Invalid API path')
  if (base) {
    const url = new URL(base)
    if (url.origin !== base || (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
      throw new Error('Use a secure API origin without a path')
    }
  }
  const headers = new Headers(options.headers)
  const token = sessionToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (base && env.VITE_SUPABASE_ANON_KEY) headers.set('apikey', env.VITE_SUPABASE_ANON_KEY)
  return fetch(`${base}/functions/v1${path}`, {
    ...options,
    headers,
    credentials: base ? 'include' : 'same-origin',
    redirect: 'error',
  })
}
