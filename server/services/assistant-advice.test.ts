import assert from 'node:assert/strict'
import test from 'node:test'
import { assistantAdvice } from './assistant-advice'
import { buildReportContext } from './report-context'

const baseline = {
  id: 'a', title: 'Invoice checks', status: 'draft', currency: 'GBP',
  annualValue: null, investmentRequired: null, paybackMonths: null,
  valueConfidence: 'low', valueValidated: false, valueAssumptions: [] as string[],
}
const forecast = {
  ...baseline, id: 'b', title: 'Ticket routing', ownerUserId: 'owner',
  annualValueLow: 8_000, annualValueBase: 12_000, annualValueHigh: 15_000,
  investmentRequiredLow: 800, investmentRequiredBase: 1_000, investmentRequiredHigh: 1_500,
  valueDriverInputs: { financialModel: { adoptionRate: 0.5, benefitAllocation: 1, monthsBeforeBenefits: 2, annualRecurringCost: 1_000 } },
  valueValidated: true, valueAssumptions: ['One shift per weekday'], valueSource: 'Service register',
  valueFormula: 'Hours saved × hourly cost', valueScore: 3, feasibilityScore: 4,
  microsoftProducts: ['Power Automate'], solutionRationale: 'Route by ticket type.',
}
const evidence = {
  id: 'affdd7dc-89d6-4f38-99c9-d38bdb9dacbf', subjectType: 'opportunity', opportunityId: 'b',
  question: 'Volume?', response: '1,200 tickets per month', sourceArtifactId: 'source',
  status: 'validated', outcome: 'confirmed', confidence: 'medium',
}
function report(input: Partial<Parameters<typeof buildReportContext>[0]> = {}) {
  return buildReportContext({
    opportunities: [baseline, forecast], validations: [evidence], roadmap: [], numericClaims: [], staleDependencies: [],
    sourceArtifacts: [{ id: 'source', kind: 'document', title: 'Service register', capturedText: 'We have 1,200 tickets per month' }],
    ...input,
  })
}

test('the whole assessment interview starts a new case even when other opportunities exist', () => {
  for (const context of [report(), report({ opportunities: [], validations: [] })]) {
    const result = assistantAdvice(context, 'interview')
    assert.match(result.text, /business problem/)
    assert.doesNotMatch(result.text, /Invoice checks|Ticket routing/)
    assert.deepEqual(result.citations, [])
  }
})

test('the case interview skips captured drivers and questions already asked, including full replies', () => {
  const context = report()
  const first = assistantAdvice(context, 'interview', 'b')
  assert.match(first.text, /Ticket routing.*\nHow many minutes/)
  const second = assistantAdvice(context, 'interview', 'b', '', [first.text])
  assert.match(second.text, /exceptions/)
  assert.doesNotMatch(second.text, /How many minutes/)
  assert.match(assistantAdvice(context, 'interview', 'a').text, /How many transactions/)
  assert.match(assistantAdvice(context, 'interview', 'b', 'Interview finance').text, /actual spending/)
})

test('a missing or excluded selection never silently redirects advice to another case', () => {
  const context = report({ opportunities: [baseline, { ...forecast, status: 'deferred' }] })
  assert.match(assistantAdvice(context, 'overview', 'bad').text, /unavailable/)
  const excluded = assistantAdvice(context, 'rank', 'b')
  assert.match(excluded.text, /outside/)
  assert.doesNotMatch(excluded.text, /Invoice checks/)
  assert.doesNotMatch(assistantAdvice(context, 'rank').text, /Ticket routing/)
})

test('gaps use the shared decision checks and return only those belonging to the selected case', () => {
  const context = report()
  const answer = assistantAdvice(context, 'gaps', 'b')
  assert.match(answer.text, /2 of 6 decision checks outstanding/)
  assert.match(answer.text, /architecture/)
  assert.match(answer.text, /target date/)
  assert.doesNotMatch(answer.text, /Invoice checks|attest the value|Assign an owner/)
  assert.match(assistantAdvice(context, 'gaps').text, /Assign an owner/)
})

test('the top three favour confirmed and validated cases and avoid cross currency comparisons', () => {
  const context = report({ opportunities: [
    baseline, forecast, { ...forecast, id: 'c', title: 'Collection', currency: 'USD', annualValueHigh: 100_000, annualValueBase: 99_000 },
    { ...forecast, id: 'd', title: 'Allocation', currency: 'EUR' },
    { ...forecast, id: 'e', title: 'Cancelled', status: 'rejected', valueScore: 5 },
  ] })
  const before = structuredClone(context)
  const result = assistantAdvice(context, 'rank')
  assert.match(result.text, /mixed/)
  assert.match(result.text, /1\. Ticket routing .*2\/2.*GBP 3,000/)
  assert.match(result.text, /2\. Allocation .*EUR 3,000/)
  assert.match(result.text, /3\. Collection .*USD/)
  assert.doesNotMatch(result.text, /Cancelled|Invoice checks/)
  assert.deepEqual(result.citations.map(item => item.caseId), ['b', 'd', 'c'])
  assert.deepEqual(context, before)
})

test('financial details distinguish missing figures from explicit zero and use the current model', () => {
  const context = report()
  const answer = assistantAdvice(context, 'question', 'b', 'How much is the investment?')
  assert.match(answer.text, /GBP 12,000.*GBP 1,000/)
  assert.match(answer.text, /adoption 50%/)
  assert.match(answer.text, /First year net GBP 3,000 · payback 4.8 months/)
  assert.match(assistantAdvice(context, 'question', 'a', 'Payback?').text, /First year net unknown · payback unknown/)
  assert.match(assistantAdvice(context, 'question', undefined, 'Value?').text, /annual benefit unknown/)
  const zero = report({ opportunities: [{ ...baseline, annualValue: 0 }] })
  assert.match(assistantAdvice(zero, 'question', undefined, 'Forecast value?').text, /gross benefit GBP 0/)
  assert.match(assistantAdvice(context, 'challenge', 'b').text, /downside scenario GBP 833.33/)
})

test('references match the report appendix and unavailable sources cannot confirm a claim', () => {
  const context = report()
  const answer = assistantAdvice(context, 'question', 'b', 'What evidence supports this?')
  assert.ok(answer.citations[0].label.includes(context.evidenceAppendix[0].reference))
  assert.match(answer.citations[0].detail, /“1,200 tickets per month”/)
  const archived = report({ sourceArtifacts: [] })
  const reply = assistantAdvice(archived, 'question', 'b', 'What sources are there?')
  assert.match(reply.text, /0 of 1/)
  assert.match(reply.citations[0].label, /Source unavailable/)
  assert.doesNotMatch(reply.citations[0].detail, /1,200/)
})

test('only the affected case receives portfolio warnings and a missing range stays unknown', () => {
  const context = report({ opportunities: [{ ...baseline, currency: 'XXX' },
    { ...forecast, annualValue: 12_000, annualValueBase: undefined, annualValueLow: undefined, annualValueHigh: undefined }] })
  assert.doesNotMatch(assistantAdvice(context, 'question', 'b', 'When is payback?').text, /missing currency/)
  assert.match(assistantAdvice(context, 'question', 'a', 'When is payback?').text, /missing currency/)
  assert.match(assistantAdvice(context, 'challenge', 'b').text, /downside scenario unknown/)
})

test('conflicting costs take precedence over generic challenges and interview prompts', () => {
  const context = report({ validations: [{ ...evidence, status: 'open', outcome: 'review', response: 'Implementation cost is GBP 2,000' }] })
  for (const intent of ['challenge', 'brief', 'interview'] as const) {
    const reply = assistantAdvice(context, intent, 'b')
    assert.match(reply.text, /Conflicting evidence.*GBP 1,000.*GBP 2,000/)
    assert.ok(reply.citations[0].label.includes(context.evidenceAppendix[0].reference))
  }
})

test('board draft, solution and delivery answers cite the saved problem and delivery commitments', () => {
  const context = report({ originalProblem: 'Slow response to tickets.', intendedDecision: 'Fund a pilot?',
    opportunities: [forecast],
    roadmap: [{ id: 'p', opportunityId: 'b', title: 'Service desk pilot', status: 'ready', successMeasures: ['Response within one hour'],
      ownerName: 'Sam', ownerUserId: 'owner', targetDate: '2027-03-31' }],
  })
  const draft = assistantAdvice(context, 'brief')
  assert.match(draft.text, /Board draft for review\nSlow response to tickets./)
  assert.match(draft.text, /Fund a pilot\?/)
  assert.match(draft.text, /1 of 1 evidence record confirmed/)
  assert.match(draft.text, /Power Automate.*Service desk pilot.*Response within one hour/)
  assert.ok(draft.citations.some(item => item.label.includes(context.evidenceAppendix[0].reference)))
  assert.match(assistantAdvice(context, 'question', 'b', 'Which solution?').text, /Power Automate/)
  const next = assistantAdvice(context, 'question', 'b', 'What is on the roadmap?')
  assert.match(next.text, /Service desk pilot .*Sam.*2027-03-31.*Response within one hour/)
  assert.equal(next.citations[0].caseId, 'b')
})

test('a costed case with an owner outranks a tied incomplete case across currencies', () => {
  const context = report({ opportunities: [
    { ...baseline, title: 'A missing baseline' },
    { ...forecast, currency: 'USD', valueScore: null, feasibilityScore: null, valueValidated: false },
  ], validations: [] })
  const ranking = assistantAdvice(context, 'rank')
  assert.match(ranking.text, /1\. Ticket routing/)
  assert.match(ranking.text, /validation only/)
})

test('the board brief uses the case pilot when the outcome duplicates the assessment brief', () => {
  const context = report({ originalProblem: 'Manual entry', intendedDecision: 'Pilot routing?',
    opportunities: [{ ...forecast, desiredOutcome: 'Pilot routing? · Manual entry', pilotPlan: 'Time a sample with a reviewer.' }] })
  const answer = assistantAdvice(context, 'brief').text
  assert.match(answer, /Ticket routing · Time a sample/)
  assert.doesNotMatch(answer, /Ticket routing · Pilot routing/)
})

test('the guided interview moves beyond operations when the baseline has been captured', () => {
  const context = report({ opportunities: [forecast] })
  const asked: string[] = []
  for (let i = 0; i < 8; i++) {
    const answer = assistantAdvice(context, 'interview', 'b', '', asked).text
    assert.ok(!asked.includes(answer))
    if (answer.includes(' · finance')) return
    asked.push(answer)
  }
  assert.fail('Finance follow-up was never asked')
})

test('combined roadmap, evidence and finance requests keep each answer and citation', () => {
  const ctx = report({ roadmap: [{ id: 'p', opportunityId: 'b', title: 'Service pilot', status: 'draft', successMeasures: ['Time'], targetDate: '2027-03-31' }] })
  const answer = assistantAdvice(ctx, 'question', undefined, 'What is on the roadmap and which evidence and setup costs matter?')
  assert.match(answer.text, /Service pilot.*2027-03-31/s)
  assert.match(answer.text, /initial investment GBP 1,000/)
  assert.match(answer.text, /1 of 1 evidence record/)
  assert.ok(answer.citations.some(c => c.label.includes('Service register')))
})

test('mixed portfolio brief prioritises current requests and leaves deferred disputes in history', () => {
  const ctx = report({ opportunities: [baseline, forecast], governanceDecisions: [
    { id: 'd', decision: 'defer', opportunityId: 'a', rationale: 'Reopen when demand grows.', createdAt: '2026-12-13' },
  ] })
  const answer = assistantAdvice(ctx, 'brief')
  assert.match(answer.text, /Active funding request · Ticket routing/)
  assert.doesNotMatch(answer.text, /Reopen when demand grows/)
})
