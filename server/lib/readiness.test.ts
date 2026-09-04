import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateDecisionReadiness } from './readiness'

const completeOpportunity = {
  id: 'opp-1',
  title: 'Automate intake',
  ownerUserId: 'user-1',
  valueValidated: true,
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

test('requires direct source-linked evidence and complete delivery gates for approval', () => {
  const input = {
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
  assert.equal(evaluateDecisionReadiness(input).ready, true)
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
