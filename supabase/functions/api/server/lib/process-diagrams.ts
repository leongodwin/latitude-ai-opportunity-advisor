import { compareSolutionOptions } from './solution-options.ts'
import { excludedFromInvestment } from './investment-charts.ts'

export type DiagramCase = Parameters<typeof compareSolutionOptions>[0] & {
  latestDecision?: string | null
  solutionArchitecture?: string
  microsoftCapability?: string
  solutionControls?: string[]
  solutionPrerequisites?: string[]
  systems?: string[]
  activities?: string[]
  pilotPlan?: string
}
export type DiagramProfile = Parameters<typeof compareSolutionOptions>[1]
export const lanes = ['People', 'Systems', 'Automation', 'AI', 'Unassigned'] as const
export type Lane = (typeof lanes)[number]
export type ProcessStep = {
  title: string
  lane: Lane
  basis: 'recorded' | 'inferred' | 'proposed'
  review: boolean
  friction: boolean
}

function laneFor(label: string): Lane {
  if (
    /\b(?:approv(?:e|al|er)|manual(?:ly)?|people|human|staff|manager|reviewer|analyst|operator|team)\b/i.test(
      label,
    )
  )
    return 'People'
  if (/\b(?:AI|AI-assisted|copilot|classif(?:y|ication)|model|LLM|agent|predict|summarise)\b/i.test(label))
    return 'AI'
  if (
    /\b(?:automate(?:d)?|automation|flow|workflow|script|route|rules?|routing|trigger|notify)\b/i.test(label)
  )
    return 'Automation'
  if (
    /\b(?:record|system|portal|ERP|CRM|API|database|mailbox|inbox|file|list|register|source|log|archive|store|audit)\b/i.test(
      label,
    )
  )
    return 'Systems'
  return 'Unassigned'
}

const reviewPattern = /\b(?:human|review|approve|verify|approval|sign.off|escalation|exception)\b/i
const frictionPattern =
  /\b(?:delay(?:ed|s)?|wait(?:ing|s)?|rework|backlog|duplicate|re-?key(?:ing)?|bottleneck|manual(?:ly)?|exception(?:s)?)\b/i

function clean(labels?: string[]) {
  return (Array.isArray(labels) ? labels : [])
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim())
}

/** The register is unique by activity name, but an intake may visit a step
 * twice. Reuse the current linked labels, never a removed or unlinked label.
 * Later additions follow the recorded sequence in register order. */
export function orderedActivityNames(activities: string[], sequence?: unknown) {
  const linked = clean(activities)
  if (!Array.isArray(sequence)) return linked
  const byName = new Map(linked.map(name => [name.toLowerCase(), name]))
  const ordered = clean(sequence).flatMap(label => {
    const name = byName.get(label.toLowerCase())
    return name ? [name] : []
  })
  const used = new Set(ordered)
  return [...ordered, ...linked.filter(name => !used.has(name))]
}

/** Stable sort preserves the API's created_at, id tie break for legacy rows. */
export function processActivities<T extends { kind: string; parentId: string | null; sortOrder: number; name: string }>(
  knowledge: readonly T[] | undefined, processId?: string | null, sequence?: unknown,
) {
  if (!processId) return []
  const linked = (knowledge ?? []).filter(item => item.kind === 'activity' && item.parentId === processId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
  if (!Array.isArray(sequence)) return linked
  // Evidence actions are tied to a unique knowledge ID even for repeated steps.
  const names = orderedActivityNames(linked.map(item => item.name), sequence)
  const position = new Map([...new Set(names)].map((name, index) => [name, index]))
  return linked.sort((a, b) => (position.get(a.name.trim()) ?? Infinity) - (position.get(b.name.trim()) ?? Infinity))
}

/** Keep recorded activity names intact. Lane and friction markers are hypotheses, never observed timings. */
export function processDiagrams(item: DiagramCase, activities = item.activities, profile?: DiagramProfile) {
  const comparison = compareSolutionOptions(item, profile)
  const excluded = excludedFromInvestment({
    priorityBand: item.priorityBand ?? undefined, status: item.status ?? undefined, latestDecision: item.latestDecision,
  })
  const optionId = excluded ? 'none' : (comparison.selectedId ?? comparison.recommendedId)
  const choice = comparison.options.find((option) => option.id === optionId)!
  const current: ProcessStep[] = orderedActivityNames(activities ?? [], item.provenance?.activitySequence).map((title) => {
    const lane = laneFor(title)
    return {
      title,
      lane,
      basis: lane === 'Unassigned' ? 'recorded' : 'inferred',
      review: reviewPattern.test(title),
      friction: frictionPattern.test(title),
    }
  })
  const unchanged = choice.id === 'none'
  const proposed: ProcessStep[] = []
  const add = (lane: Lane, title: string, review = false) =>
    proposed.push({ lane, title, review, friction: false, basis: 'proposed' })
  const systems = [...new Set(clean(item.systems))]
  const products = clean(item.microsoftProducts)
  const capability = comparison.selectedId ? item.microsoftCapability?.trim() : ''
  const usesAutomation = !unchanged && ['automation', 'ai_assisted', 'agent'].includes(choice.id)
  const usesAI = !unchanged && ['ai_assisted', 'agent'].includes(choice.id)
  if (!unchanged) {
    if (choice.id === 'process') {
      add('People', choice.flow[0] + ' · agree intake criteria with the process owner')
      add('People', 'Remove duplicate work and clarify responsibility')
    } else {
      add('Systems', choice.flow[0] + ' · read permitted inputs from the agreed source')
      if (usesAutomation)
        add('Automation', 'Check required fields and route incomplete items for clarification')
      if (usesAI) add('AI', capability || choice.approach)
      if (choice.id === 'automation') add('Automation', capability || choice.approach)
      if (choice.id === 'existing') add('Systems', capability || choice.approach)
    }
    add('People', 'Review material outputs and exceptions before release', true)
    add(
      choice.id === 'process' ? 'People' : 'Systems',
      choice.flow.at(-1) + ' · record the decision and supporting evidence',
    )
  }
  const controls = clean(item.solutionControls)
  const prerequisites = clean(item.solutionPrerequisites)
  return {
    current,
    proposed,
    comparison,
    choice,
    unchanged,
    usesAutomation,
    usesAI,
    systems,
    products,
    controls,
    prerequisites,
    // Recommendations are shown separately so generic safeguards never appear as recorded controls.
    controlPrompts: unchanged ? [] : clean(choice.controls).filter((control) => !controls.includes(control)),
  }
}
