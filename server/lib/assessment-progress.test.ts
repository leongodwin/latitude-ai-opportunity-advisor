import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateAssessmentProgress } from './assessment-progress'

test('weights discovery, validation, evidence, value, roadmap and decisions', () => {
  const result = calculateAssessmentProgress({
    selectedDiscovery: 2,
    opportunities: 2,
    completeOpportunities: 1,
    evidence: 2,
    confirmedEvidence: 1,
    processValidations: 2,
    confirmedProcessValidations: 2,
    value: 2,
    solution: 2,
    roadmap: 1,
    roadmapReady: 1,
    decisions: 1,
    confirmedDecisions: 1,
  })

  assert.equal(result.progress, 74)
  assert.equal(result.breakdown.discovery, 15)
  assert.equal(result.breakdown.processValidation, 15)
  assert.equal(result.readiness, 'building')
})

test('does not report progress when records are absent', () => {
  const result = calculateAssessmentProgress({
    selectedDiscovery: 0,
    opportunities: 0,
    completeOpportunities: 0,
    evidence: 0,
    confirmedEvidence: 0,
    processValidations: 0,
    confirmedProcessValidations: 0,
    value: 0,
    solution: 0,
    roadmap: 0,
    roadmapReady: 0,
    decisions: 0,
    confirmedDecisions: 0,
  })
  assert.equal(result.progress, 0)
  assert.equal(result.readiness, 'not_started')
})
