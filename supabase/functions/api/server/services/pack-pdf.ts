import { formatDisputeValue } from '../lib/financial-disputes.ts'
import PDFDocument from 'pdfkit'
import { createRequire } from 'node:module'
import { suggestedTasks, type ExportPack } from '../lib/export-pack.ts'
import { caseReferences, evidenceReference, linkedEvidenceReference } from '../lib/evidence-trail.ts'
import {
  excludedFromInvestment,
  financialWarnings,
  investmentCurrency,
  investmentSeries,
  scenarios,
} from '../lib/investment-charts.ts'
import { calculateOpportunityValue } from '../lib/opportunity-value.ts'
import { processDiagrams } from '../lib/process-diagrams.ts'
import { unmarkedRationale } from '../lib/solution-options.ts'
import { programmeTimeline, pilotMilestones, measureComparison } from '../lib/programme.ts'
import { exhibitPages, exhibitWidth, exhibitHeight, exportExhibits } from './pack-exhibits.ts'

const local = createRequire(import.meta.url)
const subsets = Object.entries(local('@fontsource/noto-sans/unicode.json') as Record<string, string>)
  .reverse()
  .map(([name, specification]) => ({
    name,
    ranges: specification.split(',').map((entry) => {
      const [a, b] = entry
        .replace('U+', '')
        .split('-')
        .map((value) => parseInt(value, 16))
      return [a, b ?? a]
    }),
  }))
const latin = /^[\u0020-\u00ff\u2000-\u206f\u20ac\u2212]*$/
// Fontsource ships separate script subsets. Resolve per run and preserve unsupported
// symbols as explicit Unicode references instead of dropping a name or quote.
function runs(value: string) {
  value = value.replace(/[→⇒⟶]/g, '->').replace(/←/g, '<-')
  if (latin.test(value)) return [{ face: 'latin', content: value }]
  const result: { face: string; content: string }[] = []
  for (const char of value.normalize('NFC')) {
    const point = char.codePointAt(0)!
    const subset = subsets.find((subset) => subset.ranges.some(([a, b]) => point >= a && point <= b))
    const face = subset?.name ?? 'latin'
    if (result.at(-1)?.face !== face) result.push({ face, content: '' })
    result.at(-1)!.content += subset ? char : '[U+' + point.toString(16).toUpperCase() + ']'
  }
  return result
}
const labels = {
  pdf: 'Investment decision pack',
  summary: 'Investment summary',
  technical: 'Technical solution design',
  roadmap: 'Delivery roadmap',
  evidence: 'Evidence appendix',
}
type Format = keyof typeof labels
const ink = '#102b41',
  body = '#233d4d',
  muted = '#476271',
  paper = '#f0f5f6',
  rule = '#c8d7dc'
const teal = '#0d7167',
  amber = '#965509',
  white = '#ffffff'
const left = 44,
  right = 551,
  width = right - left,
  end = 779
const n = (v?: number | null) =>
  v == null || !Number.isFinite(v) ? 'Unknown' : v.toLocaleString('en-GB', { maximumFractionDigits: 2 })
const date = (v?: string | null) => (v ? String(v).slice(0, 10) : 'Undated')
const clean = (v?: string | null) => (v ?? '').replace(/\t/g, '    ').replace(/(?!\n)\p{Cc}/gu, '')
const readable = (v?: string | null) => (v || 'Unknown').replaceAll('_', ' ')

export async function buildPackPdf(pack: ExportPack, format: Format): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    bufferPages: true,
    info: {
      Title: pack.title + ' | ' + labels[format],
      Author: pack.client,
      Subject: pack.status + ' | ' + pack.id,
    },
  })
  const chunks: Buffer[] = []
  const result = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  for (const { name } of subsets)
    for (const weight of ['400', '700']) {
      doc.registerFont(
        name + weight,
        local.resolve('@fontsource/noto-sans/files/noto-sans-' + name + '-' + weight + '-normal.woff'),
      )
    }
  const accent = /^[\da-f]{6}$/i.test(pack.accent) ? '#' + pack.accent : teal
  const ctx = pack.context
  const section = pack.sections
  const proposal = section.decisionPack
  const cases = ctx.valueRanges ?? []
  const decisions = ctx.governanceDecisions ?? []
  const evidence = ctx.evidenceAppendix ?? []
  const eligible = cases
    .filter((item) => !excludedFromInvestment(item))
    .map((item) => ({
      ...item,
      currency: investmentCurrency(item.currency),
    }))
  const warnings = financialWarnings(eligible)
  const currencies = [...new Set(eligible.map((item) => item.currency))]
  const contents: { title: string; page: number; dest: string }[] = []
  let y = 0
  let page = 0
  let chapter = labels[format]

  const font = (size: number, bold = false, face = 'latin') =>
    doc.font(face + (bold ? '700' : '400')).fontSize(size)
  const measure = (value: string, size: number, bold: boolean) =>
    runs(value).reduce((total, run) => total + font(size, bold, run.face).widthOfString(run.content), 0)
  const box = (x: number, top: number, w: number, h: number, color: string) =>
    doc.rect(x, top, w, h).fill(color)
  const line = (x: number, top: number, x2: number, bottom: number, color = rule, weight = 0.7) =>
    doc.lineWidth(weight).moveTo(x, top).lineTo(x2, bottom).stroke(color)
  const text = (value: string, x: number, top: number, size = 10, color = body, bold = false) => {
    for (const run of runs(value)) {
      font(size, bold, run.face).fillColor(color).text(run.content, x, top, { lineBreak: false })
      x += doc.widthOfString(run.content)
    }
  }

  // Draw every line explicitly, including long source references and unbroken identifiers.
  // This keeps text searchable and reserves a separate footer on each continuation page.
  function wrap(value: string, size: number, w: number, bold = false) {
    const result: string[] = []
    for (const para of clean(value).split('\n')) {
      let current = ''
      for (const token of para.split(/( +)/).filter(Boolean)) {
        if (measure(current + token, size, bold) <= w) {
          current += token
          continue
        }
        if (current.trim()) result.push(current.trimEnd())
        current = ''
        if (measure(token, size, bold) <= w) current = token.trimStart()
        else
          for (const char of token) {
            if (measure(current + char, size, bold) > w) {
              result.push(current)
              current = ''
            }
            current += char
          }
      }
      result.push(current.trimEnd())
    }
    return result
  }

  function clipped(
    value: string,
    x: number,
    top: number,
    size: number,
    w: number,
    count: number,
    color = body,
    bold = false,
  ) {
    const lines = wrap(value, size, w, bold)
    for (let i = 0; i < Math.min(count, lines.length); i++) {
      let value = lines[i]
      if (i === count - 1 && lines.length > count) {
        while (value && measure(value + '…', size, bold) > w) value = Array.from(value).slice(0, -1).join('')
        value += '…'
      }
      text(value, x, top + i * size * 1.38, size, color, bold)
    }
  }

  function newPage() {
    doc.addPage()
    page++
    box(0, 0, 596, 6, accent)
    box(left, 30, 5, 13, accent)
    clipped(pack.client, left + 12, 28, 10, 275, 1, ink, true)
    clipped(chapter.toUpperCase(), 350, 29, 8.5, 200, 1, muted, true)
    line(left, 55, right, 55)
    y = 77
  }
  const ensure = (height: number) => {
    if (y + height > end) newPage()
  }

  function paragraph(value: string, size = 10.5, color = body, bold = false, indent = 0, after = 7) {
    const rows = wrap(value || 'Unknown', size, width - indent, bold)
    const step = size * 1.36
    ensure(step * Math.min(2, rows.length))
    for (const row of rows) {
      ensure(step)
      text(row, left + indent, y, size, color, bold)
      y += step
    }
    y += after
  }
  function heading(value: string) {
    ensure(68)
    y += 6
    line(left, y, right, y)
    y += 9
    paragraph(value, 14, ink, true, 0, 8)
  }
  function fact(label: string, value?: string | null) {
    ensure(22)
    paragraph(label + ' · ' + (value || 'To confirm'), 9.6, body, false, 0, 5)
  }
  function evidenceLinks(references: string[]) {
    if (!references.length) return
    ensure(34)
    paragraph('EVIDENCE REFERENCES', 8.3, muted, true, 0, 2)
    let x = left
    for (const reference of references) {
      const w = measure(reference, 10, true)
      if (x + w > right) {
        y += 17
        x = left
      }
      ensure(17)
      text(reference, x, y, 10, teal, true)
      if (format === 'pdf') doc.goTo(x, y, w, 15, 'evidence-' + reference)
      x += w + 14
    }
    y += 22
  }
  function start(title: string) {
    chapter = title
    newPage()
    const dest = 'part-' + contents.length
    doc.addNamedDestination(dest)
    doc.outline.addItem(title)
    contents.push({ title, page, dest })
    text(
      String(contents.length).padStart(2, '0') + '   /   ' + labels[format].toUpperCase(),
      left,
      y,
      9,
      teal,
      true,
    )
    y += 20
    paragraph(title, 21, ink, true, 0, 9)
  }

  const issues = ctx.financialDisputes ?? []
  const decision = decisions.find(d => !d.opportunityId) ?? decisions.find(d =>
    !eligible.length || eligible.some(item => item.id === d.opportunityId))
  const scoped = !decision && eligible.length > 0 && cases.length > 1
  const deferred = cases.filter(item => item.latestDecision === 'defer' || item.status === 'deferred')
  const subject = cases.find(item => item.id === decision?.opportunityId) ?? cases[0]
  const question = ctx.intendedDecision || subject?.desiredOutcome || pack.title
  const boundaries = (ctx.scopeExclusions ?? []).join(' · ')
  const owner = (name?: string | null) => name && !/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(name) ? name : 'Owner to assign'
  const actions = (ctx.recordedActions ?? []).filter(row =>
    row.kind === 'task' && !['complete', 'cancelled'].includes(row.status) && !row.text.trim().endsWith('?'))
  const actionText = (row: typeof actions[number]) =>
    owner(row.owner) + ' · ' + date(row.dueDate) + ' · ' + row.text
  const impact = (row: typeof issues[number]['before']) =>
    row.paybackMonths !== null ? n(row.paybackMonths) + ' months'
      : row.netAnnualBenefit != null && row.netAnnualBenefit <= 0 ? 'No payback' : 'Unknown'
  const outcome = decision ? ({
    defer: 'Funding deferred', reject: 'Proposal rejected', validate: 'Further validation requested',
    approve: subject?.status === 'review' ? 'Approval needs review' : 'Approval recorded',
  } as Record<string, string>)[decision.decision] : 'Decision pending'
  const status = scoped ? (proposal?.recommendation === 'approve' ? 'Consider approval' : 'Validate before committing') : cases.length > 1 ? 'Latest decision · ' + outcome : outcome
  function comparison(issue: typeof issues[number], top: number, limit = 2) {
    const values = issue.changes.slice(0, limit).map(change => [
      change.label, formatDisputeValue(change.saved, change.unit),
      change.proposed == null ? 'Clarify figure' : formatDisputeValue(change.proposed, change.unit),
    ])
    const amount = (value: number | null) => value == null ? 'Unknown' : issue.currency + ' ' + n(value)
    values.push(['First year net', amount(issue.before.firstYearNet), amount(issue.after.firstYearNet)])
    values.push(['Payback', impact(issue.before), impact(issue.after)])
    const rows = [['Assumption or result', 'Saved case', 'If accepted'], ...values]
    rows.forEach((row, index) => {
      const py = top + index * 24
      box(left, py, width, 24, index === 0 ? ink : index % 2 ? paper : white)
      row.forEach((entry, column) => clipped(entry, left + 9 + column * 168, py + 5, 9.5, 152, 1,
        !index ? white : column === 2 ? amber : ink, !index || index >= rows.length - 2))
    })
    return rows.length * 24
  }

  function summary() {
    newPage()
    doc.outline.addItem(labels[format])
    box(left, 75, width, 130, ink)
    box(left, 75, 6, 130, accent)
    clipped(pack.title, left + 18, 87, 10, width - 36, 1, '#b3d9d5', true)
    const titleSize = Math.max(13, Math.min(21, 21 * (width - 38) / Math.max(measure(status,21,true),1)))
    clipped(status, left + 18, 106, titleSize, width - 36, 1, white, true)
    clipped(decision ? [subject?.title || 'Assessment', owner(decision.decidedByName), date(decision.createdAt)].join(' · ')
      : scoped ? eligible.map(item => item.title).join(' · ') : 'No leadership decision recorded', left + 18, 143, 9.5, width - 36, 1, '#b3d9d5', true)
    clipped(decision?.rationale || proposal?.rationale || section.executiveSummary || question,
      left + 18, 162, 10.5, width - 36, 2, white)
    const panel = (label: string, value: string, top: number, rows = 2) => {
      text(label.toUpperCase(), left, top, 8.7, teal, true)
      clipped(value, left, top + 16, 10.4, width, rows, body)
    }
    panel('Business question', question, 220)
    const problem = ctx.originalProblem || subject?.description || ctx.baseline?.profileSummary || 'Problem to confirm'
    panel('Original problem', problem.split(/(?<=[.!?])\s+/).slice(0, 2).join(' '), 274)
    panel('Outside scope', boundaries || 'No exclusions recorded', 328)
    const issue = scoped ? issues.find(row => eligible.some(c => c.id === row.opportunityId)) : issues.find(row => row.opportunityId === subject?.id) ?? issues[0]
    if (issue) {
      const paused = deferred.some(row => row.id === issue.opportunityId)
      const reference = linkedEvidenceReference(evidence, issue.validationId)
      clipped((paused ? 'Scenario only · Excluded from funding' : 'Figures under review') +
        '   /   ' + issue.title, left, 390, 11, width, 1, amber, true)
      comparison(issue, 415)
      const change = issue.after.firstYearNet == null || issue.before.firstYearNet == null ? null
        : issue.after.firstYearNet - issue.before.firstYearNet
      clipped((change == null ? 'Impact requires clarification' : 'Change in first year net   ' + issue.currency + ' ' + n(change)) +
        (issue.changes.length > 2 ? ' · Includes all ' + issue.changes.length + ' revised assumptions' : ''),
        left, 541, 10, width, 1, ink, true)
      clipped([reference, issue.sourceReference.split(' · ').slice(0, 2).join(' · ')].filter(Boolean).join(' · '), left, 560, 9, width, 1, teal, true)
      if (reference && format === 'pdf') doc.goTo(left, 558, width, 16, 'evidence-' + reference)
    } else {
      const base = currencies.length === 1 && !warnings.length ? investmentSeries(eligible, 'Base', 3) : null
      // Never aggregate currencies. When the portfolio cannot be priced, show
      // the subject of the recorded decision with its scope stated explicitly.
      const focus = eligible.find(row => row.id && row.id === decision?.opportunityId)
      const single = !base && !warnings.length && focus ? investmentSeries([focus], 'Base', 3) : null
      const projection = base ?? single
      const code = single && focus ? focus.currency : currencies[0]
      const values = projection ? [
        ['Initial investment', code + ' ' + n(-projection.points[0].balance)],
        ['First year net', code + ' ' + n(projection.annual[0].net)],
        ['Payback', projection.payback == null ? 'No payback' : n(projection.payback) + ' months'],
      ] : [['Active cases', String(eligible.length)], ['Deferred', String(deferred.length)], ['Currencies', String(currencies.length)]]
      values.forEach(([label, amount], i) => {
        const x = left + i * 171
        box(x, 390, 165, 60, paper)
        text(label, x + 10, 399, 9, muted, true)
        clipped(amount, x + 10, 416, 13, 145, 1, ink, true)
      })
      panel('Funding basis', single && focus
        ? 'Illustrative figures for '+focus.title+' only. '+eligible.length+' active cases across '+currencies.length+
          (currencies.length === 1 ? ' currency.' : ' currencies.')+' Portfolio total withheld.'
        : !eligible.length ? 'No active funding request. Deferred cases are excluded from totals.'
        : warnings.join(' ') || (base ? 'Base scenario · ' + eligible.filter(row => row.valueValidated).length + ' of ' +
          eligible.length + ' active cases validated. Deferred cases are excluded.' : 'Review missing inputs and separate currencies before committing funds.'), 462)
      const risk = ctx.materialRisks?.[0]
      panel('Material uncertainty', risk?.title || risk?.description || section.risks?.[0] || 'No risk assessment recorded.', 519)
    }
    const suggested = !actions.length && !issue && eligible.length &&
      !['defer', 'reject'].includes(decision?.decision ?? '') ? suggestedTasks(pack)[0] : undefined
    panel('Next actions', actions.slice(0, 2).map(actionText).join('\n') ||
      (issue ? 'Ask Finance to verify the disputed assumptions against the original evidence. Assign an owner and due date before reconsidering funding.'
        : suggested ? 'Proposed · ' + suggested : 'No open task recorded. Assign a named owner and due date at the next review.'), 592, 4)
    if (format === 'summary') {
      panel('Supporting records', evidence.length + ' evidence records · ' + (ctx.roadmapSummary?.length ?? 0) +
        (ctx.roadmapSummary?.length === 1 ? ' delivery initiative' : ' delivery initiatives') + '. See the full pack for traceable sources and detailed assumptions.', 705)
    }
  }

  function governance() {
    if (decisions.length) heading('Recorded decisions')
    for (const d of decisions) {
      const name = d.opportunityId ? cases.find(row => row.id === d.opportunityId)?.title || 'Case' : 'Assessment'
      paragraph([d.decision.toUpperCase(), name, owner(d.decidedByName), date(d.createdAt)].join(' · '), 9.5, ink, true, 0, 2)
      paragraph(d.rationale, 9.5)
    }
    if (actions.length) heading('Next actions')
    for (const action of actions) paragraph(actionText(action), 9.5)
    for (const warning of ctx.staleDependencyWarnings ?? []) paragraph(warning.warning, 10, amber)
  }
  function finance() {
    start('Financial outlook')
    paragraph(
      'Scenarios use recorded annual inputs, held constant. Operating costs start immediately. Benefits start after the recorded delay. Rejected, archived and do not pursue cases are excluded. Currencies remain separate.',
    )
    if (!currencies.length) paragraph('No active cases to project. Deferred cases are excluded from funding.', 10, amber)
    for (const currency of currencies) {
      const group = eligible.filter((item) => item.currency === currency)
      const issues = financialWarnings(eligible, currency)
      const base = issues.length ? null : investmentSeries(group, 'Base', 3)
      ensure(base ? 510 : 100)
      heading(currency + '  /  ' + group.length + (group.length === 1 ? ' case' : ' cases'))
      paragraph(
        group.filter((item) => item.valueValidated).length +
          ' validated · ' +
          group.filter((item) => !item.valueValidated).length +
          ' provisional',
        10,
        muted,
      )
      if (!base) {
        paragraph(
          'Projection unavailable. ' +
            (issues.join(' ') ||
              'Check investment, benefits, delay, adoption, allocation and operating costs for every case in this currency.'),
          10,
          amber,
        )
        continue
      }
      paragraph('Gross benefit to first year net', 12, ink, true)
      const low = Math.min(0, ...base.waterfall.map((row) => row.to))
      const high = Math.max(0, ...base.waterfall.map((row) => row.to))
      const axis = (amount: number) => left + 114 + (268 * (amount - low)) / (high - low || 1)
      line(axis(0), y, axis(0), y + 151, muted)
      base.waterfall.forEach((row, i) => {
        const total = i === 0 || i === base.waterfall.length - 1
        const from = axis(row.from),
          to = axis(row.to)
        text(row.label, left, y + 1, 9.3, body, total)
        if (from !== to)
          box(
            Math.min(from, to),
            y + 2,
            Math.abs(from - to),
            11,
            total ? (row.to < 0 ? '#a33f28' : teal) : amber,
          )
        if (i < base.waterfall.length - 1) line(to, y + 13, to, y + 24, muted)
        text(n(row.to - row.from), left + 398, y + 1, 9.3, ink, total)
        y += 22
      })
      y += 14
      paragraph('Cumulative net return  /  ' + currency, 12, ink, true)
      const projections = scenarios.map((name, index) => ({
        name,
        series: investmentSeries(group, name, 3),
        color: [amber, teal, '#5266a1'][index],
      }))
      const values = projections.flatMap(
        (projection) => projection.series?.points.map((p) => p.balance) ?? [],
      )
      const min = Math.min(0, ...values),
        max = Math.max(0, ...values)
      const x = (m: number) => left + 102 + (m / 36) * 380
      const b = (v: number) => y + 115 - ((v - min) / (max - min || 1)) * 105
      for (const v of new Set([min, (min + max) / 2, max])) {
        if (Math.abs(b(v) - b(0)) < 12) continue
        line(x(0), b(v), x(36), b(v))
        text(n(v), left, b(v) - 6, 8.3, muted)
      }
      line(x(0), b(0), x(36), b(0), muted, 1.3)
      text('0  /  Break-even', left, b(0) - 6, 8.3, ink, true)
      for (const m of [0, 12, 24, 36]) {
        line(x(m), y + 10, x(m), y + 115)
        text(m ? 'Yr ' + m / 12 : 'Start', x(m) - 9, y + 124, 8.5, muted)
      }
      for (const { series, color, name } of projections) {
        if (!series) continue
        doc.save()
        if (name !== 'Base') doc.dash(name === 'Downside' ? 4 : 1.5, { space: 3 })
        series.points.forEach((p, idx) =>
          idx ? doc.lineTo(x(p.month), b(p.balance)) : doc.moveTo(x(p.month), b(p.balance)),
        )
        doc.lineWidth(1.9).stroke(color).restore()
        if (series.payback != null && series.payback <= 36)
          doc.circle(x(series.payback), b(0), 3.5).fill(color)
      }
      const peak = base.points.reduce((a, b) => a.balance <= b.balance ? a : b)
      doc.circle(x(peak.month), b(peak.balance), 3.5).fill(ink)
      y += 148
      paragraph('Peak funding in the base scenario · ' + currency + ' ' + n(Math.max(0, -peak.balance)) +
        ' at month ' + n(peak.month) + ' over 36 months', 9, ink, true)
      for (const { name, color, series } of projections) {
        text(name, left, y, 9.5, color, true)
        text(
          series
            ? 'Year three  ' +
                n(series.annual[2].cumulative) +
                '   /   ' +
                (series.payback == null ? 'No payback' : 'Break-even at ' + n(series.payback) + ' months')
            : 'Incomplete scenario inputs',
          left + 101,
          y,
          9.5,
        )
        y += 18
      }
      paragraph(
        'Downside pairs low benefits with high investment. Upside reverses this. Point estimates may produce overlapping lines.',
        9,
        muted,
      )
    }
    for (const item of cases) {
      const disputed = issues.filter(issue => issue.opportunityId === item.id)
      ensure(145)
      heading(item.title)
      const calc = calculateOpportunityValue({ ...item, valueConfidence: undefined })
      const values = (v: typeof calc.benefitRange) => [n(v.low), n(v.base), n(v.high)].join('   /   ')
      const paused = excludedFromInvestment(item)
      paragraph([item.currency, paused ? 'Scenario only · Excluded from funding' : disputed.length ? 'Disputed scenario' :
        item.valueValidated ? 'Validated' : 'Provisional', 'Low / base / high'].join(' · '), 10, paused ? amber : muted, true)
      fact('Gross benefit', values(calc.benefitRange))
      fact('Initial investment', values(calc.investmentRange))
      const model = calc.financialModel
      if (model) {
        const percent = (v: number | null) => (v == null ? 'Unknown' : n(v * 100) + '%')
        paragraph('Adoption ' + percent(model.adoptionRate) + ' · Allocation ' + percent(model.benefitAllocation) +
          ' · Delay ' + n(model.monthsBeforeBenefits) + ' months · Annual operating cost ' + n(model.annualRecurringCost), 9.5)
        fact('First year net', values(calc.netValueRange))
      } else paragraph('Operating costs, timing and realisation assumptions are missing.', 10, amber)
      if (item.valueFormula) fact('Formula', item.valueFormula)
      if (item.assumptions?.length) fact('Assumptions', item.assumptions.join(' · '))
      if (item.valueSource) fact('Source', item.valueSource)
      for (const issue of disputed) {
        ensure(68 + (issue.changes.length + 3) * 24)
        paragraph('Scenario only · ' + issue.sourceReference, 10, amber, true)
        y += comparison(issue, y, issue.changes.length) + 8
      }
      evidenceLinks(caseReferences(evidence, item.id).map(row => row.reference))
    }
  }

  function exhibits(delivery=false) {
    const pages = exhibitPages(exportExhibits(ctx).filter(chart=>{
      const inProgramme=['dependencies','capacity','realisation'].includes(chart.kind)
      return delivery ? inProgramme : !inProgramme && (format==='pdf' || ['radar','readiness'].includes(chart.kind))
    }))
    if (!pages.length) return
    if (!delivery) start('Investment and readiness')
    const scale = width / exhibitWidth
    for (const { title, draw, chart } of pages) {
      const lines = wrap(chart.note, 9, width)
      ensure(29 + wrap(title,14,width,true).length * 20 + lines.length * 13 + exhibitHeight * scale)
      heading(title)
      const px = (x:number) => left + x*scale
      const py = (v:number) => y + v*scale
      draw({
        box: (x,v,w,h,colour) => box(px(x),py(v),w*scale,h*scale,'#'+colour),
        line: (x,v,x2,v2,colour,weight) => line(px(x),py(v),px(x2),py(v2),'#'+colour,weight*scale),
        dot(x,v,r,colour,hollow) {
          const mark = doc.circle(px(x),py(v),r*scale)
          if (hollow) mark.lineWidth(1.2).fillAndStroke(white,'#'+colour)
          else mark.fill('#'+colour)
        },
        label(value,x,v,w,size,colour='10283B',bold=false,centre=false) {
          const offset = centre ? Math.max(0,(w*scale-measure(value,size*scale,bold))/2) : 0
          clipped(value,px(x)+offset,py(v),size*scale,w*scale,1,'#'+colour,bold)
        },
      })
      y += exhibitHeight * scale + 8
      paragraph(chart.note,9,muted)
    }
  }

  function technical() {
    start('Solution design')
    const details = ctx.solutionDetail ?? []
    if (!details.length && !cases.length) paragraph('No cases recorded for solution review.')
    const entries = [
      ...details,
      ...cases.filter((item) => item.id && !details.some((detail) => detail.id === item.id)),
    ]
    if (ctx.intendedDecision) paragraph(question, 10, ink, true)
    if (boundaries) paragraph('Outside scope · ' + boundaries, 9.5, amber)
    for (const item of entries) {
      const plan = processDiagrams(item, undefined, ctx.baseline)
      ensure(155)
      heading(item.title)
      const paused = deferred.some(row => row.id === item.id)
      if (paused) paragraph('Funding deferred · Design for review only', 10, amber, true)
      paragraph(item.description || 'Business problem to confirm.', 10)
      if (item.desiredOutcome && item.desiredOutcome !== question) paragraph(item.desiredOutcome, 10, teal, true)
      evidenceLinks(caseReferences(evidence, item.id).map(row => row.reference))
      if (plan.current.length) {
        const ordered = 'provenance' in item && Array.isArray(item.provenance?.activitySequence)
        paragraph(ordered ? 'Recorded sequence' : 'Current activities · Order to confirm', 9.5, muted, true, 0, 3)
        paragraph(plan.current.map((step, i) => (ordered ? i + 1 + '. ' : '') + step.title).join('   /   '), 10)
      }
      if (plan.systems.length) paragraph('Systems · ' + plan.systems.join(' · '), 9.5)
      if ('solutionRationale' in item && item.solutionRationale) paragraph(unmarkedRationale(item), 10)
      if (!paused) paragraph((plan.comparison.selectedId === plan.choice.id ? 'Recorded selection' : 'Suggested for review') +
        ' · ' + plan.choice.label + '. ' + plan.choice.fit, 10, ink, true)
      const design = 'solutionArchitecture' in item ? item.solutionArchitecture?.trim() ?? '' : ''
      const segments = design.split(/\s*(?:→|->|⇒|⟶)\s*/).filter(Boolean)
      const steps = segments.length > 1 ? segments.map(title => ({ title, review: /review|human/i.test(title) }))
        : plan.proposed
      if (steps.length) {
        const rows = steps.map(step => ({ ...step, lines: wrap(step.title, 9.6, width - 57) }))
        const height = rows.reduce((sum, row) => sum + row.lines.length * 13 + 14, 0)
        ensure(Math.min(680, height + 38))
        paragraph(segments.length > 1 ? 'Recorded architecture' : 'Proposed information flow', 12, ink, true)
        rows.forEach((step, index) => {
          const h = step.lines.length * 13 + 14
          ensure(Math.min(680, h))
          const colour = step.review ? amber : teal
          if (index) line(left + 13, y - 8, left + 13, y + 10, muted, 1.4)
          box(left, y, 26, h - 4, colour)
          text(String(index + 1).padStart(2, '0'), left + 7, y + 4, 9, white, true)
          box(left + 26, y, width - 26, h - 4, step.review ? '#fff4e5' : paper)
          step.lines.forEach((value, i) => text(value, left + 38, y + 4 + i * 13, 9.6, ink))
          y += h
        })
        y += 5
      } else if (!paused) paragraph('Retain the current process. No new deployment proposed.')
      if (design && segments.length < 2) paragraph('Recorded architecture · ' + design, 9.5)
      if ('solutionArchitecture' in item) {
        const facts = [
          ['Products', [...(item.microsoftProducts ?? []), item.microsoftCapability].filter(Boolean).join(' · ')],
          ['Prerequisites', item.solutionPrerequisites?.join(' · ')],
          ['Recorded controls', item.solutionControls?.join(' · ')],
          ['Licensing', item.licensingConsiderations],
          ['Implementation', item.implementationConsiderations],
          ['Pilot plan', item.pilotPlan],
        ]
        for (const [label, value] of facts) if (value) paragraph(label + ' · ' + value, 9.5)
      }
      if (!plan.unchanged) paragraph('Controls to confirm · Review material outputs and exceptions before release. Retain the source and decision.', 9.5, amber)
      const alternatives = plan.comparison.options.filter(option => option.id !== plan.choice.id)
      if (alternatives.length) paragraph('Other approaches considered · ' + alternatives.map(row => row.label).join(' · '), 9, muted)
    }
  }

  function roadmap() {
    start('Delivery programme')
    governance()
    if (deferred.length) paragraph('Deferred cases have no funding commitment. Dates are for planning only.', 10, amber)
    const timeline = programmeTimeline(ctx.roadmapSummary ?? [])
    if (!timeline.rows.length) paragraph('No initiatives recorded.')
    if (timeline.first != null && timeline.last != null) {
      const label = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10)
      paragraph(
        'Delivery window    ' + label(timeline.first) + '    /    ' + label(timeline.last),
        11,
        muted,
        true,
      )
      for (const { item, start, end: finish, gaps } of timeline.rows) {
        ensure(45)
        clipped(item.title, left, y, 9.5, 175, 2, body, true)
        const x = (v: number) => left + 190 + (v / 100) * 310
        const color = gaps.length ? amber : teal
        line(x(0), y + 7, x(100), y + 7)
        if (start != null && finish != null) line(x(start), y + 7, x(finish), y + 7, color, 6)
        for (const position of [start, finish])
          if (position != null) doc.circle(x(position), y + 7, 4).fill(color)
        text(
          date(item.startDate) + '   /   ' + date(item.targetDate) + '   ·   ' + readable(item.status),
          x(0),
          y + 16,
          8.8,
          muted,
        )
        y += 40
      }
      paragraph('Amber indicates outstanding issues. Single markers represent one recorded date.', 9, muted)
    }
    exhibits(true)
    for (const row of timeline.rows) {
      const item = row.item
      heading(item.title)
      fact(
        'Accountable owner and status',
        (item.ownerName || (item.ownerAssigned ? 'Owner assigned' : 'Owner required')) +
          ' · ' +
          readable(item.status),
      )
      fact('Dates', date(item.startDate) + ' to ' + date(item.targetDate))
      if (row.dependencies.length) fact('Depends on', row.dependencies.join(' · '))
      if (row.gaps.length) fact('Outstanding issues', row.gaps.join(' · '))
      if (row.overlaps.length) fact('Potential resource overlap', row.overlaps.join(' · '))
      fact('Success measures', item.successMeasures?.join(' · '))
      if (item.risks?.length) fact('Risks', item.risks.join(' · '))
      const linked = ctx.roadmapSummary.find((r) => r.id === item.id)
      if (linked?.notes) {
        // The programme builder also inserts its structured pilot data into
        // delivery notes. Preserve any free text outside those exact copies.
        const repeated = new Set([...(item.risks ?? []), ...(item.successMeasures ?? [])])
        for (const pilot of ctx.pilots ?? []) {
          if (pilot.roadmapInitiativeId !== item.id) continue
          const plan = pilotMilestones(pilot)
          if (plan?.training) repeated.add(plan.training)
          for (const m of plan?.milestones ?? []) {
            repeated.add(m.date + ' · ' + m.label)
            repeated.add(m.label + ' · ' + m.date)
          }
        }
        const notes = linked.notes.split(/\r?\n/).filter(entry => !repeated.has(entry.trim())).join('\n').trim()
        if (notes) fact('Delivery notes', notes)
      }
    }
    if (ctx.pilots?.length) heading('Pilot measurement')
    for (const pilot of ctx.pilots ?? []) {
      fact(
        pilot.title,
        [
          pilot.ownerName || 'Owner to confirm',
          readable(pilot.status),
          date(pilot.startDate),
          date(pilot.targetDate),
        ].join(' · '),
      )
      const plan = pilotMilestones(pilot)
      if (plan?.training) fact('Training', plan.training)
      if (plan?.milestones.length)
        fact(
          plan.changed ? 'Proposed milestones / dates need review' : 'Proposed milestones',
          plan.milestones.map((m) => date(m.date) + ' · ' + m.label).join('\n'),
        )
      const initiative = ctx.roadmapSummary.find(row => row.id === pilot.roadmapInitiativeId)
      const additional = pilot.successMeasures?.filter(measure => !initiative?.successMeasures?.includes(measure))
      if (additional?.length) fact('Additional pilot measures', additional.join(' · '))
      for (const measure of pilot.measuredOutcomes ?? []) {
        const comparison = measureComparison(measure)
        const reference = linkedEvidenceReference(evidence, measure.evidenceValidationId)
        fact(
          measure.measure +
            ' / ' +
            (comparison.achieved == null
              ? 'Outcome unconfirmed'
              : comparison.achieved
                ? 'Target met'
                : 'Target missed'),
          comparison.fields
            .map((field) =>
              [field.label, field.raw || 'Unknown', measure.unit, date(field.date)]
                .filter(Boolean)
                .join(' · '),
            )
            .join('\n'),
        )
        if (reference) evidenceLinks([reference])
      }
    }
  }
  function appendix() {
    start('Evidence register')
    paragraph(
      'References identify records in this snapshot. Exact passages match the recorded source. Review analyst responses and assumptions against the cited material before relying on them.',
    )
    if (!evidence.length) paragraph('No evidence captured.')
    evidence.forEach((record, i) => {
      const source = (ctx.sourceArtifacts ?? []).find((item) => item.id === record.sourceArtifactId)
      const opportunity = cases.find((item) => item.id && item.id === record.opportunityId)
      ensure(98)
      const reference = evidenceReference(record.id, i + 1)
      doc.addNamedDestination('evidence-' + reference, 'XYZ', left, y, null)
      heading(reference + '   /   ' + (opportunity?.title || readable(record.subjectType)))
      paragraph(
        [
          record.status,
          readable(record.outcome),
          record.confidence + ' confidence',
          readable(record.provenance),
          date(record.observedOn || source?.capturedAt),
        ].join(' · '),
        9.5,
        muted,
        true,
      )
      if (record.question) fact('Question', record.question)
      const verified = record.quote && source && record.sourceArtifactActive !== false ? record.quote : null
      if (verified) {
        paragraph('EXACT PASSAGE   /   CHARACTER ' + (verified.offset + 1), 8.5, teal, true)
        paragraph(verified.text, 10.5, body, false, 12)
      }
      if (record.response !== verified?.text) fact('Recorded response', record.response)
      fact(
        'Source',
        source && record.sourceArtifactActive !== false
          ? [
              source.title,
              'v' + (source.version ?? '?'),
              source.contributor || 'Contributor unknown',
              source.uri,
            ]
              .filter(Boolean)
              .join(' · ')
          : (record.sourceReference || 'No source reference') + ' · No active source available',
      )

    })
    if (ctx.sourceArtifacts?.length) heading('Source register')
    for (const source of ctx.sourceArtifacts ?? []) {
      fact(
        source.title,
        [
          readable(source.kind),
          source.contributor,
          date(source.capturedAt),
          source.uri,
          'v' + (source.version ?? '?'),
        ]
          .filter(Boolean)
          .join(' · '),
      )
    }
  }

  if (format === 'pdf' || format === 'summary') summary()
  if (format === 'pdf') finance()
  if (format === 'pdf' || format === 'roadmap') exhibits()
  if (format === 'technical' || format === 'pdf') technical()
  if (format === 'roadmap' || format === 'pdf') roadmap()
  if (format === 'evidence' || format === 'pdf') appendix()

  if (format === 'pdf') {
    doc.switchToPage(0)
    text('Inside this pack', left, 684, 10.5, ink, true)
    contents.forEach((entry, index) => {
      const x = left + (index % 2) * 257
      const top = 709 + Math.floor(index / 2) * 29
      box(x, top, 248, 25, paper)
      text(entry.title, x + 9, top + 5, 9.5, teal, true)
      text('p. ' + entry.page, x + 212, top + 5, 9, muted, true)
      doc.goTo(x, top, 248, 25, entry.dest)
    })
  }

  for (let i = 0; i < page; i++) {
    doc.switchToPage(i)
    line(left, 794, right, 794)
    clipped(
      pack.status.toUpperCase() + '   /   V' + pack.version,
      left,
      803,
      8.5,
      212,
      1,
      /stale|draft/i.test(pack.status) ? amber : teal,
      true,
    )
    text(pack.date, left + 219, 803, 8.5, muted)
    text('LATITUDE    ' + (i + 1) + ' / ' + page, right - 94, 803, 8.5, ink, true)
  }
  doc.end()
  return result
}
