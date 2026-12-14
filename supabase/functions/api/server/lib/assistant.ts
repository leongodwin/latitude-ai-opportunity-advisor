export const messageModes = ['auto', 'capture', 'finance'] as const
export type MessageMode = typeof messageModes[number]
export type AdviceIntent = 'gaps' | 'challenge' | 'rank' | 'brief' | 'interview' | 'overview' | 'question'
export type Intent = AdviceIntent | 'capture' | 'finance'
export interface Citation { label: string; detail: string; caseId?: string }
export interface Advice { text: string; citations: Citation[]; followUps: string[] }
export type Proposal = {
  version: number
  canApply: boolean
  summary: string
} & ({
  kind: 'finance'
  title: string
  currency: string
  warnings: string[]
  changes: { label: string; before: string; after: string; quote: string }[]
} | {
  kind: 'capture'
  items: { title: string; detail: string; quote: string }[]
})
export interface AssistantReply extends Advice {
  intent: Intent
  proposal?: Proposal
  model?: string
  fallback?: boolean
  caseTitle?: string
  interviewQuestion?: string
}
export interface AssistantTurn {
  id: string
  caseId: string | null
  createdAt: string
  question: string
  reply: AssistantReply
  outcome: null | {
    status: 'applied' | 'dismissed'
    summary: string
    sourceId?: string
    caseIds: string[]
    nextQuestion?: string
  }
}
export interface AssistantHistory {
  turns: AssistantTurn[]
  cases: { id: string; title: string }[]
  aiAvailable: boolean
}
export const starters = {
  interview: 'Interview me to complete this assessment',
  gaps: 'What is missing?',
  challenge: 'Challenge the assumptions behind our savings',
  rank: 'Recommend the top three investments',
  brief: 'Prepare an executive decision pack',
} as const

/** Route only the consultant's words. A model answer is never interpreted as an edit. */
export function intentFor(text: string, mode: MessageMode, hasCase: boolean): Intent {
  const t = text.trim().toLowerCase().replaceAll('’', "'")
  const hypothetical = /^(what if|suppose|imagine|hypothetically|if |how would|should |would |could |can |what would|do not|don't |why |is |are |how much)|\?\s*$/.test(t)
  if (mode === 'finance') return hypothetical ? 'question' : 'finance'
  if (mode === 'capture' && !/^(where|when|which|how|what|why|who|can|could|should|will|would|show me)\b/.test(t)) {
    if (hasCase && /^(please )?(set|update|adjust|change|revise)\b/.test(t) && /\d/.test(t) && !hypothetical) return 'finance'
    return 'capture'
  }
  if (/^(interview me|ask me|start (an |the )?interview|next question|continue (the )?interview)/.test(t)) return 'interview'
  if (/^(capture|add|record|save|log|create|draft)\b.{0,35}\b(opportunit\w+|evidence|answer|case|notes?|transcript|idea)\b/.test(t) && !hypothetical) return 'capture'
  if (/^(challenge|stress[- ]test|test|question|review|check|critique)\b.*(saving|value|benefit|model|assumption|cost|return)|overstat|optimistic/.test(t)) return 'challenge'
  if (/\b(rank|prioriti[sz]e|top (three|3)|best investments?|which .{0,20}(fund|first|invest|pilot))\b/.test(t)) return 'rank'
  if (/\b(missing|gaps?|outstanding|incomplete|blockers?|still need|what('s| is) next)\b/.test(t)) return 'gaps'
  if (/\b(executive|board|leadership|decision pack|prepare .{0,12}report)\b/.test(t)) return 'brief'
  if (!hypothetical && /\b(adoption|exception|cashable|hourly|recurring|automation|investment|allocation|annual volume|monthly volume|benefit delay|implementation cost|operating cost|licensing cost|financial model|benefits? start|minutes? per|per (hour|month|year))\b/.test(t)
      && (/^(please )?(set|update|change|adjust|use|increase|reduce|revise|apply)\b/.test(t) || (hasCase && /\d/.test(t)))) return 'finance'
  if (!hypothetical && !/^(show|tell|summarise|explain|list|how|what|where|who|when|which|why)\b/.test(t)
    && /\b(we|our|team|staff|finance|operations|manual|manually|process|tickets?|invoices?)\b/.test(t)
    && /\b(minutes?|hours?|invoices?|per (year|month)|rekey\w*|manually|costs?|tickets?|requests?|payroll)\b/.test(t)) return 'capture'
  if (/^(overview|summari[sz]e|summary|where are we|show (me )?progress)/.test(t)) return 'overview'
  return 'question'
}
