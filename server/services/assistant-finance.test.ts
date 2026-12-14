import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateOpportunityValue, operationalValueMatches } from '../lib/opportunity-value'
import { planFinance } from './assistant-finance'

const item = { title: 'Ticket routing', version: 3, status: 'candidate', currency: 'GBP' }
const complete = 'Automation 60%, exception rate 10%, cashable share 50%, adoption 80%, benefit allocation 100%. ' +
  '800 tickets per month, 8 minutes per ticket at GBP 35 per hour. Initial investment GBP 5,000 and annual recurring cost GBP 1,000. Benefits start after 2 months.'

test('new case links all explicit drivers, preserves verbatim quotes and uses the shared formula', () => {
  const { preview, next } = planFinance(item, complete)
  assert.equal(preview.canApply, true, preview.warnings.join(' '))
  assert.equal(preview.changes.length, 11)
  assert.ok(preview.changes.every(change => complete.includes(change.quote) && change.before === 'Unknown'))
  assert.equal(next.valueDriverInputs.useOperationalValue, true)
  assert.equal(next.annualHoursSaved, 691.2)
  assert.equal(next.annualValueBase, 12096)
  assert.equal(operationalValueMatches(next), true)
  const model = calculateOpportunityValue(next)
  assert.equal(model.netValue?.toFixed(2), '2064.00')
  assert.equal(next.paybackMonths, model.paybackMonths)
  assert.match(preview.summary, /GBP 2,064/)
})

test('imperative updates show saved amounts and recalculate without replacing unrelated inputs', () => {
  const { next } = planFinance(item, complete)
  const inputs = { ...next.valueDriverInputs, benefitPool: 'Helpdesk', extra: { a: 1 } }
  const current = { ...next, valueDriverInputs: inputs, valueValidated: true }
  const snapshot = structuredClone(current)
  const change = 'Set adoption to 75%, annual recurring cost to GBP 1,800 and benefits start after 2 months.'
  const result = planFinance(current, change)
  assert.deepEqual(current, snapshot)
  assert.equal(result.preview.canApply, true)
  assert.equal(result.preview.changes.length, 2)
  assert.deepEqual(result.preview.changes.find(c => c.label === 'Adoption rate'),
    { label: 'Adoption rate', before: '80%', after: '75%', quote: 'adoption to 75%' })
  assert.match(result.preview.warnings.join(' '), /validation/)
  assert.equal(result.next.valueDriverInputs.benefitPool, 'Helpdesk')
  assert.deepEqual(result.next.valueDriverInputs.extra, { a: 1 })
  assert.equal(result.next.annualValueBase, 12096)
  assert.equal(calculateOpportunityValue(result.next).netValue, 760)
  assert.equal(planFinance(result.next, change).preview.canApply, false)
})

test('zero is explicit, missing costs stay unknown, manual benefit stays manual', () => {
  const result = planFinance(item, 'Set adoption to 0% and benefits start after 0 months.')
  assert.equal(result.preview.canApply, true)
  assert.deepEqual(result.next.valueDriverInputs.financialModel,
    { annualRecurringCost: null, monthsBeforeBenefits: 0, adoptionRate: 0, benefitAllocation: null })
  assert.equal(result.next.paybackMonths, null)
  assert.match(result.preview.warnings.join(' '), /annual recurring cost/)
  const manual = planFinance({ ...item, annualValue: 230, annualHoursSaved: 12 }, complete)
  assert.equal(manual.next.annualValue, 230)
  assert.equal(manual.next.annualHoursSaved, 12)
  assert.equal(manual.next.valueDriverInputs.useOperationalValue, undefined)
  assert.match(manual.preview.warnings.join(' '), /manual/)
})

test('ambiguous, invalid and cross-currency figures cannot be applied, including partial matches', () => {
  for (const text of [
    'Adoption 50% or 70%', 'Adoption 70%, adoption 50%', 'Adoption 60%, exception rate 999%',
    'Adoption 70%, hourly rate EUR 32', 'Adoption 60%, hourly rate CAD $39', 'Initial investment $2500',
    'Adoption -10%', '−10% adoption', 'Do not set adoption to 55%', 'Annual volume 1.2 million', 'Annual volume 12k',
    'Adoption 55% automation', 'Annual recurring cost £900 monthly', 'Adoption 65% is no longer valid',
    'Annual volume 1-2', 'Annual volume 34,56', 'Annual recurring cost GBP 190 per month',
    'Benefits start after 130 months', 'Initial investment GBP 100,000,000,000,000', 'Initial investment £3.432',
    'Adoption 70%' + ' '.repeat(6000),
  ]) assert.equal(planFinance(item, text).preview.canApply, false, text)
  assert.equal(planFinance({ ...item, currency: 'USD' }, 'Annual operating cost $3,400').preview.canApply, true)
  assert.equal(planFinance(item, 'Adoption 75% and adoption 75%').preview.changes.length, 1)
})

test('existing ranges constrain the base without silently erasing the endpoints', () => {
  const { next } = planFinance(item, complete)
  const constrained = { ...next, annualValueLow: 11000, annualValueHigh: 12500, investmentRequiredLow: 4200, investmentRequiredHigh: 5800 }
  for (const text of ['Automation 45%', 'Automation 85%', 'Initial investment £3000', 'Implementation cost £6000'])
    assert.equal(planFinance(constrained, text).preview.canApply, false, text)
  const inRange = planFinance(constrained, 'Set implementation cost to GBP 5300 and automation to 59%.')
  assert.equal(inRange.preview.canApply, true)
  assert.equal(inRange.next.annualValueLow, 11000)
  assert.equal(inRange.next.investmentRequiredHigh, 5800)
  assert.equal(inRange.next.investmentRequiredBase, 5300)
  assert.equal(inRange.next.annualValueBase, 11894.4)
})

test('governance, exclusions and lifecycle restrictions prevent even an actionable preview', () => {
  for (const condition of [
    { status: 'approved' }, { status: 'archived' }, { status: 'rejected' }, { priorityBand: 'do_not_pursue' },
    { latestDecision: 'approve' }, { latestDecision: 'reject' }, { latestDecision: 'defer' },
    { portfolioDecision: 'approve' }, { assessmentStatus: 'archived' }, { assessmentStatus: 'complete' },
  ]) assert.equal(planFinance({ ...item, ...condition }, 'Adoption 75%').preview.canApply, false)
})
