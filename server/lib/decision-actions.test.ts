import test from 'node:test'
import assert from 'node:assert/strict'
import { decisionActions } from '../../src/platform/workflow/decisionActions'

const item = { id: 'case', title: 'Invoices', valueValidated: false }
const gate = (id: string) => ({ id, targetId: item.id, passed: false, detail: 'Review', label: 'Check' })
test('open blockers prioritise conflicts and preserve case context for direct remediation', () => {
  const actions = decisionActions([
    ...['ownership', 'evidence', 'solution', 'roadmap', 'value', 'financial_disputes', 'strategic_justification'].map(gate),
    { ...gate('opportunities'), passed: true },
  ], [item])
  assert.deepEqual(actions.map(({ view, field }) => [view, field]), [
    ['decision', 'conflicts'], ['portfolio', 'owner'], ['decision', 'evidence'], ['portfolio', 'solution'],
    ['roadmap', 'roadmap'], ['value', 'financialModel'], ['value', 'strategicJustification'],
  ])
  assert.ok(actions.every(action => action.caseId === item.id && action.title === item.title))
})

test('unscoped finance and delivery actions stay in the correct stage and complete ranges open attestation', () => {
  assert.deepEqual(decisionActions([gate('value'), gate('roadmap')], []).map(a => a.view), ['value', 'roadmap'])
  const [action] = decisionActions([{ ...gate('value'), reasonCode: 'value_attestation_required' }], [{
    ...item, annualValueLow: 0, annualValueHigh: 15, investmentRequiredLow: 0, investmentRequiredHigh: 100,
    valueDriverInputs: { financialModel: { adoptionRate: 1, benefitAllocation: 1, monthsBeforeBenefits: 0, annualRecurringCost: 0 } },
  }])
  assert.equal(action.field, 'attestation')
})
