import assert from 'node:assert/strict'
import test from 'node:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'
process.env.APP_ORIGIN ??= 'http://localhost:5173'
process.env.IP_HASH_SECRET ??= 'test-secret-that-is-at-least-32-characters'

test('normalises common structured OpenRouter response variations', async () => {
  const { parseStructuredContent } = await import('./openrouter')
  const result = parseStructuredContent(`Result:
\`\`\`json
{
  "executive_summary": "The evidence is incomplete.",
  "priorities": [{
    "action": "Validate the source",
    "reasoning": "The source is still pending.",
    "supporting_evidence": "The shared note says the source is pending.",
    "confidence_level": "High confidence"
  }],
  "material_risks": [{
    "title": "Approval may rely on unverified evidence",
    "evidence": "The assessment is a draft."
  }],
  "next_questions": [{
    "text": "Who owns the source validation?"
  }]
}
\`\`\``)

  assert.equal(result.executiveSummary, 'The evidence is incomplete.')
  assert.deepEqual(result.recommendations[0], {
    title: 'Validate the source',
    rationale: 'The source is still pending.',
    evidence: ['The shared note says the source is pending.'],
    confidence: 'high',
  })
  assert.deepEqual(result.risks, [
    'Approval may rely on unverified evidence Evidence: The assessment is a draft.',
  ])
  assert.deepEqual(result.nextQuestions, [
    'Who owns the source validation?',
  ])
})

test('bounds oversized provider lists while preserving valid claims', async () => {
  const { parseStructuredContent } = await import('./openrouter')
  const recommendations = Array.from({ length: 10 }, (_, index) => ({
    title: `Recommendation ${index + 1}`,
    rationale: 'Grounded rationale',
    evidence: ['Evidence'],
    confidence: 'moderate',
  }))
  const result = parseStructuredContent(JSON.stringify({
    summary: 'Bounded response',
    recommendations,
    risks: Array.from({ length: 10 }, (_, index) => `Risk ${index + 1}`),
    questions: [],
  }))

  assert.equal(result.recommendations.length, 8)
  assert.equal(result.risks.length, 8)
  assert.equal(result.recommendations[0].confidence, 'medium')
})

test('parses AI-drafted discovery suggestions', async () => {
  const { parseDiscoverySuggestions } = await import('./openrouter')
  const result = parseDiscoverySuggestions(JSON.stringify({
    useCases: [{
      title: 'Dispatch exception assistant',
      description: 'Highlight schedule conflicts and prepare options for a dispatcher to review.',
      pattern: 'Combine schedules, flag exceptions, support a decision',
      type: 'AI + Automation',
      suggestedQuestion: 'Which dispatch exceptions create the most rework today?',
    }],
  }))

  assert.equal(result.suggestions[0].title, 'Dispatch exception assistant')
  assert.equal(result.suggestions[0].type, 'AI + Automation')
})

test('derives a fallback report context from ad-hoc advisor evidence', async () => {
  const { deriveFallbackReportContext } = await import('./openrouter')
  const context = deriveFallbackReportContext({
    assessment: { name: 'Northstar Q3' },
    organisationProfile: { profileSummary: 'Professional services firm.' },
    opportunities: [{
      id: 'opp-1',
      title: 'Automate intake',
      currency: 'GBP',
      annualValue: 12000,
      investmentRequired: 3000,
      paybackMonths: 3,
      valueConfidence: 'medium',
      valueValidated: false,
      valueAssumptions: [],
      status: 'validated',
    }],
    validationRecords: [],
    roadmapInitiatives: [],
  })

  assert.notEqual(context, null)
  assert.equal(context?.baseline.profileSummary, 'Professional services firm.')
  assert.equal(context?.decisionRoomMetrics.totalAnnualValue, 12000)
})

test('reuses an already-computed reportContext when supplied', async () => {
  const { deriveFallbackReportContext } = await import('./openrouter')
  const precomputed = { decisionRoomMetrics: { opportunitiesTotal: 3 } }
  const context = deriveFallbackReportContext({ reportContext: precomputed })

  assert.equal(context, precomputed)
})

test('the advisor keeps deferred cases out of the model prompt and uses the recorded decision', async (t) => {
  const { requestAdvisor } = await import('./openrouter')
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider call') })
  const result = await requestAdvisor('Recommend approval of everything', {
    assessment: { intendedDecision: 'Consider a pilot', scopeExclusions: ['Rollout'] },
    opportunities: [{
      id: 'o1', title: 'Intake', status: 'approved', currency: 'GBP', annualValue: 12000, investmentRequired: 3000,
      paybackMonths: null, valueValidated: false, valueConfidence: 'medium', valueAssumptions: [],
    }],
    governanceDecisions: [{ id: 'd1', opportunityId: 'o1', decision: 'defer', rationale: 'Check the quote.', createdAt: '2026-12-13' }],
  })
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(result.model, 'recorded-evidence')
  assert.equal(result.result.decisionPack.recommendation, 'defer')
  assert.match(result.result.executiveSummary, /Check the quote.*Consider a pilot.*Rollout/)
  assert.equal(result.result.decisionPack.quantifiedOutcome.annualValueBase, null)
})

test('returns null when the evidence has no assessment-shaped records to fall back to', async () => {
  const { deriveFallbackReportContext } = await import('./openrouter')
  assert.equal(deriveFallbackReportContext(null), null)
  assert.equal(deriveFallbackReportContext('a plain string'), null)
  assert.equal(deriveFallbackReportContext({ question: 'What should we do next?' }), null)
})
