import { reviewFindings } from './financial-disputes'
import { strict as assert } from 'node:assert'
import test from 'node:test'
import { calculateOpportunityValue, operationalValueMatches, readFinancialModel } from './opportunity-value'
import {
  operationalDraft,
  applyRangeProposal,
  changeInput,
  rangeProposal,
  unorderedRanges,
} from '../../src/platform/workflow/reviewInputs'

const draft = {
  currency: 'GBP',
  ownerUserId: 'owner',
  riskScore: 2,
  annualValueBase: null,
  investmentRequiredBase: 12000,
  valueAssumptions: ['Workshop estimate'],
  valueDriverInputs: {
    useOperationalValue: true,
    driverSources: { hourlyRate: { quote: 'Loaded cost is £30' } },
    operationalDrivers: {
      annualVolume: 36000,
      minutesPerItem: 8,
      hourlyRate: 30,
      automationRate: 0.5,
      cashableShare: 0.6,
      exceptionRate: null,
    },
    financialModel: {
      annualRecurringCost: 2000,
      adoptionRate: 0.8,
      benefitAllocation: 1,
      monthsBeforeBenefits: 3,
    },
  },
}

test('one review preserves the owner, scores and source trail as linked assumptions change', () => {
  assert.equal(calculateOpportunityValue(draft).paybackMonths, null)
  const edited = changeInput(draft, 'exceptionRate', 0)
  assert.ok(operationalValueMatches(edited))
  const calc = calculateOpportunityValue(edited)
  assert.equal(calc.netValue, 11920)
  assert.equal(calc.paybackMonths, 7.61)
  const next = changeInput(edited, 'cashableShare', 0.2)
  const finance = { ...next, investmentRequiredBase: 18000 }
  assert.equal(calculateOpportunityValue(finance).netValue, -11360)
  assert.equal(calculateOpportunityValue(finance).paybackMonths, 26.32)
  const partial = changeInput(finance, 'adoptionRate', null)
  assert.equal(calculateOpportunityValue(partial).paybackMonths, null)
  assert.equal(readFinancialModel(partial.valueDriverInputs)?.benefitAllocation, 1)
  assert.equal(partial.ownerUserId, 'owner')
  assert.equal(partial.riskScore, 2)
  assert.deepEqual(partial.valueDriverInputs.driverSources, draft.valueDriverInputs.driverSources)
  assert.equal(draft.valueDriverInputs.operationalDrivers.exceptionRate, null)
})

test('sensitivity is explicit, auditable, rounded and limited to missing endpoints', () => {
  const item = { ...draft, annualValueBase: 43200.05, annualValueLow: 0, investmentRequiredHigh: 15000 }
  for (const value of [null, -1, 101, NaN, Infinity]) assert.equal(rangeProposal(item, value), null)
  const updated = applyRangeProposal(item, 20)
  assert.equal(updated.annualValueLow, 0)
  assert.equal(updated.investmentRequiredHigh, 15000)
  assert.deepEqual(rangeProposal(item, 20)?.patch, { annualValueHigh: 51840.06, investmentRequiredLow: 9600 })
  assert.match(updated.valueAssumptions[1], /Illustrative sensitivity of 20%/)
  assert.equal(updated.valueAssumptions[0], item.valueAssumptions[0])
  assert.equal(rangeProposal(updated, 50), null)
  assert.deepEqual(rangeProposal(draft, 0)?.patch, {
    investmentRequiredLow: 12000,
    investmentRequiredHigh: 12000,
  })
  assert.equal(rangeProposal({ annualValue: 1000 }, 20), null)
})

test('incorrect or incomplete ranges do not produce invented limits', () => {
  assert.deepEqual(
    unorderedRanges({
      annualValueLow: 30,
      annualValueHigh: 10,
      investmentRequiredBase: 0,
      investmentRequiredLow: 1,
    }),
    ['Annual value', 'Investment'],
  )
  assert.equal(rangeProposal({ ...draft, investmentRequiredLow: 15000 }, 10), null)
  assert.deepEqual(unorderedRanges({ annualValueLow: 0, annualValueBase: 0, annualValueHigh: 0 }), [])
  const manual = { annualValueBase: 5000, valueDriverInputs: { useOperationalValue: false } }
  assert.equal(changeInput(manual, 'hourlyRate', 50).annualValueBase, 5000)
})

test('linking labour before entering financial assumptions produces a saveable partial model', () => {
  const item = operationalDraft(
    { annualValue: null },
    {
      useOperationalValue: true,
      operationalDrivers: { ...draft.valueDriverInputs.operationalDrivers, exceptionRate: 0 },
    },
  )
  assert.equal(item.annualValue, 43200)
  assert.equal(calculateOpportunityValue(item).netValue, null)
  assert.deepEqual(readFinancialModel(item.valueDriverInputs), {
    annualRecurringCost: null,
    adoptionRate: null,
    benefitAllocation: null,
    monthsBeforeBenefits: null,
  })
  assert.equal(calculateOpportunityValue(item).paybackMonths, null)
})

test('short replies and withdrawn estimates match the dispute review and retain verbatim sources', () => {
  const item = { ...draft, id: 'case' }
  const source = {
    opportunityId: item.id,
    id: 'answer',
    sourceReference: 'Finance',
    question: 'What is the cashable share?',
    response: '20%',
    outcome: 'review',
    status: 'open',
  }
  const result = reviewFindings(item, [source])
  assert.deepEqual(result.conflicts, ['cashableShare'])
  assert.equal(result.candidates[0].quote, '20%')
  assert.equal(result.disputes[0].changes[0].proposed, 0.2)
  const revised = { ...source, response: 'Cashable share is 60%, replacing 20%.' }
  assert.deepEqual(reviewFindings(item, [revised]).conflicts, [])
  const unknown = { id: item.id, currency: 'GBP' }
  assert.equal(
    reviewFindings(unknown, [source, { ...source, response: 'Cashable share is 60%' }]).applied.length,
    0,
  )
  assert.equal(
    reviewFindings(unknown, [{ ...source, response: 'Cashable share of 60% is incorrect.' }]).applied.length,
    0,
  )
})
