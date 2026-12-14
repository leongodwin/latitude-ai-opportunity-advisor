import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { activitySnapshot } from './lib/api'
import { shouldReloadAssets } from './lib/deploymentRecovery'
import App, { ReportErrorBoundary } from './App'
import { AuthProvider } from './auth/AuthProvider'
import './styles.css'
import './workspace-design.css'

window.addEventListener('vite:preloadError', event => {
  const { payload } = event as Event & { payload: unknown }
  const activity = activitySnapshot()
  const busy = !['idle', 'saved'].includes(activity.status) || !navigator.onLine
  try {
    if (shouldReloadAssets(String(payload), busy, window.sessionStorage)) {
      event.preventDefault()
      window.location.reload()
    }
  } catch {
    // A restricted browser may deny session storage. Offer manual recovery instead.
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <ReportErrorBoundary workspace><App /></ReportErrorBoundary>
    </AuthProvider>
  </StrictMode>,
)
