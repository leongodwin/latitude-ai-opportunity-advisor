import type { NextFunction, Request, Response } from 'express'
import { config } from '../config'
import { AppError } from '../lib/errors'
import { loadAuthContext } from '../services/sessions'
import type { AuthenticatedRequest } from '../types'

export async function authenticate(
  request: Request,
  _response: Response,
  next: NextFunction,
) {
  try {
    const token = request.cookies?.[config.sessionCookieName] as
      | string
      | undefined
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
