import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePortfolioFieldProposals } from './portfolio-compiler'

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
