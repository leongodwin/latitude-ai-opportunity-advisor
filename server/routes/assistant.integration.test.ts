import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import request from 'supertest'
import { intentFor, starters } from '../lib/assistant'

test('assistant routes proposals, interviews and advisory requests separately', () => {
  for (const [key, text] of Object.entries(starters)) assert.equal(intentFor(text, 'auto', false), key)
  for (const text of ['What if adoption falls to 40%?', 'Should we set adoption to 70%', 'Do not change adoption to 30%']) {
    assert.equal(intentFor(text, 'auto', true), 'question')
    assert.equal(intentFor(text, 'finance', true), 'question')
  }
  assert.equal(intentFor('We process 900 invoices per month.', 'auto', false), 'capture')
  assert.equal(intentFor('How much would adoption at 70% save?', 'capture', true), 'question')
  assert.equal(intentFor('Set adoption to 70%', 'capture', true), 'finance')
  assert.equal(intentFor('Set adoption to 60%', 'auto', true), 'finance')
  assert.equal(intentFor('Add evidence for the finance team', 'auto', true), 'capture')
})

test('assistant persists private proposals, applies linked changes once and detects stale edits', {
  skip: /(^|[/?])latitude_.*test\b/.test(process.env.DATABASE_URL ?? '') ? false : 'requires an isolated test database',
}, async t => {
  const [{ createApp }, { pool }] = await Promise.all([import('../app'), import('../db')])
  t.after(() => pool.end())
  const app = createApp()
  const origin = 'http://localhost:5173'
  const owner = request.agent(app)
  const other = request.agent(app)
  const email = 'chat-' + randomUUID() + '@example.com'
  for (const agent of [owner, other]) {
    await agent.post('/api/auth/register').set('Origin', origin).send({
      email: agent === other ? email : 'owner-' + email,
      displayName: 'Assistant tester', password: 'test-long-password-for-assistant', organisationName: 'Assistant ' + randomUUID(),
    }).expect(201)
  }
  const org = (await owner.get('/api/organisations').expect(200)).body.organisations[0].id
  const assessments = `/api/organisations/${org}/assessments`
  const create = async () => (await owner.post(assessments).set('Origin', origin).send({
    name: 'Assistant ' + randomUUID(), depth: 'rapid', brief: 'Reduce invoice handling time',
    intendedDecision: 'Decide whether to run a pilot', scopeExclusions: ['Payments'], processGranularity: 'rapid',
  }).expect(201)).body.assessment.id
  const id = await create()
  const path = assessments + '/' + id + '/assistant'
  const send = (text: string, params = {}) => owner.post(path).set('Origin', origin).send({ requestId: randomUUID(), text, ...params })
  const accept = (turn: string, selection: number[] = []) => owner.post(path + '/' + turn + '/resolve').set('Origin', origin).send({ action: 'apply', selection })
  const count = async () => (await pool.query('SELECT count(*)::int n FROM source_artifacts WHERE assessment_id=$1', [id])).rows[0].n
  await other.get(path).expect(404)
  const userId = (await pool.query('SELECT id FROM users WHERE email=$1', [email])).rows[0].id
  await pool.query("INSERT INTO memberships (user_id,organisation_id,role) VALUES ($1,$2,'viewer')", [userId, org])
  await other.get(path).expect(403)
  await pool.query("UPDATE memberships SET role='consultant' WHERE user_id=$1 AND organisation_id=$2", [userId, org])
  const first = await send(starters.interview).expect(200)
  assert.match(first.body.reply.text, /business problem/)
  const text = 'Finance rekeys supplier invoices into Business Central, delaying approvals. Our ledger shows 10,000 invoices per year at 10 minutes per invoice and GBP 30 per hour. Assume exception rate 10%, automation 80%, cashable share 50%, adoption 80% and benefit allocation 100%. Initial investment GBP 6,000 and annual recurring cost GBP 2,400. Benefits start after 2 months.'
  const token = { mode: 'capture', requestId: randomUUID() }
  const proposal = (await send(text, token).expect(200)).body
  assert.equal(proposal.reply.proposal.items.length, 1)
  assert.equal((await send(text, token).expect(200)).body.id, proposal.id)
  await send('Different text', token).expect(409)
  assert.deepEqual((await other.get(path).expect(200)).body.turns, [])
  await other.post(path + '/' + proposal.id + '/resolve').set('Origin', origin).send({ action: 'apply', selection: [0] }).expect(404)
  await accept(proposal.id, [0, 0]).expect(400)
  assert.equal(await count(), 0)
  const [a, b] = await Promise.all([accept(proposal.id, [0]).expect(200), accept(proposal.id, [0]).expect(200)])
  assert.deepEqual(a.body.outcome, b.body.outcome)
  assert.equal(await count(), 1)
  const caseId = a.body.outcome.caseIds[0]
  assert.ok(caseId)
  const answer = (await send('The controller checks exceptions against posted invoices each Friday.', { mode: 'capture', caseId }).expect(200)).body
  assert.ok(answer.reply.interviewQuestion)
  const linked = (await accept(answer.id, [0]).expect(200)).body
  assert.notEqual(linked.outcome.nextQuestion, a.body.outcome.nextQuestion)
  const record = (await pool.query('SELECT question, status FROM assessment_validation_records WHERE source_artifact_id=$1', [linked.outcome.sourceId])).rows[0]
  assert.equal(record.question, answer.reply.interviewQuestion)
  assert.equal(record.status, 'open')
  const change = (await send('Set adoption to 75%, annual recurring cost to GBP 1,800 and benefits start after 2 months.', { caseId }).expect(200)).body
  assert.equal(change.reply.proposal.canApply, true, JSON.stringify(change.reply.proposal))
  const stale = (await send('Set adoption to 45%', { caseId }).expect(200)).body
  assert.equal(await count(), 2)
  await accept(change.id).expect(200)
  await accept(stale.id).expect(409)
  await owner.post(path + '/' + stale.id + '/resolve').set('Origin', origin).send({ action: 'dismiss' }).expect(200)
  await accept(stale.id).expect(409)
  assert.equal(await count(), 3)
  const model = (await pool.query('SELECT annual_value_base, value_validated FROM assessment_opportunities WHERE id=$1', [caseId])).rows[0]
  assert.equal(Number(model.annual_value_base), 18000)
  assert.equal(model.value_validated, false)
  for (const prompt of [starters.gaps, starters.challenge, starters.rank, starters.brief]) {
    const reply = (await send(prompt, { ai: true }).expect(200)).body.reply
    assert.ok(reply.fallback)
    assert.ok(reply.citations.length)
    assert.equal(reply.proposal, undefined)
  }
  const second = assessments + '/' + await create() + '/assistant'
  await owner.post(second).set('Origin', origin).send({ requestId: randomUUID(), text, caseId, mode: 'finance' }).expect(404)
  const history = (await owner.get(path).expect(200)).body
  assert.equal(history.cases.length, 1)
  assert.equal(history.turns.find((row: {id: string}) => row.id === change.id).outcome.status, 'applied')
  await pool.query("UPDATE assessments SET status='archived' WHERE id=$1", [id])
  await send('Set adoption to 40%', { caseId }).expect(409)
})
