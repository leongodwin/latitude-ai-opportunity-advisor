import type { NextFunction, Request, Response } from '../../shims/express.ts'
import { config } from '../config.ts'
import { AppError } from '../lib/errors.ts'
import { loadAuthContext } from '../services/sessions.ts'
import type { AuthenticatedRequest } from '../types.ts'

// Session tokens arrive as an HttpOnly cookie or an Authorization bearer header
// (the cross-site fallback for browsers that block third-party cookies).
function sessionToken(request: Request): string | undefined {
  const cookie = request.cookies?.[config.sessionCookieName] as string | undefined
  if (cookie) return cookie
  const header = request.get('authorization')
  if (header?.startsWith('Bearer ')) return header.slice(7).trim() || undefined
  return undefined
}

export async function authenticate(
  request: Request,
  _response: Response,
  next: NextFunction,
) {
  try {
    const token = sessionToken(request)
    if (!token) {
      next(new AppError(401, 'authentication_required', 'Sign in to continue'))
      return
    }

    const auth = await loadAuthContext(token)
    if (!auth) {
      next(new AppError(401, 'session_expired', 'Your session has expired'))
      return
    }

    ;(request as AuthenticatedRequest).auth = auth
    next()
  } catch (error) {
    next(error)
  }
}
