import { Buffer } from 'node:buffer'
import PptxGenJS from 'pptxgenjs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { exportLabels, suggestedTasks, type ExportPack } from '../lib/export-pack.ts'
import { evidenceReference, linkedEvidenceReference } from '../lib/evidence-trail.ts'
import {
  confirmedEvidence, disputeForecast, excludedFromInvestment, financialWarnings, investmentCurrency,
  investmentSeries, peakFunding, scenarios, summariseInvestment,
} from '../lib/investment-charts.ts'
import { calculateOpportunityValue, summariseBenefitPools } from '../lib/opportunity-value.ts'
import { formatDisputeValue } from '../lib/financial-disputes.ts'
import { latestDecisionFor } from '../lib/governance.ts'
import { programmeTimeline } from '../lib/programme.ts'
import { unmarkedRationale } from '../lib/solution-options.ts'
import { boardExhibits, exhibitWidth, printed, exportExhibits } from './pack-exhibits.ts'

type Slide = PptxGenJS.Slide
type Text = PptxGenJS.TextPropsOptions
type Case = ExportPack['context']['valueRanges'][number]
const ink = '10283B'
const grey = '455E70'
const amber = '925509'
const teal = '0E665D'
const font = 'Aptos'
const width = 12.05
const left = 0.64
const gb = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
function money(n: number | null | undefined) {
  return n == null || !Number.isFinite(n) ? 'Unknown' : gb.format(n)
}
const clean = (s: string) =>
  Array.from((s || '').replace(/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi, ''))
    .filter((ch) => ch >= ' ' || ch === '\n' || ch === '\t')
    .join('')
const xml = (s: string) => clean(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const compact = (s: string) => clean(s).replace(/\s+/g, ' ').trim()
const human = (s?: string | null) => (s ? s.replaceAll('_', ' ') : 'Unknown')
const date = (s?: string | null) => s?.slice(0, 10) || 'Unknown'
const breaks = (s: string) => compact(s).replace(/\.$/, '')
const caseId = (i: number) => 'C' + String(i + 1).padStart(2, '0')
const sourceName = (label: string, title?: string) =>
  label.split(' · ').filter(segment => segment !== title).join(' · ') || label
const fullText = (items: (string | null | undefined)[]) => clean(items.filter(Boolean).join('\n'))
const groups = <T>(items: T[], n: number) =>
  Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, (i + 1) * n))

// Bound visible excerpts by text width, preserving complete passages in native speaker notes.
function excerpt(s: string, max: number) {
  const text = compact(s)
  let fit = ''
  let length = 0
  for (const ch of text) {
    length += ch.charCodeAt(0) > 0x24f ? 1.9 : /[MW@%]/.test(ch) ? 1.55 : /[A-Z]/.test(ch) ? 1.12 : 1
    if (length > max) {
      const boundary = fit.lastIndexOf(' ')
      return (boundary > fit.length * 0.65 ? fit.slice(0, boundary) : fit).trimEnd() + '…'
    }
    fit += ch
  }
  return text
}

// Keep a complete sentence when a long source passage has to move to the notes.
function summary(s: string, max: number) {
  const line = excerpt(s, max)
  if (!line.endsWith('…')) return line
  const sentence = line.match(/^(.+[.!?])\s/)
  return sentence ? sentence[1] : line
}

function text(
  slide: Slide,
  content: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  extra: Text = {},
) {
  slide.addText(clean(content), {
    x,
    y,
    w,
    h,
    fontFace: font,
    fontSize: size,
    color: ink,
    margin: 0,
    align: 'left',
    valign: 'middle',
    paraSpaceAfter: 0,
    paraSpaceBefore: 0,
    fit: 'shrink',
    ...extra,
  })
}

function table(slide: Slide, header: string[], rows: string[][], columns: number[], numeric: number[] = [], top = 1.65) {
  const data: PptxGenJS.TableRow[] = [header, ...rows].map((row, i) =>
    row.map((cell, j) => ({
      text: clean(cell || 'Unknown'),
      options: {
        align: numeric.includes(j) ? 'right' : 'left',
        bold: i === 0 || j === 0,
        color: i === 0 ? 'FFFFFF' : ink,
        fill: { color: i === 0 ? ink : i % 2 ? 'EFF5F6' : 'FFFFFF' },
      },
    })),
  )
  slide.addTable(data, {
    x: left,
    y: top,
    w: width,
    colW: columns,
    autoPage: false,
    rowH: [0.57, ...rows.map(() => Math.min(1.18, 4.23 / rows.length))],
    objectName: header.join(', '),
    fontFace: font,
    fontSize: 14,
    margin: [0.05, 0.1, 0.05, 0.1],
    valign: 'middle',
    border: { color: 'D1DEE4', pt: 0.5 },
  })
}

function asInputs(row: Case) {
  return { ...row, valueConfidence: undefined }
}

function proposalName(s?: string) {
  if (s === 'approve') return 'Recommendation to approve'
  if (s === 'validate') return 'Recommendation to validate the case'
  if (s === 'defer') return 'Recommendation to defer'
  return 'Investment decision pending'
}

// The native chart writer supplies a workbook but has no source-note option.
// Attach the report reference below its plotted range, never in a numeric cell.
function documentCharts(buffer: Buffer, source: string): Buffer {
  const pkg = unzipSync(buffer)
  // PptxGenJS emits the notes master after the slides and writes bar/3D
  // settings into 2D line series. Normalise only those generated structures.
  const presentation = 'ppt/presentation.xml'
  pkg[presentation] = strToU8(strFromU8(pkg[presentation]).replace(
    /(<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>)\s*(<p:notesMasterIdLst>[\s\S]*?<\/p:notesMasterIdLst>)/,
    '$2$1',
  ))
  for (const part of Object.keys(pkg).filter(path => /^ppt\/charts\/chart\d+\.xml$/.test(path))) {
    const chart = strFromU8(pkg[part])
      .replace(/<c:lineChart>[\s\S]*?<\/c:lineChart>/g, line => line
        .replace(/<c:lineChart>(?!\s*<c:grouping)/, '<c:lineChart><c:grouping val="standard"/>')
        .replace(/<c:invertIfNegative[^>]*\/>/g, '')
        .replace(/<c:ser>[\s\S]*?<\/c:ser>/g, series => series.replace(
          /(<c:dLbls>[\s\S]*?<\/c:dLbls>)\s*(<c:marker>[\s\S]*?<\/c:marker>)/, '$2$1'))
        .replace(/(<c:axId[^>]+\/>\s*<c:axId[^>]+\/>)\s*<c:axId[^>]+\/>/, '$1'))
      .replace(/(<c:noMultiLvlLbl[^>]+\/>)\s*(<c:tickLblSkip[^>]+\/>)/g, '$2$1')
    pkg[part] = strToU8(chart)
  }
  const worksheet = 'xl/worksheets/sheet1.xml'
  for (const path of Object.keys(pkg).filter((key) => /^ppt\/embeddings\/.+\.xlsx$/.test(key))) {
    const book = unzipSync(pkg[path])
    const sheet = strFromU8(book[worksheet])
    const range = sheet.match(/<dimension ref="A1:([A-Z]+)(\d+)"\s*\/>/)
    if (!range) throw new Error('The chart data sheet does not have a defined range.')
    const row = Number(range[2]) + 2
    const note =
      '<row r="' + row + '"><c r="A' + row + '" t="inlineStr"><is><t>' + xml(source) + '</t></is></c></row>'
    book[worksheet] = strToU8(
      sheet
        // PptxGenJS writes numeric zero as an empty value in the workbook.
        // All plotted points are known numbers, including the break-even line.
        .replace(/<c r="[B-Z]\d+"><v><\/v>/g, cell => cell.replace('<v></v>', '<v>0</v>'))
        .replace(range[0], '<dimension ref="A1:' + range[1] + row + '"/>')
        .replace('<sheetData>', '<cols><col min="1" max="4" width="24" customWidth="1"/></cols><sheetData>')
        .replace('</sheetData>', () => note + '</sheetData>'),
    )
    book['xl/styles.xml'] = strToU8(
      strFromU8(book['xl/styles.xml']).replace(/<name val="(?:Arial|Geneva)"\/>/g, '<name val="Aptos"/>'),
    )
    pkg[path] = zipSync(book, { level: 1 })
  }
  return Buffer.from(zipSync(pkg, { level: 1 }))
}

export async function buildPackSlides(pack: ExportPack, edition: 'board' | 'full' = 'full'): Promise<Buffer> {
  const board = edition === 'board'
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_WIDE'
  pptx.author = 'Latitude'
  pptx.title = compact(pack.title)
  // PptxGenJS writes Company directly to app.xml, unlike text runs and the title.
  pptx.company = xml(compact(pack.client))
  pptx.theme = { headFontFace: font, bodyFontFace: font }
  const accent = /^[a-f0-9]{6}$/i.test(pack.accent) ? pack.accent : teal
  const ctx = pack.context
  const decision = pack.sections.decisionPack
  const decisions = ctx.governanceDecisions ?? []
  const cases = (ctx.valueRanges ?? []).map(row => {
    const governanceDecision = (row.id && latestDecisionFor(row.id, decisions)) || row.governanceDecision
    return { ...row, governanceDecision, latestDecision: governanceDecision?.decision ?? row.latestDecision }
  })
  const active = cases.filter(row => !excludedFromInvestment(row))
  const allDisputes = ctx.financialDisputes ?? []
  const disputes = active.length ? allDisputes.filter(d => active.some(c => c.id === d.opportunityId)) : allDisputes
  const portfolio = latestDecisionFor(null, decisions)
  const recorded = portfolio ?? (cases.length === 1 ? cases[0].governanceDecision : null)
  const latestCase = active.length || recorded || !decisions[0]?.opportunityId ? undefined :
    cases.find(item => item.id === decisions[0].opportunityId)
  const caseDecision = latestCase?.governanceDecision
  const held = recorded?.decision === 'reject' || recorded?.decision === 'defer'
  const safeTitle = held ? recorded.decision === 'defer' ? 'Funding deferred' : 'Funding declined'
    : cases.length && cases.every(item => item.status === 'deferred' || item.latestDecision === 'defer') ? 'Funding deferred'
    : disputes.length ? 'Financial assumptions need review'
    : !active.length && cases.length ? 'No cases in the funding request'
    : recorded?.decision === 'approve' && active.every(item => item.status === 'approved') && active.length
      ? 'Approval recorded' : proposalName(decision?.recommendation)

  const evidence = ctx.evidenceAppendix ?? []
  const confirmed = board ? evidence.filter(confirmedEvidence).length : 0
  const reference = (i: number) => evidenceReference(evidence[i].id, i + 1)
  const caseLinks: { slide: Slide; citations: number[]; right?: boolean }[] = []
  let slideCount = 1 // cover
  const sources = new Map((ctx.sourceArtifacts ?? []).map((s) => [s.id, s]))
  const source = (i: number) =>
    sources.get(evidence[i].sourceArtifactId ?? '')?.title ||
    evidence[i].sourceReference ||
    'Source unrecorded'
  const index = (id?: string | null) => cases.findIndex((row) => id && row.id === id)
  const related = (id?: string | null) =>
    evidence.flatMap((entry, i) => (id && entry.opportunityId === id ? [i] : []))
  const stamp = 'Version ' + pack.version + '   /   ' + compact(pack.status)
  const notes = (slide: Slide, lines: (string | null | undefined)[]) =>
    slide.addNotes(
      fullText([
        ...lines,
        '',
        'Sources',
        pack.client + ', ' + pack.title + ', ' + stamp + ', ' + pack.date,
      ]),
    )
  pptx.defineSlideMaster({
    title: 'Board',
    background: { color: 'FFFFFF' },
    objects: [
      { rect: { x: 0, y: 0, w: 0.09, h: 7.5, fill: { color: accent }, line: { transparency: 100 } } },
    ],
    slideNumber: {
      x: 12,
      y: 6.96,
      w: 0.66,
      h: 0.26,
      align: 'right',
      color: grey,
      fontFace: font,
      fontSize: 11,
      margin: 0,
    },
  })
  const body = (title: string, caption: string) => {
    slideCount++
    const slide = pptx.addSlide({ masterName: 'Board' })
    text(slide, breaks(title), left, 0.29, width, 0.6, 32, { bold: true, objectName: 'Title' })
    text(slide, breaks(caption), left, 0.94, width, 0.48, 17, { color: grey, objectName: 'Subtitle' })
    text(slide, excerpt(pack.client, 46), left, 6.93, 4.3, 0.32, 11, { bold: true })
    text(slide, pack.date + '   /   ' + stamp, 5.1, 6.93, 6.7, 0.32, 11, {
      color: /stale|outdated|draft/i.test(stamp) ? amber : grey,
      align: 'right',
    })
    return slide
  }
  const cover = pptx.addSlide()
  cover.background = { color: ink }
  cover.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.18,
    h: 7.5,
    fill: { color: accent },
    line: { transparency: 100 },
  })
  text(cover, excerpt(pack.client, 55), left, 0.49, 8.2, 0.52, 21, { color: 'B6E5DF', bold: true })
  text(cover, board ? 'BOARD BRIEFING' : 'DETAILED APPENDICES', 9, 0.49, 3.69, 0.52, 14,
    { align: 'right', bold: true, color: 'B6E5DF' })
  text(cover, breaks(pack.title) || 'AI investment review', left, 1.05, width, 0.75, 25, {
    color: 'E0F1F1', bold: true,
  })
  text(cover, safeTitle, left, 2.02, width, 0.96, 42, { color: 'FFFFFF', bold: true, objectName: 'Title' })
  const focus = latestCase && caseDecision
    ? [latestCase.title, human(caseDecision.decision), caseDecision.decidedByName, date(caseDecision.createdAt instanceof Date ? caseDecision.createdAt.toISOString() : caseDecision.createdAt)].filter(Boolean).join('   /   ')
    : active.map(item => item.title).join(' · ')
  const rationale = recorded?.rationale || caseDecision?.rationale || (disputes.length
    ? 'Reconcile the disputed costs or benefits before committing funds.'
    : decision?.rationale?.split('The original decision was')[0] || pack.sections.executiveSummary || '')
  const author = recorded && [held ? 'Recorded decision' : 'Recorded decision to ' + human(recorded.decision), recorded.decidedByName, date(String(recorded.createdAt))].filter(Boolean).join('   /   ')
  const conclusions = [author || focus, rationale].filter(Boolean).join('\n')
  const scope = [ctx.intendedDecision && 'Original question   /   ' + ctx.intendedDecision, ctx.scopeExclusions?.length ? 'Outside scope   /   ' + ctx.scopeExclusions.join(', ') : ''].filter(Boolean).join('\n')
  text(cover, board ? [author || focus, summary(rationale, 205)].filter(Boolean).join('\n') : conclusions,
    left, 3.1, width, scope ? 1.8 : 3, conclusions.length > 220 ? 16 : 20, { color: 'FFFFFF', valign: 'top' })
  if (scope) text(cover, board ? excerpt(scope, 215) : scope,
    left, 5.03, width, 1.33, scope.length > 200 ? 15 : 17, { color: 'B6E5DF', valign: 'top' })
  text(cover, pack.date + '   /   ' + stamp, left, 6.66, width, 0.38, 14, { color: 'E0F1F1' })
  notes(cover, [
    safeTitle, conclusions, scope,
    ...decisions.map(entry => fullText([
      entry.opportunityId ? cases.find(item => item.id === entry.opportunityId)?.title : 'Portfolio',
      human(entry.decision), date(entry.createdAt), entry.decidedByName, entry.rationale,
    ])),
  ])

  type Forecast = NonNullable<ReturnType<typeof investmentSeries>>
  const chart = (slide: Slide, currency: string, series: { name: string; forecast: Forecast; color: string }[], comparison = false) => {
    const months = Array.from({ length: 37 }, (_, i) => i)
    // Equal month spacing keeps the delay and the break-even crossing at their actual dates.
    // Interpolate only between the model's exact vertices, including each benefit start.
    const plotted = series.map(({ name, forecast: { points } }) => ({
      name: name + ' (' + currency + ')',
      labels: months.map(month => 'M' + month),
      values: months.map(month => {
        const i = points.findIndex(point => point.month >= month)
        const end = points[i]
        if (month === end.month) return end.balance
        const start = points[i - 1]
        return Number((start.balance + (end.balance - start.balance) * (month - start.month) / (end.month - start.month)).toFixed(6))
      }),
    }))
    slide.addChart(pptx.ChartType.line, [
      ...plotted,
      { name: 'Break-even', labels: plotted[0].labels, values: months.map(() => 0) },
    ], {
      x: left, y: 1.65, w: 8.28, h: 4.8,
      objectName: 'Monthly cumulative net cash in ' + currency,
      chartColors: [...series.map(s => s.color), '8095A3'],
      showLegend: true, legendPos: 't', legendFontFace: font, legendFontSize: 13, legendColor: ink,
      catAxisLabelFontFace: font, catAxisLabelFontSize: 11, catAxisLabelColor: grey,
      catAxisLabelPos: 'low', catAxisLabelFrequency: '3', catAxisLabelRotate: 0,
      valAxisLabelFontFace: font, valAxisLabelFontSize: 12, valAxisLabelColor: grey,
      valAxisLabelFormatCode: '#,##0;(#,##0);0',
      lineSize: 2.5, lineSmooth: false, lineDataSymbol: 'none',
      valGridLine: { color: 'D3E1E4', size: 0.75 },
    })
    const peak = (forecast: Forecast) => peakFunding(forecast.points)
    const payback = (forecast: Forecast) => forecast.payback == null ? 'No payback' : money(forecast.payback) + ' months'
    const base = series.find(s => s.name === 'Base')?.forecast ?? series[0].forecast
    const measures = comparison
      ? series.flatMap(({ name, forecast }) => [
        [name + ' low at month ' + peak(forecast).month, money(peak(forecast).balance)],
        [name + ' payback', payback(forecast)],
      ])
      : [
        ['Initial investment', money(-base.points[0].balance)],
        ['Peak funding at month ' + peak(base).month, money(-peak(base).balance)],
        ['First year net return', money(base.annual[0].net)],
        ['Base payback', payback(base)],
      ]
    measures.forEach(([label, value], i) => {
      text(slide, label, 9.16, 1.89 + i * 1.13, 3.55, 0.32, 14, { color: grey })
      text(slide, value, 9.16, 2.24 + i * 1.13, 3.55, 0.55, 23, { bold: true, color: comparison && i >= 2 ? amber : teal })
    })
  }

  for (const dispute of board ? [] : allDisputes) {
    const row = cases.find(item => item.id === dispute.opportunityId)
    const citation = linkedEvidenceReference(evidence, dispute.validationId)
    const evidenceIndex = evidence.findIndex(entry => !!dispute.validationId && entry.id === dispute.validationId)
    const caseLabel = row ? caseId(cases.indexOf(row)) : 'Case'
    const label = [caseLabel, dispute.title, sourceName(dispute.sourceReference, dispute.title)].filter(Boolean).join('   /   ')
    // Model a separate copy only. A deferred case never enters the active forecast.
    const comparison = row && disputeForecast(row, dispute)
    const previous = comparison?.before
    const proposed = comparison?.after
    const cash = (value?: number | null) => value == null ? 'Unknown' : dispute.currency + ' ' + money(value)
    const duration = (value: number | null, known: boolean) => value == null ? known ? 'No payback' : 'Unknown' : money(value) + ' months'
    const rows = [
      ...dispute.changes.map(change => [change.label, formatDisputeValue(change.saved, change.unit),
        change.proposed == null ? 'Needs clarification' : formatDisputeValue(change.proposed, change.unit)]),
      ...(previous && proposed ? [['Annual gross benefit', cash(previous.waterfall[0].to), cash(proposed.waterfall[0].to)]] : []),
      ['First year net return', cash(dispute.before.firstYearNet), cash(dispute.after.firstYearNet)],
      ['Payback', duration(dispute.before.paybackMonths, !!previous), duration(dispute.after.paybackMonths, !!proposed)],
      ...(previous && proposed ? [['Three year cumulative net', cash(previous.annual[2].cumulative), cash(proposed.annual[2].cumulative)]] : []),
    ]
    const difference = dispute.before.firstYearNet != null && dispute.after.firstYearNet != null
      ? dispute.after.firstYearNet - dispute.before.firstYearNet : null
    const title = difference ? 'First year return could ' + (difference < 0 ? 'fall' : 'rise') + ' by ' + cash(Math.abs(difference))
      : 'Financial assumptions need review'
    const warning = dispute.manualBenefit ? 'The annual benefit is manual. Recalculate it before relying on these figures.'
      : row && excludedFromInvestment(row) ? 'This case is outside the funding request. The proposed figures need confirmation.'
      : 'The proposed figures need confirmation. The saved model remains unchanged.'
    for (const page of groups(rows, 6)) {
      const slide = body(title, excerpt(label, 122))
      table(slide, ['Measure', 'Saved model', 'Proposed inputs'], page, [4.6, 3.7, 3.75], [1, 2])
      text(slide, warning, left, 6.49, 10.2, 0.31, 12, { color: amber })
      if (citation && evidenceIndex >= 0) caseLinks.push({ slide, citations: [evidenceIndex], right: true })
      notes(slide, [label, warning, citation, dispute.quote])
    }
    if (previous && proposed) {
      const slide = body('Cash flow sensitivity in ' + dispute.currency,
        'Monthly cumulative cash for ' + caseLabel + ' only. The lowest balance shows the peak funding need')
      chart(slide, dispute.currency, [
        { name: 'Saved', forecast: previous, color: teal }, { name: 'Proposed', forecast: proposed, color: amber },
      ], true)
      text(slide, 'Illustrative scenarios only. Running costs start at month zero.', left, 6.49, 10.2, 0.31, 12, { color: grey })
      if (citation && evidenceIndex >= 0) caseLinks.push({ slide, citations: [evidenceIndex], right: true })
      notes(slide, [label, warning, citation, dispute.quote, row?.valueSource, row?.valueFormula])
    }
  }

  // Keep the brief bounded as new cases, currencies and evidence are added.
  // Resolve the complete portfolio before choosing a single chart for the board.
  const lead = (latestCase && active.includes(latestCase) && latestCase)
    || active.find(row => row.priorityBand === 'now') || active[0] || cases[0]
  const pools = summariseBenefitPools(active)
  const currencies = new Set(board ? [] : active.map((item) => item.currency))
  if (board) {
    if (lead) addCase(lead)
    else {
      const slide = body('Business problem', 'No opportunity has been recorded for this assessment')
      text(slide, summary(ctx.originalProblem || 'Confirm the process and the outcome to improve.', 330),
        left, 1.86, width, 2.1, 24, { valign: 'top' })
      notes(slide, [ctx.originalProblem, ctx.intendedDecision])
    }
    const totals = summariseInvestment(active)
    const byCurrency = totals.currencySummaries.map(item => {
      const rows = active.filter(row => investmentCurrency(row.currency) === item.currency)
      const disputed = disputes.some(dispute => rows.some(row => row.id === dispute.opportunityId))
      const warnings = financialWarnings(active, item.currency)
      const forecast = held || disputed || warnings.length ? null : investmentSeries(rows, 'Base', 3)
      const status = held ? 'On hold' : disputed ? 'Disputed' : warnings.length ? 'Review' :
        !forecast ? 'Incomplete' : item.provisionalCount ? 'Provisional' : 'Validated'
      return {
        currency: item.currency, rows, forecast, disputed,
        cells: [human(item.currency), String(rows.length), money(item.totalInvestmentRequired),
          forecast ? money(forecast.annual[0].net) : 'Unknown',
          !forecast ? 'Unknown' : forecast.payback == null ? 'No payback' : money(forecast.payback) + ' months', status],
      }
    })
    const selected = byCurrency.find(group => group.forecast && group.rows.includes(lead)) || byCurrency.find(group => group.forecast)
    if (selected) {
      currencies.add(selected.currency)
      byCurrency.sort((a, b) => Number(b === selected) - Number(a === selected))
    }
    const scope = (!cases.length ? 'No investment cases recorded. ' : active.length + ' of ' + cases.length + ' cases in scope. ')
      + (byCurrency.length > 4 ? 'Showing 4 of ' + byCurrency.length + ' currencies. All figures in notes. '
        : byCurrency.length > 1 ? 'Currencies are shown separately. ' : '') + 'Returns are forecasts.'
    const slide = body('Investment and first year return', scope)
    if (byCurrency.length) {
      table(slide, ['Currency', 'Cases', 'Investment', 'Year 1 net', 'Payback', 'Value status'],
        byCurrency.slice(0, 4).map(group => group.cells), [1.5, 1.15, 2.39, 2.25, 2.48, 2.28], [1, 2, 3, 4])
    } else {
      text(slide, 'No cases in the funding request', left, 1.8, width, 0.8, 26, { bold: true, color: amber })
    }
    const caveat = held ? safeTitle + '. No cash flow is presented for approval.'
      : byCurrency.some(g => g.disputed) ? 'Disputed inputs need review. Investment shows the saved estimate.'
      : totals.warnings[0] || (byCurrency.some(g => !g.forecast) ? 'Forecast unavailable where model inputs are incomplete.'
      : 'Year 1 net includes implementation and recurring costs. Payback includes the delay before benefits start.')
    const y = Math.min(6.49, 2.62 + byCurrency.length * 1.18)
    if (byCurrency.length) text(slide, excerpt(caveat, 115), left, y, width, 0.32, 14,
      { color: byCurrency.some(g => !g.forecast) ? amber : grey })
    if (byCurrency.length <= 2) {
      const details = active.length ? active.map(row => caseId(cases.indexOf(row)) + '   ' + row.title).join('   /   ')
        : cases.map(row => row.title + '   /   ' + human(row.latestDecision || row.status)).join('   /   ')
      if (details) text(slide, excerpt(details, 172), left, 5.67, width, 0.87, 15, { color: grey })
    }
    notes(slide, [scope, caveat, ...totals.warnings,
      'Currency / Cases / Investment / Year 1 net / Payback / Value status',
      ...byCurrency.flatMap(g => [g.cells.join(' / '), ...g.rows.map(row => caseId(cases.indexOf(row)) + '   ' + row.title)]),
      ...cases.filter(excludedFromInvestment).map(row => 'Excluded   ' + row.title),
    ])
  }
  for (const currency of currencies) {
    const rows = active.filter((row) => (board ? investmentCurrency(row.currency) : row.currency) === currency)
    const poolIssue = pools.some(
      (pool) =>
        pool.currencies.has(currency) && (pool.currencyMismatch || pool.overAllocated || pool.missing),
    )
    const datasets = scenarios.map((scenario) => investmentSeries(rows, scenario, 3))
    const base = datasets[1]
    const refs = rows.map((row) => caseId(cases.indexOf(row))).join(', ')
    const validated = rows.filter((row) => row.valueValidated).length
    const scope = validated + ' of ' + rows.length + ' cases have validated values'
    const financial = body(
      'Cumulative cash flow in ' + currency,
      scope + (board ? '. Monthly estimates include running costs from day one and any delay in benefits'
        : '. Costs start on day one and annual assumptions stay constant'),
    )
    if (!base || poolIssue) {
      text(financial, 'Forecast unavailable', left, 1.75, width, 0.66, 28, { color: amber, bold: true })
      text(
        financial,
        poolIssue
          ? 'Check shared benefits for missing allocations, overlap or currency differences.'
          : 'Confirm investment, benefit, adoption, allocation, recurring costs and the benefit start date for each case.',
        left,
        2.66,
        10.1,
        1.48,
        21,
        { valign: 'top' },
      )
      text(financial, 'Cases in scope   ' + excerpt(refs, 130), left, 5.45, width, 0.85, 17)
      notes(financial, [scope, refs, ...rows.map((row) => row.title)])
      continue
    }
    const data = datasets
      .filter((d) => d !== null)
      .filter(
        (d) =>
          d.scenario === 'Base' ||
          d.points[0].balance !== base.points[0].balance ||
          d.annual.some((a, i) => a.cumulative !== base.annual[i].cumulative),
      )
    const colors = { Downside: 'A36719', Base: teal, Upside: '3765A0' }
    chart(financial, currency, data.map(forecast => ({ name: forecast.scenario, forecast, color: colors[forecast.scenario] })))
    text(
      financial,
      'Cases   ' +
        excerpt(refs, 70) +
        (data.length < 3 ? '    Only complete, distinct scenarios appear.' : ''),
      left,
      6.41,
      width,
      0.32,
      11,
      { color: grey },
    )
    notes(financial, [
      scope,
      refs,
      ...rows.map((row) => row.title + '   ' + (row.valueSource || 'Source unknown')),
      ...data.map(
        (d) =>
          d.scenario +
          ' net cash by year in ' +
          currency +
          '   ' +
          d.annual.map((a) => money(a.net)).join(', '),
      ),
    ])
  }

  for (const page of groups(!board && cases.length > 1 ? cases : [], 5)) {
    const slide = body(
      'Investment cases',
      'Base estimates in the currency shown. Each case needs its own investment decision',
    )
    table(
      slide,
      ['Opportunity', 'Currency', 'Investment', 'Annual gross', 'Year 1 net', 'Value status'],
      page.map((row) => {
        const calculation = calculateOpportunityValue(asInputs(row))
        const excluded = excludedFromInvestment(row)
        return [
          caseId(cases.indexOf(row)) + '   ' + excerpt(row.title, 35),
          row.currency,
          money(calculation.investmentRange.base),
          money(calculation.benefit),
          calculation.financialModel ? money(calculation.netValue) : 'Unknown',
          excluded ? 'Excluded' : row.valueValidated ? 'Validated' : 'Provisional',
        ]
      }),
      [3.48, 1.23, 1.86, 1.88, 1.9, 1.7],
      [2, 3, 4],
    )
    text(
      slide,
      'Excluded cases do not contribute to portfolio cash flow. Missing model inputs leave the net return unknown.',
      left,
      6.52,
      width,
      0.26,
      11,
      { color: grey },
    )
    notes(
      slide,
      page.map((row) =>
        fullText([
          caseId(cases.indexOf(row)) + '   ' + row.title,
          row.valueSource,
          row.valueFormula,
          ...row.assumptions,
        ]),
      ),
    )
  }

  if (!board) cases.forEach(addCase)

  function addCase(row: typeof cases[number]) {
    const i = cases.indexOf(row)
    const solution = (ctx.solutionDetail ?? []).find((detail) => row.id && detail.id === row.id)
    const citations = related(row.id)
    const id = caseId(i)
    const caption = [
      board && cases.length > 1 ? 'Selected case   /   ' + id : id,
      excludedFromInvestment(row) ? row.latestDecision === 'defer' ? 'Deferred' : 'Excluded' : human(row.priorityBand),
      board && disputes.some(d => d.opportunityId === row.id) ? 'Disputed value'
        : row.valueValidated ? 'Validated value' : 'Provisional value',
      'Solution confidence ' + human(solution?.solutionConfidence),
    ].join('   /   ')
    const slide = body(excerpt(row.title, 45) || 'Opportunity ' + id, caption)
    const problem = (cases.length===1 && ctx.originalProblem) || row.description || 'The business problem needs a description.'
    const outcome = row.desiredOutcome?.split(' · ').filter(part => part.trim() !== ctx.intendedDecision?.trim() && part.trim() !== problem.trim() && part.trim() !== ctx.originalProblem?.trim()).join(' ') ||
      row.desiredOutcome || 'The intended outcome needs confirmation.'
    const rationale =
      (solution && unmarkedRationale(solution)) ||
      solution?.microsoftCapability ||
      'No solution rationale yet.'
    const action = solution?.solutionControls?.map(breaks).join('. ') || solution?.pilotPlan || row.nextStep || 'Confirm the controls with the process owner.'
    const steps = [
      ['Business problem', problem],
      ['Intended outcome', outcome],
      ['Solution rationale', [solution?.microsoftProducts?.join(', '), rationale].filter(Boolean).join('. ')],
    ]
    steps.forEach(([label, content], n) => {
      const x = left + n * 4.24
      text(slide, label, x, 1.86, 3.5, 0.4, 18, { bold: true })
      text(slide, summary(content, n === 0 && disputes.some(d => d.opportunityId === row.id) ? 132 : 176), x, 2.5, 3.5, 2.28, 17, { valign: 'top' })
      if (n < 2)
        slide.addShape(pptx.ShapeType.line, {
          x: x + 3.63,
          y: 2.07,
          w: 0.39,
          h: 0,
          line: { color: accent, width: 2.5, endArrowType: 'triangle' },
          objectName: 'Decision path',
        })
    })
    text(slide, solution?.solutionControls?.length ? 'Controls' : 'Pilot review', left, 4.98, 2.54, 0.4, 18, { bold: true, color: teal })
    text(slide, summary(action, 144), 3.24, 4.98, 9.34, 1.2, 17, { valign: 'top' })
    if (citations.length) caseLinks.push({ slide, citations })
    else text(slide, 'No evidence linked to this case.', left, 6.42, width, 0.31, 11, { color: amber })
    notes(slide, [
      id + '   ' + row.title,
      problem,
      outcome,
      rationale,
      solution?.solutionArchitecture,
      solution?.microsoftProducts?.join(', '),
      solution?.solutionControls?.join('\n'),
      solution?.pilotPlan,
      row.valueFormula,
      row.valueSource,
      ...(row.assumptions ?? []),
      ...citations.map((n) => reference(n) + '   ' + source(n)),
    ])
  }

  const seen = new Set<string>()
  const actions = (ctx.recordedActions ?? []).filter(item => {
    if (!item.text || ['closed','done','cancelled','complete','completed'].includes(item.status)) return false
    if (item.kind === 'ask' && (held || disputes.length || !active.length)) return false
    const key = compact(item.text).toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (disputes.length && !actions.length) {
    const changes = [...new Set(disputes.flatMap(d => d.changes.map(change => change.label.toLowerCase())))]
    actions.push({
      kind: 'task', status: 'proposed', owner: 'To confirm', dueDate: 'To confirm',
      text: 'Reconcile the ' + changes.join(' and ') + ' with Finance. Update the forecast before reconsidering funding.',
    })
  }
  const actionsTable = (slide: Slide, page: typeof actions, top = 1.65) => {
    table(slide, ['Action', 'Owner', 'Due date', 'Status'], page.map(item => [
      excerpt(item.text, 134), excerpt(item.owner || 'Unassigned', 45), date(item.dueDate), human(item.status),
    ]), [6.22, 2.5, 1.78, 1.55], [], top)
  }
  for (const {title, rows, chart, draw} of board ? [] : boardExhibits(exportExhibits(ctx))) {
    const compactTitle = chart.currency && title.length>54 ? excerpt(chart.title,46)+'   ·   '+chart.currency : excerpt(title,54)
    // Keep the source pointer visible. The full note and table remain in the notes.
    const caption = chart.kind === 'readiness' && chart.readinessSources?.length
      ? `Scale 1–5. See Ratings in Excel for the source of each planning estimate.${chart.rows.some(row => String(row[0]).endsWith(' (disputed)')) ? ' Check disputed rows.' : ''}`
      : chart.note
    const slide = body(compactTitle, excerpt(caption, 134))
    if (chart.kind === 'adoption' || chart.kind === 'tornado') {
      text(slide,'Selected case   /   See the full pack and workbook for every modelled case',left,6.48,width,.28,12,{color:grey})
    }
    const scale = width/exhibitWidth
    const px = (v:number) => left + v*scale
    const py = (v:number) => 1.72 + v*scale
    draw({
      box(x,y,w,h,colour) {
        slide.addShape(pptx.ShapeType.rect,{x:px(x),y:py(y),w:w*scale,h:h*scale,
          fill:{color:colour}, line:{transparency:100}})
      },
      line(x,y,x2,y2,colour,weight) {
        slide.addShape(pptx.ShapeType.line,{x:px(Math.min(x,x2)),y:py(Math.min(y,y2)),w:Math.abs(x2-x)*scale,
          h:Math.abs(y2-y)*scale,flipV:(x2-x)*(y2-y)<0,line:{color:colour,width:weight}})
      },
      dot(x,y,r,colour,hollow) {
        slide.addShape(pptx.ShapeType.ellipse,{x:px(x-r),y:py(y-r),w:r*2*scale,h:r*2*scale,
          fill:{color:hollow?'FFFFFF':colour},line:{color:colour,width:hollow?1.4:0.2}})
      },
      label(value,x,y,w,size,colour,bold,centre) {
        text(slide,excerpt(value,w/(size*0.5)),px(x),py(y),w*scale,size*1.4*scale,size*72*scale,
          {color:colour,bold,align:centre?'center':'left',wrap:false})
      },
    })
    notes(slide,[title,chart.note,chart.columns.join('   /   '),...rows.map(row=>row.map(printed).join('   /   '))])
  }
  const roadmap = programmeTimeline(ctx.roadmapSummary ?? [])
  const combinedPlan = !board && roadmap.rows.length === 1 && actions.length > 0 && actions.length <= 2
  const work = board ? roadmap.rows.filter(row => row.item.status !== 'cancelled') : roadmap.rows
  const overloads = board ? (ctx.chartExhibits ?? []).filter(chart => chart.kind === 'capacity')
    .flatMap(chart => chart.rows.filter(row => row[5] === 'Over capacity')) : []

  for (const page of groups(board ? work.slice(0, 4) : work, 5)) {
    const slide = body(
      board ? 'Proposed delivery and owners' : combinedPlan ? 'Open actions and proposed delivery dates' : 'Delivery programme',
      (board && work.length > page.length ? 'First ' + page.length + ' of ' + work.length + ' workstreams. ' : '') +
      (!active.length && cases.length ? 'Planning dates only. Funding remains outside the active request' : 'Target dates mark planned milestones. Confirm draft dates and responsibilities'),
    )
    const format = (value: number | null) =>
      value == null ? 'Unknown' : new Date(value * 86_400_000).toISOString().slice(0, 10)
    text(slide, 'WORKSTREAM AND OWNER', left, 1.6, 4.22, 0.31, 13, { color: grey, bold: true })
    text(slide, format(roadmap.first), 5.28, 1.6, 2.2, 0.31, 13, { color: grey })
    text(slide, format(roadmap.last), 10.47, 1.6, 2.2, 0.31, 13, { color: grey, align: 'right' })
    page.forEach(({ item, gaps, start, end }, n) => {
      const top = 2.07 + n * 0.93
      text(slide, excerpt(item.title, 45), left, top, 4.32, 0.33, 14, { bold: true })
      text(
        slide,
        excerpt(item.ownerName || (item.ownerAssigned ? 'Assigned' : 'Owner unknown'), 36) +
          '   /   ' +
          human(item.status),
        left,
        top + 0.36,
        4.32,
        0.33,
        13,
        { color: grey },
      )
      const x = (value: number) => 5.35 + (7.17 * value) / 100
      if (start != null && end != null && end > start) {
        slide.addShape(pptx.ShapeType.rect, {
          x: x(start),
          y: top + 0.1,
          w: x(end) - x(start),
          h: 0.13,
          fill: { color: item.status === 'draft' ? 'B37C23' : '39728C' },
          line: { transparency: 100 },
          objectName: 'Scheduled work',
        })
      }
      if (end != null)
        slide.addShape(pptx.ShapeType.diamond, {
          x: x(end) - 0.1,
          y: top + 0.065,
          w: 0.2,
          h: 0.2,
          line: { transparency: 100 },
          fill: { color: ink },
          objectName: 'Target milestone',
        })
      text(
        slide,
        date(item.startDate) +
          ' to ' +
          date(item.targetDate) +
          (gaps.length ? '   /   ' + excerpt(gaps.join(', '), 33) : ''),
        5.28,
        top + 0.36,
        7.39,
        0.34,
        13,
        { color: gaps.length ? amber : grey },
      )
    })
    if (combinedPlan) actionsTable(slide, actions, 3.27)
    if (board) {
      const measures = page.flatMap(row => row.item.successMeasures ?? [])
      const detail = overloads.length
        ? 'Over capacity   /   ' + overloads.map(row => row[0] + ' in ' + row[1]).join(', ')
        : measures.length ? 'Proposed measures   /   ' + measures.join(', ') : 'Agree how to measure changes before launch.'
      text(slide, excerpt(detail, 108), left, 5.98, width, 0.56, 15, { color: overloads.length ? amber : teal, bold: true })
    }
    notes(slide, [
      ...overloads.map(row => 'Over capacity   /   ' + row[0] + '   /   ' + row[1]),
      ...(combinedPlan ? actions.map(item => fullText([item.text, item.owner, item.dueDate, item.status])) : []),
      ...page.map(row => fullText([
        row.item.title, row.item.ownerName, ...row.dependencies, ...row.gaps, ...(row.item.successMeasures ?? []),
      ])),
    ])
  }
  for (const pilot of board ? [] : ctx.pilots ?? []) {
    for (const page of groups(pilot.measuredOutcomes ?? [], 4)) {
      const slide = body(
        'Pilot outcomes',
        excerpt(pilot.title, 57) + '   /   ' + date(pilot.startDate) + ' to ' + date(pilot.targetDate),
      )
      table(
        slide,
        ['Measure', 'Unit', 'Baseline', 'Target', 'Actual', 'Measured on'],
        page.map((item) => [
          excerpt(item.measure, 43),
          excerpt(item.unit, 13),
          excerpt(item.baseline, 24),
          excerpt(item.target, 24),
          excerpt(item.observed, 24),
          date(item.observedOn),
        ]),
        [3.36, 1.29, 1.8, 1.8, 1.8, 2],
        [2, 3, 4],
      )
      notes(slide, [
        pilot.title,
        ...page.map((item) =>
          fullText([
            item.measure,
            item.unit,
            item.baseline,
            item.baselineOn,
            item.target,
            item.targetOn,
            item.observed,
            item.observedOn,
            sources.get(item.sourceArtifactId ?? '')?.title,
            linkedEvidenceReference(evidence, item.evidenceValidationId),
          ]),
        ),
      ])
    }
  }
  const risks = ctx.materialRisks?.length
    ? ctx.materialRisks.filter(r => !/^(dispute|evidence):/.test(r.id)).map((r) => ({ risk: r.title, control: r.mitigation }))
    : (decision?.risksControls ?? [])
  for (const page of groups(board ? [] : risks, 4)) {
    const slide = body(
      'Risks and proposed controls',
      'Confirm the owner and test each control before relying on it',
    )
    table(
      slide,
      ['Risk', 'Control'],
      page.map((row) => [excerpt(row.risk, 100), excerpt(row.control || 'To agree', 135)]),
      [5.13, 6.92],
    )
    notes(
      slide,
      page.map((row) => fullText([row.risk, row.control])),
    )
  }
  for (const page of groups(board || combinedPlan ? [] : actions, 4)) {
    const slide = body('Open actions', page.some(item => item.status === 'proposed')
      ? 'Confirm the owner and target date for the proposed review' : 'Recorded responsibilities and target dates')
    actionsTable(slide, page)
    notes(slide, page.map(item => fullText([item.text, item.owner, item.dueDate, item.status])))
  }
  // Add links only after the optional sections have established the page numbers.
  const registerSize = 5
  const registerStart = slideCount + 1
  // Use the original indices for the short register too. Filtering must never
  // renumber a legacy citation or send a link to an omitted appendix slide.
  const activeIds = new Set(active.map(row => row.id))
  const priority = (i: number) => {
    const row = evidence[i]
    if (row.sourceArtifactActive === false || row.outcome === 'rejected') return -1
    if (row.opportunityId && !activeIds.has(row.opportunityId)) return 0
    // Prioritise client material over unverified process template questions.
    return (row.sourceArtifactId ? 4 : 0) + (confirmedEvidence(row) ? 2 : 0)
      + (row.opportunityId && row.opportunityId === lead?.id ? 1 : 0)
  }
  const register = board
    ? [...new Set([
      ...disputes.map(d => evidence.findIndex(item => d.validationId && item.id === d.validationId)).filter(i => i >= 0),
      ...[...evidence.keys()].sort((a, b) => priority(b) - priority(a)),
    ])].slice(0, registerSize).map(i => evidence[i])
    : evidence
  for (const { slide, citations, right } of caseLinks) {
    if (right) {
      const index = citations[0]
      text(slide, reference(index), 10.98, 6.49, 1.7, 0.31, 12, { color: teal, align: 'right', hyperlink: {
        slide: registerStart + Math.floor(index / registerSize), tooltip: 'View ' + reference(index),
      } })
      continue
    }
    text(slide, 'Evidence', left, 6.42, 1, 0.31, 11, { color: grey })
    const visible = board ? citations.filter(i => register.includes(evidence[i])) : citations.slice(0, 6)
    visible.forEach((index, position) => {
      text(slide, reference(index), left + 1 + position * 1.57, 6.42, 1.54, 0.31, 11, {
        color: teal,
        hyperlink: { slide: board ? registerStart : registerStart + Math.floor(index / registerSize), tooltip: 'View ' + reference(index) },
      })
    })
    if (citations.length > visible.length)
      text(slide, '+' + (citations.length - visible.length) + ' in notes', left + 10.5, 6.42, 1.55, 0.31, 11, { color: grey })
  }
  for (const page of groups(register, registerSize)) {
    const slide = body(
      board ? 'Evidence behind the decision' : 'Evidence register',
      board ? confirmed + ' of ' + evidence.length + ' confirmed. Showing '
        + page.length + ' of ' + evidence.length + '. Full responses in speaker notes'
        : 'Full questions and responses appear in the speaker notes. Open items still need review',
    )
    table(
      slide,
      ['Reference', 'Source', 'Response summary', 'Status'],
      page.map((entry) => {
        const n = evidence.indexOf(entry)
        const linked = index(entry.opportunityId)
        const dispute = entry.id && disputes.find(d => d.validationId === entry.id)
        const proposed = dispute && dispute.changes.map(change =>
          change.label + ' ' + (change.proposed == null ? 'unclear' : formatDisputeValue(change.proposed, change.unit))
        ).join('. ')
        return [
          reference(n) + (linked >= 0 ? '\n' + caseId(linked) : ''),
          excerpt(sourceName(source(n), cases[linked]?.title), 46),
          summary(proposed || (entry.quote?.text || entry.response || 'No response recorded')
            .replace(/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/g, '')
            .replace(/<\/?v(?:\s+[^>]+)?>/gi, ''), 93),
          entry.sourceArtifactActive === false
            ? 'Source archived'
            : dispute ? 'Disputed' : human(entry.status) + '\n' + human(entry.outcome),
        ]
      }),
      [2.04, 3.22, 5.13, 1.66],
    )
    notes(
      slide,
      page.map((entry) =>
        fullText([
          reference(evidence.indexOf(entry)) + '   ' + source(evidence.indexOf(entry)),
          entry.observedOn,
          entry.question,
          entry.response,
          entry.quote?.text !== entry.response ? entry.quote?.text : '',
        ]),
      ),
    )
  }
  if (board && !evidence.length) {
    const slide = body('Evidence still needed', 'No source records are attached to this assessment')
    const questions = pack.sections.nextQuestions?.filter(Boolean) ?? []
    const prompts = questions.length ? questions : [
      'Which records show the current workload, costs and exceptions?',
      'Who can confirm those figures and how will they measure the pilot outcome?',
    ]
    prompts.slice(0, 3).forEach((question, i) => {
      text(slide, String(i + 1).padStart(2, '0'), left, 1.84 + 1.43 * i, 1, 0.66, 25, { color: teal, bold: true })
      text(slide, summary(question, 141), left + 1, 1.78 + 1.43 * i, width - 1, 0.9, 20)
    })
    notes(slide, prompts)
  }
  if (board) {
    if (!held && active.length && !actions.length) {
      for (const task of suggestedTasks(pack)) {
        actions.push({ kind: 'task', text: task, owner: 'To assign', dueDate: 'To agree', status: 'proposed' })
      }
    }
    const open = actions.slice(0, 2)
    const measures = (ctx.pilots ?? []).flatMap(pilot => (pilot.measuredOutcomes ?? [])
      .filter(item => item.observed?.trim()).map(item =>
        [pilot.title, item.measure, item.observed, item.unit, date(item.observedOn)].join('   /   ')))
    const next = held ? recorded?.rationale || safeTitle
      : disputes.length ? 'Resolve disputed inputs with Finance before relying on the forecast.'
      : !active.length ? 'Confirm which cases, if any, should enter the funding request.'
      : !confirmed ? 'Confirm the evidence with the process owner before committing funds.'
      : risks[0] ? [risks[0].risk, risks[0].control].filter(Boolean).join('. ')
      : decision?.decisionAsks?.[0] || rationale || 'Record the funding decision and its conditions.'
    const category = open.every(item => item.status === 'proposed') ? ' proposed actions' : ' open actions'
    const slide = body('Decision and next steps', safeTitle + (actions.length > open.length
      ? '   /   Showing ' + open.length + ' of ' + actions.length + category : ''))
    text(slide, summary(next, 170), left, 1.55, width, 0.79, 19, { color: teal, bold: true })
    if (open.length) actionsTable(slide, open, 2.55)
    else {
      text(slide, 'No open actions recorded', left, 2.79, width, 0.55, 19, { bold: true })
      text(slide, 'Agree who will own the next review and set a date.', left, 3.37, width, 0.54, 17)
    }
    const reported = (ctx.chartExhibits ?? []).filter(item => item.kind === 'realisation')
      .flatMap(item => item.rows.flatMap(row => typeof row[5] === 'number'
        ? ['Reported benefit   /   ' + row[0] + '   /   ' + item.currency + ' ' + money(row[5])] : []))
    text(slide, measures.length ? 'Reported outcome   /   ' + excerpt(measures[0], 95)
      : reported.length ? excerpt(reported.join('   ·   '), 110) : 'No measured pilot outcomes recorded.',
      left, 5.66, width, 0.4, 14, { color: grey })
    text(slide, 'Open ' + exportLabels.appendix + ' for the case models, delivery plan and full evidence register.',
      left, 6.22, width, 0.41, 14, { bold: true })
    notes(slide, [next, ...actions.map(item => fullText([item.text, item.owner, item.dueDate, item.status])),
      ...risks.map(row => fullText([row.risk, row.control])), ...measures, ...reported])
  }
  const result = await pptx.write({ outputType: 'nodebuffer', compression: true })
  if (!Buffer.isBuffer(result)) throw new Error('PowerPoint export did not return a presentation.')
  return documentCharts(
    result,
    'Source   ' +
      pack.title +
      ', ' +
      stamp +
      ', ' +
      pack.date +
      '. Monthly cumulative net cash after investment and recurring costs. M0 is the investment date. ' +
      (clean(pack.id) ? 'Report ' + clean(pack.id) : 'Version ' + pack.version),
  )
}
