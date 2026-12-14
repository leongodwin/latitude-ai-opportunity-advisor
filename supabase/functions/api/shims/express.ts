import { Buffer } from 'node:buffer'
// Minimal Express-compatible layer so the ported Latitude API routes run on the
// edge runtime. Implements only the surface the copied server code uses:
// method routes with :params (single or array paths), mounted sub-routers,
// and error middleware.

export type NextFunction = (error?: unknown) => void

export interface CookieOptions {
  httpOnly?: boolean
  secure?: boolean
  sameSite?: 'lax' | 'strict' | 'none'
  path?: string
  expires?: Date
  maxAge?: number
}

export interface Request {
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

export interface Response {
  statusCode: number
  finished: boolean
  status(code: number): Response
  json(data: unknown): void
  send(data?: unknown): void
  sendStatus(code: number): void
  set(name: string, value: string): Response
  vary(field: string): void
  cookie(name: string, value: string, options?: CookieOptions): Response
  clearCookie(name: string, options?: CookieOptions): Response
  attachment(filename?: string): Response
  end(data?: unknown): void
}

export type RequestHandler = (request: Request, response: Response, next: NextFunction) => void
export type ErrorRequestHandler = (
  error: unknown,
  request: Request,
  response: Response,
  next: NextFunction,
) => void

// Raw-body parser shim: the entry point already hands the bridge request its
// body (parsed JSON or the raw string), so this only keeps middleware chains
// written for express.raw working.
export function raw(
  _options: { type?: string | string[]; limit?: number; inflate?: boolean } = {},
) {
  return (
    _request: { body?: unknown },
    _response: unknown,
    next: (error?: unknown) => void,
  ) => next()
}

export function parseCookieHeader(header: string | null): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const name = part.slice(0, index).trim()
    if (!name) continue
    let value = part.slice(index + 1).trim()
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = value
    }
  }
  return cookies
}

export function serializeCookie(name: string, value: string, options: CookieOptions = {}): string {
  let header = `${name}=${encodeURIComponent(value)}`
  header += `; Path=${options.path ?? '/'}`
  if (options.maxAge !== undefined) header += `; Max-Age=${Math.floor(options.maxAge / 1000)}`
  if (options.expires) header += `; Expires=${options.expires.toUTCString()}`
  if (options.httpOnly) header += '; HttpOnly'
  if (options.secure) header += '; Secure'
  if (options.sameSite) header += `; SameSite=${options.sameSite.charAt(0).toUpperCase()}${options.sameSite.slice(1)}`
  return header
}

interface Match {
  params: Record<string, string>
  remainder: string
}

interface CompiledRoute {
  regex: RegExp
  names: string[]
}

function compileRoute(path: string): CompiledRoute {
  const names: string[] = []
  const pattern = path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      if (segment.startsWith(':')) {
        names.push(segment.slice(1))
        return '([^/]+)'
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('/')
  // Exact match for routes (trailing slash tolerated).
  return { regex: new RegExp(`^/${pattern}/?$`), names }
}

function compileRoutes(path: string | string[]): CompiledRoute {
  // Array paths behave like express: any alternative matches.
  if (Array.isArray(path)) {
    const compiled = path.map(compileRoute)
    const names = compiled.flatMap((route) => route.names)
    const sources = compiled.map((route) => route.regex.source.slice(1, -1))
    return { regex: new RegExp(`^(?:${sources.join('|')})$`), names }
  }
  return compileRoute(path)
}

function matchRoute(path: string, compiled: CompiledRoute): Match | null {
  const result = compiled.regex.exec(path)
  if (!result) return null
  const params: Record<string, string> = {}
  compiled.names.forEach((name, index) => {
    if (result[index + 1] !== undefined) params[name] = decodeURIComponent(result[index + 1])
  })
  return { params, remainder: '/' }
}

function matchPrefix(prefix: string, path: string): Match | null {
  const base = prefix.replace(/\/+$/, '')
  if (base === '' || base === '/') return { params: {}, remainder: path }
  if (path === base) return { params: {}, remainder: '/' }
  if (path.startsWith(`${base}/`)) return { params: {}, remainder: path.slice(base.length) }
  return null
}

interface Layer {
  method: string | null
  kind: 'route' | 'mount'
  compiled?: CompiledRoute
  prefix?: string
  handler: RequestHandler
  error: boolean
}

export interface RouterLike {
  (request: Request, response: Response, next: NextFunction): void
  use(...args: unknown[]): void
  get(path: string | string[], ...handlers: RequestHandler[]): void
  post(path: string | string[], ...handlers: RequestHandler[]): void
  put(path: string | string[], ...handlers: RequestHandler[]): void
  patch(path: string | string[], ...handlers: RequestHandler[]): void
  delete(path: string | string[], ...handlers: RequestHandler[]): void
}

export function Router(): RouterLike {
  const layers: Layer[] = []

  function addLayer(layer: Layer) {
    layers.push(layer)
  }

  function register(method: string | null, path: string | string[] | null, handlers: RequestHandler[]) {
    for (const handler of handlers) {
      if (path === null) {
        addLayer({ method: null, kind: 'mount', prefix: '/', handler, error: handler.length >= 4 })
      } else if (method === null) {
        addLayer({ method: null, kind: 'mount', prefix: path as string, handler, error: handler.length >= 4 })
      } else {
        addLayer({
          method,
          kind: 'route',
          compiled: compileRoutes(path),
          handler,
          error: handler.length >= 4,
        })
      }
    }
  }

  const router = ((request: Request, response: Response, next: NextFunction) => {
    let index = 0

    const run = (error?: unknown): void => {
      if (response.finished) return
      while (index < layers.length) {
        const layer = layers[index]
        index += 1
        if (error === undefined && (layer.error || (layer.method !== null && layer.method !== request.method))) continue
        if (error !== undefined && !layer.error) continue

        let matched: Match | null = null
        if (layer.kind === 'route') {
          matched = matchRoute(request.path, layer.compiled!)
        } else {
          matched = matchPrefix(layer.prefix ?? '/', request.path)
        }
        if (!matched) continue

        const savedPath = request.path
        const savedParams = request.params
        if (layer.kind === 'route') request.params = { ...savedParams, ...matched.params }
        request.path = matched.remainder

        try {
          if (layer.error) {
            ;(layer.handler as ErrorRequestHandler)(error, request, response, (err?: unknown) => {
              request.path = savedPath
              request.params = savedParams
              run(err)
            })
          } else {
            ;(layer.handler as RequestHandler)(request, response, (err?: unknown) => {
              request.path = savedPath
              request.params = savedParams
              if (err !== undefined) run(err)
              else if (!response.finished) run()
            })
          }
        } catch (thrown) {
          request.path = savedPath
          request.params = savedParams
          run(thrown)
        }
        return
      }
      next(error)
    }

    run()
  }) as RouterLike

  router.use = (...args: unknown[]) => {
    const first = args[0]
    if (typeof first === 'string') {
      // Mounted paths like '/api/*path' behave as a prefix mount at '/api'.
      const base = first.replace(/\/\*.*$/, '') || '/'
      register(null, base, args.slice(1) as RequestHandler[])
    } else {
      register(null, null, args as RequestHandler[])
    }
  }
  router.get = (path, ...handlers) => register('GET', path, handlers)
  router.post = (path, ...handlers) => register('POST', path, handlers)
  router.put = (path, ...handlers) => register('PUT', path, handlers)
  router.patch = (path, ...handlers) => register('PATCH', path, handlers)
  router.delete = (path, ...handlers) => register('DELETE', path, handlers)

  return router
}

interface InternalResponse extends Response {
  headerBag: Map<string, string>
  cookieBag: string[]
  chunks: (Uint8Array | string)[]
  resolve: () => void
  whenFinished: Promise<void>
}

export function createResponse(): InternalResponse {
  const headerBag = new Map<string, string>()
  const cookieBag: string[] = []
  const chunks: (Uint8Array | string)[] = []
  let statusCode = 200
  let finished = false
  let resolveFinished: () => void = () => undefined
  const whenFinished = new Promise<void>((resolve) => {
    resolveFinished = resolve
  })

  const finish = () => {
    if (finished) return
    finished = true
    resolveFinished()
  }

  const response = {
    get statusCode() {
      return statusCode
    },
    set statusCode(code: number) {
      statusCode = code
    },
    get finished() {
      return finished
    },
    headerBag,
    cookieBag,
    chunks,
    resolve: finish,
    whenFinished,
    status(code: number) {
      statusCode = code
      return response
    },
    json(data: unknown) {
      headerBag.set('content-type', 'application/json; charset=utf-8')
      chunks.push(JSON.stringify(data))
      finish()
    },
    send(data?: unknown) {
      if (data === undefined) {
        finish()
        return
      }
      if (data instanceof Uint8Array || Buffer.isBuffer(data)) {
        chunks.push(new Uint8Array(data as Uint8Array))
      } else if (typeof data === 'string') {
        chunks.push(data)
      } else {
        response.json(data)
        return
      }
      finish()
    },
    sendStatus(code: number) {
      statusCode = code
      headerBag.set('content-type', 'text/plain; charset=utf-8')
      chunks.push(String(code))
      finish()
    },
    set(name: string, value: string) {
      headerBag.set(name.toLowerCase(), value)
      return response
    },
    vary(field: string) {
      const existing = headerBag.get('vary')
      headerBag.set('vary', existing ? `${existing}, ${field}` : field)
      return response
    },
    cookie(name: string, value: string, options?: CookieOptions) {
      cookieBag.push(serializeCookie(name, value, options))
      return response
    },
    clearCookie(name: string, options?: CookieOptions) {
      cookieBag.push(serializeCookie(name, '', { ...options, expires: new Date(0) }))
      return response
    },
    attachment(filename?: string) {
      if (filename) {
        headerBag.set(
          'content-disposition',
          `attachment; filename="${filename.replace(/["\\]/g, '')}"`,
        )
      }
      return response
    },
    end(_data?: unknown) {
      finish()
    },
  }
  return response as InternalResponse
}

const settings = new Map<string, unknown>()

function createApplication() {
  const router = Router()
  const application = ((request: Request, response: Response, next: NextFunction) => {
    ;(router as RouterLike)(request, response, next)
  }) as unknown as Record<string, unknown>

  application.set = (name: string, value: unknown) => {
    settings.set(name, value)
  }
  application.get = (nameOrPath: string, ...rest: unknown[]) => {
    if (rest.length === 0) {
      return settings.get(nameOrPath)
    }
    router.get(nameOrPath, ...(rest as RequestHandler[]))
  }
  application.disable = (name: string) => {
    settings.set(name, false)
  }
  application.use = (...args: unknown[]) => {
    const first = args[0]
    if (typeof first === 'string') {
      router.use(first, ...(args.slice(1) as RequestHandler[]))
    } else {
      router.use(...(args as RequestHandler[]))
    }
  }
  application.post = (path: string, ...handlers: RequestHandler[]) => router.post(path, ...handlers)
  application.patch = (path: string, ...handlers: RequestHandler[]) => router.patch(path, ...handlers)
  application.put = (path: string, ...handlers: RequestHandler[]) => router.put(path, ...handlers)
  application.delete = (path: string, ...handlers: RequestHandler[]) => router.delete(path, ...handlers)

  return application as unknown as RouterLike & Record<string, unknown>
}

const passThrough = (_request: Request, _response: Response, next: NextFunction) => next()

function express(): RouterLike & Record<string, unknown> {
  return createApplication() as RouterLike & Record<string, unknown>
}
;(express as unknown as Record<string, unknown>).json = () => passThrough
;(express as unknown as Record<string, unknown>).static = () => passThrough
;(express as unknown as Record<string, unknown>).Router = Router

export default express
