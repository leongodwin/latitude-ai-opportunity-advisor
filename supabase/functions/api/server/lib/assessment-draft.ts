import { calculateOperationalValue, proposeOperationalDrivers } from './opportunity-value.ts'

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
  classification?: { area: string; basis: string }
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

// A bid may be written for a customer or received from a vendor. Checking
// cover for one customer is a different job from drafting contract terms.
const offers = /\b(?:proposals?|tenders?|bids?|quotations?|quotes?|RFQs?)\b/i
const buying = /\b(?:suppliers?|vendors?|procurement|purchasing|buyers?|sourcing)\b/i
const comparing = /\b(?:compar(?:e|ing|es|ison)|evaluat(?:e|ing|es|ion)|shortlist(?:ing|s)?|score|rank)\b/i
const selling = /\b(?:sales|bid manager|business development|outbound|customer proposals?|respond(?:s|ing)? to (?:\w+ ){0,3}tenders?|(?:to|for) (?:our |a |the )?(?:clients?|customers?|prospects?))\b/i
const contracts = /\b(?:contracts?|legal review|agreements?)\b/i
const requests = /\b(?:tickets?|service desk|helpdesk|customer enquiries|support requests?)\b/i
const warranties = /\b(?:warranty|warranties)\b/i
const entitlement = /\b(?:eligibility|eligible|claims?|cover(?:age|ed)?)\b/i
const legalWork = /\b(?:legal (?:team|department|review[s]?)|counsel|solicitors?|lawyers?|draft(?:ing|s)?|negotiat(?:e|ing|ion|es)|redlin(?:e|ing|es)|liability|indemnity)\b/i

type Pattern = [RegExp, string, string, string, string, string, string]
const supplier: Pattern = [
  offers,
  'Operations',
  'Purchasing lead',
  'Supplier comparison',
  'Review supplier quotations',
  'Collect quotations|Compare terms|Confirm selection',
  'Which selection criteria require a purchasing decision?',
]
const warranty: Pattern = [
  warranties,
  'Customer service',
  'Service manager',
  'Warranty eligibility',
  'Check warranty eligibility',
  'Receive enquiry|Check warranty terms|Escalate disputed cover',
  'Which claims need a specialist to verify disputed terms?',
]

// Patterns are proposed operating hypotheses. Supporting passages remain verbatim.
const patterns: Pattern[] = [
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
    requests,
    'Customer service',
    'Service manager',
    'Request handling',
    'Reduce time to resolve requests',
    'Receive requests|Triage|Resolve or escalate',
    'Which requests require escalation?',
  ],
  supplier,
  [
    offers,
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
  warranty,
  [
    contracts,
    'Legal',
    'Contract owner',
    'Contract review',
    'Reduce time to review contracts',
    'Receive contracts|Identify clauses|Escalate for review',
    'Which clauses require specialist advice?',
  ],
]

// Work on each passage independently. A reference to another team's queue
// does not make its volumes and costs evidence for that team's case too.
function classify(text: string, sourceTitle = '') {
  const purchase = offers.test(text) && !selling.test(text) && (
    buying.test(text) || comparing.test(text) || buying.test(sourceTitle)
  )
  const work = text.replace(/\b(?:share[sd]?|sharing)\b[^.!?\n]{0,60}\b(?:queue|pool|baseline|workload)\b[^.!?\n]*/gi, '')
  const eligibility = warranties.test(work) && entitlement.test(work) && !legalWork.test(work)
  return patterns.filter(rule => {
    const [pattern] = rule
    if (!pattern.test(text)) return false
    if (pattern === offers) {
      if (purchase) return rule === supplier
      // A quotation from an interview is not evidence of a sales process.
      return rule !== supplier && (selling.test(text) || /\b(?:proposals?|tenders?|bids?|quotations?)\b/i.test(text))
    }
    if (rule === warranty) return eligibility
    if (pattern === requests || pattern === contracts) return !eligibility
    return true
  })
}

function labels(rule: Pattern, quotes: DraftQuote[]) {
  const [, defaultArea, role, process, defaultTitle, steps, question] = rule
  const evidence = quotes.map(q => q.quote).join('\n')
  const procurement = rule === supplier && /\b(?:procurement|purchasing)\b/i.test(evidence)
    && !/\boperations\b/i.test(evidence)
  const area = procurement ? 'Procurement' : defaultArea
  const us = rule === warranty && /\b(?:US|USA|U\.S\.?A?|United States)\b/.test(evidence)
  const title = us ? 'Check US warranty eligibility' : defaultTitle
  const basis = rule === supplier
    ? 'The evidence describes buying or comparing offers from suppliers.'
    : rule === warranty
      ? 'Checking cover for individual claims is a customer service task.'
      : undefined
  return {
    area, role, process, title, activities: steps.split('|'), question,
    ...(basis ? { classification: { area, basis } } : {}),
  }
}

// Used only for newly generated proposals, never on reviewed edits or apply.
export function refineDraftClassification(item: AssessmentDraft): AssessmentDraft {
  if (!/^(?:Sales|Legal)$/i.test(item.area)) return item
  const expected = /^sales$/i.test(item.area) ? supplier : warranty
  const rules = new Set(item.quotes.flatMap(q => classify(q.quote)))
  if (rules.size !== 1 || !rules.has(expected)) return item
  const corrected = labels(expected, item.quotes)
  return { ...item, ...corrected, outcome: corrected.title }
}

function problemSummary(quote: string) {
  return quote.replace(/^\s*(?:\d+\n)?[\d:.]+\s+-->\s+[\d:.]+\s*/, '')
    .replace(/<v [^>]+>|<\/v>/gi, '').trim() || quote
}

export function draftFromSources(sources: IntakeSource[], goal: string, exclusions: string[]) {
  const drafts: AssessmentDraft[] = []
  const excluded = (text: string) =>
    exclusions.some((x) => x.trim().length > 2 && text.toLowerCase().includes(x.trim().toLowerCase()))
  const evidence = new Map<Pattern, DraftQuote[]>()
  for (const source of sources) {
    for (const paragraph of source.text.split(/\n\s*\n|(?<=\.)\s*\n/)) {
      if (/^(question|q)\s*[:—-]/i.test(paragraph.trim()) || paragraph.trim().endsWith('?')) continue
      for (const rule of classify(paragraph, source.title)) {
        const quotes = evidence.get(rule) ?? []
        if (quotes.length >= 24) continue
        const index = paragraph.search(rule[0])
        const quote = paragraph.slice(Math.max(0, index - 200), index + 1000).trim()
        if (quote.length >= 2) quotes.push({ id: source.id, version: source.version, quote })
        evidence.set(rule, quotes)
      }
    }
  }
  const goals = goal.split(' · ').map(text => ({ text, topics: classify(text) }))
  for (const rule of patterns) {
    const quotes = evidence.get(rule)
    if (!quotes?.length) continue
    const proposal = labels(rule, quotes)
    if (excluded([proposal.area, proposal.process, proposal.title].join(' '))) continue
    const outcome = goals.filter(g => !g.topics.length || g.topics.includes(rule)).map(g => g.text).join(' · ')
    const currencies = new Set(
      quotes.flatMap((q) =>
        Array.from(
          q.quote.matchAll(/(?<![a-z])(?:GBP|USD|EUR|CAD|AUD)(?![a-z])|£|€|\$/gi),
          (m) => ({ '£': 'GBP', '€': 'EUR', $: 'USD' })[m[0]] ?? m[0].toUpperCase(),
        ),
      ),
    )
    drafts.push({
      ...proposal,
      quotes,
      currency: currencies.size === 1 ? [...currencies][0] : 'GBP',
      problem: problemSummary(quotes[0].quote),
      outcome: (outcome || proposal.title).slice(0, 1500),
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
