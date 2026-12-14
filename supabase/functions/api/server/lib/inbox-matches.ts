import type { AssessmentDraft, DraftQuote } from './assessment-draft.ts'
import { findFinancialDisputes, type DisputedDriver } from './financial-disputes.ts'
import type { OpportunityValueInputs } from './opportunity-value.ts'

export interface InboxCase extends OpportunityValueInputs {
  id: string
  version: number
  title: string
  currency: string
  template: string
  responses: string[]
}

export interface InboxMatch {
  id: string
  version: number
  title: string
  currency: string
  newQuotes: number
  changes: DisputedDriver[]
}

// A second copy of the same passage should not count as fresh corroboration.
// Retain the original text, source and version for every distinct observation.
export function newPassages(quotes: DraftQuote[], responses: string[] = []) {
  const normalise = (text: string) => text.trim().replace(/\s+/g, ' ')
  const seen = new Set(responses.map(normalise))
  return quotes.filter(({ quote }) => {
    const key = normalise(quote)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function inboxMatch(item: AssessmentDraft, existing: InboxCase): InboxMatch {
  const fresh = newPassages(item.quotes, existing.responses)
  const evidence = fresh.map(q => ({
    opportunityId: existing.id, sourceArtifactId: q.id, response: q.quote, question: item.question,
  }))
  return {
    id: existing.id, version: existing.version, title: existing.title, currency: existing.currency,
    newQuotes: fresh.length,
    changes: findFinancialDisputes([existing], evidence).flatMap(dispute => dispute.changes),
  }
}
