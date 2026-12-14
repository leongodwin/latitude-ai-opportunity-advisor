import type {
  ErrorRequestHandler,
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from '../../shims/express.ts'
import { ZodError } from 'zod'
import { config } from '../config.ts'
import { AppError } from './errors.ts'

type AsyncHandler = (
  request: Request,
  response: Response,
  next: NextFunction,
) => Promise<unknown>

export const asyncHandler = (handler: AsyncHandler): RequestHandler => (
  request,
  response,
  next,
) => {
  void handler(request, response, next).catch(next)
}

// For split hosting (bolt.host frontend, supabase.co API) the session cookie is
// SameSite=None, so the origin check plus credential mode carry the protection.
export const allowAppOrigin: RequestHandler = (request, response, next) => {
  response.vary('Origin')
  if (request.get('origin') === config.appOrigin) {
    response.set('Access-Control-Allow-Origin', config.appOrigin)
    response.set('Access-Control-Allow-Credentials', 'true')
    if (request.method === 'OPTIONS') {
      response.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, PUT, DELETE')
      response.set('Access-Control-Allow-Headers', 'Content-Type')
      response.sendStatus(204)
      return
    }
  }
  next()
}

export const requireTrustedOrigin: RequestHandler = (
  request,
  _response,
  next,
) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    next()
    return
  }

  const origin = request.get('origin')
  const fetchSite = request.get('sec-fetch-site')
  const isTrusted =
    (config.nodeEnv === 'development' && fetchSite === 'same-origin') ||
    (origin === config.appOrigin && (!fetchSite || fetchSite === 'same-origin' || fetchSite === 'same-site'))

  if (!isTrusted) {
    next(new AppError(403, 'untrusted_origin', 'Request origin is not trusted'))
    return
  }

  next()
}

const isPostgresError = (
  error: unknown,
): error is Error & { code: string; constraint?: string } =>
  error instanceof Error &&
  'code' in error &&
  typeof (error as { code?: unknown }).code === 'string'

export const errorHandler: ErrorRequestHandler = (
  error,
  request,
  response,
  _next,
) => {
  void _next
  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        code: 'invalid_request',
        message: 'The request contains invalid fields',
        fields: error.flatten().fieldErrors,
      },
    })
    return
  }

  if (error instanceof AppError) {
    response.status(error.status).json({
      error: { code: error.code, message: error.message },
    })
    return
  }

  if (isPostgresError(error) && error.code === '23505') {
    response.status(409).json({
      error: {
        code: 'conflict',
        message: 'That record already exists',
      },
    })
    return
  }

  request.log?.error({ error }, 'Unhandled request error')
  response.status(500).json({
    error: {
      code: 'internal_error',
      message: 'The server could not complete the request',
    },
  })
}
