import { useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  Compass,
  Database,
  KeyRound,
  Layers3,
  RefreshCw,
} from 'lucide-react'
import { ApiError } from '../lib/api'

interface RegisterInput {
  displayName: string
  organisationName?: string
  email: string
  password: string
  inviteToken?: string
}

interface AuthScreenProps {
  apiUnavailable?: string
  onRetry: () => Promise<void>
  onSignIn: (email: string, password: string) => Promise<void>
  onRegister: (input: RegisterInput) => Promise<void>
  onEnterDemo: () => void
}

export function AuthScreen({
  apiUnavailable,
  onRetry,
  onSignIn,
  onRegister,
  onEnterDemo,
}: AuthScreenProps) {
  const inviteToken = new URLSearchParams(window.location.search).get('invite')
  const [mode, setMode] = useState<'sign-in' | 'register'>(
    inviteToken ? 'register' : 'sign-in',
  )
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [organisationName, setOrganisationName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      if (mode === 'sign-in') {
        await onSignIn(email, password)
      } else {
        await onRegister({
          displayName,
          organisationName: inviteToken ? undefined : organisationName,
          email,
          password,
          inviteToken: inviteToken ?? undefined,
        })
      }
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'The request could not be completed',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-brief">
        <div className="auth-brand">
          <span><Compass size={24} /></span>
          <div>
            <strong>Latitude</strong>
            <small>AI Opportunity Advisor</small>
          </div>
        </div>

        <div className="auth-brief-copy">
          <h1>Turn operating detail into an AI investment roadmap.</h1>
          <p>
            Map how a client works, quantify where value exists, and carry the
            evidence through to an executive decision.
          </p>
        </div>

        <div className="auth-method">
          {['Organisation', 'Process', 'Opportunity', 'Value', 'Roadmap'].map(
            (step, index) => (
              <div key={step}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                <strong>{step}</strong>
                {index < 4 && <i />}
              </div>
            ),
          )}
        </div>

        <div className="auth-trust">
          <div><KeyRound size={16} /><span>Argon2id credentials and revocable sessions</span></div>
          <div><Database size={16} /><span>Organisation-isolated PostgreSQL records</span></div>
          <div><Layers3 size={16} /><span>Traceable roles, changes, and evidence</span></div>
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-coordinate">SECURE ACCESS / REV 01</div>
        <div className="auth-form-panel">
          <div className="auth-mode-switch" aria-label="Authentication mode">
            <button
              className={mode === 'sign-in' ? 'active' : ''}
              onClick={() => {
                setMode('sign-in')
                setError(null)
              }}
            >
              Sign in
            </button>
            <button
              className={mode === 'register' ? 'active' : ''}
              onClick={() => {
                setMode('register')
                setError(null)
              }}
            >
              {inviteToken ? 'Accept invitation' : 'Create workspace'}
            </button>
          </div>

          <div className="auth-form-heading">
            <h2>
              {mode === 'sign-in'
                ? 'Continue your assessment work'
                : inviteToken
                  ? 'Join the invited workspace'
                  : 'Establish your consultancy workspace'}
            </h2>
            <p>
              {mode === 'sign-in'
                ? 'Use the account associated with your organisation.'
                : inviteToken
                  ? 'Use the invited email address to create your account.'
                  : 'The first account becomes the organisation owner.'}
            </p>
          </div>

          {apiUnavailable && (
            <div className="auth-api-warning" role="alert">
              <CircleAlert size={17} />
              <p>
                <strong>Application server unavailable</strong>
                {apiUnavailable}. {import.meta.env.DEV
                  ? 'Wait for the preview server to start, then retry.'
                  : 'Check the deployed API connection, then retry.'}
              </p>
              <button onClick={() => void onRetry()}>
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          )}

          <form onSubmit={submit}>
            {mode === 'register' && (
              <>
                <label>
                  Your name
                  <input
                    autoComplete="name"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={120}
                    placeholder="Alexandra Chen"
                  />
                </label>
                {!inviteToken && (
                  <label>
                    Organisation
                    <input
                      autoComplete="organization"
                      value={organisationName}
                      onChange={(event) => setOrganisationName(event.target.value)}
                      required
                      minLength={2}
                      maxLength={160}
                      placeholder="Arcline Advisory"
                    />
                  </label>
                )}
              </>
            )}
            <label>
              Work email
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                placeholder="you@organisation.com"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={12}
                maxLength={200}
                placeholder="At least 12 characters"
              />
            </label>

            {error && <div className="auth-error" role="alert">{error}</div>}

            <button
              className="auth-submit"
              type="submit"
              disabled={submitting || Boolean(apiUnavailable)}
            >
              {submitting
                ? 'Securing workspace...'
                : mode === 'sign-in'
                  ? 'Sign in'
                  : inviteToken
                    ? 'Accept invitation'
                    : 'Create secure workspace'}
              {!submitting && <ArrowRight size={16} />}
            </button>
          </form>

          <div className="demo-entry">
            <span>or</span>
            <button onClick={onEnterDemo}>
              Explore the synthetic demonstration
              <ArrowRight size={15} />
            </button>
            <p>
              Demo changes remain in this browser and never enter the shared
              production database.
            </p>
          </div>
        </div>

        <div className="auth-assurance">
          <Check size={14} />
          No AI recommendation is treated as approved without human validation.
        </div>
      </section>
    </main>
  )
}
