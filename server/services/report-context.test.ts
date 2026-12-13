import assert from 'node:assert/strict'
import test from 'node:test'
import { buildReportContext } from './report-context'
import { latestDecisionFor, withLatestDecision } from '../lib/governance'

test('governance uses the most recent case instruction independently of portfolio decisions', () => {
  const item = { id: 'o1', status: 'approved' }
  const prior = { id: 'd1', opportunityId: 'o1', decision: 'approve', createdAt: '2026-01-01' }
  const hold = { ...prior, id: 'd2', decision: 'defer', createdAt: '2026-02-01' }
  const portfolio = { ...prior, id: 'd3', opportunityId: null, decision: 'approve', createdAt: '2026-04-01' }
  const decisions = [prior, portfolio, hold]
  assert.equal(latestDecisionFor(null, decisions), portfolio)
  assert.equal(withLatestDecision(item, decisions).status, 'deferred')
  assert.equal(withLatestDecision({ status: 'draft' }, decisions).governanceDecision, null)
  assert.equal(withLatestDecision({ ...item, status: 'draft' }, [prior]).status, 'draft')
  assert.equal(withLatestDecision({ ...item, status: 'archived' }, decisions).status, 'archived')
  const validate = { ...hold, decision: 'validate', createdAt: new Date('2026-03-01') }
  assert.equal(withLatestDecision(item, [...decisions, validate]).status, 'review')
  assert.equal(withLatestDecision(item, [{ ...validate, decision: 'reject' }, ...decisions]).status, 'rejected')
  assert.deepEqual(item, { id: 'o1', status: 'approved' })
})

test('a deferred case retains its baseline without inflating active totals or readiness counts', () => {
  const item = {
    id: 'o1', title: 'Invoice checks', currency: 'USD', annualValue: 35000, investmentRequired: 10000,
    paybackMonths: null, valueConfidence: 'medium', valueValidated: false, valueAssumptions: [],
    status: 'approved', microsoftProducts: ['Power Automate'],
  }
  const report = buildReportContext({
    opportunities: [item, { ...item, id: 'o2', status: 'draft', title: 'Intake', currency: 'GBP', annualValue: 17000 }],
    validations: [], roadmap: [], numericClaims: [], staleDependencies: [],
    intendedDecision: 'Decide on a pilot', scopeExclusions: ['Full rollout', 'Full rollout', ''],
    governanceDecisions: [{ id: 'd', decision: 'defer', opportunityId: 'o1', createdAt: '2026-12-13', rationale: 'Quote disputed.' }],
  })
  assert.equal(report.valueRanges[0].status, 'deferred')
  assert.equal(report.valueRanges[0].recordedStatus, 'approved')
  assert.equal(report.valueRanges[0].governanceDecision?.rationale, 'Quote disputed.')
  assert.equal(report.valueRanges[0].calculation.benefit, 35000)
  assert.equal(report.solutionDetail[0].status, 'deferred')
  assert.equal(report.decisionRoomMetrics.approvedOpportunities, 0)
  assert.equal(report.decisionRoomMetrics.opportunitiesByStatus.deferred, 1)
  assert.equal(report.decisionRoomMetrics.totalAnnualValue, 17000)
  assert.equal(report.decisionRoomMetrics.primaryCurrency, 'GBP')
  assert.equal(report.intendedDecision, 'Decide on a pilot')
  assert.deepEqual(report.scopeExclusions, ['Full rollout'])
})

test('counts only validated confirmations linked to an active source', () => {
  const row = {subjectType:'opportunity',question:'Volume?',response:'200',status:'validated',outcome:'confirmed',sourceArtifactId:'s1'}
  const context=buildReportContext({
    opportunities:[], roadmap:[], numericClaims:[], staleDependencies:[],
    validations:[row,{...row,status:'open'},{...row,outcome:'partial'},{...row,sourceArtifactActive:false},{...row,sourceArtifactId:null}],
  })
  assert.equal(context.decisionRoomMetrics.evidenceConfirmed,1)
  assert.equal(context.evidenceGaps.length,4)
})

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
        annualValueLow: 40000,
        annualValueBase: 50000,
        annualValueHigh: 60000,
        investmentRequired: 15000,
        investmentRequiredLow: 10000,
        investmentRequiredBase: 15000,
        investmentRequiredHigh: 20000,
        valueDriverInputs: { financialModel: {
          annualRecurringCost: 2000, adoptionRate: 0.8, benefitAllocation: 1, monthsBeforeBenefits: 3,
        } },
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
  assert.equal(context.decisionRoomMetrics.totalAnnualValue, null)
  assert.equal(context.decisionRoomMetrics.totalInvestmentRequiredBase, null)
  assert.equal(context.decisionRoomMetrics.primaryCurrency, 'mixed')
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

test('partial ranges and blank figures never use a point estimate to fill gaps or count excluded cases', () => {
  const row = {
    title: 'Review', currency: ' gbp ', annualValue: 5000, annualValueLow: ' ', annualValueBase: null, annualValueHigh: 8000,
    investmentRequired: ' ', paybackMonths: null, valueConfidence: 'low', valueValidated: false, valueAssumptions: [], status: 'draft',
  }
  const input = { validations: [], roadmap: [], numericClaims: [], staleDependencies: [] }
  const context = buildReportContext({ ...input, opportunities: [
    row, { ...row, currency: 'USD', priorityBand: 'do_not_pursue' }, { ...row, currency: 'EUR', status: 'rejected' },
    { ...row, currency: 'GBP', annualValueLow: 0, annualValueBase: 0, annualValueHigh: 0, investmentRequired: 100 },
  ] })
  assert.equal(context.isMixedCurrency, false)
  assert.equal(context.currencySummaries[0].currency, 'GBP')
  assert.equal(context.currencySummaries[0].opportunityCount, 2)
  assert.equal(context.decisionRoomMetrics.totalAnnualValue, null)
  assert.equal(context.decisionRoomMetrics.totalAnnualValueLow, null)
  assert.equal(context.decisionRoomMetrics.totalAnnualValueHigh, 8000)
  assert.equal(context.decisionRoomMetrics.totalInvestmentRequired, null)
  assert.equal(context.decisionRoomMetrics.opportunitiesTotal, 4)
  const unpriced = buildReportContext({ ...input, opportunities: [{ ...row, currency: '' }] })
  assert.equal(unpriced.decisionRoomMetrics.primaryCurrency, 'unknown')
  assert.equal(unpriced.decisionRoomMetrics.totalAnnualValueHigh, null)
  assert.match(unpriced.financialWarnings[0], /missing currency/)
})
