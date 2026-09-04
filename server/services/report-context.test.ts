import assert from 'node:assert/strict'
import test from 'node:test'
import { buildReportContext } from './report-context'

test('builds deterministic executive report context from production records', () => {
  const context = buildReportContext({
    organisationProfile: {
      profileSummary: 'Mid-market logistics provider.',
      operatingModel: 'Regional hub and spoke',
      primaryLocation: 'Manchester, UK',
      annualRevenueBand: '£25m-£50m',
      technologyLandscape: 'Dynamics 365 + on-premise WMS',
      strategicPriorities: ['Reduce manual data entry'],
      businessConstraints: ['Limited IT headcount'],
      aiMaturity: 2.4,
      dataMaturity: 2.1,
      automationMaturity: 3,
      governanceMaturity: 1.8,
      maturityNotes: 'No formal AI governance forum yet.',
    },
    opportunities: [{
      id: 'opp-1',
      title: 'Automate intake',
      currency: 'GBP',
      annualValue: '12000',
      annualValueLow: 9000,
      annualValueBase: 12000,
      annualValueHigh: 18000,
      investmentRequired: 3000,
      investmentRequiredLow: 2000,
      investmentRequiredBase: 3000,
      investmentRequiredHigh: 5000,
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
    validations: [
      {
        subjectType: 'opportunity',
        opportunityId: 'opp-1',
        question: 'Confirm baseline',
        response: 'Pending',
        outcome: 'review',
        status: 'open',
        evidenceType: 'interview',
        sourceReference: 'Ops manager interview',
        confidence: 'low',
        provenance: 'consultant',
        observedOn: null,
      },
      {
        subjectType: 'decision',
        opportunityId: 'opp-1',
        question: 'Approve pilot budget',
        response: 'Approved for Q4',
        outcome: 'confirmed',
        status: 'validated',
        confidence: 'high',
      },
    ],
    roadmap: [{
      id: 'roadmap-1',
      title: 'Intake pilot',
      status: 'ready',
      stage: 'quick_win',
      ownerUserId: 'user-1',
      targetDate: '2026-10-01',
      expectedValue: 12000,
      currency: 'GBP',
      successMeasures: ['Cycle time'],
    }],
    numericClaims: [{
      fieldPath: 'opportunities.opp-1.annualValue',
      claimedValue: 12000,
      unit: 'GBP/year',
      lowerBound: 9000,
      upperBound: 15000,
      validationStatus: 'pending',
    }],
    staleDependencies: [{
      dependentType: 'roadmap',
      dependentId: 'roadmap-1',
      dependsOnType: 'source_artifact',
      dependsOnId: 'source-1',
      staleSince: '2026-08-01T00:00:00.000Z',
    }],
    sourceArtifacts: [{
      id: 'source-1',
      kind: 'document',
      title: 'August exception report',
      uri: 'sharepoint://exceptions',
      status: 'active',
      version: 2,
      capturedAt: '2026-08-15T00:00:00.000Z',
    }],
  })

  assert.equal(context.baseline.profileSummary, 'Mid-market logistics provider.')
  assert.equal(context.baseline.aiMaturity, 2.4)
  assert.equal(context.decisionRoomMetrics.totalAnnualValue, 12000)
  assert.equal(context.decisionRoomMetrics.totalAnnualValueLow, 9000)
  assert.equal(context.decisionRoomMetrics.totalAnnualValueHigh, 18000)
  assert.equal(context.valueRanges[0]?.annualValueBase, 12000)
  assert.deepEqual(context.valueRanges[0]?.explicitRanges[0], {
    fieldPath: 'opportunities.opp-1.annualValue',
    claimedValue: 12000,
    unit: 'GBP/year',
    lowerBound: 9000,
    upperBound: 15000,
    validationStatus: 'pending',
  })
  assert.equal(context.solutionDetail[0]?.microsoftSolutionArea, 'Power Platform')
  assert.equal(context.solutionDetail[0]?.pilotPlan, 'Run a four-week pilot on one intake queue.')
  assert.equal(context.evidenceGaps[0]?.opportunityId, 'opp-1')
  assert.equal(context.evidenceAppendix.length, 2)
  assert.equal(context.decisions.length, 1)
  assert.equal(context.decisions[0]?.response, 'Approved for Q4')
  assert.equal(context.roadmapReadiness.readinessPercent, 100)
  assert.equal(context.roadmapSummary[0]?.ownerAssigned, true)
  assert.equal(context.staleDependencyWarnings.length, 1)
  assert.equal(context.sourceArtifacts[0]?.title, 'August exception report')
  assert.ok(context.materialRisks.length >= 3)
})

test('defaults baseline and solution detail safely when data is missing', () => {
  const context = buildReportContext({
    opportunities: [],
    validations: [],
    roadmap: [],
    numericClaims: [],
    staleDependencies: [],
  })

  assert.equal(context.baseline.profileSummary, '')
  assert.equal(context.baseline.aiMaturity, null)
  assert.deepEqual(context.solutionDetail, [])
  assert.deepEqual(context.evidenceAppendix, [])
  assert.deepEqual(context.decisions, [])
  assert.deepEqual(context.roadmapSummary, [])
})

test('groups totals by currency without conflating mixed currencies', () => {
  const context = buildReportContext({
    opportunities: [
      {
        id: 'opp-gbp',
        title: 'GBP Case',
        currency: 'GBP',
        annualValue: 50000,
        annualValueBase: 50000,
        investmentRequired: 15000,
        investmentRequiredBase: 15000,
        paybackMonths: 4,
        valueConfidence: 'high',
        valueValidated: true,
        valueAssumptions: [],
        status: 'validated',
      },
      {
        id: 'opp-usd',
        title: 'USD Case',
        currency: 'USD',
        annualValue: 10000,
        annualValueBase: 10000,
        investmentRequired: 5000,
        investmentRequiredBase: 5000,
        paybackMonths: 6,
        valueConfidence: 'medium',
        valueValidated: false,
        valueAssumptions: [],
        status: 'validated',
      },
    ],
    validations: [],
    roadmap: [],
    numericClaims: [],
    staleDependencies: [],
  })

  assert.equal(context.isMixedCurrency, true)
  assert.equal(context.currencySummaries.length, 2)
  const gbp = context.currencySummaries.find((s) => s.currency === 'GBP')
  const usd = context.currencySummaries.find((s) => s.currency === 'USD')
  assert.ok(gbp)
  assert.ok(usd)
  assert.equal(gbp.totalAnnualValue, 50000)
  assert.equal(gbp.validatedAnnualValue, 50000)
  assert.equal(usd.totalAnnualValue, 10000)
  assert.equal(usd.validatedAnnualValue, 0)
  assert.equal(usd.provisionalAnnualValue, 10000)
})
