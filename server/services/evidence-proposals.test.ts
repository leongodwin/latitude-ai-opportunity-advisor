import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDeterministicEvidenceSuggestions,
  buildEvidenceProposalItems,
  detectEvidenceConflicts,
} from './evidence-proposals'

test('source captures reject fabricated quotes and compute offsets from original text', () => {
  const sourceText = 'Alice 10:30\nAccounts payable handles 300 invoices weekly.'
  const suggestions = buildDeterministicEvidenceSuggestions({ notes: sourceText, targets: [{ targetType: 'process', targetId: 'proc-1', title: 'Accounts payable' }] })
  const proposals = buildEvidenceProposalItems({ suggestions: [...suggestions, { ...suggestions[0], sourceQuote: 'Fabricated claim' }], targets: [{ targetType: 'process', targetId: 'proc-1', title: 'Accounts payable' }], existingRecords: [], sourceReference: 'Finance interview', sourceArtifactId: 'source-1', sourceText, evidenceType: 'document' })
  assert.equal(proposals.length, 1)
  const changes = proposals[0].proposedChanges
  assert.equal(changes.evidenceType, 'document')
  assert.equal(changes.sourceArtifactId, 'source-1')
  assert.equal(changes.status, 'open')
  assert.equal(sourceText.slice(Number(changes.sourceOffsetStart), Number(changes.sourceOffsetEnd)), changes.sourceExcerpt)
})

test('deterministic evidence suggestions match workshop passages to named records', () => {
  const suggestions = buildDeterministicEvidenceSuggestions({
    notes: `Accounts payable remains manual and the team rekeys invoice data twice.\nProposal knowledge copilot would save the bid team from searching old documents.`,
    targets: [
      { targetType: 'process', targetId: 'proc-1', title: 'Accounts payable' },
      { targetType: 'opportunity', targetId: 'opp-1', title: 'Proposal knowledge copilot' },
    ],
  })

  assert.equal(suggestions.length, 2)
  assert.equal(suggestions[0]?.targetName, 'Accounts payable')
  assert.equal(suggestions[1]?.targetType, 'opportunity')
  assert.equal(typeof suggestions[0]?.sourceOffsetStart, 'number')
})

test('deterministic evidence suggestions skip ambiguous weak entity matches', () => {
  const suggestions = buildDeterministicEvidenceSuggestions({
    notes: 'The team mentioned review delays and unclear ownership.',
    targets: [
      { targetType: 'process', targetId: 'proc-1', title: 'Invoice review' },
      { targetType: 'process', targetId: 'proc-2', title: 'Proposal review' },
    ],
  })

  assert.equal(suggestions.length, 0)
})

test('detectEvidenceConflicts surfaces polarity and numeric contradictions', () => {
  const conflicts = detectEvidenceConflicts('Accounts payable is fully automated and handles 30 invoices daily.', [{
    id: 'validation-1',
    targetType: 'process',
    targetId: 'proc-1',
    response: 'Accounts payable is manual and handles 18 invoices daily.',
    outcome: 'confirmed',
    status: 'validated',
  }])

  assert.equal(conflicts.length, 1)
  assert.match(conflicts[0]?.reason ?? '', /contradict|numeric/i)
})

test('buildEvidenceProposalItems creates review-only open validation proposals with conflicts', () => {
  const proposals = buildEvidenceProposalItems({
    suggestions: [{
      targetType: 'process',
      targetName: 'Accounts payable',
      sourceQuote: 'Accounts payable is manual and takes two approvals.',
      response: 'Accounts payable is manual and takes two approvals.',
      confidence: 'medium',
    }],
    targets: [{ targetType: 'process', targetId: 'proc-1', title: 'Accounts payable' }],
    existingRecords: [{
      id: 'validation-1',
      targetType: 'process',
      targetId: 'proc-1',
      response: 'Accounts payable is fully automated.',
      outcome: 'confirmed',
      status: 'validated',
    }],
    sourceReference: 'Workshop notes',
  })

  assert.equal(proposals[0]?.targetType, 'validation')
  assert.equal(proposals[0]?.proposedChanges.status, 'open')
  assert.equal(proposals[0]?.proposedChanges.outcome, 'review')
  assert.ok(Array.isArray(proposals[0]?.conflicts) && proposals[0]?.conflicts.length === 1)
  assert.equal(proposals[0]?.group?.key, 'source:Workshop notes')
  assert.equal(proposals[0]?.proposedChanges.outcome, 'review')
})
