import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { AssistantTurn } from '../lib/assistant'
import { buildReportContext } from './report-context'

// Initialise the real adapter in test mode even when running just this file.
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'
process.env.APP_ORIGIN ??= 'http://localhost:5173'
process.env.IP_HASH_SECRET ??= 'test-secret-that-is-at-least-32-characters'

const item = {
  id: 'invoice-id', title: 'Invoice checks', description: 'A queue takes 900 minutes per week.',
  status: 'draft', currency: 'GBP', annualValue: 18000, investmentRequired: null, paybackMonths: null,
  valueValidated: false, valueAssumptions: [], valueConfidence: 'low',
}
const context = buildReportContext({
  originalProblem: 'Invoices keep missing the deadline.', scopeExclusions: ['Live rollout'],
  opportunities: [item, { ...item, id: 'other-id', title: 'Unrelated case', description: 'Other department' }],
  validations: [], roadmap: [], numericClaims: [], staleDependencies: [],
  collaborationNotes: [{ status: 'open', body: 'Private note' }],
  sourceArtifacts: [{ id: 'document-id', kind: 'document', title: 'Raw document', capturedText: 'Private attachment' }],
})
const question = 'What is the annual benefit?'
const valid = { answer: 'The annual gross benefit of GBP 18,000 still needs verification.', references: [1] }
function turn(text: string, caseId: string | null = item.id): AssistantTurn {
  return {
    caseId, id: 'turn-id', createdAt: '2026-12-13', question: text, outcome: null,
    reply: { intent: 'question', text: 'Prior response', citations: [], followUps: [] },
  }
}

// Mock only the external boundaries. Exercise requestStructured, its JSON parser
// and the organisation check through the same path used by the route.
async function setup(t: TestContext, enabled = true) {
  const calls: RequestInit[] = []
  const responses: unknown[] = []
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, request: RequestInit) => {
    calls.push(request)
    const reply = responses.shift() ?? valid
    if (reply instanceof Error) throw reply
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] })
  })
  const { config } = await import('../config')
  const { pool } = await import('../db')
  const original = config.openRouter
  t.after(() => { config.openRouter = original })
  config.openRouter = {
    apiKey: 'test-placeholder-only', model: 'test-model', fallbackModels: [], timeoutMs: 1000, totalTimeoutMs: 1000,
  }
  const query = t.mock.method(pool, 'query', async () => ({ rowCount: enabled ? 1 : 0 }))
  const { answerFromEvidence } = await import('./assistant-dialogue')
  const ask = (useAI = true, history: AssistantTurn[] = []) =>
    answerFromEvidence(context, 'question', question, item.id, history, useAI, 'org-id')
  return { answerFromEvidence, ask, query, calls, responses, fetch }
}

test('local mode and an empty assessment avoid both the integration lookup and provider', async t => {
  const { ask, answerFromEvidence, query, fetch } = await setup(t)
  const answer = await ask(false)
  assert.match(answer.text, /provisional forecast/)
  assert.equal(answer.fallback, undefined)
  assert.equal(answer.model, undefined)
  const empty = buildReportContext({ opportunities: [], validations: [], roadmap: [], numericClaims: [], staleDependencies: [] })
  const first = await answerFromEvidence(empty, 'interview', 'Start', undefined, [], true, 'org-id')
  assert.match(first.text, /business problem/)
  assert.equal(query.mock.callCount(), 0)
  assert.equal(fetch.mock.callCount(), 0)
})

test('a disabled workspace returns the exact local advice without contacting the provider', async t => {
  const { ask, query, fetch } = await setup(t, false)
  const local = await ask(false)
  assert.deepEqual(await ask(), { ...local, fallback: true })
  assert.equal(query.mock.callCount(), 1)
  assert.match(String(query.mock.calls[0].arguments[0]), /integration_connections/)
  assert.deepEqual(query.mock.calls[0].arguments[1], ['org-id'])
  assert.equal(fetch.mock.callCount(), 0)
})

test('grounded AI prose cites saved records and sends only bounded history for the selected case', async t => {
  const { ask, calls, responses } = await setup(t)
  const history = [
    turn('Too old'), turn('Previous request'), turn('A different case', 'other-id'), turn('Portfolio text', null),
    turn('Another comment'), turn('Last comment'), turn('x'.repeat(600) + 'Beyond limit'),
  ]
  responses.push({ ...valid, references: [1, 1] })
  const answer = await ask(true, history)
  assert.equal(calls.length, 1)
  assert.equal(answer.model, 'test-model')
  assert.equal(answer.text, valid.answer)
  assert.equal(answer.proposal, undefined)
  assert.equal(answer.citations.filter(row => row.label === item.title).length, 1)
  assert.equal(answer.citations[0].caseId, item.id)
  const request = JSON.parse(String(calls[0].body))
  const { evidence } = JSON.parse(request.messages.find((message: { role: string }) => message.role === 'user').content)
  assert.equal(evidence.question, question)
  assert.equal(evidence.records[0].label, answer.citations[0].label)
  assert.equal(evidence.recent.length, 4)
  assert.equal(evidence.recent[0].question, 'Previous request')
  assert.doesNotMatch(JSON.stringify(evidence), /Too old|A different case|Portfolio text|Beyond limit|Unrelated case|Other department|Private note|Private attachment|Raw document|invoice-id|org-id|turn-id/)
})

test('structured requests retain the deterministic advice alongside AI commentary', async t => {
  const { answerFromEvidence, responses } = await setup(t)
  const observation = 'Verify the invoice baseline with the process owner.'
  responses.push({ answer: observation, references: [1] })
  const run = (useAI: boolean) => answerFromEvidence(context, 'gaps', 'What is missing?', item.id, [], useAI, 'org-id')
  const local = await run(false)
  const answer = await run(true)
  assert.ok(answer.text.startsWith(local.text))
  assert.ok(answer.text.endsWith(observation))
  assert.deepEqual(answer.followUps, local.followUps)
})

test('the initial prompt from a newly created case is skipped on the next interview turn', async t => {
  const { answerFromEvidence } = await setup(t)
  const run = (history: AssistantTurn[]) => answerFromEvidence(context, 'interview', 'Interview me', item.id, history, false, 'org-id')
  const first = await run([])
  const created = turn('Create a case', null)
  created.outcome = { status: 'applied', caseIds: [item.id], summary: 'New case', nextQuestion: first.text }
  const second = await run([created])
  assert.match(first.text, /How many transactions/)
  assert.match(second.text, /How many minutes/)
})

test('provider errors, ungrounded amounts, invalid citations, links and commands fall back safely', async t => {
  const { ask, responses, fetch } = await setup(t)
  const history = [turn('Maybe GBP 49,500?')]
  const local = await ask(false, history)
  const invalid = [
    new Error('Network unavailable'),
    { ...valid, answer: 'The recorded annual benefit is GBP 49,500.' },
    { ...valid, answer: 'The recorded annual benefit is EUR 18,000.' },
    { ...valid, answer: 'Adoption was 72%.' },
    { ...valid, references: [0] },
    { ...valid, references: [500] },
    { ...valid, references: [] },
    { ...valid, answer: 'Check https://example.invalid.' },
    { ...valid, action: 'approve' },
    { ...valid, proposal: { kind: 'finance' } },
  ]
  for (const reply of invalid) {
    responses.push(reply)
    assert.deepEqual(await ask(true, history), { ...local, fallback: true }, JSON.stringify(reply))
  }
  assert.equal(fetch.mock.callCount(), invalid.length)
})

test('commentary cannot claim an approval or a completed edit, or convert a time into money', async t => {
  const { ask, responses } = await setup(t)
  const local = await ask(false)
  for (const answer of ['I have approved this investment.', 'I updated the financial model.', 'The cost is £ 900.']) {
    responses.push({ ...valid, answer })
    assert.deepEqual(await ask(), { ...local, fallback: true }, answer)
  }
})

test('provider adapter recovers fenced JSON and numeric citation strings, rejecting invented links', async () => {
  const { parseComment } = await import('./assistant-dialogue')
  assert.deepEqual(parseComment('```json\n{"answer":"Check the source.","references":["1"]}\n```', '', 1).references, [1])
  assert.throws(() => parseComment('{"answer":"Source","references":["9"]}', '', 1))
})

test('the app alone presents disputed values even if the provider swaps two supported quantities', async () => {
  const { parseComment } = await import('./assistant-dialogue')
  const facts = 'Saved model 75%, alternative 80%'
  assert.throws(() => parseComment(JSON.stringify({ answer: 'Current adoption is 80%, previously 75%.', references: [1] }), facts, 1, true))
  assert.ok(parseComment(JSON.stringify({ answer: 'Check the adoption evidence with Finance.', references: [1] }), facts, 1, true))
})

test('interactive time budget reserves a second attempt and limits generation', async t => {
  const { ask, calls, responses } = await setup(t)
  const { config } = await import('../config')
  Object.assign(config.openRouter!, { timeoutMs: 20000, totalTimeoutMs: 30000, fallbackModels: ['backup'] })
  const timers: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => { timers.push(ms); return new AbortController().signal })
  responses.push(new Error('timeout'), valid)
  assert.equal((await ask()).model, 'backup')
  assert.equal(timers[0], 8000)
  assert.ok(timers[1] <= 12000)
  assert.equal(JSON.parse(String(calls[0].body)).max_tokens, 540)
})
