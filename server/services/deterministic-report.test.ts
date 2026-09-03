import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDeterministicAdvisorReport } from './deterministic-report'
import { buildReportContext } from './report-context'

function sampleContext() {
  return buildReportContext({
    organisationProfile: {
      profileSummary: 'Mid-market professional services firm.',
      operatingModel: '',
      primaryLocation: '',
      annualRevenueBand: '',
      technologyLandscape: '',
      strategicPriorities: [],
      businessConstraints: [],
      aiMaturity: 2.5,
      dataMaturity: null,
      automationMaturity: null,
      governanceMaturity: null,
      maturityNotes: '',
    },
    opportunities: [{
      id: 'opp-1',
      title: 'Automate intake',
      currency: 'GBP',
      annualValue: '12000',
      investmentRequired: 3000,
      paybackMonths: 3,
      valueConfidence: 'medium',
      valueValidated: false,
      valueAssumptions: ['12 hours saved per week'],
      status: 'validated',
      priorityBand: 'now',
      microsoftSolutionArea: 'Power Platform',
      microsoftProducts: ['Power Automate', 'AI Builder'],
      microsoftCapability: 'Document processing',
      solutionRationale: 'Structured intake documents suit extraction models.',
      solutionConfidence: 'medium',
      solutionArchitecture: 'AI Builder extracts fields; Power Automate routes exceptions.',
      solutionPrerequisites: ['Connector access to the case system'],
      solutionControls: ['Human review of low-confidence extractions'],
      licensingConsiderations: 'Requires AI Builder credits.',
      implementationConsiderations: 'Pilot with one team before wider rollout.',
      pilotPlan: 'Run a four-week pilot on one intake queue.',
      leadershipRationale: 'Removes the slowest step in the intake process.',
    }],
    validations: [{
      subjectType: 'opportunity',
      opportunityId: 'opp-1',
      question: 'Confirm baseline volume',
      response: 'Pending confirmation from operations',
      outcome: 'review',
      status: 'open',
      evidenceType: 'interview',
      sourceReference: 'Ops manager interview',
      confidence: 'low',
      provenance: 'consultant',
      observedOn: null,
    }],
    roadmap: [{
      id: 'roadmap-1',
      title: 'Intake pilot',
      status: 'blocked',
      stage: 'quick_win',
      ownerUserId: null,
      targetDate: null,
      expectedValue: 12000,
      currency: 'GBP',
      successMeasures: [],
    }],
    numericClaims: [],
    staleDependencies: [],
  })
}

test('builds a schema-valid deterministic report from populated evidence', () => {
  const context = sampleContext()
  const report = buildDeterministicAdvisorReport(context, { assessmentName: 'Northstar Q3' })

  assert.match(report.executiveSummary, /AI-assisted synthesis was unavailable/)
  assert.equal(report.recommendations.length, 1)
  assert.equal(report.recommendations[0].title, 'Automate intake')
  assert.match(report.recommendations[0].rationale, /Power Platform/)
  assert.ok(report.recommendations[0].evidence.some((item) => item.includes('12 hours saved per week')))
  assert.ok(report.recommendations[0].evidence.some((item) => item.includes('Ops manager') || item.includes('Pending confirmation')))
  assert.equal(report.recommendations[0].confidence, 'medium')
  assert.ok(report.risks.length > 0)
  assert.ok(report.materialRisks?.some((risk) => risk.title.includes('Value case')))
  assert.ok(report.nextQuestions.length > 0)
  assert.ok(report.nextQuestions.length >= 3)
  assert.equal(report.decisionPack.recommendation, 'validate')
  assert.equal(report.decisionPack.quantifiedOutcome.annualValueBase, 12000)
  assert.ok(report.decisionPack.decisionAsks.length > 0)
  assert.ok(report.decisionPack.decisionAsks.length >= 4)
})

test('produces a safe placeholder recommendation when no opportunities exist', () => {
  const context = buildReportContext({
    opportunities: [],
    validations: [],
    roadmap: [],
    numericClaims: [],
    staleDependencies: [],
  })
  const report = buildDeterministicAdvisorReport(context)

  assert.equal(report.recommendations.length, 1)
  assert.match(report.recommendations[0].title, /Populate opportunities/)
  assert.equal(report.recommendations[0].confidence, 'low')
  assert.ok(report.risks.length > 0)
  assert.ok(report.nextQuestions.length > 0)
})
