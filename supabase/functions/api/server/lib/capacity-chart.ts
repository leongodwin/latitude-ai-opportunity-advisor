import type { z } from 'zod'
import type { ChartExhibit, ChartInput, ChartInitiative } from './chart-contract.ts'
import type { capacityPlanSchema } from './capacity-validation.ts'
import { excludedFromInvestment } from './investment-charts.ts'

export type CapacityPlan = z.infer<typeof capacityPlanSchema>
export const capacityNote = 'Planned person-days. Each case is spread once by calendar days across its dated workstreams. The delivery team receives any share left after specialist allocations.'
export function capacityColour(status: string) {
  if (status === 'Over capacity') return 'F7CAC7'
  if (status === 'At capacity') return 'F7E6BB'
  if (status === 'Available') return 'B6E3D7'
  return 'EFF3F5'
}

const day = 86_400_000
function periods({ startDate, targetDate }: ChartInitiative) {
  const first = startDate?.slice(0, 10)
  const last = targetDate?.slice(0, 10)
  if (!first || !last) return []
  const end = Date.parse(last)
  const start = Date.parse(first)
  if (!Number.isFinite(end) || !Number.isFinite(start) || start > end || end - start > 3660 * day) return []
  const months = []
  for (let at = start; at <= end;) {
    const d = new Date(at)
    const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
    months.push({ month: d.toISOString().slice(0, 7), days: (Math.min(end + day, next) - at) / day })
    at = next
  }
  return months
}

type Contribution = { initiative: ChartInitiative, demand: number | null, share: number }
const clean = (s?: string) => s?.trim().replace(/\s+/g, ' ') ?? ''
const roleKey = (s: string) => 'role:' + s.toLowerCase()

export function capacityData({ plan, initiatives = [], opportunities }: ChartInput) {
  const ids = new Set(opportunities.filter(item => !excludedFromInvestment(item)).map(item => item.id))
  const work = initiatives.filter(i => i.status !== 'cancelled' && (!i.opportunityId || ids.has(i.opportunityId)))
    .map(i => {
      const assignment = plan.capacity?.assignments?.[i.id] ?? {}
      const label = clean(assignment.role) || 'Delivery team'
      const specialist = clean(assignment.specialist)
      return {
        initiative: i, assignment, label, specialist, periods: periods(i),
        total: (i.opportunityId ? plan.effort?.[i.opportunityId] : assignment.standaloneDays) ?? null,
        pool: i.opportunityId ?? 'work:' + i.id,
      }
    })
  const durations = new Map<string, number>()
  const undated = new Set<string>()
  for (const record of work) {
    if (!record.periods.length) undated.add(record.pool)
    const duration = record.periods.reduce((sum, period) => sum + period.days, 0)
    durations.set(record.pool, (durations.get(record.pool) ?? 0) + duration)
  }

  const cells = new Map<string, { key: string, label: string, month: string, work: Contribution[] }>()
  const labels = new Map<string, string>()
  for (const { initiative, pool, total, periods, assignment, label, specialist } of work) {
    for (const { month, days } of periods) {
      const duration = durations.get(pool)
      const demand = total == null || !duration || undated.has(pool) ? null : total * days / duration
      const add = (role: string, share: number) => {
        const key = roleKey(role)
        if (!labels.has(key)) labels.set(key, role)
        const id = month + ':' + key
        const cell = cells.get(id) ?? { key, label: labels.get(key)!, month, work: [] }
        if (share > 0) cell.work.push({ initiative, demand: demand == null ? null : demand * share, share })
        cells.set(id, cell)
      }
      const split = specialist && roleKey(specialist) !== roleKey(label) ? (assignment.split?.[month] ?? 0) / 100 : 0
      add(label, 1 - split)
      if (specialist && roleKey(specialist) !== roleKey(label)) add(specialist, split)
    }
  }

  const rows = Array.from(cells.values(), cell => {
    const available = plan.capacity?.availability?.[cell.key]?.[cell.month] ?? null
    const known = Number(cell.work.reduce((sum, item) => sum + (item.demand ?? 0), 0).toFixed(8))
    const required = cell.work.some(item => item.demand == null) ? null : known
    const utilisation = available && required != null ? required / available : null
    const status = available != null && known > available ? 'Over capacity'
      : required == null ? 'Missing effort'
      : !required ? 'No demand'
      : available == null ? 'Missing capacity'
      : required === available ? 'At capacity' : 'Available'
    return { ...cell, required, available, known, utilisation, status }
  }).sort((a, b) => a.month.localeCompare(b.month) || a.label.localeCompare(b.label))
  const gaps = work.filter(row => !row.periods.length)
  return {
    work, rows, gaps,
    months: [...new Set(rows.map(row => row.month))],
    roles: Array.from(labels, ([key, label]) => ({ key, label })),
    note: capacityNote + (gaps.length ? ` ${gaps.length} workstreams need valid dates. Shared case demand is incomplete.` : ''),
  }
}

export function capacityCharts(input: ChartInput): ChartExhibit[] {
  const { rows, note } = capacityData(input)
  if (!rows.length) return []
  return [{
    kind: 'capacity', title: 'Delivery capacity', note,
    columns: ['Team or role', 'Month', 'Required days', 'Available days', 'Utilisation', 'Status', 'Workstreams'],
    rows: rows.map(row => [row.label, row.month, row.required, row.available, row.utilisation, row.status,
      row.work.map(w => w.initiative.title).join(' · ')]),
  }]
}
