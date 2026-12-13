import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDeterministicAdvisorReport } from './deterministic-report'
import { buildReportContext } from './report-context'

function approvedCase(): Parameters<typeof buildReportContext>[0] {
  return {
    intendedDecision: 'Should we pilot invoice checks?',
    scopeExclusions: ['Automatic payments'],
    opportunities: [{
      id: 'c1', title: 'Invoice checks', status: 'approved', ownerUserId: 'owner',
      currency: 'GBP', annualValue: 43200, annualValueLow: 30000, annualValueBase: 43200, annualValueHigh: 50000,
      investmentRequired: 12000, investmentRequiredLow: 10000, investmentRequiredBase: 12000, investmentRequiredHigh: 15000,
      paybackMonths: null, valueAssumptions: ['Stable volumes'], valueConfidence: 'high', valueValidated: true,
      valueSource: 'Finance', valueFormula: 'Labour cost saved', valueDriverInputs: {
        useOperationalValue: true,
        operationalDrivers: { annualVolume: 36000, minutesPerItem: 8, hourlyRate: 30, automationRate: 0.5, exceptionRate: 0, cashableShare: 0.6 },
        financialModel: { annualRecurringCost: 2000, adoptionRate: 0.8, benefitAllocation: 1, monthsBeforeBenefits: 3 },
      },
      microsoftSolutionArea: 'Automation', microsoftProducts: ['Power Automate'], microsoftCapability: 'Flow',
      solutionRationale: 'Compare fields', solutionArchitecture: 'Review before posting',
      solutionPrerequisites: ['Access'], solutionControls: ['Human review'], licensingConsiderations: 'Per flow',
      implementationConsiderations: 'Shadow run', pilotPlan: 'Compare with manual review', leadershipRationale: 'Reduce rework',
    }],
    governanceDecisions: [{ id: 'g1', opportunityId: 'c1', decision: 'approve', rationale: 'Pilot only.', createdAt: '2026-11-01' }],
    validations: [{
      id: 'v1', opportunityId: 'c1', subjectType: 'opportunity', sourceArtifactId: 'source',
      status: 'validated', outcome: 'confirmed', confidence: 'high', question: 'Which invoices?', response: 'All.',
    }],
    roadmap: [{ id: 'r1', opportunityId: 'c1', title: 'Trial', ownerUserId: 'owner', status: 'ready', targetDate: '2027-01-31', successMeasures: ['Cycle time'] }],
    numericClaims: [], staleDependencies: [],
  }
}

test('financial corrections block an otherwise approved case and stay visible after a deferral', () => {
  const input = approvedCase()
  const original = buildDeterministicAdvisorReport(buildReportContext(input))
  assert.equal(original.decisionPack.recommendation, 'approve')
  assert.equal(original.decisionPack.decisionAsks[0], input.intendedDecision)
  input.validations.push({
    id: 'v2', opportunityId: 'c1', subjectType: 'opportunity', status: 'open', outcome: 'review',
    question: 'Can Finance confirm the old cost?', sourceReference: 'Finance',
    response: 'Cashable share is 20%. Implementation cost is £18,000, replacing the £12,000 estimate.',
  })
  const disputed = buildReportContext(input)
  assert.equal(disputed.financialDisputes[0].before.firstYearNet, 11920)
  assert.equal(disputed.financialDisputes[0].after.firstYearNet, -11360)
  assert.equal(disputed.valueRanges[0].valueValidated, false)
  assert.equal(disputed.valueRanges[0].annualValueBase, 43200)
  assert.equal(buildDeterministicAdvisorReport(disputed).decisionPack.recommendation, 'validate')
  input.governanceDecisions!.push({ id: 'g2', decision: 'defer', opportunityId: 'c1', rationale: 'Reconcile the quote.', createdAt: '2026-12-13' })
  input.recordedActions = [{ kind: 'ask', text: 'Approve now', owner: 'Sponsor', dueDate: '', status: 'open' }]
  const context = buildReportContext(input)
  const result = buildDeterministicAdvisorReport(context)
  assert.equal(result.decisionPack.recommendation, 'defer')
  assert.equal(result.decisionPack.quantifiedOutcome.investmentBase, null)
  assert.equal(result.decisionPack.quantifiedOutcome.paybackMonthsBase, null)
  assert.match(result.decisionPack.rationale, /deferred.*Reconcile the quote/)
  assert.match(result.decisionPack.rationale, /60%.*20%/)
  assert.match(result.decisionPack.rationale, /12,000.*18,000/)
  assert.match(result.decisionPack.rationale, /11,920.*-11,360/)
  assert.match(result.executiveSummary, /Automatic payments/)
  assert.match(result.nextQuestions[0], /cashable share/)
  assert.doesNotMatch(result.decisionPack.decisionAsks.join(' '), /Approve now|whether any opportunity/)
  assert.equal(context.recordedActions[0].text, 'Approve now')
})

test('a recorded strategic exception cannot turn nonpositive first year returns into automatic approval', () => {
  for (const cost of [13920, 16500, 40000]) {
    const input = approvedCase()
    const item = input.opportunities[0]
    item.valueDriverInputs = {
      strategicJustification: 'Service continuity',
      financialModel: { annualRecurringCost: cost, adoptionRate: 0.8, benefitAllocation: 1, monthsBeforeBenefits: 3 },
    }
    const context = buildReportContext(input)
    assert.equal(context.decisionReadiness.ready, true)
    const report = buildDeterministicAdvisorReport(context)
    assert.equal(report.decisionPack.recommendation, 'validate')
    assert.match(report.decisionPack.rationale, /Leadership recorded approval/)
    assert.match(report.decisionPack.rationale, /strategic case/)
  }
})

test('a changed case, new evidence, stale dependency or missing governance cannot reuse an old approval', () => {
  for (const change of ['case', 'evidence', 'dependency', 'missing', 'portfolio']) {
    const input = approvedCase()
    if (change === 'case') input.opportunities[0].updatedAt = '2026-12-01'
    if (change === 'evidence') input.validations[0].updatedAt = new Date('2026-11-02')
    if (change === 'missing') input.governanceDecisions = []
    if (change === 'portfolio') input.governanceDecisions!.push({ id: 'd', decision: 'defer', rationale: 'Funding paused.', createdAt: '2026-12-01' })
    if (change === 'dependency') input.staleDependencies.push({
      dependentId: 'r1', dependentType: 'roadmap', dependsOnId: 'source', dependsOnType: 'source_artifact', staleSince: '2026-12-01',
    })
    const context = buildReportContext(input)
    const report = buildDeterministicAdvisorReport(context)
    assert.equal(report.decisionPack.recommendation, change === 'portfolio' ? 'defer' : 'validate', change)
    if (['case', 'evidence', 'missing'].includes(change)) {
      assert.equal(context.decisionRoomMetrics.approvedOpportunities, 0)
      assert.equal(context.valueRanges[0].staleApproval, true)
    }
  }
})

test('report payback uses operating costs and benefit timing and keeps mixed currencies separate', () => {
  const opportunity = {
    title: 'Synthetic processing case', currency: 'GBP', annualValue: 120000, investmentRequired: 12000, paybackMonths: 1.2,
    valueConfidence: 'medium', valueValidated: false, valueAssumptions: ['Synthetic inputs'], status: 'modelled',
    valueDriverInputs: { financialModel: { annualRecurringCost: 6000, adoptionRate: 0.5, benefitAllocation: 0.5, monthsBeforeBenefits: 6 } },
  }
  const input = { opportunities: [opportunity], validations: [], roadmap: [], numericClaims: [], staleDependencies: [] }
  const context = buildReportContext(input)
  assert.equal(context.valueRanges[0].calculation.netValue, -3000)
  assert.equal(context.valueRanges[0].paybackMonths, 13.5)
  assert.equal(buildDeterministicAdvisorReport(context).decisionPack.quantifiedOutcome.paybackMonthsBase, 13.5)
  const mixed = buildReportContext({ ...input, opportunities: [opportunity, { ...opportunity, title: 'USD case', currency: 'USD' }] })
  const mixedOutcome = buildDeterministicAdvisorReport(mixed).decisionPack.quantifiedOutcome
  assert.equal(mixedOutcome.currency, 'mixed')
  assert.equal(mixedOutcome.annualValueBase, null)
  assert.equal(mixedOutcome.paybackMonthsBase, null)
})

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

test('overlapping allocations prevent an investment recommendation and payback while retaining known costs', () => {
  const opportunity = {
    title: 'Triage', currency: 'GBP', annualValue: 6000, investmentRequired: 2000, paybackMonths: null,
    valueConfidence: 'medium', valueValidated: true, valueAssumptions: [], status: 'approved',
    valueDriverInputs: { benefitPool: 'Operations', financialModel: {
      annualRecurringCost: 100, adoptionRate: 0.9, monthsBeforeBenefits: 0, benefitAllocation: 0.65,
    } },
  }
  const input = { opportunities: [opportunity, opportunity], validations: [], roadmap: [], numericClaims: [], staleDependencies: [] }
  const context = buildReportContext(input)
  assert.equal(context.decisionReadiness.gates.find(item => item.id === 'value')?.reasonCode, 'portfolio_values_unreconciled')
  assert.ok(context.materialRisks.some(item => item.description.includes('100%')))
  const report = buildDeterministicAdvisorReport(context)
  assert.equal(report.decisionPack.quantifiedOutcome.annualValueBase, null)
  assert.equal(report.decisionPack.quantifiedOutcome.paybackMonthsBase, null)
  assert.equal(report.decisionPack.quantifiedOutcome.investmentBase, 4000)
  assert.equal(report.decisionPack.recommendation, 'validate')
  assert.match(report.decisionPack.risksControls[0].risk, /100%/)
})

test('builds a schema-valid deterministic report from populated evidence', () => {
  const context = sampleContext()
  const report = buildDeterministicAdvisorReport(context, { assessmentName: 'Northstar Q3' })

  assert.match(report.executiveSummary, /confirmed against a source/)
  assert.doesNotMatch(report.executiveSummary, /synthesis was unavailable/)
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
