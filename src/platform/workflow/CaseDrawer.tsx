import { BarChart3, Route, ShieldCheck, Target, X } from 'lucide-react'
import type { ProductionOpportunity, ReadinessGate, ValidationRecord } from '../types'

const money = (opportunity: ProductionOpportunity) => {
  const low = opportunity.annualValueLow
  const base = opportunity.annualValueBase ?? opportunity.annualValue
  const high = opportunity.annualValueHigh
  if (low !== undefined && low !== null && high !== undefined && high !== null) {
    return `${opportunity.currency} ${Math.round(low).toLocaleString()}-${Math.round(high).toLocaleString()}`
  }
  return base !== null && base !== undefined
    ? `${opportunity.currency} ${Math.round(base).toLocaleString()}`
    : 'Unknown'
}

export function CaseDrawer({
  opportunity,
  gates,
  validations,
  queuePosition,
  sourceLabel,
  onClose,
  onNavigate,
}: {
  opportunity: ProductionOpportunity | null
  gates: ReadinessGate[]
  validations: ValidationRecord[]
  queuePosition?: string
  sourceLabel?: string
  onClose: () => void
  onNavigate: (target: 'portfolio' | 'value' | 'roadmap') => void
}) {
  if (!opportunity) return null
  const caseGates = gates.filter((gate) => !gate.targetId || gate.targetId === opportunity.id)
  const caseEvidence = validations.filter((item) => item.opportunityId === opportunity.id)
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
      <section className="workflow-case-blockers">
        <strong>Readiness for this decision</strong>
        {caseGates.length ? caseGates.map((gate) => (
          <div key={gate.id} className={gate.passed ? 'passed' : 'open'}>
            <span>{gate.passed ? '✓' : '!'}</span>
            <small>{gate.label}: {gate.detail}</small>
          </div>
        )) : <small>No case-specific gates returned by the readiness contract.</small>}
      </section>
      <section className="workflow-case-blockers">
        <strong>Evidence trail</strong>
        {caseEvidence.length ? caseEvidence.slice(0, 4).map((item) => (
          <div key={item.id} className={item.status === 'validated' ? 'passed' : 'open'}>
            <span>{item.status === 'validated' ? '✓' : '?'}</span>
            <small>{item.question || item.response} · {item.confidence} · {item.sourceReference || 'source not registered'}</small>
          </div>
        )) : <small>No opportunity-specific evidence has been linked yet.</small>}
      </section>
      <div className="workflow-case-actions">
        <button type="button" className="secondary-button" onClick={() => onNavigate('portfolio')}>Open case editor</button>
        <button type="button" className="secondary-button" onClick={() => onNavigate('value')}>Open value</button>
        <button type="button" className="secondary-button" onClick={() => onNavigate('roadmap')}>Open delivery</button>
      </div>
    </aside>
  )
}
