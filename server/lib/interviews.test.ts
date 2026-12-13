import test from 'node:test'
import assert from 'node:assert/strict'
import { interviewAdvice, type InterviewCase } from './interviews'

const item: InterviewCase = { title: 'Invoice processing', currency: 'GBP' }
const source = {
  response: 'We process 100 invoices per month.',
  status: 'open',
  outcome: 'review',
  id: 'a',
  sourceReference: 'Workshop',
}

test('role and existing measurements determine the first interview question', () => {
  assert.match(interviewAdvice(item, 'operations', []).questions[0], /transactions/)
  assert.match(interviewAdvice(item, 'operations', [source]).questions[0], /minutes/)
  assert.match(interviewAdvice(item, 'technology', []).questions[0], /systems/)
  assert.match(interviewAdvice(item, 'compliance', []).questions[0], /sensitive/)
  assert.match(interviewAdvice(item, 'finance', []).questions[0], /spending/)
  assert.match(interviewAdvice(item, 'people', []).questions[0], /teams/)
})

test('new measurements advance the conversation without changing the case', () => {
  const reply = 'We process 3,000 invoices per month. Each takes approximately eight minutes.'
  const advice = interviewAdvice(item, 'operations', [], [], reply)
  assert.deepEqual(
    advice.drivers.map((d) => d.value),
    [36_000, 8],
  )
  assert.match(advice.questions[0], /exceptions/)
  assert.ok(advice.drivers.every((d) => reply.includes(d.quote)))
  assert.equal(item.valueDriverInputs, undefined)
  assert.deepEqual(advice.conflicts, [])
})

test('contradictions lead to clarification and rejected or superseded answers are excluded', () => {
  const reply = 'We process 200 invoices per month.'
  const advice = interviewAdvice(item, 'operations', [source], [], reply)
  assert.deepEqual(advice.conflicts, ['annualVolume'])
  assert.match(advice.questions[0], /figures.*differ/)
  const ignored = [
    { ...source, outcome: 'rejected' },
    { ...source, status: 'superseded' },
  ]
  assert.deepEqual(interviewAdvice(item, 'operations', ignored, [], reply).conflicts, [])
  const model = { ...item, valueDriverInputs: { operationalDrivers: { annualVolume: 300 } } }
  assert.deepEqual(interviewAdvice(model, 'operations', [], [], reply).conflicts, ['annualVolume'])
})

test('unknowns suggest evidence owners and answered questions do not repeat', () => {
  const asked = interviewAdvice(item, 'operations', []).questions[0]
  const advice = interviewAdvice(item, 'operations', [], [asked], 'I am not sure.')
  assert.match(advice.questions[0], /Who could confirm/)
  assert.ok(!advice.questions.includes(asked))
  assert.deepEqual(advice.drivers, [])
})

const populated: InterviewCase = {
  ...item,
  investmentRequiredBase: 12_000,
  valueDriverInputs: {
    operationalDrivers: { hourlyRate: 30.5, cashableShare: 0.6 },
    financialModel: { annualRecurringCost: 0, benefitAllocation: 1, monthsBeforeBenefits: 1, adoptionRate: 0.8 },
  },
}

test('a complete finance case prompts one verification with recorded units, including confirmed zero costs', () => {
  const { questions } = interviewAdvice(populated, 'finance', [])
  assert.equal(questions.length, 1)
  const [question] = questions
  for (const expected of ['60% cashable share', 'GBP 30.5 per hour', 'GBP 12,000 initial investment',
    'GBP 0 annual recurring cost', '100% benefit allocation', '80% adoption', '1 month before benefits', 'source and date']) {
    assert.ok(question.includes(expected), expected)
  }
  assert.deepEqual(interviewAdvice(populated, 'finance', [], questions).questions, [])
})

test('unresolved values and conflicting figures take precedence over a finance verification', () => {
  const incomplete = { ...populated, investmentRequiredBase: null }
  const gap = interviewAdvice(incomplete, 'finance', []).questions
  assert.equal(gap.length, 1)
  assert.match(gap[0], /estimated initial investment/)
  const conflict = interviewAdvice(populated, 'finance', [], [], 'Cashable share is 20%.')
  assert.equal(conflict.questions.length, 1)
  assert.match(conflict.questions[0], /cashable share differ/)
})
