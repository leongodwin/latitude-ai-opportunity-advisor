import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { ApiError, apiRequest, clearSessionToken } from '../lib/api'
import { AuthContext, type AuthValue, type UserSession } from './authContext'
import { organisationId } from '../demo/ids.json'
import { AuthScreen } from './AuthScreen'

interface RegisterInput {
  displayName: string
  organisationName?: string
  email: string
  password: string
  inviteToken?: string
}

const demoStorageKey = 'latitude-demo-mode'
const isDemo = () => new URLSearchParams(window.location.search).get('demo') === '1' || window.localStorage.getItem(demoStorageKey) === 'true'
const pendingInviteToken = () =>
  new URLSearchParams(window.location.search).get('invite')

const clearInviteToken = () => {
  const url = new URL(window.location.href)
  url.searchParams.delete('invite')
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

const demoSession: UserSession = {
  sessionId: 'synthetic-demo-session',
  user: {
    id: 'synthetic-user',
    email: 'alexandra@example.invalid',
    displayName: 'Alexandra Chen',
  },
  organisations: [
    {
      id: organisationId,
      name: 'Northstar Services',
      slug: 'northstar-services',
      role: 'viewer',
    },
  ],
}

type AuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'unavailable'; message: string }
  | { status: 'authenticated'; session: UserSession }
  | { status: 'demo'; session: UserSession }

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>(() =>
    isDemo()
      ? { status: 'demo', session: demoSession }
      : { status: 'loading' },
  )

  const fetchSession = useCallback(async () => {
    let result = await apiRequest<{ session: UserSession }>('/api/auth/me')
    const inviteToken = pendingInviteToken()
    if (inviteToken) {
      await apiRequest('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: inviteToken }),
      })
      clearInviteToken()
      result = await apiRequest<{ session: UserSession }>('/api/auth/me')
    }
    return result.session
  }, [])

  const applySessionError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      setState({ status: 'unauthenticated' })
      return
    }
    setState({
      status: 'unavailable',
      message:
        error instanceof Error
          ? error.message
          : 'The application server is unavailable',
    })
  }, [])

  const restoreSession = useCallback(async () => {
    setState({ status: 'loading' })
    try {
      const session = await fetchSession()
      setState({ status: 'authenticated', session })
    } catch (error) {
      applySessionError(error)
    }
  }, [applySessionError, fetchSession])

  useEffect(() => {
    if (isDemo()) return
    void fetchSession()
      .then((session) => setState({ status: 'authenticated', session }))
      .catch(applySessionError)
  }, [applySessionError, fetchSession])

  const signIn = async (email: string, password: string) => {
    await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    await restoreSession()
  }

  const register = async (input: RegisterInput) => {
    await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    if (input.inviteToken) clearInviteToken()
    await restoreSession()
  }

  const enterDemo = () => {
    window.history.replaceState({}, '', '?demo=1')
    setState({ status: 'demo', session: demoSession })
  }

  const signOut = useCallback(async () => {
    if (state.status === 'demo') {
      window.localStorage.removeItem(demoStorageKey)
      window.history.replaceState({}, '', window.location.pathname)
      await restoreSession()
      return
    }

    await apiRequest('/api/auth/logout', { method: 'POST' })
    clearSessionToken()
    setState({ status: 'unauthenticated' })
  }, [state.status, restoreSession])

  const value = useMemo<AuthValue | null>(() => {
    if (state.status !== 'authenticated' && state.status !== 'demo') return null
    return {
      session: state.session,
      mode: state.status,
      signOut,
    }
  }, [signOut, state])

  if (state.status === 'loading') {
    return (
      <div className="auth-loading" role="status">
        <span className="auth-survey-mark" />
        <strong>Establishing secure workspace</strong>
      </div>
    )
  }

  if (state.status === 'unauthenticated' || state.status === 'unavailable') {
    return (
      <AuthScreen
        apiUnavailable={
          state.status === 'unavailable' ? state.message : undefined
        }
        onRetry={restoreSession}
        onSignIn={signIn}
        onRegister={register}
        onEnterDemo={enterDemo}
      />
    )
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
