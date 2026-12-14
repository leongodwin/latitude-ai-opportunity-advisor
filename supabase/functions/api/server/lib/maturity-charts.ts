import { extractReadiness, type ReadinessFinding } from './readiness-extraction.ts'
import type { z } from 'zod'
import type { maturityPlanSchema } from './maturity-validation.ts'
import { confirmedEvidence, excludedFromInvestment } from './investment-charts.ts'
import type { ChartInput, ChartExhibit, ChartCase } from './chart-contract.ts'

export type MaturityPlan = z.infer<typeof maturityPlanSchema>
export const radarColours = ['0C7169', '5063A4', 'A65D0D']
export const readinessColours = ['F5CEAE', 'F7E6BB', 'E6EDE5', 'B6E3D7', '78CABC']
export const axes = [
  ['aiMaturity', 'AI adoption'], ['dataMaturity', 'Data'],
  ['automationMaturity', 'Automation'], ['governanceMaturity', 'Governance'],
] as const
export const dimensions = [
  ['data', 'Data quality'], ['skills', 'Skills'], ['technology', 'Technology'],
  ['governance', 'Governance'], ['sponsorship', 'Sponsorship'], ['change', 'Change'],
] as const

export function radarData({ plan: { maturity }, profile }: ChartInput) {
  return axes.map(([key, label]) => {
    const profileValue = profile[key]
    const baseline = maturity?.baseline?.[key] ?? (profileValue != null && profileValue >= 1 && profileValue <= 5 ? profileValue : null)
    const pilot = maturity?.pilot?.[key] ?? null
    return {
      key, label, baseline, pilot, target: maturity?.target?.[key] ?? null,
      override: maturity?.baseline?.[key] != null,
      gap: pilot != null && baseline != null ? Math.round((pilot - baseline) * 10) / 10 : null,
    }
  })
}

type Suggestion = ReadinessFinding & { token: string; reference: string }
function suggestionsFor({ sources = [], validations }: ChartInput, groups: { name: string; cases: ChartCase[] }[]) {
  const names = groups.map(row => row.name)
  const byId = new Map(groups.flatMap(row => row.cases.map(item => [item.id, row.name] as const)))
  const documents = new Map(sources.map(item => [item.id, item]))
  const unavailable = new Set<string>()
  const links = new Map<string, Set<string>>()
  const suggestions = new Map<string, Suggestion[]>()
  function collect(text: string, link: string | undefined, reference: string, prefix: string) {
    if (!text) return
    for (const finding of extractReadiness(text, names, link)) {
      const key = finding.functionName + '/' + finding.dimension
      const items = suggestions.get(key) ?? []
      const token = prefix + ':' + finding.basis + ':' + finding.score
      items.push({ ...finding, reference, token })
      suggestions.set(key, items)
    }
  }
  for (const row of validations) {
    if (row.subjectType === 'decision' || row.status === 'superseded' || row.sourceArtifactActive === false ||
      ['rejected', 'not_applicable'].includes(row.outcome)) {
      if (row.sourceArtifactId) unavailable.add(row.sourceArtifactId)
      continue
    }
    const source = row.sourceArtifactId ? documents.get(row.sourceArtifactId) : undefined
    const link = row.opportunityId ? byId.get(row.opportunityId) : undefined
    if ((row.sourceArtifactId && !source) || (row.opportunityId && !link)) {
      if (source) unavailable.add(source.id)
      continue
    }
    if (source && link) {
      const set = links.get(source.id) ?? new Set()
      set.add(link)
      links.set(source.id, set)
    }
    if (!row.id || !row.response || source?.capturedText?.includes(row.response)) continue
    const version = row.version ?? 1
    const prefix = 'response:' + row.id + ':' + version + (source ? ':' + source.id + ':' + (source.version ?? 1) : '')
    collect(row.response, link, (row.sourceReference || source?.title || 'Interview') + ' · response v' + version, prefix)
  }
  for (const source of sources) {
    const linked = links.get(source.id)
    if (unavailable.has(source.id) && !linked) continue
    const version = source.version ?? 1
    collect(source.capturedText ?? '', linked?.size === 1 && !unavailable.has(source.id) ? [...linked][0] : undefined,
      source.title + ' · v' + version, 'source:' + source.id + ':' + version)
  }
  return suggestions
}

export function readinessData(input: ChartInput) {
  const { opportunities, validations, plan } = input
  const functions = new Map<string, { name: string, cases: ChartCase[] }>()
  for (const item of opportunities) {
    if (excludedFromInvestment(item)) continue
    const name = item.functionName?.replace(/\s+/g, ' ').trim()
    if (!name) continue
    const key = 'fn:' + name.toLowerCase()
    const group = functions.get(key) ?? { name, cases: [] }
    group.cases.push(item)
    functions.set(key, group)
  }

  const suggestions = suggestionsFor(input, [...functions.values()])
  return Array.from(functions, ([key, { name, cases }]) => {
    const entry = plan.maturity?.readiness?.[key]
    const ids = new Set(cases.map(item => item.id))
    const records = validations.filter(record => record.opportunityId && ids.has(record.opportunityId) && confirmedEvidence(record))
    const cells = dimensions.map(([dimension, label]) => {
      // Only accept standalone, explicitly labelled ratings. General case scores cannot
      // establish whether the function has executive sponsorship, skills or controls.
      const ratings = records.flatMap(record => (record.response ?? '').split(/[;\n,.](?!\d)/)
        .flatMap(part => {
          const match = /^([a-z ]+?)\s*[:=]\s*([1-5])\s*\/\s*5$/i.exec(part.trim())
          return match?.[1].toLowerCase() === label.toLowerCase()
            ? [{ score: Number(match[2]), reference: record.sourceReference || 'Linked evidence' }]
            : []
        }))
      const scores = new Set(ratings.map(r => r.score))
      const candidates = suggestions.get(name + '/' + dimension) ?? []
      const choice = entry?.[dimension]
      const reviewed = candidates.find(item => item.token === choice)
      const stale = typeof choice === 'string' && !reviewed
      const manual = typeof choice === 'number' ? choice : reviewed?.score
      const score = manual ?? (scores.size === 1 ? ratings[0].score : null)
      const disagreement = new Set(candidates.map(item => item.score)).size > 1
      const conflict = scores.size > 1 || (manual != null && scores.size > 0 && !scores.has(manual))
      // Never overwrite a confirmed, disputed or manually supplied rating in bulk.
      const proposal = score == null && !conflict && !disagreement
        ? candidates.find(item => item.basis === 'explicit') ?? candidates[0] : undefined
      return { dimension, label, score, conflict, ratings, manual, reviewed, candidates, disagreement, proposal, stale }
    })
    return { key, name, cases, cells, source: entry?.source }
  }).sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
}

export function maturityCharts(input: ChartInput): ChartExhibit[] {
  const radar = radarData(input)
  const levels = readinessData(input)
  const cells = levels.flatMap(row => row.cells)
  const estimates = cells.filter(cell => cell.manual != null).length
  const readinessSources = levels.flatMap(row => row.cells.flatMap(({ label, reviewed, manual }) =>
    manual == null ? [] : [{
      functionName: row.name, dimension: label, score: manual, basis: reviewed?.basis ?? 'manual',
      reference: reviewed?.reference ?? row.source ?? '', quote: reviewed?.quote ?? '',
    }]))
  const disputed = cells.filter(cell => cell.conflict).length
  return [{
    kind: 'radar', title: 'AI maturity baseline',
    note: 'Scale 1–5. Client profile' + (radar.some(row => row.override) ? ' with assessment overrides' : '') +
      '. Target and pilot minimum are plans. Blanks are unknown.' + (input.plan.maturity?.source ? ' ' + input.plan.maturity.source : ''),
    columns: ['Dimension', 'Baseline', 'Target', 'Pilot minimum'],
    rows: radar.map(({ label, baseline, target, pilot }) => [label, baseline, target, pilot]),
  }, {
    ...(readinessSources.length ? { readinessSources } : {}),
    kind: 'readiness', title: 'AI readiness by function',
    note: `Scale 1–5. ${estimates} planning estimates, ${disputed} conflicts. Other ratings come from confirmed sources. Blanks are unknown.${estimates ? ' See the workbook for estimate sources.' : ''}`,
    columns: ['Function', ...dimensions.map(([, label]) => label)],
    rows: levels.map(row => [row.name + (row.cells.some(cell => cell.conflict) ? ' (disputed)' : ''), ...row.cells.map(cell => cell.score)]),
  }]
}
