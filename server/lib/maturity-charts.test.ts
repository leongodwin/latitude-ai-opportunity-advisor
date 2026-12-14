import assert from 'node:assert/strict'
import test from 'node:test'
import type { ChartInput } from './chart-contract'
import { maturityCharts, radarData, readinessData } from './maturity-charts'
import { maturityPlanSchema } from './maturity-validation'

const example = {
  id: 'a', title: 'Invoices', currency: 'GBP', functionName: 'Finance', valueValidated: false,
  valueConfidence: 'unvalidated', status: 'candidate', annualValue: null, investmentRequired: null, readinessScore: 4,
}
const input: ChartInput = {
  plan: {}, opportunities: [example, { ...example, id: 'b', functionName: ' finance ' },
    { ...example, id: 'c', functionName: 'Legal', latestDecision: 'reject' }],
  profile: { aiMaturity: 2.4, governanceMaturity: 3 }, validations: [],
}

test('maturity separates local ratings and plans, respects unknowns and preserves client scores', () => {
  const data = { ...input, plan: { maturity: {
    baseline: { governanceMaturity: 2 }, target: { dataMaturity: 4 }, pilot: { aiMaturity: 3, dataMaturity: 2 },
  } } }
  assert.deepEqual(radarData(data).map(row => row.gap), [0.6, null, null, null])
  assert.deepEqual(maturityCharts(data)[0].rows, [
    ['AI adoption', 2.4, null, 3], ['Data', null, 4, 2], ['Automation', null, null, null], ['Governance', 2, null, null],
  ])
  assert.equal(radarData(input)[3].baseline, 3)
  assert.ok(maturityPlanSchema.safeParse(data.plan.maturity).success)
  assert.ok(!maturityPlanSchema.safeParse({ target: { aiMaturity: 0 } }).success)
  assert.ok(!maturityPlanSchema.safeParse({ readiness: { 'fn:finance': { change: 2.5 } } }).success)
})

test('readiness uses active confirmed evidence only and separates disputes from planning estimates', () => {
  const record = {
    opportunityId: 'a', sourceArtifactId: 'doc', status: 'validated', outcome: 'confirmed', confidence: 'high',
    response: 'Data quality: 4/5; Skills: 2/5; Sponsorship: 4/5. Change: 3/5',
  }
  const data = { ...input, validations: [record,
    { ...record, opportunityId: 'b', response: 'Skills: 3/5; Technology: 4; Governance: 1/5' },
    { ...record, sourceArtifactActive: false, response: 'Technology: 5/5' },
    { ...record, status: 'open', response: 'Governance: 5/5' },
  ] }
  assert.deepEqual(maturityCharts(input)[1].rows, [['Finance', null, null, null, null, null, null]])
  assert.deepEqual(maturityCharts(data)[1].rows, [['Finance (disputed)', 4, null, null, 1, 4, 3]])
  assert.equal(readinessData(data)[0].cells[1].conflict, true)
  const plan = { maturity: { readiness: { 'fn:finance': { skills: 4, governance: 2, source: 'Planning' } } } }
  assert.ok(maturityPlanSchema.safeParse(plan.maturity).success)
  assert.match(maturityCharts({ ...data, plan })[1].note, /2 planning estimates, 2 conflicts/)
})

test('readiness estimates are opt-in, keep their source and stop scoring when that version changes', () => {
  const source = { id: 'doc', version: 1, title: 'Transcript', capturedText: 'Finance: skills are basic, technology 4/5.' }
  const review = { ...input, sources: [source] }
  const cells = readinessData(review)[0].cells
  assert.ok(cells.every(cell => cell.score == null))
  assert.deepEqual(cells.filter(cell => cell.proposal).map(cell => cell.proposal?.basis), ['inferred', 'explicit'])
  const maturity = maturityPlanSchema.parse({ readiness: { 'fn:finance': {
    skills: cells[1].proposal?.token, technology: cells[2].proposal?.token,
  } } })
  const saved = { ...review, plan: { maturity } }
  const snapshot = maturityCharts(saved)[1]
  assert.deepEqual(snapshot.rows, [['Finance', null, 2, 4, null, null, null]])
  assert.equal(snapshot.readinessSources?.[0].quote, 'Finance: skills are basic')
  assert.equal(snapshot.readinessSources?.[1].reference, 'Transcript · v1')
  assert.match(snapshot.note, /2 planning estimates/)
  for (const sources of [[], [{ ...source, version: 2 }], [{ ...source, capturedText: '' }]]) {
    const skills = readinessData({ ...saved, sources })[0].cells[1]
    assert.equal(skills.score, null)
    assert.equal(skills.stale, true)
  }
  assert.equal(maturityPlanSchema.safeParse({ readiness: { 'fn:finance': { skills: 'made up' } } }).success, false)
})

test('readiness review protects overrides and conflicts and skips superseded, rejected or unrelated interviews', () => {
  const base = { id: 'reply', version: 2, opportunityId: 'a', status: 'open', outcome: 'review',
    response: 'Data quality: 3/5, governance 2/5, skills are poor.' }
  const data = { ...input, validations: [base,
    { ...base, id: 'other', response: 'Data quality: 2/5' },
    { ...base, id: 'superseded', status: 'superseded', response: 'Change: 5/5' },
    { ...base, id: 'rejected', outcome: 'rejected', response: 'Sponsorship: 5/5' },
    { ...base, id: 'excluded', opportunityId: 'c', response: 'Finance technology 5/5' },
  ], plan: { maturity: { readiness: { 'fn:finance': { governance: 4 } } } } }
  const cells = readinessData(data)[0].cells
  assert.equal(cells[0].disagreement, true)
  assert.equal(cells[0].proposal, undefined)
  assert.equal(cells[3].score, 4)
  assert.deepEqual(cells.filter(cell => cell.proposal).map(cell => cell.dimension), ['skills'])
  const plan = { maturity: { readiness: { 'fn:finance': { skills: cells[1].proposal?.token } } } }
  assert.equal(readinessData({ ...data, plan })[0].cells[1].score, 2)
  assert.equal(readinessData({ ...data, plan, validations: [{ ...base, version: 3 }] })[0].cells[1].score, null)
})

test('a rejected response cannot return as a suggestion through its active source', () => {
  const source = { id: 'doc', title: 'Interview', capturedText: 'Finance data quality 4/5' }
  const record = { id: 'reply', opportunityId: 'a', status: 'validated', outcome: 'rejected',
    sourceArtifactId: source.id, response: source.capturedText }
  const row = readinessData({ ...input, sources: [source], validations: [record] })[0]
  assert.deepEqual(row.cells[0].candidates, [])
})
