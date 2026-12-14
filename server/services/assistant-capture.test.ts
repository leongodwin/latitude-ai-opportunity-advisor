import assert from 'node:assert/strict'
import test from 'node:test'
import type { PoolClient } from 'pg'
import { applyCapture, previewCapture } from './assistant-capture'

const note = 'We process 300 invoices per month. Each takes 9 minutes. We triage 1,000 tickets per year at 4 minutes each.'
const answer = 'The owner reviews all exceptions before release.'

// Keep the tests independent of PostgreSQL. Integration tests cover actual
// transaction boundaries and the real Inbox tables.
function fixture() {
  const state = {
    version: 2, caseVersion: 3, duplicate: false, role: 'consultant',
    scopeExclusions: [] as string[], titles: [] as string[],
    source: undefined as undefined | { text: string; status: string },
  }
  const writes: { sql: string; args: unknown[] }[] = []
  const db = {
    async query(sql: string, args: unknown[]) {
      const rows = (() => {
        if (sql.includes('FROM memberships')) return [{ role: state.role }]
        if (sql.includes('FROM assessments')) return args[0] === 'org' && args[1] === 'assessment'
          ? [{ version: state.version, config: { scopeExclusions: state.scopeExclusions } }] : []
        if (sql.includes('FROM assessment_opportunities o')) return args[2] === 'case'
          ? [{ id: 'case', title: 'Reduce delays', version: state.caseVersion, duplicate: state.duplicate }] : []
        if (sql.includes('FROM source_artifacts')) return state.source
          ? [{ ...state.source, id: 'source', kind: 'interview', version: 1, title: 'Interview' }] : []
        if (sql.includes('INSERT INTO assessment_opportunities')) {
          writes.push({ sql, args })
          return [{ id: 'created' }]
        }
        if (sql.includes('FROM assessment_discovery_items')) return state.titles.map(title => ({ title }))
        if (sql.includes('pg_advisory_xact_lock') || sql.includes('FROM knowledge_items')) return []
        writes.push({ sql, args })
        if (sql.includes('INSERT INTO knowledge_items')) return [{ id: String(writes.length) }]
        if (sql.includes('INSERT INTO source_artifacts')) {
          state.source = { text: (args[5] as { capturedText: string }).capturedText, status: 'active' }
          return [{ ...state.source, title: args[2], id: 'source', version: 1, kind: 'interview' }]
        }
        return []
      })()
      return { rows, rowCount: rows.length }
    },
  } as unknown as PoolClient
  const preview = (text: string, caseId?: string) => previewCapture('org', 'assessment', text, caseId, db)
  const apply = (text: string, version: number, selection: number[], caseId?: string, question?: string) =>
    applyCapture('org', 'assessment', 'user', text, caseId, version, selection, db, question)
  return { state, writes, db, preview, apply }
}

test('chat draft preview isolates workflow figures and verbatim passages without writes', async () => {
  const { writes, preview } = fixture()
  const result = await preview(note)
  assert.equal(result.canApply, true)
  assert.equal(result.items.length, 2)
  const [finance, service] = result.items
  assert.match(finance.detail, /3,600 items\/year/)
  assert.match(finance.detail, /9 minutes\/item/)
  assert.match(finance.detail, /Check details/)
  assert.match(service.detail, /1,000 items\/year/)
  assert.match(service.detail, /4 minutes\/item/)
  assert.ok(note.includes(finance.quote) && note.includes(service.quote))
  assert.doesNotMatch(service.quote, /invoice/)
  assert.doesNotMatch(finance.quote, /ticket/)
  assert.deepEqual(writes, [])
})

test('selecting the second case only saves its model, steps and source links', async () => {
  const { preview, apply, writes, state } = fixture()
  const { version, items } = await preview(note)
  const { caseIds } = await apply(note, version, [1])
  assert.deepEqual(caseIds, ['created'])
  assert.equal(state.source?.text, note)
  const opportunities = writes.filter(w => w.sql.includes('INSERT INTO assessment_opportunities'))
  assert.equal(opportunities.length, 1)
  const values = opportunities[0].args
  assert.equal(values[3], items[1].title)
  assert.equal(values[4], items[1].quote)
  assert.equal(values[10], null)
  assert.deepEqual((values[7] as { operationalDrivers: object }).operationalDrivers, {
    annualVolume: 1000, minutesPerItem: 4, exceptionRate: null, automationRate: null, hourlyRate: null, cashableShare: null,
  })
  assert.deepEqual(values[13], {
    origin: 'assistant', reviewRequired: true, conflicts: [],
    activitySequence: ['Receive requests', 'Triage', 'Resolve or escalate'],
    quotes: [{ id: 'source', version: 1, quote: items[1].quote }],
  })
})

test('excluded workflows, existing cases, questions and duplicates do not produce new cases', async () => {
  const { preview, state } = fixture()
  state.scopeExclusions = ['Finance']
  assert.equal((await preview('We review invoices manually.')).canApply, false)
  assert.equal((await preview(note)).items.length, 1)
  state.titles = ['Reduce time to resolve requests']
  assert.equal((await preview(note)).canApply, false)
  assert.equal((await preview('How many invoices are processed?')).canApply, false)
  state.duplicate = true
  assert.equal((await preview(answer, 'case')).canApply, false)
  state.source = { text: answer, status: 'archived' }
  state.duplicate = false
  assert.equal((await preview(answer, 'case')).canApply, false)
})

test('capture refuses invalid scope, role, selections and stale plans before writes', async () => {
  const { preview, apply, db, writes, state } = fixture()
  await assert.rejects(previewCapture('other', 'assessment', note, undefined, db), { status: 404 })
  await assert.rejects(previewCapture('org', 'other', note, undefined, db), { status: 404 })
  await assert.rejects(preview(answer, 'other'), { status: 404 })
  await assert.rejects(preview('x'.repeat(6001)), { status: 400 })
  const { version } = await preview(note)
  for (const selection of [[], [0, 0], [0, 2], [-1], [0.5]])
    await assert.rejects(apply(note, version, selection), { status: 400 })
  state.role = 'viewer'
  await assert.rejects(apply(note, version, [1]), { status: 403 })
  state.role = 'consultant'
  const target = await preview(answer, 'case')
  state.caseVersion++
  await assert.rejects(apply(answer, target.version, [0], 'case'), { status: 409 })
  state.titles = ['Reduce invoice handling effort']
  await assert.rejects(apply(note, version, [0]), { status: 409 })
  state.titles = []
  state.version++
  await assert.rejects(apply(note, version, [0]), { status: 409 })
  assert.deepEqual(writes, [])
})

test('the original interview answer links to one case for review with the correct question', async () => {
  const { preview, apply, writes, state } = fixture()
  state.source = { text: answer, status: 'active' }
  const { version, items } = await preview(answer, 'case')
  assert.equal(items[0].quote, answer)
  const question = 'Who reviews exceptions?'
  const result = await apply(answer, version, [0], 'case', question)
  assert.deepEqual(result.caseIds, ['case'])
  assert.equal(result.sourceId, 'source')
  assert.equal(writes.some(w => /source_artifacts|assessment_opportunities/.test(w.sql)), false)
  const validation = writes.find(w => w.sql.includes('INSERT INTO assessment_validation_records'))
  assert.deepEqual(validation?.args, ['org', 'assessment', 'case', question, answer, 'interview', 'Interview', 'source', 'user', 'consultant'])
})

test('unclassified observations are saved as a full source without inventing a case', async () => {
  const { preview, apply, writes } = fixture()
  const observation = 'Labour spent on packaging. ' + 'x'.repeat(5000)
  const result = await preview(observation)
  assert.match(result.items[0].title, /evidence inbox/)
  const saved = await apply(observation, result.version, [0])
  assert.deepEqual(saved.caseIds, [])
  const artifact = writes.find(w => w.sql.includes('INSERT INTO source_artifacts'))
  assert.equal((artifact?.args[5] as { capturedText: string }).capturedText, observation)
  assert.equal(writes.some(w => /assessment_opportunities|assessment_validation_records/.test(w.sql)), false)
})
