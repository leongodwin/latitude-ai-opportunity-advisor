import type { ChartExhibit } from '../lib/chart-contract.ts'
import { effortAxes, effortColours } from '../lib/effort-chart.ts'
import { radarColours, readinessColours } from '../lib/maturity-charts.ts'
import type { ExportPack } from '../lib/export-pack.ts'
import { excludedFromInvestment, investmentCurrency } from '../lib/investment-charts.ts'
import { capacityColour } from '../lib/capacity-chart.ts'
import { dependencyColours } from '../lib/dependency-chart.ts'
import { compositionColours, compositionLabels } from '../lib/composition-chart.ts'

export const exhibitWidth = 720
export const exhibitHeight = 276
const ink = '10283B',
  muted = '455E70',
  grid = 'C9D9DF'
type Rows = ChartExhibit['rows']
export interface Canvas {
  box(x: number, y: number, w: number, h: number, colour: string): void
  line(x: number, y: number, x2: number, y2: number, colour: string, weight: number): void
  dot(x: number, y: number, r: number, colour: string, hollow?: boolean): void
  label(
    text: string,
    x: number,
    y: number,
    w: number,
    size: number,
    colour?: string,
    bold?: boolean,
    centre?: boolean,
  ): void
}

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
export function printed(value: Rows[number][number]) {
  return value == null ? 'Unknown' : typeof value === 'number' ? number.format(value) : value
}
export function confidenceColour(confidence: Rows[number][number]) {
  const key = String(confidence).toLowerCase()
  return ((effortColours as Record<string, string>)[key] ?? muted).replace('#', '')
}

// A carried-forward chart snapshot cannot reinstate a deferred or rejected portfolio.
export function exportExhibits(ctx: ExportPack['context']) {
  const cases = ctx.valueRanges ?? []
  const active = new Set(
    cases.filter((row) => !excludedFromInvestment(row)).map((row) => investmentCurrency(row.currency)),
  )
  return (ctx.chartExhibits ?? []).filter(
    (chart) => !chart.currency || !cases.length || active.has(investmentCurrency(chart.currency)),
  )
}

// Keep identical scales across pages, even when capacity forces a long register to split.
export function exhibitPages(exhibits: ChartExhibit[] = []) {
  return exhibits.flatMap((chart) => {
    const limit = {
      readiness: 7,
      effort: 4,
      radar: 4,
      adoption: chart.rows.length,
      tornado: 9,
      confidence: 6,
      dependencies: 6,
      capacity: 7,
      realisation: 6,
      composition: 6,
    }[chart.kind]
    if (
      chart.kind === 'effort' &&
      !chart.rows.some((row) => typeof row[1] === 'number' && typeof row[2] === 'number')
    )
      return []
    if (
      !['dependencies', 'capacity'].includes(chart.kind) &&
      !chart.rows.some((row) => row.slice(1).some((value) => typeof value === 'number'))
    )
      return []
    const pages =
      chart.kind === 'capacity'
        ? capacityPages(chart.rows)
        : Array.from({ length: Math.ceil(chart.rows.length / limit) }, (_, index) =>
            chart.rows.slice(index * limit, (index + 1) * limit),
          )
    return pages.map((rows, index) => {
      const suffix = pages.length > 1 ? '   ·   ' + (index + 1) + ' / ' + pages.length : ''
      const title = chart.title + (chart.currency ? '   ·   ' + chart.currency : '') + suffix
      return {
        title,
        rows,
        chart,
        draw(c: Canvas) {
          if (chart.kind === 'effort') effort(c, chart, rows)
          if (chart.kind === 'radar') radar(c, chart)
          if (chart.kind === 'readiness') heatmap(c, chart, rows)
          if (chart.kind === 'tornado') tornado(c, rows)
          if (chart.kind === 'confidence') confidence(c, chart, rows)
          if (chart.kind === 'adoption') adoption(c, rows)
          if (chart.kind === 'capacity') capacity(c, rows)
          if (chart.kind === 'dependencies') dependencies(c, rows)
          if (chart.kind === 'realisation') realisation(c, chart, rows)
          if (chart.kind === 'composition') composition(c, chart, rows)
        },
      }
    })
  })
}

export const forecastColumns = [1, 3, 4, 5]

function composition(c: Canvas, chart: ChartExhibit, rows: Rows) {
  const columns = [...forecastColumns, 2]
  const colour = (col: number) => compositionColours[col - 1].slice(1)
  const h = Math.min(57, 216 / rows.length)
  const max = Math.max(1, ...chart.rows.map((row) => columns.reduce((sum, col) => sum + Number(row[col]), 0)))
  columns.forEach((col, i) => {
    c.box(3 + 144 * i, 7, 10, 10, colour(col))
    c.label(compositionLabels[col - 1], 19 + 144 * i, 4, 124, 11, ink, true)
  })
  c.label('Case and status', 5, 28, 168, 11, muted, true)
  c.label('Annual value by source', 192, 28, 298, 11, muted, true)
  c.label('Forecast', 511, 28, 98, 11, muted, true, true)
  c.label('Noncash', 616, 28, 101, 11, colour(2), true, true)
  rows.forEach((row, i) => {
    const top = 51 + h * i
    if (i % 2 === 0) c.box(0, top, 720, h, 'F0F5F6')
    const y = top + h / 2
    c.label(printed(row[0]), 5, y - 16, 182, 11, ink, true)
    c.label(printed(row[6]), 5, y, 182, 10, muted)
    let x = 192
    const total = forecastColumns.every((col) => row[col] == null)
      ? null
      : forecastColumns.reduce((sum, col) => sum + Number(row[col]), 0)
    for (const col of columns) {
      if (col === 2) x += 3
      const width = (300 * Number(row[col])) / max
      if (!width) continue
      c.box(x, y - 8, width, 16, colour(col))
      x += width
    }
    c.label(printed(total), 511, y - 8, 98, 11, ink, true, true)
    c.label(printed(row[2]), 616, y - 8, 101, 11, colour(2), true, true)
  })
}

function capacityPages(rows: Rows) {
  const months = Array.from(new Set(rows.map((row) => row[1]))).sort()
  const pages: Rows[] = []
  for (let start = 0; start < months.length; start += 6) {
    const section = new Set(months.slice(start, start + 6))
    const subset = rows.filter((row) => section.has(row[1]))
    const teams = Array.from(new Set(subset.map((row) => row[0])))
    for (let i = 0; i < teams.length; i += 6) {
      const set = new Set(teams.slice(i, i + 6))
      pages.push(subset.filter((row) => set.has(row[0])))
    }
  }
  return pages
}

function capacity(c: Canvas, rows: Rows) {
  const months = Array.from(new Set(rows.map((row) => row[1]))).sort()
  const roles = Array.from(new Set(rows.map((row) => row[0])))
  const w = Math.min(151, 540 / months.length),
    h = Math.min(54, 211 / roles.length)
  c.label('Required / available days', 4, 4, 164, 11, muted, true)
  months.forEach((month, i) => c.label(printed(month), 178 + w * i, 4, w, 12, ink, true, true))
  roles.forEach((role, i) => {
    const y = 27 + h * i
    c.label(printed(role), 4, y + h / 2 - 9, 164, 12, ink, true)
    months.forEach((month, j) => {
      const x = 178 + w * j
      const row = rows.find((r) => r[0] === role && r[1] === month)
      if (!row) return
      const [, , demand, supply, , status] = row
      const days = [demand, supply].map((v) => (v == null ? '?' : printed(v))).join(' / ')
      c.box(x, y, w - 3, h - 3, capacityColour(String(status)))
      c.label(days, x, y + h / 2 - 15, w - 3, 11, ink, true, true)
      c.label(printed(status), x, y + h / 2 - 1, w - 3, 9.5, ink, false, true)
    })
  })
  c.label(
    'A question mark indicates missing effort or availability. Blank cells have no recorded plan.',
    4,
    247,
    708,
    11,
    muted,
  )
}

export function dependencyColour(critical: unknown, status: unknown) {
  const blocked = ['blocked', 'waiting', 'missing', 'cycle', 'overlap'].includes(String(status))
  const key = blocked
    ? 'blocked'
    : critical === 'Critical'
      ? 'critical'
      : critical === 'Parallel'
        ? 'parallel'
        : 'unknown'
  return dependencyColours[key].replace('#', '')
}

function dependencies(c: Canvas, rows: Rows) {
  const h = Math.min(56, 209 / rows.length)
  c.label('Linked work', 0, 4, 93, 11, muted, true)
  c.label('Workstream', 129, 4, 215, 11, muted, true)
  c.label('After', 360, 4, 64, 11, muted, true)
  c.label('Days', 430, 4, 53, 11, muted, true)
  c.label('Path', 491, 4, 71, 11, muted, true)
  c.label('Status', 562, 4, 78, 11, muted, true)
  c.label('Milestone', 640, 4, 80, 11, muted, true)
  const cy = (i: number) => 26 + (i + 0.5) * h
  rows.forEach(([, , , , critical, status], i) => {
    const colour = dependencyColour(critical, status)
    if (i % 2 === 0) c.box(123, cy(i) - h / 2, 596, h, 'F0F5F6')
    for (const link of String(rows[i][2] ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)) {
      const index = rows.findIndex((row) => String(row[0]) === link)
      if (index === -1 || index === i) continue
      const x = 10 + 12 * index
      c.line(96, cy(index), x, cy(index), colour, 1.5)
      c.line(x, cy(index), x, cy(i) - 5, colour, 1.5)
      c.line(x, cy(i) - 5, 96, cy(i) - 5, colour, 1.5)
      c.line(89, cy(i) - 9, 96, cy(i) - 5, colour, 1.5)
      c.line(89, cy(i) - 1, 96, cy(i) - 5, colour, 1.5)
    }
  })
  rows.forEach(([id, name, after, days, critical, status, date], i) => {
    const colour = dependencyColour(critical, status)
    const y = cy(i) - 8
    c.dot(109, cy(i), 11, colour)
    c.label(printed(id), 99, cy(i) - 7, 20, 10, 'FFFFFF', true, true)
    c.label(printed(name), 129, y, 222, 11, ink, true)
    c.label(after ? printed(after) : 'None', 360, y, 64, 11, muted)
    c.label(printed(days), 430, y, 53, 11, ink, true)
    c.label(printed(critical), 491, y, 71, 11, colour, true)
    c.label(printed(status).replaceAll('_', ' '), 562, y, 75, 11, colour, true)
    c.label(printed(date), 640, y, 80, 11, muted)
  })
  c.label(
    'Numbers identify predecessors across pages. Arrows connect workstreams shown together.',
    0,
    248,
    720,
    11,
    muted,
  )
}

function realisation(c: Canvas, chart: ChartExhibit, rows: Rows) {
  const barColours = ['925509', 'C0A774', '0C7169', '5063A4', '7C3E7B']
  const labels = ['Investment', 'Running cost', 'Forecast', 'Cumulative net', 'Observed']
  labels.forEach((label, j) => {
    c.box(7 + j * 143, 8, 10, 10, barColours[j])
    c.label(label, 23 + j * 143, 4, 119, 11, ink, true)
  })
  const values = chart.rows.flatMap((row) => row.slice(1, 6).filter((v): v is number => typeof v === 'number'))
  const low = Math.min(...values, 0),
    high = Math.max(...values, 0)
  const y = (v: number) => 161 - (123 * (v - low)) / (high - low || 1)
  const w = 622 / rows.length
  const x = (i: number) => 95 + w * (i + 0.5)
  for (const level of new Set([high, 0, low])) {
    if (level !== 0 && Math.abs(y(level) - y(0)) < 16) continue
    c.line(95, y(level), 716, y(level), level === 0 ? muted : grid, 1)
    c.label(printed(level), 0, y(level) - 7, 91, 11, muted, true, true)
  }
  c.label('Net to date', 0, 198, 93, 11, barColours[3], true)
  c.label('Observed', 0, 218, 93, 11, barColours[4], true)
  c.label('Milestones', 0, 241, 93, 11, muted, true)
  rows.forEach((row, i) => {
    const left = 95 + w * i
    ;[1, 2, 3, 5].forEach((column, j) => {
      const value = row[column]
      if (typeof value !== 'number' || value === 0) return
      c.box(x(i) + (j - 2) * 17, Math.min(y(value), y(0)), 14, Math.abs(y(value) - y(0)), barColours[column - 1])
    })
    c.label(printed(row[0]), left, 172, w, 12, ink, true, true)
    c.label(printed(row[4]), left, 198, w, 11, barColours[3], true, true)
    c.label(printed(row[5]), left, 218, w, 11, barColours[4], true, true)
    if (row[6]) c.label(printed(row[6]), left, 241, w - 4, 10, muted, false, true)
  })
  rows.forEach((row, i) => {
    const value = row[4],
      prev = rows[i - 1]?.[4]
    if (typeof value !== 'number') return
    if (typeof prev === 'number') c.line(x(i - 1), y(prev), x(i), y(value), barColours[3], 2)
    c.dot(x(i), y(value), 4, barColours[3])
  })
}

// Show one detailed example per currency in the board deck, and retain every
// opportunity in the full PDF and editable workbook.
export function boardExhibits(charts?: ChartExhibit[]) {
  const selected = new Set<string>()
  return exhibitPages(charts).filter(({ chart }) => {
    if (chart.kind !== 'adoption' && chart.kind !== 'tornado') return true
    const key = chart.kind + chart.currency
    if (selected.has(key)) return false
    selected.add(key)
    return true
  })
}

const positive = '0C7169',
  negative = 'A42E51',
  planned = '5063A4'
const signed = (amount: number) => (amount > 0 ? '+' : '') + printed(amount)
const signColour = (amount: number) => (amount > 0 ? positive : amount < 0 ? negative : muted)
function tornado(c: Canvas, rows: Rows) {
  const max = Math.max(1, ...rows.flatMap((r) => r.slice(1, 3).map((v) => Math.abs(Number(v)))))
  const h = Math.min(41, 213 / rows.length),
    origin = 330
  c.label('Driver', 2, 5, 150, 12, muted, true)
  c.label('Change from base   ·   ' + printed(rows[0][3]), 158, 5, 335, 12, ink, true, true)
  c.label('Low input', 501, 5, 105, 12, muted, true, true)
  c.label('High input', 611, 5, 105, 12, muted, true, true)
  rows.forEach(([name, low, high], i) => {
    const y = 30 + i * h
    if (i % 2 === 0) c.box(0, y, 720, h, 'F0F5F6')
    c.label(printed(name), 7, y + h / 2 - 8, 145, 11, ink, true)
    ;[low, high].forEach((delta, j) => {
      const x = j ? 611 : 501
      if (typeof delta !== 'number') return c.label('Unknown', x, y + h / 2 - 8, 105, 11, muted, false, true)
      const length = (155 * delta) / max
      if (length) c.box(origin + Math.min(0, length), y + h * 0.2, Math.abs(length), h * 0.6, signColour(delta))
      c.label(signed(delta), x, y + h / 2 - 8, 105, 11, signColour(delta), true, true)
    })
  })
  c.line(origin, 30, origin, 30 + h * rows.length, ink, 1)
  c.label('Reduction', 149, 248, 165, 11, negative, true, true)
  c.label('0', 315, 248, 30, 11, muted, true, true)
  c.label('Increase', 347, 248, 150, 11, positive, true, true)
}

function confidence(c: Canvas, chart: ChartExhibit, rows: Rows) {
  const values = chart.rows.flatMap((row) => row.slice(2, 5).filter((n): n is number => typeof n === 'number'))
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values)
  const x = (v: number) => 310 + (283 * (v - min)) / (max - min || 1)
  const h = Math.min(51, 208 / rows.length)
  c.label('Case', 5, 4, 192, 12, muted, true)
  c.label('Confidence', 201, 4, 88, 12, muted, true, true)
  c.label('Downside   /   Base   /   Upside', 301, 4, 300, 12, muted, true, true)
  c.label('Base net', 610, 4, 110, 12, muted, true, true)
  rows.forEach(([title, confidence, base, down, up], i) => {
    const y = 30 + i * h
    const colour = confidenceColour(confidence)
    if (i % 2 === 0) c.box(0, y, 720, h, 'F0F5F6')
    c.line(x(0), y, x(0), y + h, muted, 0.75)
    c.label(printed(title), 5, y + h / 2 - 8, 192, 11, ink, true)
    c.label(printed(confidence), 201, y + h / 2 - 8, 88, 11, colour, true, true)
    c.label(printed(base), 610, y + h / 2 - 8, 110, 11, ink, true, true)
    if (typeof down === 'number' && typeof up === 'number') {
      c.line(x(down), y + h / 2, x(up), y + h / 2, colour, 2)
      for (const edge of [down, up]) c.line(x(edge), y + h / 2 - 5, x(edge), y + h / 2 + 5, colour, 1.5)
    }
    if (typeof base === 'number') c.dot(x(base), y + h / 2, 5, colour)
  })
  c.label('Vertical line marks zero', 5, 248, 244, 11, muted)
  c.label(printed(min), 255, 248, 110, 11, muted, true, true)
  if (max !== min) c.label(printed(max), 538, 248, 110, 11, muted, true, true)
}

function adoption(c: Canvas, rows: Rows) {
  const values = rows.map((row) => Number(row[1]))
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values)
  const x = (v: number) => 103 + 395 * v
  const y = (v: number) => 208 - (164 * (v - low)) / (high - low || 1)
  c.label('Year 1 net', 3, 5, 108, 12, muted, true)
  for (const v of new Set([high, 0, low])) {
    c.line(103, y(v), 498, y(v), v === 0 ? muted : grid, 1)
    if (v !== 0 && Math.abs(y(v) - y(0)) < 17) continue
    c.label(printed(v), 3, y(v) - 8, 96, 11, muted, true, true)
  }
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    c.label(printed(fraction * 100) + '%', x(fraction) - 25, 217, 50, 11, muted, true, true)
  }
  c.label('Adoption', 100, 243, 398, 12, ink, true, true)
  const points = rows.map(([fraction, net, marker]) => ({
    x: x(Number(fraction)),
    y: y(Number(net)),
    fraction,
    net,
    marker,
  }))
  points.slice(1).forEach((point, i) => c.line(points[i].x, points[i].y, point.x, point.y, positive, 2.4))
  for (const [i, marker] of ['Plan', 'Break-even'].entries()) {
    const point = points.find((p) => String(p.marker).includes(marker))
    const top = 38 + i * 99,
      colour = i ? '925509' : planned
    c.box(533, top, 184, 86, 'F0F5F6')
    c.label(marker, 544, top + 6, 161, 12, colour, true)
    if (point) {
      c.line(point.x, point.y, point.x, 208, colour, 1)
      c.dot(point.x, point.y, i ? 4 : 6, colour)
      c.label(printed(Number(point.fraction) * 100) + '%', 544, top + 23, 161, 20, ink, true)
      c.label('Net   ' + printed(point.net), 544, top + 55, 161, 12, muted, true)
    } else c.label(i ? 'Outside 0–100%' : 'Unknown', 544, top + 31, 161, 12, muted, true)
  }
}

function radar(c: Canvas, { rows, columns }: ChartExhibit) {
  const point = (i: number, value: number) => {
    const angle = (i * Math.PI * 2) / rows.length
    return { x: 169 + 19 * value * Math.sin(angle), y: 132 - 19 * value * Math.cos(angle) }
  }
  const edge = (i: number, a: number, b: number, colour: string, weight: number) => {
    const from = point(i, a),
      to = point(i + 1, b)
    c.line(from.x, from.y, to.x, to.y, colour, weight)
  }
  const labels = [
    [108, 6, 122],
    [269, 123, 64],
    [108, 235, 122],
    [0, 123, 71],
  ]
  rows.forEach((row, i) => {
    const axis = point(i, 5)
    c.line(169, 132, axis.x, axis.y, grid, 0.8)
    for (let j = 1; j <= 5; j++) edge(i, j, j, grid, 0.8)
    const [x, y, w] = labels[i]
    c.label(String(row[0]), x, y, w, 11, ink, true, true)
  })
  columns.slice(1).forEach((title, j) => {
    const colour = radarColours[j]
    c.label(title, 468 + j * 84, 43, 84, 11, colour, true, true)
    rows.forEach((row, i) => {
      const a = row[j + 1],
        b = rows[(i + 1) % rows.length][j + 1]
      if (typeof a === 'number' && typeof b === 'number') edge(i, a, b, colour, 2)
      if (typeof a === 'number') {
        const p = point(i, a)
        c.dot(p.x, p.y, 5 - j, colour)
      }
    })
  })
  rows.forEach((row, i) => {
    const y = 68 + i * 37
    if (i % 2 === 0) c.box(343, y, 377, 37, 'F0F5F6')
    row.forEach((value, j) =>
      c.label(
        printed(value),
        j ? 468 + (j - 1) * 84 : 355,
        y + 9,
        j ? 84 : 110,
        12,
        j ? (value == null ? muted : radarColours[j - 1]) : ink,
        !j || value != null,
        !!j,
      ),
    )
  })
  c.label('Scores from 1 to 5   ·   Gaps indicate missing ratings', 349, 230, 371, 11, muted)
}

function heatmap(c: Canvas, { columns }: ChartExhibit, rows: Rows) {
  const w = 546 / (columns.length - 1),
    h = Math.min(53, 206 / rows.length)
  columns.forEach((col, i) => c.label(col, i ? 174 + (i - 1) * w : 8, 8, i ? w : 160, 11, muted, true, !!i))
  rows.forEach((row, i) => {
    const top = 34 + i * h
    c.label(String(row[0]), 8, top + h / 2 - 8, 158, 12, ink, true)
    row.slice(1).forEach((value, j) => {
      const x = 174 + j * w
      c.box(x, top, w - 3, h - 3, typeof value === 'number' ? readinessColours[Math.round(value) - 1] : 'EFF3F5')
      c.label(printed(value), x, top + h / 2 - 9, w - 3, 12, value == null ? muted : ink, true, true)
    })
  })
  c.label('1   Early', 8, 248, 84, 11, muted, true)
  readinessColours.forEach((colour, i) => c.box(88 + i * 32, 250, 30, 12, colour))
  c.label('5   Established', 259, 248, 118, 11, muted, true)
}

function effort(c: Canvas, chart: ChartExhibit, rows: Rows) {
  const axes = effortAxes(chart.rows)
  const max = Math.max(1, ...chart.rows.map((row) => Number(row[3]) || 0))
  const x = 55,
    y = 43,
    w = 310,
    h = 174
  c.label('Annual value   ·   ' + chart.currency, x, 1, w, 12, muted, true)
  const areas = ['Quick wins', 'Strategic bets', 'Incremental', 'Reconsider']
  areas.forEach((name, j) => {
    const left = x + ((j % 2) * w) / 2,
      top = y + (Math.floor(j / 2) * h) / 2
    c.box(left, top, w / 2, h / 2, ['D9F2EA', 'E1E9F7', 'EDF2F4', 'FDF0D9'][j])
    c.label(name, left, j < 2 ? 21 : 221, w / 2, 11, ink, true, true)
  })
  const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 })
  for (const frac of [0, 0.5, 1]) {
    c.line(x, y + h * frac, x + w, y + h * frac, grid, 1)
    c.line(x + w * frac, y, x + w * frac, y + h, grid, 1)
    c.label(compact.format(axes.value * (1 - frac)), 0, y + h * frac - 7, 50, 11, muted, true, true)
    c.label(compact.format(axes.days * frac), x + w * frac - 22, 239, 44, 11, muted, true, true)
  }
  c.label('Implementation effort   ·   person-days', x, 256, w, 11, muted, true, true)
  const points = rows.map(([name, days, value, cost, confidence, area], i) => {
    const top = 1 + i * 60
    const colour = confidenceColour(confidence)
    c.dot(401, top + 10, 9, colour)
    c.label(String(i + 1), 392, top + 3, 18, 10, 'FFFFFF', true, true)
    c.label(String(name), 418, top + 1, 302, 12, ink, true)
    c.label(
      printed(days) + ' d   /   Value ' + printed(value) + '   /   Cost ' + printed(cost),
      419,
      top + 19,
      301,
      11,
      muted,
    )
    c.label(printed(confidence) + '   ·   ' + printed(area), 419, top + 35, 301, 11, colour, true)
    if (typeof days !== 'number' || typeof value !== 'number') return null
    return {
      cx: x + (w * days) / axes.days,
      cy: y + h - (h * value) / axes.value,
      r: Math.max(5, 15 * Math.sqrt(Number(cost) / max)),
      colour,
      hollow: cost == null,
      i,
    }
  })
  for (const p of [...points].sort((a, b) => (b?.r ?? 0) - (a?.r ?? 0))) {
    if (!p) continue
    c.dot(p.cx, p.cy, p.r, p.colour, p.hollow)
  }
  // A shared point can represent several cases. Use one label for coincident bubbles.
  const seen = new Set<number>()
  for (const p of points) {
    if (!p || seen.has(p.i)) continue
    const names: string[] = []
    points.forEach((q) => {
      if (q && !seen.has(q.i) && Math.hypot(q.cx - p.cx, q.cy - p.cy) < 17) {
        names.push(String(q.i + 1))
        seen.add(q.i)
      }
    })
    c.label(
      names.join('/'),
      p.cx - 23,
      p.cy - 7,
      46,
      10,
      p.hollow || p.r < 7 || names.length > 1 ? ink : 'FFFFFF',
      true,
      true,
    )
  }
  c.label('Area shows investment   ·   Hollow means unknown', 391, 249, 329, 11, muted)
}
