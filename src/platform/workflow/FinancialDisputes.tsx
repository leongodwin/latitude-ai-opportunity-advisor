import { AlertTriangle, ArrowRight } from 'lucide-react'
import {
  formatDisputeValue,
  type FinancialDispute,
} from '../../../server/lib/financial-disputes'
import './financial-disputes.css'

function payback(impact: FinancialDispute['before']) {
  if (impact.netAnnualBenefit !== null && impact.netAnnualBenefit <= 0) return 'No payback'
  return formatDisputeValue(impact.paybackMonths, 'months')
}

function Comparison({ dispute }: { dispute: FinancialDispute }) {
  const { currency, before, after, changes } = dispute
  const clarify = dispute.status === 'ambiguous'
  const rows = [
    ['First year net', formatDisputeValue(before.firstYearNet, currency), formatDisputeValue(after.firstYearNet, currency)],
    ['Annual net after rollout', formatDisputeValue(before.netAnnualBenefit, currency), formatDisputeValue(after.netAnnualBenefit, currency)],
    ['Payback', payback(before), payback(after)],
  ]
  return (
    <article className="financial-comparison">
      <h3>{dispute.title}</h3>
      <details>
        <summary>{dispute.sourceReference} · View evidence</summary>
        <blockquote>{dispute.quote}</blockquote>
      </details>
      <table aria-label={'Financial comparison for ' + dispute.title}>
        <thead>
          <tr><th scope="col">Assumption</th><th scope="col">Saved case</th><th scope="col">New evidence</th></tr>
        </thead>
        <tbody>
          {changes.map(change => (
            <tr key={change.field}>
              <th scope="row">{change.label}</th>
              <td>{formatDisputeValue(change.saved, change.unit)}</td>
              <td>{change.proposed !== null
                ? formatDisputeValue(change.proposed, change.unit)
                : change.candidates.length > 1
                  ? change.candidates.map(value => formatDisputeValue(value, change.unit)).join(' or ')
                  : 'Needs clarification'}</td>
            </tr>
          ))}
        </tbody>
        <tbody>
          {rows.map(([label, saved, scenario]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{saved}</td>
              <td>{clarify ? 'Pending' : scenario}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {clarify && <p>Ask the source to confirm a single figure before recalculating this case.</p>}
      {dispute.manualBenefit && <p>This case uses a manually entered benefit. Changes to operational assumptions leave that benefit unchanged.</p>}
    </article>
  )
}

export function FinancialDisputes({ disputes, onOpenCase, review }: {
  review?: (id:string)=>React.ReactNode
  disputes: FinancialDispute[]
  onOpenCase: (opportunityId: string) => void
}) {
  if (!disputes.length) return null
  return (
    <section id="financial-review" className="financial-disputes" aria-label="Conflicting financial evidence">
      <header>
        <AlertTriangle aria-hidden="true" size={20} />
        <div>
          <h2>Conflicting financial evidence</h2>
          <p>Check these figures before committing funds. Each comparison shows the impact of one source on the saved base case. No figures have been changed.</p>
        </div>
      </header>
      {disputes.map((dispute, index) => (
        <div className="financial-dispute" key={dispute.validationId ?? index}>
          <Comparison dispute={dispute} />
          {dispute.validationId && review?.(dispute.validationId)}
          <div className="financial-dispute-action">
            <strong>{dispute.status === 'ambiguous' ? 'Clarification needed' : 'Review required'}</strong>
            <button type="button" className="secondary-button" onClick={() => onOpenCase(dispute.opportunityId)}
              aria-label={'Open case for ' + dispute.title}>
              Open case <ArrowRight aria-hidden="true" size={15} />
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}
