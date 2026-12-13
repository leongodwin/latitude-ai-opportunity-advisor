import { calculateOperationalValue, proposeOperationalDrivers } from './opportunity-value'

export interface IntakeSource {
  id: string
  version: number
  title: string
  text: string
}
export interface DraftQuote {
  id: string
  version: number
  quote: string
}
export interface AssessmentDraft {
  area: string
  role: string
  process: string
  activities: string[]
  title: string
  problem: string
  outcome: string
  question: string
  quotes: DraftQuote[]
  currency: string
}

// Patterns are proposed operating hypotheses. Supporting passages remain verbatim.
const patterns: [RegExp, string, string, string, string, string, string][] = [
  [
    /\b(invoice[s]?|accounts payable|purchase order[s]?)\b/i,
    'Finance',
    'Accounts payable lead',
    'Invoice processing',
    'Reduce invoice handling effort',
    'Receive invoices|Check details|Review discrepancies',
    'Which invoices require manual review?',
  ],
  [
    /\b(payroll|payslips?)\b/i,
    'Finance',
    'Payroll lead',
    'Payroll review',
    'Reduce payroll exceptions',
    'Collect changes|Check calculations|Approve changes',
    'How many exceptions need investigation?',
  ],
  [
    /\b(reporting|monthly reports?|month.end|management accounts)\b/i,
    'Finance',
    'Financial controller',
    'Management reporting',
    'Shorten the reporting cycle',
    'Collect data|Reconcile figures|Review commentary',
    'How long does reconciliation take?',
  ],
  [
    /\b(tickets?|service desk|helpdesk|customer enquiries|support requests?)\b/i,
    'Customer service',
    'Service manager',
    'Request handling',
    'Reduce time to resolve requests',
    'Receive requests|Triage|Resolve or escalate',
    'Which requests require escalation?',
  ],
  [
    /\b(proposals?|tenders?|bids?|quotations?)\b/i,
    'Sales',
    'Bid manager',
    'Proposal creation',
    'Reduce proposal preparation time',
    'Qualify request|Draft response|Review submission',
    'How much effort is spent assembling a proposal?',
  ],
  [
    /\b(recruitment|applicants?|onboarding|new hires?)\b/i,
    'People',
    'HR lead',
    'Employee administration',
    'Reduce manual HR administration',
    'Receive information|Check completeness|Request human review',
    'Which tasks require HR judgement?',
  ],
  [
    /\b(scheduling|capacity planning|dispatch|inventory|stock levels?|work orders?)\b/i,
    'Operations',
    'Operations lead',
    'Service planning',
    'Improve operational planning',
    'Gather demand|Check capacity|Approve schedule',
    'How frequently does the plan need to change?',
  ],
  [
    /\b(contracts?|legal review|agreements?)\b/i,
    'Legal',
    'Contract owner',
    'Contract review',
    'Reduce time to review contracts',
    'Receive contracts|Identify clauses|Escalate for review',
    'Which clauses require specialist advice?',
  ],
]

export function draftFromSources(sources: IntakeSource[], goal: string, exclusions: string[]) {
  const drafts: AssessmentDraft[] = []
  const excluded = (text: string) =>
    exclusions.some((x) => x.trim().length > 2 && text.toLowerCase().includes(x.trim().toLowerCase()))
  for (const [pattern, area, role, process, title, steps, question] of patterns) {
    if (excluded([area, process, title].join(' '))) continue
    const quotes: DraftQuote[] = []
    for (const source of sources) {
      const passages = source.text.split(/\n\s*\n|(?<=\.)\s*\n/)
      for (const paragraph of passages) {
        const index = paragraph.search(pattern)
        if (index < 0 || /^(question|q)\s*[:—-]/i.test(paragraph.trim()) || paragraph.trim().endsWith('?'))
          continue
        const quote = paragraph.slice(Math.max(0, index - 200), index + 1000).trim()
        if (quote.length >= 2) quotes.push({ id: source.id, version: source.version, quote })
        if (quotes.length >= 24) break
      }
      if (quotes.length >= 24) break
    }
    if (!quotes.length) continue
    const currencies = new Set(
      quotes.flatMap((q) =>
        Array.from(
          q.quote.matchAll(/GBP|USD|EUR|CAD|AUD|£|€|\$/gi),
          (m) => ({ '£': 'GBP', '€': 'EUR', $: 'USD' })[m[0]] ?? m[0].toUpperCase(),
        ),
      ),
    )
    drafts.push({
      area,
      role,
      process,
      title,
      activities: steps.split('|'),
      question,
      quotes,
      currency: currencies.size === 1 ? [...currencies][0] : 'GBP',
      problem: quotes[0].quote,
      outcome: (goal || title).slice(0, 1500),
    })
  }
  return drafts
}

export function draftModel(draft: AssessmentDraft) {
  const proposal = proposeOperationalDrivers(
    { currency: draft.currency },
    draft.quotes.map(({ id, quote }) => ({
      id: '',
      response: quote,
      sourceReference: id,
      sourceArtifactId: id,
      status: 'open',
      outcome: 'review',
    })),
  )
  const calculated = calculateOperationalValue(proposal.inputs.operationalDrivers)
  return { ...proposal, calculated }
}

export function collectCommonFacts(sources: IntakeSource[]) {
  const facts = new Map<string, DraftQuote[]>()
  const pattern =
    /\b(?:Microsoft 365(?:\s+[EF]\d)?|Dynamics 365(?: Business Central)?|Business Central|Salesforce|SAP|Oracle|SharePoint|Teams|Power Automate|Excel|Outlook|[0-9,]+\s+(?:staff|employees|people))\b/gi
  for (const { id, version, text } of sources) {
    for (const match of text.matchAll(pattern)) {
      const key = match[0].toLowerCase()
      const list = facts.get(key) ?? []
      if (!list.some((x) => x.id === id)) list.push({ id, version, quote: match[0] })
      facts.set(key, list)
    }
  }
  return [...facts.values()]
}
