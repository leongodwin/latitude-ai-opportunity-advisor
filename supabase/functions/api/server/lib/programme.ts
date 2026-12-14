export interface ProgrammeInitiative {
  id: string
  title: string
  status: string
  stage?: string
  sequence?: number
  period?: string
  startDate?: string | null
  targetDate?: string | null
  ownerUserId?: string | null
  ownerName?: string | null
  ownerAssigned?: boolean
  dependencyIds?: string[]
  successMeasures?: string[]
  risks?: string[]
}

export interface Measure {
  measure: string
  unit: string
  baseline: string
  target: string
  observed: string
  direction?: 'higher' | 'lower' | 'exact'
  baselineOn?: string | null
  targetOn?: string | null
  observedOn?: string | null
  evidenceValidationId?: string | null
  sourceArtifactId?: string | null
}

export interface ProgrammePilot {
  id: string
  title: string
  status: string
  ownerUserId?: string | null
  ownerName?: string | null
  roadmapInitiativeId?: string | null
  provenance?: Record<string, unknown>
  startDate?: string | null
  targetDate?: string | null
  successMeasures?: string[]
  measurementTargets?: string[]
  measuredOutcomes?: Measure[]
  version: number
}

/** Include only the supported parts of the original delivery proposal. Updated
 * pilot periods are authoritative and can invalidate a proposed milestone. */
export function pilotMilestones(pilot: ProgrammePilot) {
  const proposed = pilot.provenance?.plan
  if (pilot.provenance?.source !== 'delivery_programme' || !proposed || typeof proposed !== 'object')
    return null
  const plan = proposed as Record<string, unknown>
  const milestones: Array<{ date: string; label: string }> = []
  if (Array.isArray(plan.milestones))
    for (const milestone of plan.milestones) {
      if (
        typeof milestone?.date === 'string' &&
        day(milestone.date) !== null &&
        typeof milestone.label === 'string'
      ) {
        milestones.push({ date: milestone.date, label: milestone.label })
      }
    }
  if (typeof plan.review === 'string' && day(plan.review) !== null) {
    milestones.push({ date: plan.review, label: 'Benefits review' })
  }
  return {
    milestones,
    changed:
      day(pilot.startDate) !== day(typeof plan.startDate === 'string' ? plan.startDate : null) ||
      day(pilot.targetDate) !== day(typeof plan.targetDate === 'string' ? plan.targetDate : null),
    training: typeof plan.training === 'string' ? plan.training : '',
  }
}

export function day(value?: string | null) {
  if (!value || !/^\d{4}-\d\d-\d\d(?:T|$)/.test(value)) return null
  const date = value.slice(0, 10)
  const result = Date.parse(date + 'T00:00:00Z')
  return Number.isFinite(result) && new Date(result).toISOString().slice(0, 10) === date
    ? result / 86_400_000
    : null
}

export function programmeTimeline(items: ProgrammeInitiative[]) {
  const initiatives = [...items].sort(
    (a, b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.title.localeCompare(b.title),
  )
  const index = new Map(initiatives.map((item) => [item.id, item]))
  const cycles = new Set<string>()
  const visited = new Set<string>()
  const checking = new Set<string>()
  const path: string[] = []
  function visit(id: string) {
    if (checking.has(id)) {
      path.slice(path.indexOf(id)).forEach((member) => cycles.add(member))
      return
    }
    if (visited.has(id)) return
    visited.add(id)
    checking.add(id)
    path.push(id)
    index.get(id)?.dependencyIds?.forEach(visit)
    path.pop()
    checking.delete(id)
  }
  initiatives.forEach((item) => visit(item.id))

  const periods = initiatives.map((item) => {
    const start = day(item.startDate)
    const end = day(item.targetDate)
    return {
      item,
      start,
      end,
      active: item.status !== 'cancelled',
      inverted: start != null && end != null && start > end,
    }
  })
  const dates = periods
    .filter((row) => row.active && !row.inverted)
    .flatMap((row) => [row.start, row.end])
    .filter((value): value is number => value != null)
  const first = dates.length ? Math.min(...dates) : null
  const last = dates.length ? Math.max(...dates) : null
  // Treat a dated milestone with no start as a point. Never infer its duration.
  const position = (date: number | null) =>
    date == null || first == null || last == null
      ? null
      : first === last
        ? 50
        : ((date - first) * 100) / (last - first)
  const rows = periods.map(({ item, start, end, active, inverted }) => {
    const gaps: string[] = []
    if (active) {
      if (!item.ownerUserId && !item.ownerName && !item.ownerAssigned) gaps.push('Owner missing')
      if (start == null) gaps.push('Start missing')
      if (end == null) gaps.push('Target missing')
      if (inverted) gaps.push('Target before start')
      if (item.status === 'blocked') gaps.push('Blocked')
      if (cycles.has(item.id)) gaps.push('Dependency cycle')
      for (const id of item.dependencyIds ?? []) {
        const parent = index.get(id)
        if (!parent) {
          gaps.push('Missing dependency')
          continue
        }
        if (parent.status === 'cancelled' || parent.status === 'blocked')
          gaps.push(parent.title + ' is ' + parent.status)
        const due = day(parent.targetDate)
        if (due == null) gaps.push('Dependency date unknown · ' + parent.title)
        else if (start != null && due > start) gaps.push('Starts before ' + parent.title + ' is due')
      }
    }
    const overlaps =
      active && !inverted && start != null && end != null && item.ownerUserId
        ? periods
            .filter(
              (other) =>
                other.active &&
                !other.inverted &&
                item.id !== other.item.id &&
                other.item.ownerUserId === item.ownerUserId &&
                other.start != null &&
                other.end != null &&
                other.start <= end &&
                other.end >= start,
            )
            .map((other) => other.item.title)
        : []
    return {
      item,
      gaps,
      overlaps,
      start: active && !inverted ? position(start) : null,
      end: active && !inverted ? position(end) : null,
      dependencies: (item.dependencyIds ?? []).map((id) => index.get(id)?.title ?? 'Unavailable dependency'),
      dependents: initiatives
        .filter((other) => other.dependencyIds?.includes(item.id))
        .map((other) => other.id),
    }
  })
  return { rows, first, last }
}

function quantity(value: string | undefined, unit: string) {
  const text = value?.trim()
  if (!text) return null
  const number = unit === '%' && text.endsWith('%') ? text.slice(0, -1).trim() : text
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(number)) return null
  const result = Number(number.replaceAll(',', ''))
  return Number.isFinite(result) ? result : null
}

/** Respect legacy text measurements, negative values and zero. Never fabricate
 * a numeric target, desired direction or measurement date for a visual. */
export function validObservationDate(measure: Measure, today = new Date().toISOString().slice(0,10)) {
  const when = day(measure.observedOn)
  const baseline = day(measure.baselineOn)
  return when != null && when <= day(today)! && (!measure.baselineOn || (baseline != null && when >= baseline))
}

export function measureComparison(measure: Measure) {
  const fields = [
    { label: 'Baseline', raw: measure.baseline, date: measure.baselineOn },
    { label: 'Target', raw: measure.target, date: measure.targetOn },
    { label: 'Actual', raw: measure.observed, date: measure.observedOn },
  ]
  const values = fields.map((field) => quantity(field.raw, measure.unit))
  const [, target, actual] = values
  const numeric = values.filter((value): value is number => value !== null)
  const min = Math.min(0, ...numeric)
  const max = Math.max(0, ...numeric)
  const position = (v: number) => (min === max ? 0 : ((v - min) * 100) / (max - min))
  const comparable =
    !!measure.unit?.trim() &&
    validObservationDate(measure) &&
    !!(measure.evidenceValidationId || measure.sourceArtifactId) &&
    actual != null &&
    target != null &&
    !!measure.direction
  const achieved = comparable
    ? measure.direction === 'higher'
      ? actual! >= target!
      : measure.direction === 'lower'
        ? actual! <= target!
        : actual === target
    : null
  return {
    achieved,
    zero: position(0),
    fields: fields.map((field, index) => {
      const number = values[index]
      return { ...field, position: number == null || !measure.unit?.trim() ? null : position(number) }
    }),
  }
}
