// In-memory rate limiter. Keys reset when the function instance recycles; this
// softens abuse rather than providing hard quota guarantees.
const hits = new Map<string, number[]>()

export function rateLimit(options: { windowMs?: number; limit?: number } = {}) {
  const windowMs = options.windowMs ?? 60_000
  const limit = options.limit ?? 240
  const message = (options as { message?: unknown }).message

  return (request: {
    ip: string
    method: string
  }, response: {
    statusCode: number
    status(code: number): unknown
    json(data: unknown): unknown
    set(name: string, value: string): unknown
  }, next: (error?: unknown) => void) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      next()
      return
    }
    const now = Date.now()
    const key = `${request.ip}:${windowMs}:${limit}`
    const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs)
    if (recent.length >= limit) {
      response.set('Retry-After', String(Math.ceil(windowMs / 1000)))
      response.status(429).json(
        message ?? {
          error: { code: 'rate_limited', message: 'Too many requests. Wait one minute, then try again.' },
        },
      )
      return
    }
    recent.push(now)
    hits.set(key, recent)
    if (hits.size > 5000) hits.clear()
    next()
  }
}
