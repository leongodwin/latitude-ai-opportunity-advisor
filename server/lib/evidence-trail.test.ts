import assert from 'node:assert/strict'
import test from 'node:test'
import { buildReportContext } from '../services/report-context'
import { caseReferences, evidenceReference, linkedEvidenceReference, locateEvidenceQuote } from './evidence-trail'
import { buildDeterministicAdvisorReport } from '../services/deterministic-report'

test('one permanent reference follows a validation through live lists, sorted reports and edits', () => {
  const id = 'bfe1c77a-2999-487d-908f-27571bd7bb0d'
  const row = { id, opportunityId: 'o', status: 'open', outcome: 'review', subjectType: 'opportunity', question: 'Volume?', response: 'Check volumes' }
  const earlier = { ...row, question: 'Baseline?', id: id.slice(0, -1) + 'e', opportunityId: 'other' }
  const reference = evidenceReference(id, 1)
  assert.match(reference, /^E-[A-Z0-9]+$/)
  assert.equal(reference, evidenceReference(id.toUpperCase(), 99))
  assert.notEqual(reference, evidenceReference(earlier.id, 1))
  assert.equal(caseReferences([earlier, row], 'o')[0].reference, reference)
  assert.equal(linkedEvidenceReference([row, earlier], id), reference)
  assert.equal(linkedEvidenceReference([earlier], id), null)
  assert.equal(evidenceReference('legacy', 3), 'E003')
  assert.equal(evidenceReference(undefined, 1), 'E001')
  const context = buildReportContext({
    opportunities: [{ id: 'o', title: 'Review', status: 'draft', currency: 'GBP', annualValue: null, investmentRequired: null,
      paybackMonths: null, valueConfidence: 'low', valueValidated: false, valueAssumptions: [] }],
    validations: [{ ...row, version: 2, response: 'Corrected' }, earlier],
    staleDependencies: [], numericClaims: [], roadmap: [],
  })
  assert.equal(context.evidenceAppendix[1].reference, reference)
  assert.ok(context.materialRisks.some(risk => risk.evidenceReferences.some(value => value === reference)))
  assert.ok(buildDeterministicAdvisorReport(context).recommendations[0].evidence[0].includes(reference))
})

test('trace quotes are exact, identify source position and reject generated text', () => {
  assert.deepEqual(locateEvidenceQuote('Sam: 76 cases per week.', '76 cases per week.'), {
    text: '76 cases per week.',
    offset: 5,
  })
  assert.equal(locateEvidenceQuote('Sam: 76 cases per week.', '77 cases per week.'), null)
  assert.equal(locateEvidenceQuote('Sam: 76 cases per week.', '   '), null)
  assert.equal(locateEvidenceQuote(null, '', '76 cases'), null)
})

test('snapshot stores linked quotations and formal decisions separately from notes, preserving original reference numbers', () => {
  const item = {
    id: 'e1',
    opportunityId: 'case-1',
    sourceArtifactId: 'source-1',
    question: 'Volumes?',
    response: 'Analyst interpretation',
    proposedQuote: '76 cases',
    subjectType: 'opportunity',
    status: 'open',
    outcome: 'review',
  }
  const source = {
    id: 'source-1',
    title: 'Recorded interview',
    kind: 'interview',
    contributor: 'Finance',
    version: 3,
    capturedText: 'Weekly 76 cases. Unrelated private material.',
  }
  const context = buildReportContext({
    opportunities: [],
    numericClaims: [],
    staleDependencies: [],
    validations: [
      { ...item, id: 'e2', opportunityId: 'case-2', subjectType: 'decision', sourceArtifactId: 'source-2' },
      item,
      { ...item, id: 'e3', opportunityId: 'case-3', sourceArtifactId: 'source-3' },
    ],
    roadmap: [{ id: 'r1', opportunityId: 'case-1', title: 'Review', status: 'draft', successMeasures: [] }],
    sourceArtifacts: [source, { ...source, id: 'source-3', status: 'archived' }],
    governanceDecisions: [
      {
        id: 'd1',
        decision: 'defer',
        rationale: 'Need more data',
        opportunityId: 'case-1',
        createdAt: '2026-01-01',
      },
    ],
  })
  const refs = caseReferences(context.evidenceAppendix, 'case-1')
  assert.equal(refs.length, 1)
  assert.equal(refs[0].number, 2)
  assert.deepEqual(refs[0].item.quote, { text: '76 cases', offset: 7 })
  assert.equal(context.evidenceAppendix[0].quote, null)
  assert.equal(context.evidenceAppendix[2].quote, null)
  assert.equal(context.sourceArtifacts[0].contributor, 'Finance')
  assert.equal(context.governanceDecisions[0].decision, 'defer')
  assert.equal(context.decisions[0].opportunityId, 'case-2')
  assert.equal(context.roadmapSummary[0].opportunityId, 'case-1')
  assert.equal(caseReferences(context.evidenceAppendix, null).length, 0)
  assert.ok(!JSON.stringify(context).includes('private material'))
  source.capturedText = 'Edited later'
  assert.equal(context.evidenceAppendix[1].quote?.text, '76 cases')
})
