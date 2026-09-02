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
