import { CircleAlert, Route, ShieldCheck } from 'lucide-react'
import type { ProductionOpportunity, RoadmapInitiativeRecord } from '../types'

export interface RoadmapValidationFinding {
  id?: string
  targetId?: string | null
  severity?: 'info' | 'warning' | 'blocking'
  code?: string
  message: string
}

export function RoadmapValidationPanel({
  findings,
  validating,
  onValidate,
}: {
  findings: RoadmapValidationFinding[]
  validating: boolean
  onValidate: () => void
}) {
  return (
    <section className="production-data-sheet workflow-delivery-panel">
      <header>
        <div><Route size={16} /><strong>Roadmap launch validation</strong></div>
        <small>{findings.length ? `${findings.length} finding${findings.length === 1 ? '' : 's'}` : 'Not checked in this session'}</small>
      </header>
      <p className="production-sheet-note">
        Validate dependencies, date order, capacity and owner coverage before treating a roadmap as launchable.
      </p>
      <button type="button" className="secondary-button" disabled={validating} onClick={onValidate}>
        {validating ? 'Checking roadmap...' : 'Check launch readiness'}
      </button>
      {findings.length > 0 && (
        <div className="workflow-delivery-findings">
          {findings.map((finding, index) => (
            <span key={finding.id ?? `${finding.code ?? 'finding'}:${index}`} className={finding.severity ?? 'warning'}>
              <CircleAlert size={14} />
              <small>{finding.message}</small>
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

export function DeliveryPreviewPanel({
  opportunities,
  initiatives,
}: {
  opportunities: ProductionOpportunity[]
  initiatives: RoadmapInitiativeRecord[]
}) {
  const gaps = opportunities.filter((opportunity) =>
    ['approved', 'prioritised', 'modelled'].includes(opportunity.status) &&
    !initiatives.some((initiative) => initiative.opportunityId === opportunity.id),
  )
  return (
    <section className="production-data-sheet workflow-delivery-panel">
      <header>
        <div><ShieldCheck size={16} /><strong>Pilot and control companion links</strong></div>
        <small>{gaps.length} case{gaps.length === 1 ? '' : 's'} without delivery companion</small>
      </header>
      <p className="production-sheet-note">
        Roadmap, pilot and governance-control drafts must remain reviewable companions. Applying a plan does not approve a case or validate a pilot outcome.
      </p>
      {gaps.length ? (
        <div className="workflow-delivery-findings">
          {gaps.slice(0, 5).map((opportunity) => (
            <span key={opportunity.id} className="info">
              <Route size={14} />
              <small>{opportunity.title}: prepare a reviewed roadmap/pilot/control bundle.</small>
            </span>
          ))}
        </div>
      ) : (
        <p className="production-sheet-note">Every current modelled or prioritised case has a roadmap companion record.</p>
      )}
    </section>
  )
}
