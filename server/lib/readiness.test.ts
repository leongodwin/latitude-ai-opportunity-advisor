import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateDecisionReadiness } from './readiness'

const completeOpportunity = {
  id: 'opp-1',
  title: 'Automate intake',
  currency: 'GBP',
  ownerUserId: 'user-1',
  valueValidated: true,
  valueDriverInputs: { financialModel: { annualRecurringCost: 0, adoptionRate: 1, benefitAllocation: 1, monthsBeforeBenefits: 0 } },
  annualValueLow: 10,
  annualValueBase: 20,
  annualValueHigh: 30,
  investmentRequiredLow: 1,
  investmentRequiredBase: 2,
  investmentRequiredHigh: 3,
  valueFormula: 'volume × hours × rate',
  valueSource: 'Finance extract',
  valueAssumptions: ['Adoption remains stable'],
  microsoftSolutionArea: 'Power Platform',
  microsoftProducts: ['Power Automate'],
  microsoftCapability: 'Workflow orchestration',
  solutionRationale: 'Fits the current intake pattern',
  solutionArchitecture: 'Flow routes exceptions for human review',
  solutionPrerequisites: ['Connector access'],
  solutionControls: ['Human review'],
  licensingConsiderations: 'Existing licence',
  implementationConsiderations: 'Pilot one team',
  pilotPlan: 'Four-week pilot',
  leadershipRationale: 'Reduces cycle time',
}

const completeInput = {
    opportunities: [completeOpportunity],
    validations: [{
      opportunityId: 'opp-1',
      status: 'validated',
      outcome: 'confirmed',
      sourceArtifactId: 'artifact-1',
      sourceArtifactActive: true,
      sourceReference: 'Finance extract',
    }],
    roadmap: [{
      opportunityId: 'opp-1',
      ownerUserId: 'user-1',
      targetDate: '2026-10-01',
      successMeasures: ['Cycle time'],
      status: 'ready',
    }],
}

test('requires direct source-linked evidence and complete delivery gates for approval', () => {
  const input = completeInput
  assert.equal(evaluateDecisionReadiness(input).ready, true)
  const excluded = { ...completeOpportunity, id:'opp-2', priorityBand:'do_not_pursue', valueValidated:false }
  assert.equal(evaluateDecisionReadiness({...input,opportunities:[completeOpportunity,excluded]}).ready,true)
  assert.equal(evaluateDecisionReadiness({...input,opportunities:[excluded]}).ready,false)
  const overlapping = { ...completeOpportunity, currency:'GBP', valueDriverInputs:{
    benefitPool:'Hours saved', financialModel:{annualRecurringCost:0,benefitAllocation:0.6,adoptionRate:1,monthsBeforeBenefits:0},
  }}
  const valueGate=evaluateDecisionReadiness({...input,opportunities:[overlapping,{...overlapping,id:'opp-2'}]}).gates.find(item=>item.id==='value')
  assert.equal(valueGate?.reasonCode,'portfolio_values_unreconciled')
  assert.equal(valueGate?.targetId, 'opp-1')
  assert.equal(evaluateDecisionReadiness({
    ...input,
    validations: [{ ...input.validations[0], sourceArtifactId: null, sourceReference: 'Generic label' }],
  }).blockers.includes('evidence'), true)
})

test('does not count duplicate or legacy label-only evidence as approval-ready coverage', () => {
  const result = evaluateDecisionReadiness({
    opportunities: [completeOpportunity, { ...completeOpportunity, id: 'opp-2' }],
    validations: [
      {
        opportunityId: 'opp-1',
        status: 'validated',
        outcome: 'confirmed',
        sourceArtifactId: 'artifact-1',
        sourceArtifactActive: true,
      },
      {
        opportunityId: 'opp-1',
        status: 'validated',
        outcome: 'confirmed',
        sourceArtifactId: 'artifact-2',
        sourceArtifactActive: true,
      },
      {
        opportunityId: 'opp-2',
        status: 'validated',
        outcome: 'confirmed',
        sourceReference: 'Long legacy label without registered source',
      },
    ],
    roadmap: [
      {
        opportunityId: 'opp-1',
        ownerUserId: 'user-1',
        targetDate: '2026-10-01',
        successMeasures: ['Cycle time'],
        status: 'ready',
      },
      {
        opportunityId: 'opp-2',
        ownerUserId: 'user-1',
        targetDate: '2026-10-01',
        successMeasures: ['Cycle time'],
        status: 'ready',
      },
    ],
  })
  assert.equal(result.ready, false)
  assert.ok(result.blockers.includes('evidence'))
})

test('does not approve incomplete value or solution data', () => {
  const result = evaluateDecisionReadiness({
    opportunities: [{ ...completeOpportunity, valueFormula: '', microsoftProducts: [] }],
    validations: [],
    roadmap: [],
  })
  assert.equal(result.ready, false)
  assert.ok(result.blockers.includes('value'))
  assert.ok(result.blockers.includes('solution'))
})

test('an explicit financial model with unknown recurring cost blocks value readiness', () => {
  const result = evaluateDecisionReadiness({
    opportunities: [{ ...completeOpportunity, valueDriverInputs: { financialModel: { annualRecurringCost: null, adoptionRate: 1, benefitAllocation: 1, monthsBeforeBenefits: 0 } } }],
    validations: [], roadmap: [],
  })
  assert.ok(result.blockers.includes('value'))
})

test('readiness requires a full attested model even on a legacy case and identifies the affected case per gate', () => {
  const stale = { ...completeOpportunity, id: 'opp-2', ownerUserId: null, valueDriverInputs: {}, microsoftProducts: [] }
  const result = evaluateDecisionReadiness({ ...completeInput, opportunities: [completeOpportunity, stale] })
  assert.deepEqual(result.blockers, ['evidence', 'ownership', 'value', 'solution', 'roadmap'])
  assert.ok(result.gates.filter(gate => !gate.passed).every(gate => gate.targetId === 'opp-2'))
  const unknown = evaluateDecisionReadiness({ ...completeInput, opportunities: [completeOpportunity, { ...stale, currency: undefined }] })
  assert.equal(unknown.gates.find(gate => gate.id === 'value')?.targetId, 'opp-2')
  for (const excluded of [{ latestDecision: 'defer' }, { latestDecision: 'reject' }, { status: 'deferred' }]) {
    assert.equal(evaluateDecisionReadiness({ ...completeInput, opportunities: [completeOpportunity, { ...stale, ...excluded }] }).ready, true)
  }
})

test('a decision, an inactive source or explicitly unverified evidence cannot satisfy the evidence gate', () => {
  for (const change of [{ subjectType: 'decision' }, { sourceArtifactActive: false }, { confidence: 'unverified' }, { sourceArtifactId: ' ' }]) {
    const input = { ...completeInput, validations: [{ ...completeInput.validations[0], ...change }] }
    assert.deepEqual(evaluateDecisionReadiness(input).blockers, ['evidence'])
  }
  assert.equal(evaluateDecisionReadiness(completeInput).ready, true)
})

test('an open financial conflict blocks approval despite other confirmed evidence until resolved', () => {
  const conflict = {
    ...completeInput.validations[0], id: 'v2', sourceArtifactId: 'new', status: 'open', outcome: 'review',
    subjectType: 'opportunity', response: 'Adoption rate 60%.',
  }
  const result = evaluateDecisionReadiness({ ...completeInput, validations: [...completeInput.validations, conflict] })
  assert.deepEqual(result.blockers, ['financial_disputes'])
  assert.equal(result.gates.find(item => item.id === 'financial_disputes')?.targetId, 'opp-1')
  for (const change of [{ status: 'superseded' }, { outcome: 'rejected' }, { response: 'Adoption rate 100%.' }, { opportunityId: 'unrelated' }]) {
    assert.equal(evaluateDecisionReadiness({ ...completeInput, validations: [...completeInput.validations, { ...conflict, ...change }] }).ready, true)
  }
})

test('first year losses or no payback require a distinct strategic explanation before approval', () => {
  for (const financialModel of [
    { ...completeOpportunity.valueDriverInputs.financialModel, monthsBeforeBenefits: 12 },
    { ...completeOpportunity.valueDriverInputs.financialModel, adoptionRate: 0 },
  ]) {
    const assess = (strategicJustification: string) => evaluateDecisionReadiness({
      ...completeInput,
      opportunities: [{ ...completeOpportunity, valueDriverInputs: { financialModel, strategicJustification } }],
    })
    const result = assess(' ')
    assert.deepEqual(result.blockers, ['strategic_justification'])
    assert.equal(result.gates.find(item => item.id === 'strategic_justification')?.targetId, 'opp-1')
    assert.equal(assess('Keep evidence of mandatory checks for the annual audit.').ready, true)
  }
})

test('specific leadership and initiative gaps replace generic prompts, deferrals leave no spurious case checks',()=>{
  const result=evaluateDecisionReadiness({...completeInput,opportunities:[{...completeOpportunity,leadershipRationale:''}],
    roadmap:[{...completeInput.roadmap[0],status:'draft'}]})
  assert.deepEqual(result.gates.find(gate=>gate.id==='solution')?.requiredInputs,['leadership rationale'])
  assert.match(result.gates.find(gate=>gate.id==='roadmap')!.detail,/draft/)
  const held=evaluateDecisionReadiness({...completeInput,opportunities:[{...completeOpportunity,latestDecision:'defer'}]})
  assert.deepEqual(held.blockers,['opportunities'])
  assert.equal(held.ready,false)
})
