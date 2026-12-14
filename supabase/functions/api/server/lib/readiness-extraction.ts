export type ReadinessFinding = {
  functionName: string
  dimension: 'data' | 'skills' | 'technology' | 'governance' | 'sponsorship' | 'change'
  score: number
  quote: string
  basis: 'explicit' | 'inferred'
}

type Dimension = ReadinessFinding['dimension']

// Absent functions are boundaries too. A source linked to Finance can
// contain an Operations section. Do not assign its scores to Finance.
const teams = [
  ['Finance', 'Accounts payable', 'Accounts receivable'],
  ['Operations', 'Ops', 'Operational planning'],
  ['Customer service', 'Customer support', 'Customer services', 'Service desk', 'Helpdesk'],
  ['People', 'Human resources', 'HR'],
  ['Legal', 'Legal services'],
  ['Sales', 'Business development'],
  ['Marketing'], ['Procurement'], ['Information technology', 'IT'],
]

const dimensions: [Dimension, RegExp][] = [
  ['data', /\b(?:data (?:quality|readiness|reliability|accuracy)|quality of (?:our |the )?data|data(?=\s*[:=]?\s*[1-5]\s*(?:\/|out of)))\b/gi],
  ['skills', /\b(?:(?:staff |team |ai |digital )?skills|ai literacy|staff training)\b/gi],
  ['technology', /\b(?:technology|tech readiness|technical readiness|infrastructure|systems readiness)\b/gi],
  ['governance', /\b(?:governance|risk controls|data controls|ai controls)\b/gi],
  ['sponsorship', /\b(?:(?:executive |leadership )?sponsorship|executive support|leadership support|sponsor support)\b/gi],
  ['change', /\b(?:change readiness|readiness for change|change management|change capacity|change)\b/gi],
]

const levels: Record<string, number> = {
  'absent': 1, 'non-existent': 1, 'none': 1, 'very low': 1, 'very poor': 1,
  'weak': 2, 'poor': 2, 'basic': 2, 'limited': 2, 'low': 2, 'inconsistent': 2, 'immature': 2,
  'moderate': 3, 'adequate': 3, 'average': 3, 'medium': 3, 'developing': 3,
  'good': 4, 'strong': 4, 'high': 4, 'mature': 4, 'well established': 4,
  'excellent': 5, 'very high': 5, 'very strong': 5, 'optimised': 5, 'optimized': 5,
}
const qualitative = new RegExp('^(' + Object.keys(levels).join('|') + ')(?=$|[.!]$|\\s+(?:and|but|with|across|for|in|today|because)\\b)', 'i')
const target = /\b(?:target(?:s|ing)?|desired|aspiration|ambition|goals?|minimum|required|aim(?:ing)?|future|expected|proposed|next (?:quarter|year)|should|could|might|want|need|would|will|must|hope|plan(?:ned)?|by 20\d\d)\b/i
const current = /\b(?:current(?:ly)?|baseline|as of today|today|now|actual)\b/i
const uncertain = /\b(?:not|never|no longer|unconfirmed|unsure|unknown|if|isn['’]t|aren['’]t|wasn['’]t|weren['’]t)\b/i
const normal = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

function teamNames(functions: string[]) {
  const names = new Map(functions.filter(s => normal(s)).map(s => [normal(s), s]))
  const aliases = new Map<string, string | undefined>(names)
  for (const group of teams) {
    const targets = group.map(n => names.get(normal(n))).filter(Boolean)
    for (const n of group) if (!aliases.has(normal(n)))
      aliases.set(normal(n), targets.length === 1 ? targets[0] : undefined)
  }
  const alternatives = [...aliases.keys()].sort((a, b) => b.length - a.length)
    .map(s => s.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&').replaceAll(' ', '\\s+'))
  const match = new RegExp('(?<![\\p{L}\\p{N}])(?:' + alternatives.join('|') + ')(?![\\p{L}\\p{N}])', 'giu')
  return { names, aliases, match }
}

function rating(text: string) {
  const value = text.trim().replace(/^(?:(?:is|are|at|stands at|rated|scores?|rating)\s*)?(?:currently\s+|today\s+)?(?:rated\s+|scored\s+)?(?:at\s+|as\s+)?[:=–—]?\s*(?:level\s+)?/i, '')
  const score = /^([1-5])\s*(?:\/\s*5|out of (?:five|5))(?=$|[.!]$|\s+(?:and|but|today|for|in|with|across|based|because)\b)/i.exec(value)
    ?? /^([1-5])[.!]?$/.exec(value)
  if (score) return { score: Number(score[1]), basis: 'explicit' as const }
  const word = qualitative.exec(value)
  if (word) return { score: levels[word[1].toLowerCase()], basis: 'inferred' as const }
}

/** Proposals only. Source linkage, approval and handling conflicting observations
 * belong to the assessment. A source may contain more than one team's ratings. */
export function extractReadiness(text: string, functions: string[], linkedFunction?: string): ReadinessFinding[] {
  if (!text.trim() || !functions.length) return []
  const { names, aliases, match } = teamNames(functions)
  const fallback = linkedFunction ? names.get(normal(linkedFunction)) : undefined
  let scope = fallback
  let planned = false
  const findings = new Map<string, ReadinessFinding>()
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) { scope = fallback; planned = false; continue }
    if (/^(?:WEBVTT|\d+|\d\d:\d\d:\d\d[.,]\d{3}\s*-->.*)$/i.test(raw.trim())) continue
    const line = raw.trim().replace(/^<v\s+[^>]+>|<\/v>$/gi, '').trim()
    if (/^\s*(?:Q|Question|Interviewer)\s*:/i.test(line)) continue
    for (const sentence of line.split(/(?<=[.?!])\s+/)) {
      if (sentence.endsWith('?')) continue
      let futureClause = false
      for (const part of sentence.split(/[,;|](?!\d)/)) {
        const quote = part.trim()
        if (!quote) continue
        const mentioned = [...quote.matchAll(match)].filter(m => normal(m[0]) !== 'it' || m[0] === 'IT')
        const named = new Set(mentioned.map(m => aliases.get(normal(m[0]))))
        if (named.size) {
          scope = named.size === 1 ? [...named][0] : undefined
        }
        if (current.test(quote)) {
          planned = false
          futureClause = false
        }
        if (target.test(quote)) {
          // A future section may span several teams. General planning comments
          // in interview notes should not suppress unrelated current ratings.
          if (/\b(?:targets?|desired|future|proposed|goals?)\b/i.test(quote)) planned = true
          futureClause = true
          continue
        }
        if (!scope || planned || futureClause || uncertain.test(quote) || quote.length > 240) continue
        const functionName = scope
        const add = (dimension: Dimension, score: number, basis: ReadinessFinding['basis']) => {
          const key = JSON.stringify([functionName, dimension, score, basis])
          if (!findings.has(key)) findings.set(key, { functionName, dimension, score, quote, basis })
        }
        for (const [dimension, pattern] of dimensions) {
          for (const label of quote.matchAll(pattern)) {
            const result = rating(quote.slice(label.index + label[0].length))
            if (result) add(dimension, result.score, result.basis)
          }
        }
        if (/\b(?:no (?:named |executive |project )?sponsor|lack(?:s)? (?:an? )?(?:executive )?sponsor)(?:[.!]?$| (?:in place|has been appointed|yet)\b)/i.test(quote))
          add('sponsorship', 1, 'inferred')
        if (/\b(?:no (?:staff|employees|users) (?:are trained|have received training)|no training (?:is available|has been provided))\b/i.test(quote))
          add('skills', 1, 'inferred')
      }
    }
  }
  return [...findings.values()]
}
