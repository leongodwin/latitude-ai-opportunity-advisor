import { apiTransport, storeSessionToken } from './apiTransport'
import { opportunityWrites, sharedReads } from './workspaceReads'

const inFlight = sharedReads()
const writes = opportunityWrites()
const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('latitude:workspace') : null
channel?.addEventListener('message', ({ data }) => {
  if (typeof data !== 'string' || !data.startsWith('/api/')) return
  inFlight.clear()
  window.dispatchEvent(new CustomEvent('latitude:external-save', { detail: data }))
})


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

const openDrafts = new Map<symbol,boolean>()
export function registerOpenDraft(conflict = false) {
  const id = Symbol()
  openDrafts.set(id,conflict)
  publishRequestActivity()
  return () => { openDrafts.delete(id); publishRequestActivity() }
}

export function activitySnapshot(): RequestActivitySnapshot {
  const status = requestActivity.status
  if (openDrafts.size && !['saving', 'conflict', 'failed'].includes(status)) {
    return { ...requestActivity, status: [...openDrafts.values()].includes(true) ? 'conflict' : 'dirty' }
  }
  return {...requestActivity}
}

function publishRequestActivity() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<RequestActivitySnapshot>('latitude:request-activity', {
      detail: activitySnapshot(),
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

function finishRequest(method: string | undefined, error?: ApiError, path?: string, result?: unknown) {
  const isMutation = Boolean(method && !['GET', 'HEAD'].includes(method.toUpperCase()))
  requestActivity.pending = Math.max(0, requestActivity.pending - 1)
  if (error && isMutation) {
    requestActivity.status = error.status === 409 ? 'conflict' : 'failed'
    requestActivity.lastError = error.message
  } else if (isMutation) {
    requestActivity.status = 'saved'
    requestActivity.lastSavedAt = Date.now()
    requestActivity.lastError = null
    const preview = path?.endsWith('/delivery/programme') && !(result && typeof result === 'object' && 'created' in result)
    if (path && !path.endsWith('/assistant') && !preview && typeof window !== 'undefined' && !/\/(preview|suggest|refresh|export|exports|downloads?|transcribe|validate-roadmap)(?:\/|\?|$)/.test(path)) {
      inFlight.clear()
      window.dispatchEvent(new CustomEvent('latitude:record-saved', { detail: path }))
      // Only broadcast an invalidation path. Never send evidence, responses or credentials.
      if (path.startsWith('/api/organisations/')) channel?.postMessage(path.split('?')[0])
    }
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

export function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (Object.keys(options).length === 0) {
    return writes.beforeRead(path, () => inFlight.get(path, () => request<T>(path, options)))
  }
  const task = request<T>(path, options)
  return options.method && !/^(GET|HEAD)$/i.test(options.method) ? writes.track(path, task) : task
}

/** Session tokens are set on login/register and cleared on logout so the
 * Authorization header fallback keeps working when cookies are blocked. */
export function bindSessionTokenFromResponse(response: Response) {
  const header = response.headers.get('x-session-token')
  if (header) storeSessionToken(header)
}

export function clearSessionToken() {
  storeSessionToken(null)
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response
  beginRequest(options.method)
  try {
    response = await apiTransport(path, {
      ...options,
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
    finishRequest(options.method, undefined, path)
    return undefined as T
  }

  bindSessionTokenFromResponse(response)

  const body = (await response.json().catch(() => null)) as (T & ErrorResponse) | null
  if (body === null) {
    const error = new ApiError(response.status === 401 ? 0 : response.status, 'api_unavailable',
      'The API returned an unexpected response. Check the API address and deployment')
    finishRequest(options.method, error)
    throw error
  }
  if (!response.ok) {
    if ([401, 403, 409].includes(response.status)) {
      inFlight.clear()
      if (response.status === 409 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('latitude:external-save', { detail: path }))
      }
    }
    const error = new ApiError(
      response.status,
      body.error?.code ?? 'request_failed',
      body.error?.message ?? 'The request could not be completed',
      body.error?.fields,
    )
    finishRequest(options.method, error)
    throw error
  }

  finishRequest(options.method, undefined, path, body)
  return body
}
