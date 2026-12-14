/// <reference types="vite/client" />
// Only public origins belong in Vite configuration. Keep paths relative for Bolt preview.
export function apiTransport(path: string, options: RequestInit = {}, base = import.meta.env?.VITE_API_ORIGIN ?? '') {
  if (!path.startsWith('/api/') || path.includes('\\')) throw new Error('Invalid API path')
  if (base) {
    const url = new URL(base)
    if (url.origin !== base || (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
      throw new Error('Use a secure API origin without a path')
    }
  }
  return fetch(base + path, {
    ...options,
    credentials: base ? 'include' : 'same-origin',
    redirect: 'error',
  })
}
