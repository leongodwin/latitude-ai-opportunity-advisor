import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePortfolioFieldProposals } from './portfolio-compiler'

const inputCase = {
  id: 'case', version: 1, title: 'Processing', status: 'candidate', currency: 'GBP',
  valueConfidence: 'low' as const, solutionConfidence: 'low' as const, valueSource: '', valueAssumptions: [],
  annualValueLow: null, annualValueBase: null, annualValueHigh: null, investmentRequiredLow: null,
  investmentRequiredBase: null, investmentRequiredHigh: null, annualHoursSaved: null, paybackMonths: null, nextStep: '',
}
const observation = {
  id: 'obs', opportunityId: 'case', question: '', response: 'Review the processing baseline.',
  sourceReference: 'Operations', sourceArtifactId: 'source', confidence: 'medium' as const, outcome: 'review', status: 'open',
}
test('compiler uses the editor calculation for costs, adoption, allocation and delayed start', () => {
  const financialModel = { annualRecurringCost: 6000, adoptionRate: 0.5, benefitAllocation: 0.5, monthsBeforeBenefits: 6 }
  const [proposal] = compilePortfolioFieldProposals({
    opportunities: [{ ...inputCase, annualValueBase: 120000, investmentRequiredBase: 12000, valueDriverInputs: { financialModel } }],
    validations: [observation], numericClaims: [],
  })
  assert.equal(proposal.proposedChanges.paybackMonths, 13.5)
})

test('compiler derives a provisional cash baseline only from complete operating drivers and preserves shared facts', () => {
  const response = '3,000 invoices per month, 8 minutes each. £25 per hour. Automation rate 75%. Exception rate 10%. Cashable share 20%.'
  const [proposal] = compilePortfolioFieldProposals({
    opportunities: [{ ...inputCase, valueDriverInputs: { sharedFacts: { owner: 'Operations' } } }],
    validations: [{ ...observation, response }], numericClaims: [],
  })
  const inputs = proposal.proposedChanges.valueDriverInputs as Record<string, unknown>
  assert.deepEqual(inputs.sharedFacts, { owner: 'Operations' })
  assert.equal(inputs.useOperationalValue, true)
  assert.equal(proposal.proposedChanges.annualHoursSaved, 3240)
  assert.equal(proposal.proposedChanges.annualValueBase, 16200)
  assert.equal(proposal.proposedChanges.paybackMonths, undefined)
  assert.equal(proposal.proposedChanges.valueValidated, undefined)
})

test('compiler retains missing base instead of borrowing a low value, conflicting claim or mismatched currency', () => {
  const claim = {
    id: 'claim', opportunityId: 'case', fieldPath: 'annualValueBase', claimedValue: 100, lowerBound: null,
    upperBound: null, unit: 'GBP', validationStatus: 'confirmed' as const,
  }
  const [proposal] = compilePortfolioFieldProposals({
    opportunities: [inputCase], validations: [observation],
    numericClaims: [claim, { ...claim, claimedValue: 90 }, { ...claim, fieldPath: 'annualValueLow', claimedValue: 80 },
      { ...claim, fieldPath: 'investmentRequiredBase', unit: 'USD' }],
  })
  assert.equal(proposal.proposedChanges.annualValueLow, 80)
  assert.equal(proposal.proposedChanges.annualValueBase, undefined)
  assert.equal(proposal.proposedChanges.investmentRequiredBase, undefined)
})

test('compilePortfolioFieldProposals builds evidence-aware field updates with provenance', () => {
  const proposals = compilePortfolioFieldProposals({
    opportunities: [{
      id: 'opp-1',
      title: 'Automate intake',
      status: 'review',
      valueConfidence: 'low',
      solutionConfidence: 'unvalidated',
      valueAssumptions: [],
      valueSource: '',
      annualValueLow: null,
      annualValueBase: null,
      annualValueHigh: null,
      investmentRequiredLow: null,
      investmentRequiredBase: null,
      investmentRequiredHigh: null,
      annualHoursSaved: null,
      paybackMonths: null,
      nextStep: '',
      version: 3,
    }],
    validations: [{
      id: 'validation-1',
      opportunityId: 'opp-1',
      response: 'Operations confirmed 240 hours of manual triage each year.',
      question: 'What evidence supports the opportunity?',
      sourceReference: 'Ops workshop',
      sourceArtifactId: 'artifact-1',
      confidence: 'high',
      outcome: 'confirmed',
      status: 'validated',
    }],
    numericClaims: [{
      id: 'claim-1',
      opportunityId: 'opp-1',
      fieldPath: 'opportunities.opp-1.annualValueBase',
      claimedValue: 40000,
      lowerBound: null,
      upperBound: null,
      unit: 'GBP/year',
      validationStatus: 'confirmed',
      version: 7,
    }],
  })

  assert.equal(proposals.length, 1)
  assert.equal(proposals[0]?.targetId, 'opp-1')
  assert.equal(proposals[0]?.proposedChanges.valueValidated, undefined)
  assert.ok(proposals[0]?.fields?.some((field) => field.fieldPath === 'valueSource'))
  const annualValueField = proposals[0]?.fields?.find((field) => field.fieldPath === 'annualValueBase')
  assert.equal(annualValueField?.provenance?.numericClaimId, 'claim-1')
  assert.equal(annualValueField?.provenance?.numericClaimVersion, 7)
  assert.equal(proposals[0]?.metadata?.confirmedNumericClaimCount, 1)
  assert.equal(proposals[0]?.group?.key, 'case:opp-1')
})
