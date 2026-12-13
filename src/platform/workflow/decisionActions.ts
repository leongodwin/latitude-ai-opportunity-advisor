import type { ReadinessGate, ProductionOpportunity } from '../types'
import type { ViewId } from '../../types'
import { hasCompleteFinancialModel } from '../../../server/lib/opportunity-value'

type Destination = { view: ViewId; field: string; action: string }
const routes: Record<string, Destination> = {
  financial_disputes: { view: 'decision', field: 'conflicts', action: 'Compare figures' },
  evidence: { view: 'decision', field: 'evidence', action: 'Review evidence' },
  opportunities: { view: 'assessment', field: 'opportunities', action: 'Discover opportunities' },
  ownership: { view: 'portfolio', field: 'owner', action: 'Assign owner' },
  solution: { view: 'portfolio', field: 'solution', action: 'Review solution' },
  roadmap: { view: 'roadmap', field: 'roadmap', action: 'Open delivery plan' },
  strategic_justification: { view: 'value', field: 'strategicJustification', action: 'Explain strategic value' },
  value: { view: 'value', field: 'value', action: 'Review value' },
}

export function decisionActions(gates: ReadinessGate[], cases: Pick<ProductionOpportunity,
  'id' | 'title' | 'valueDriverInputs' | 'annualValueLow' | 'annualValueHigh' |
  'investmentRequiredLow' | 'investmentRequiredHigh' | 'valueValidated'>[]) {
  return gates.filter(gate => !gate.passed).map(gate => {
    const item = cases.find(entry => entry.id === gate.targetId)
    let destination = routes[gate.id] ?? (gate.scope === 'roadmap' ? routes.roadmap : routes.opportunities)
    if (gate.id==='solution' && gate.requiredInputs?.length===1 && gate.requiredInputs[0]==='leadership rationale') {
      destination={view:'portfolio',field:'leadershipRationale',action:'Explain the recommendation'}
    }
    if (gate.id === 'value' && item) {
      if (!hasCompleteFinancialModel(item.valueDriverInputs)) {
        destination = { view: 'value', field: 'financialModel', action: 'Complete financial model' }
      } else if (!item.valueValidated && gate.reasonCode === 'value_attestation_required' &&
        [item.annualValueLow, item.annualValueHigh, item.investmentRequiredLow, item.investmentRequiredHigh].every(value => value != null)) {
        destination = { view: 'value', field: 'attestation', action: 'Review attestation' }
      }
    }
    return { ...destination, id: gate.id, title: item?.title ?? gate.label, detail: gate.detail, caseId: item?.id }
  }).sort((left, right) => Number(right.field === 'conflicts') - Number(left.field === 'conflicts'))
}
