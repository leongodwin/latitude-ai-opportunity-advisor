export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string[]>,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export type RequestActivityStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'failed'

export interface RequestActivitySnapshot {
  status: RequestActivityStatus
  pending: number
  lastSavedAt: number | null
  lastError: string | null
}

const requestActivity: RequestActivitySnapshot = {
  status: 'idle',
  pending: 0,
  lastSavedAt: null,
  lastError: null,
}

function publishRequestActivity() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<RequestActivitySnapshot>('latitude:request-activity', {
      detail: { ...requestActivity },
    }),
  )
}

export function markDraftDirty() {
  requestActivity.status = 'dirty'
  publishRequestActivity()
}

function beginRequest(method?: string) {
  const isMutation = Boolean(method && !['GET', 'HEAD'].includes(method.toUpperCase()))
  requestActivity.pending += 1
  if (isMutation) requestActivity.status = 'saving'
  publishRequestActivity()
}

function finishRequest(method: string | undefined, error?: ApiError) {
  const isMutation = Boolean(method && !['GET', 'HEAD'].includes(method.toUpperCase()))
  requestActivity.pending = Math.max(0, requestActivity.pending - 1)
  if (error) {
    requestActivity.status = error.status === 409 ? 'conflict' : 'failed'
    requestActivity.lastError = error.message
  } else if (isMutation) {
    requestActivity.status = 'saved'
    requestActivity.lastSavedAt = Date.now()
    requestActivity.lastError = null
  } else if (requestActivity.pending === 0 && requestActivity.status === 'saving') {
    requestActivity.status = 'idle'
  }
  publishRequestActivity()
}

interface ErrorResponse {
  error?: {
    code?: string
    message?: string
    fields?: Record<string, string[]>
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response
  beginRequest(options.method)
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    })
  } catch {
    const error = new ApiError(
      0,
      'api_unavailable',
      'The application server is unavailable',
    )
    finishRequest(options.method, error)
    throw error
  }

  if (response.status === 204) {
    finishRequest(options.method)
    return undefined as T
  }

  const body = (await response.json().catch(() => ({}))) as T & ErrorResponse
  if (!response.ok) {
    const error = new ApiError(
      response.status,
      body.error?.code ?? 'request_failed',
      body.error?.message ?? 'The request could not be completed',
      body.error?.fields,
    )
    finishRequest(options.method, error)
    throw error
  }

  finishRequest(options.method)
  return body
}
