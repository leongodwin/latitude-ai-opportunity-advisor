import type { ChartExhibit, ChartInput } from './chart-contract.ts'
import { excludedFromInvestment } from './investment-charts.ts'
import { day } from './programme.ts'

export const dependencyColours = {
  critical: '#0c7169', parallel: '#30669a', blocked: '#a42e51', unknown: '#64727d',
}

/** Duration-based critical path. Dates establish durations and diagnose overlaps.
 * Scheduled gaps, resource constraints and holidays are outside this model. */
export function dependencyNetwork(input: ChartInput) {
  const work = (input.initiatives ?? []).filter(item => item.status !== 'cancelled').sort(
    (a,b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  )
  const cases = new Map(input.opportunities.map(item => [item.id, item]))
  const index = new Map(work.map((row,i) => [row.id,i]))
  const nodes = work.map((item,i) => {
    const start = day(item.startDate), end = day(item.targetDate)
    const duration = start == null || end == null || start > end ? null : end - start + 1
    const parents: number[] = []
    const gaps: string[] = []
    const opportunity = cases.get(item.opportunityId ?? '')
    const blocked = item.status === 'blocked' || (!!opportunity && excludedFromInvestment(opportunity))
    if (item.status === 'blocked') gaps.push('Workstream marked blocked')
    if (opportunity && excludedFromInvestment(opportunity)) gaps.push('Linked case is outside the active portfolio')
    if (item.opportunityId && !opportunity) gaps.push('Linked opportunity unavailable')
    if (duration == null) gaps.push(start == null || end == null ? 'Start or target date missing' : 'Target before start')
    let missing = 0, overlap = false
    for (const dependency of new Set(item.dependencyIds)) {
      const parent = index.get(dependency)
      if (parent == null) { missing++; continue }
      parents.push(parent)
      const due = day(work[parent].targetDate)
      if (due != null && start != null && due >= start) {
        gaps.push('Starts before ' + work[parent].title + ' finishes its final day')
        overlap = true
      }
    }
    if (missing) gaps.push('Missing or cancelled predecessor')
    return {
      item, opportunity, i, parents, missing, gaps, duration, overlap, blocked,
      waiting:false, cycle:false, children:[] as number[], remaining:parents.length,
      earliest:0, latest:0, slack:null as number | null, layer:0,
      target:end == null ? null : item.targetDate!.slice(0,10),
      start:start == null ? null : item.startDate!.slice(0,10),
    }
  })
  for (const node of nodes) for (const parent of node.parents) nodes[parent].children.push(node.i)
  const order = nodes.filter(node => !node.remaining)
  let length = 0
  for (const node of order) {
    const finish = node.earliest + (node.duration ?? 0)
    length = Math.max(length, finish)
    for (const idx of node.children) {
      const child = nodes[idx]
      child.earliest = Math.max(child.earliest, finish)
      child.layer = Math.max(child.layer, node.layer + 1)
      if (--child.remaining === 0) order.push(child)
    }
  }
  // A node downstream from a cycle may itself be valid. Only mark actual loop members.
  for (const node of nodes.filter(row => row.remaining)) {
    const queue = [...node.parents]
    const visited = new Set<number>()
    for (const idx of queue) {
      if (idx === node.i) { node.cycle = true; break }
      if (!nodes[idx].remaining || visited.has(idx)) continue
      visited.add(idx)
      queue.push(...nodes[idx].parents)
    }
    node.gaps.push(node.cycle ? 'Dependency cycle' : 'Depends on a cycle')
    order.push(node)
  }
  const blockers = nodes.filter(n => n.blocked || n.remaining || n.missing || n.overlap)
  const seen = new Set(blockers)
  for (const blocker of blockers) {
    for (const i of blocker.children) {
      const next = nodes[i]
      if (seen.has(next)) continue
      seen.add(next)
      next.waiting = true
      next.gaps.push('Upstream blocker')
      blockers.push(next)
    }
  }
  const valid = nodes.every(n => n.duration != null && !n.remaining && !n.missing && !n.overlap)
  if (valid) {
    for (const node of order.slice().reverse()) {
      const latestFinish = node.children.reduce((end,i) => Math.min(end,nodes[i].latest),length)
      node.latest = latestFinish - node.duration!
      node.slack = node.latest - node.earliest
    }
  }

  const numbers = new Map(order.map((node,i) => [node.i, i+1]))
  const rows = order.map((node,i) => ({
    ...node, number:i+1,
    predecessors:node.parents.map(p => numbers.get(p)!),
    successors:node.children.map(p => numbers.get(p)!),
    status: node.cycle ? 'cycle' : node.missing ? 'missing' : node.overlap ? 'overlap'
      : node.blocked ? 'blocked' : node.waiting || node.remaining ? 'waiting' : node.item.status,
    path:node.slack == null ? 'Unknown' : node.slack === 0 ? 'Critical' : 'Parallel',
  }))
  const note = valid
    ? `${length} calendar days on the critical path. Inclusive dates, immediate handovers. Excludes planned gaps, resource limits and delays from blockers.`
    : 'Critical path and slack withheld. Check missing dates or dependencies, cycles and overlapping handovers.'
  return { rows, length:valid && nodes.length ? length : null, note }
}

export function dependencyCharts(input: ChartInput): ChartExhibit[] {
  const { rows, note } = dependencyNetwork(input)
  if (!rows.length) return []
  return [{
    kind:'dependencies', title:'Dependencies and critical path', note,
    columns:['No.', 'Workstream', 'Predecessors', 'Calendar days', 'Path', 'Status', 'Target', 'Slack days'],
    rows:rows.map(row => [
      row.number, row.item.title, [...row.predecessors, ...(row.missing ? ['?'] : [])].join(','),
      row.duration, row.path, row.status, row.target, row.slack,
    ]),
  }]
}
