import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOpportunityStarterPack } from './opportunity-starter-pack'

test('matches a document-processing hypothesis for invoice-related patterns', () => {
  const draft = buildOpportunityStarterPack({
    name: 'Invoice intake assistant',
    description: 'Extract supplier invoice fields automatically.',
    pattern: 'Extract, validate and route supplier invoices',
    opportunityType: 'AI + Automation',
    suggestedQuestion: 'What is the current invoice volume per month?',
    processName: 'Accounts payable',
  })

  assert.equal(draft.microsoftSolutionArea, 'Power Platform + AI Builder')
  assert.deepEqual(draft.microsoftProducts, ['AI Builder', 'Power Automate'])
  assert.equal(draft.solutionConfidence, 'unvalidated')
  assert.equal(draft.nextStep, 'What is the current invoice volume per month?')
  assert.equal(draft.provenance.source, 'starter_pack')
})

test('matches a conversational hypothesis for enquiry-handling patterns', () => {
  const draft = buildOpportunityStarterPack({
    name: 'Customer FAQ assistant',
    description: 'Answer common customer questions from approved content.',
    pattern: 'Ground responses in approved knowledge and escalate the rest',
    opportunityType: 'AI',
    suggestedQuestion: '',
    processName: null,
  })

  assert.equal(draft.microsoftSolutionArea, 'Copilot Studio')
  assert.match(draft.nextStep, /volume|owner/i)
})

test('falls back to a type-based hypothesis when no keyword matches', () => {
  const draft = buildOpportunityStarterPack({
    name: 'Something unusual',
    description: '',
    pattern: '',
    opportunityType: 'Automation',
    suggestedQuestion: '',
  })

  assert.equal(draft.microsoftSolutionArea, 'Power Automate')
  assert.equal(draft.opportunityType, 'Automation')
  assert.ok(draft.description.length > 0)
  assert.ok(draft.desiredOutcome.length > 0)
})

test('defaults opportunity type when the discovery item has none', () => {
  const draft = buildOpportunityStarterPack({
    name: 'Undecided use case',
    description: 'Not yet classified.',
    pattern: '',
    opportunityType: null,
    suggestedQuestion: '',
  })

  assert.equal(draft.opportunityType, 'AI + Automation')
})
