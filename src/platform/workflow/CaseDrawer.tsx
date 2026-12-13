import { BarChart3, Route, ShieldCheck, Target, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/authContext'
import { calculateOpportunityValue } from '../../../server/lib/opportunity-value'
import { ApiError, apiRequest } from '../../lib/api'
import { useRecoverableDraft } from '../../hooks/useRecoverableDraft'
import { DraftStatus } from './DraftStatus'
import './reviewQueue.css'
import type { ProductionOpportunity, ReadinessGate } from '../types'

const money = (opportunity: ProductionOpportunity) => {
  const low = opportunity.annualValueLow
  const base = calculateOpportunityValue(opportunity).benefit
  const high = opportunity.annualValueHigh
  if (low !== undefined && low !== null && high !== undefined && high !== null) {
    return `${opportunity.currency} ${Math.round(low).toLocaleString()}-${Math.round(high).toLocaleString()}`
  }
  return base !== null && base !== undefined
    ? `${opportunity.currency} ${Math.round(base).toLocaleString()}`
    : 'Unknown'
}

interface CaseActions {
  organisationId?: string
  assessmentId?: string
  canEdit?: boolean
  onSaved?: () => void
  onNext?: () => void
}

function CaseCorrection({ opportunity, organisationId, assessmentId, onSaved, onNext, canEdit }: CaseActions & {
  opportunity: ProductionOpportunity
}) {
  const { session } = useAuth()
  const [members, setMembers] = useState<Array<{ id: string, displayName: string }>>([])
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [lookupFailed, setLookupFailed] = useState(false)
  const initial = { ownerUserId: opportunity.ownerUserId, desiredOutcome: opportunity.desiredOutcome, nextStep: opportunity.nextStep }
  const draftKey = `latitude-draft:${session.user.id}:${organisationId}:${assessmentId}:correction:${opportunity.id}`
  const draft = useRecoverableDraft(draftKey, initial, opportunity.version)
  const disabled = !canEdit || saving || draft.conflict
  useEffect(() => {
    let cancelled = false
    void apiRequest<{ members: typeof members }>(`/api/organisations/${organisationId}/members`).then(result => {
      if (!cancelled) setMembers(result.members)
    }).catch(() => { if (!cancelled) setLookupFailed(true) })
    return () => { cancelled = true }
  }, [organisationId])
  const save = async (advance: boolean) => {
    if (disabled || !draft.dirty) return
    const patch = Object.fromEntries((Object.keys(initial) as Array<keyof typeof initial>)
      .filter(key => initial[key] !== draft.value[key]).map(key => [key, draft.value[key]]))
    setSaving(true)
    setMessage('')
    try {
      await apiRequest(`/api/organisations/${organisationId}/assessments/${assessmentId}/opportunities/${opportunity.id}`, {
        method: 'PATCH', body: JSON.stringify({ ...patch, expectedVersion: opportunity.version }),
      })
      draft.markSaved(draft.value)
      // A successful save may immediately unmount the draft when advancing.
      try { sessionStorage.removeItem(draftKey) } catch { /* Storage unavailable */ }
      setMessage('Saved. Refreshing readiness.')
      onSaved?.()
      if (advance) onNext?.()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to save this case.')
      if (error instanceof ApiError && error.status === 409) onSaved?.()
    } finally {
      setSaving(false)
    }
  }
  return <section className="case-correction">
    <strong>Resolve case details here</strong>
    <DraftStatus {...draft} />
    <div>
      <label>Accountable owner<select disabled={saving || !canEdit || !members.length} value={draft.value.ownerUserId ?? ''}
        onChange={event => draft.setValue({ ...draft.value, ownerUserId: event.target.value || null })}>
        <option value="">Choose an owner</option>
        {draft.value.ownerUserId && !members.some(item => item.id === draft.value.ownerUserId) && <option value={draft.value.ownerUserId}>Current owner</option>}
        {members.map(item => <option key={item.id} value={item.id}>{item.displayName}</option>)}
      </select>{lookupFailed && <small>Owner list unavailable. The current owner is preserved.</small>}</label>
      <label>Desired outcome<textarea rows={2} maxLength={2000} disabled={saving || !canEdit}
        value={draft.value.desiredOutcome} onChange={event => draft.setValue({ ...draft.value, desiredOutcome: event.target.value })} /></label>
      <label>Next validation step<textarea rows={2} maxLength={1000} disabled={saving || !canEdit}
        value={draft.value.nextStep} onChange={event => draft.setValue({ ...draft.value, nextStep: event.target.value })} /></label>
    </div>
    {message && <small role="status">{message}</small>}
    <div className="workflow-case-actions">
      <button type="button" className="secondary-button" disabled={disabled || !draft.dirty} onClick={() => void save(false)}>Save case details</button>
      {onNext && <button type="button" className="primary-button" disabled={disabled} onClick={() => draft.dirty ? void save(true) : onNext()}>{draft.dirty ? 'Save and open next case' : 'Next case'}</button>}
    </div>
  </section>
}

export function CaseDrawer({
  opportunity,
  gates,
  queuePosition,
  sourceLabel,
  onClose,
  onNavigate,
  ...actions
}: CaseActions & {
  opportunity: ProductionOpportunity | null
  gates: ReadinessGate[]
  queuePosition?: string
  sourceLabel?: string
  onClose: () => void
  onNavigate: (target: 'portfolio' | 'value' | 'roadmap', field?: string) => void
}) {
  if (!opportunity) return null
  const caseGates = gates.filter((gate) => !gate.passed && gate.targetId === opportunity.id)
  return (
    <aside className="workflow-case-drawer" aria-label={`${opportunity.title} case drawer`}>
      <header>
        <span>
          <Target size={16} />
          <strong>{opportunity.title}</strong>
        </span>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close case drawer">
          <X size={16} />
        </button>
      </header>
      <div className="workflow-case-context">
        {queuePosition && <span>Queue {queuePosition}</span>}
        {sourceLabel && <span>From {sourceLabel}</span>}
        <span>v{opportunity.version}</span>
      </div>
      <p>{opportunity.desiredOutcome || opportunity.description || 'No desired outcome has been recorded yet.'}</p>
      <div className="workflow-case-grid">
        <span>
          <BarChart3 size={14} />
          <strong>{money(opportunity)}</strong>
          <small>{opportunity.valueValidated ? 'Value attested' : `${opportunity.valueConfidence} value hypothesis`}</small>
        </span>
        <span>
          <ShieldCheck size={14} />
          <strong>{opportunity.solutionConfidence}</strong>
          <small>{opportunity.microsoftSolutionArea || 'Microsoft pathway not set'}</small>
        </span>
        <span>
          <Route size={14} />
          <strong>{opportunity.priorityBand.replaceAll('_', ' ')}</strong>
          <small>{opportunity.nextStep || 'Next step missing'}</small>
        </span>
      </div>
      {caseGates.length > 0 && <small>Checks still open · {caseGates.map(gate => gate.id.replaceAll('_',' ')).join(' · ')}</small>}
      {actions.organisationId && actions.assessmentId && actions.canEdit &&
        <details className="decision-more">
          <summary>Update owner, outcome or next step</summary>
          <CaseCorrection key={opportunity.id} {...actions} opportunity={opportunity} />
        </details>}
      <div className="workflow-case-actions">
        <button type="button" className="secondary-button" onClick={() => onNavigate('portfolio', 'solution')}>Review solution</button>
        <button type="button" className="secondary-button" onClick={() => onNavigate('value', 'review')}>Review financial assumptions</button>
        <button type="button" className="secondary-button" onClick={() => onNavigate('roadmap', 'roadmap')}>Open delivery</button>
      </div>
    </aside>
  )
}
