/// <reference types="vite/client" />
// The API lives in a hosted server function on the project's Supabase instance.
// Requests carry the session token as an Authorization bearer header, with the
// HttpOnly cookie kept as the primary store where third-party cookies work.
const env = (import.meta.env ?? {}) as Record<string, string | undefined>
const site = typeof window === 'undefined' ? '' : window.location.origin
const deployment = site === 'https://latitude-ai-opportun-uzcm.bolt.host'
const cloud = deployment ? 'https://imlsmzmqyepojfzsemyh.supabase.co' : ''
const hostedOrigin = (cloud || env.VITE_API_ORIGIN || '').replace(/\/$/, '')
const tokenStorageKey = 'latitude-session-token'
const hasStorage = typeof window !== 'undefined' && Boolean(window.localStorage)

export function storeSessionToken(token: string | null) {
  if (!hasStorage) return
  if (token) window.localStorage.setItem(tokenStorageKey, token)
  else window.localStorage.removeItem(tokenStorageKey)
}

function urlIsSupabase(base: string) { return new URL(base).hostname.endsWith('.supabase.co') }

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
  const token = base ? sessionToken() : null
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const prefix = base && (base === cloud || urlIsSupabase(base)) ? '/functions/v1/api' : ''
  return fetch(`${base}${prefix}${path}`, {
    ...options,
    headers,
    credentials: base ? 'include' : 'same-origin',
    redirect: 'error',
  })
}
