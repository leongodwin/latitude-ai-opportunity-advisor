import { Buffer } from 'node:buffer'
import ExcelJS, { type Cell, type Worksheet } from 'exceljs'
import type { ExportPack } from '../lib/export-pack.ts'
import { caseReferences, evidenceReference, linkedEvidenceReference } from '../lib/evidence-trail.ts'
import { latestDecisionFor } from '../lib/governance.ts'
import { findFinancialDisputes } from '../lib/financial-disputes.ts'
import {
  calculateOpportunityValue,
  cashDifference,
  hasAttestedFinancialModel,
  readOperationalDrivers,
  sharedBenefitPool,
  summariseBenefitPools,
} from '../lib/opportunity-value.ts'
import { confirmedEvidence, evidenceConfidence, excludedFromInvestment, investmentCurrency, investmentSeries } from '../lib/investment-charts.ts'
import { measureComparison } from '../lib/programme.ts'
import { readinessColours, radarColours } from '../lib/maturity-charts.ts'
import { confidenceColour, dependencyColour, exhibitPages, exportExhibits } from './pack-exhibits.ts'
import { capacityColour } from '../lib/capacity-chart.ts'
import { compositionColours } from '../lib/composition-chart.ts'
import { addWorkbookCharts, type ChartSheet } from './pack-excel-charts.ts'

const navy = '10283B'
const green = '107050'
const amber = 'FFF3CA'
const percentage = '0.0%;(0.0%);0.0%'
const amount = '#,##0.00;[Red](#,##0.00);0.00'
const unknown = 'Unknown'
const fill = (colour: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF' + colour },
})
const font = (colour = navy, bold = false, size = 10) => ({
  name: 'Aptos',
  size,
  bold,
  color: { argb: 'FF' + colour },
})
const column = (index: number) => String.fromCharCode(65 + index)

function write(sheet: Worksheet, row: number, values: ExcelJS.CellValue[], heading = false) {
  let lines = 1
  values.forEach((value, index) => {
    const cell = sheet.getCell(row, index + 2)
    cell.value = typeof value === 'string' ? value.slice(0, 32767) : value
    cell.font = font(heading ? 'FFFFFF' : navy, heading)
    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: heading ? 'center' : 'left' }
    if (heading || row % 2 === 0) cell.fill = fill(heading ? navy : 'F0F6F7')
    if (typeof value === 'string') {
      const chars = Math.max(5, (sheet.getColumn(index + 2).width ?? 20) * 0.72)
      lines = Math.max(
        lines,
        value.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / chars)), 0),
      )
    }
  })
  sheet.getRow(row).height = Math.min(400, Math.max(heading ? 32 : 21, 15 * lines + 5))
}

function formula(
  sheet: Worksheet,
  address: string,
  expression: string,
  result: string | number,
  format = amount,
) {
  const cell = sheet.getCell(address)
  cell.value = { formula: expression, result }
  cell.alignment = { horizontal: 'right', vertical: 'middle' }
  cell.font = font(
    sheet.name === 'Summary' ? navy : expression.includes('!') ? green : '000000',
    sheet.name === 'Summary',
  )
  cell.numFmt = format
}

function editable(cell: Cell, value: number | null, max = 1e14, min = 0, format = amount) {
  cell.value = value
  cell.font = font('124BA6')
  cell.fill = fill(amber)
  cell.numFmt = format
  cell.alignment = { horizontal: 'right', vertical: 'middle' }
  cell.dataValidation = {
    type: 'decimal',
    operator: 'between',
    formulae: [min, max],
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Check this input',
    error: 'Enter a value between ' + min + ' and ' + max + '.',
  }
}

function note(sheet: Worksheet, row: number, message: string) {
  const cell = sheet.getCell('B' + row)
  cell.value = message
  cell.font = { ...font('405D71'), italic: true }
  cell.alignment = { vertical: 'middle' }
  sheet.getRow(row).height = 19
}

function banner(sheet: Worksheet, row: number, from: number, to: number, text: string, warning = false) {
  sheet.mergeCells(row, from, row, to)
  const cell = sheet.getCell(row, from)
  cell.value = text
  cell.fill = fill(warning ? 'FFF1D3' : 'E6F3F1')
  cell.font = font(warning ? '7D381B' : navy, true)
  cell.alignment = { wrapText: true, vertical: 'middle', indent: 1 }
  const width = Array.from({ length: to - from + 1 }, (_, index) => sheet.getColumn(index + from).width ?? 15)
    .reduce((sum, value) => sum + value, 0)
  const lines = text.split('\n').reduce((count, line) => count + Math.max(1,Math.ceil(line.length / (width * 0.73))), 0)
  sheet.getRow(row).height = Math.min(400, Math.max(26, 16 * lines + 9))
}

// Excel caps row height at 409 points. Keep full responses visible on continuation rows.
function wrappedRows(sheet: Worksheet, row: number, values: ExcelJS.CellValue[]) {
  const blocks = values.map((value, index) => {
    if (typeof value !== 'string') return [value]
    const limit = Math.floor((sheet.getColumn(index + 2).width ?? 20) * 0.67)
    const parts: string[] = []
    let current = ''
    let lines = 0
    for (const line of value.split('\n')) {
      const chunks = line.match(new RegExp('.{1,' + (limit * 19) + '}', 'gu')) ?? ['']
      for (const chunk of chunks) {
        const size = Math.max(1, Math.ceil(chunk.length / limit))
        if (lines + size > 19) {
          parts.push(current)
          current = ''
          lines = 0
        }
        current += (lines ? '\n' : '') + chunk
        lines += size
      }
    }
    return [...parts, current]
  })
  const count = Math.max(...blocks.map(parts => parts.length))
  for (let i = 0; i < count; i++) {
    write(sheet, row + i, blocks.map((parts, index) => parts[i] ?? (i && index === 0 ? values[0] : null)))
  }
  return row + count
}

export async function buildPackWorkbook(pack: ExportPack): Promise<Buffer> {
  const book = new ExcelJS.Workbook()
  book.creator = 'Latitude'
  book.title = pack.title
  book.subject = pack.client + ' ' + pack.status
  book.calcProperties.fullCalcOnLoad = true
  const accent = /^[a-f\d]{6}$/i.test(pack.accent) ? pack.accent.toUpperCase() : '177369'
  const version = [pack.client, pack.status, 'v' + pack.version, pack.date].join('    ')
  function sheet(name: string, title: string, widths: number[], freeze = 7) {
    const grid = book.addWorksheet(name, {
      properties: { tabColor: { argb: 'FF' + accent } },
      views: [
        freeze
          ? { state: 'frozen', xSplit: 2, ySplit: freeze, showGridLines: false }
          : { showGridLines: false },
      ],
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        // Repeat identifiers on wide schedules instead of reducing 23 columns to one page.
        paperSize: 9,
        fitToWidth: Math.ceil(widths.reduce((sum, width) => sum + width, 0) / 175),
        fitToHeight: 0,
        printTitlesColumn: freeze ? 'A:B' : undefined,
        printTitlesRow: freeze ? '1:' + freeze : undefined,
        margins: { top: 0.25, bottom: 0.4, left: 0.25, right: 0.25, header: 0.1, footer: 0.15 },
      },
      headerFooter: {
        oddFooter:
          '&LLatitude    ' +
          pack.status.replaceAll('&', '&&').slice(0, 80) +
          '    v' +
          pack.version +
          '&R&P / &N',
      },
    })
    grid.getColumn(1).width = 2.8
    widths.forEach((width, index) => {
      grid.getColumn(index + 2).width = width
      grid.getCell(2, index + 2).border = { bottom: { style: 'thin', color: { argb: 'FF' + accent } } }
    })
    grid.getCell('B2').value = title
    grid.getCell('B2').font = font(navy, true, 14)
    grid.getRow(2).height = 26
    grid.getCell('B3').value = name
    grid.getCell('B3').font = font(navy, true)
    grid.getCell('C3').value = version
    grid.getCell('C3').font = font('405D71')
    grid.getRow(3).height = 20
    return grid
  }

  const summary = sheet('Summary', 'Investment decision model', [32, 19, 18, 19, 19, 19, 19, 19], 0)
  const decisions = sheet('Decisions', 'Funding decisions and recorded actions', [30, 19, 18, 24, 18, 60])
  const comparison = sheet('Challenges', 'Financial challenges at export', [31, 24, 29, 17, 17, 18, 21])
  const forecast = sheet('Forecast', 'Five year cash flow by opportunity', [
    36,
    12,
    22,
    ...Array<number>(19).fill(17),
  ])
  const inputs = sheet('Inputs', 'Gross annual benefits and investment assumptions', [
    36,
    12,
    17,
    ...Array<number>(12).fill(17),
    24,
    23,
  ])
  const labour = sheet('Labour', 'Operating effort and cash savings at full adoption', [
    36,
    12,
    ...Array<number>(10).fill(17),
    14,
  ])
  const evidence = sheet(
    'Evidence',
    'Sources and value validation at export',
    [35, 13, 19, 42, 45, 54, 41, 46, 18, 18, 18, 18, 18, 18],
  )
  const pilots = sheet('Pilots', 'Pilot measures at export', [32, 34, 13, 17, 17, 17, 18, 19, 21, 36])
  const records = pack.context.evidenceAppendix ?? []
  const register = sheet('Register', 'Evidence register', [21, 30, 35, 24, 48, 66, 42, 43])
  note(register, 5, 'A source must be active, confirmed and rated for evidence coverage. Decision records are listed separately from evidence.')
  write(register, 7, ['Reference', 'Case', 'Source', 'Review status', 'Question', 'Recorded response', 'Validation ID', 'Source ID'], true)
  const registerRows: number[] = []
  const registerLink = (cell: Cell, reference: string, sourceIndex: number) => {
    // ExcelJS writes ordinary link objects as external relationships. Use Excel's
    // same-workbook formula and cache the label for read-only viewers.
    const result = cell.text.length > 250 ? reference + ' · See Register for all records' : cell.text || reference
    const label = result.split('\n').map(text => '"' + text.replaceAll('"', '""') + '"').join('&CHAR(10)&')
    cell.value = { formula: `HYPERLINK("#Register!B${registerRows[sourceIndex]}",${label})`, result }
    cell.font = { ...font(green), underline: true }
  }
  const sourceStatus = (record: typeof records[number]) => record.subjectType === 'decision' ? 'Decision record'
    : record.sourceArtifactActive === false ? 'Source unavailable'
    : !record.sourceArtifactId ? 'Source needed'
    : confirmedEvidence(record) ? 'Confirmed · ' + (record.confidence ?? 'low')
    : 'Review · ' + [record.status, record.outcome, record.confidence].filter(Boolean).join(' · ')
  let registerRow = 8
  records.forEach((record, index) => {
    const item = pack.context.valueRanges.find(row => row.id && row.id === record.opportunityId)
    registerRows.push(registerRow)
    registerRow = wrappedRows(register, registerRow, [
      evidenceReference(record.id, index + 1), item?.title || record.subjectType,
      record.sourceReference || 'Source needed', sourceStatus(record), record.question, record.response, record.id || unknown, record.sourceArtifactId || unknown,
    ])
  })
  if (!records.length) note(register, 8, 'No evidence captured.')
  const history = pack.context.governanceDecisions ?? []
  const portfolio = latestDecisionFor(null, history)
  const disputes = pack.context.financialDisputes ?? findFinancialDisputes(pack.context.valueRanges, records)
  const disputedIds = new Set(disputes.map(issue => issue.opportunityId))
  const all = pack.context.valueRanges.map(item => {
    const governanceDecision = (item.id && latestDecisionFor(item.id, history)) || item.governanceDecision
    return {
      ...item, governanceDecision,
      latestDecision: governanceDecision?.decision ?? item.latestDecision,
      valueValidated: hasAttestedFinancialModel(item) && !disputedIds.has(item.id ?? ''),
      currency: investmentCurrency(item.currency),
    }
  })
  const included = all
    .filter((item) => !excludedFromInvestment(item))
    .sort((a, b) => a.currency.localeCompare(b.currency))
  const pools = summariseBenefitPools(included)
  const end = included.length + 7
  const labels: Record<string, string> = { approve: 'Approved', validate: 'Validate', reject: 'Rejected', defer: 'Deferred' }
  const decisionLabel = (item: typeof all[number]) => {
    if (item.status === 'deferred') return 'Deferred'
    if (item.status === 'rejected') return 'Rejected'
    if (item.latestDecision === 'approve' && item.status !== 'approved') return 'Recheck approval'
    return labels[item.latestDecision ?? ''] ?? 'No decision'
  }
  const coverage = included.filter(item => !disputedIds.has(item.id ?? '') && evidenceConfidence(item, records) !== 'unverified').length
  const deferred = all.filter(item => decisionLabel(item) === 'Deferred').length
  const decisionText = portfolio ? 'Portfolio decision · ' + labels[portfolio.decision]
    : all.length === 1 ? decisionLabel(all[0]) + ' · ' + all[0].title : 'Case decisions at export'
  const status = [decisionText, included.length + ' of ' + all.length + ' cases in forecast',
    deferred && all.length > 1 ? deferred + ' deferred' : '',
    disputes.length ? disputes.length + ' financial challenge' + (disputes.length === 1 ? '' : 's') : '',
    included.length ? 'Confirmed evidence ' + coverage + '/' + included.length : 'No active cases'].filter(Boolean)
  banner(summary, 4, 2, 9, status.join('    /    '), Boolean(disputes.length || deferred || portfolio?.decision === 'defer'))
  banner(decisions, 5, 2, 7, 'Original question · ' + (pack.context.intendedDecision || 'Not recorded') +
    (pack.context.originalProblem ? '\nOriginal problem · '+pack.context.originalProblem : ''))
  banner(decisions, 6, 2, 7, 'Outside scope · ' + (pack.context.scopeExclusions?.join(' · ') || 'No exclusions recorded'))
  write(decisions, 7, ['Case', 'Latest decision', 'Forecast', 'Recorded by', 'Recorded on', 'Governance rationale'], true)
  let decisionRow = 8
  if (portfolio) decisionRow = wrappedRows(decisions, decisionRow, [
    'Portfolio', labels[portfolio.decision], 'Portfolio only', portfolio.decidedByName || unknown,
    String(portfolio.createdAt).slice(0, 10), portfolio.rationale || 'No rationale recorded',
  ])
  for (const item of all) {
    const decision = item.governanceDecision
    const row = decisionRow
    decisionRow = wrappedRows(decisions, row, [
      item.title, decisionLabel(item), excludedFromInvestment(item) ? 'Excluded' : 'Included',
      decision?.decidedByName || 'Not recorded',
      decision ? new Date(decision.createdAt).toISOString().slice(0, 10) : 'Not recorded',
      decision?.rationale || 'No rationale recorded',
    ])
    if (excludedFromInvestment(item)) decisions.getCell('C' + row).fill = fill(amber)
    if (item.valueDriverInputs?.strategicJustification) {
      decisionRow = wrappedRows(decisions, decisionRow, [
        item.title, 'Strategic reason', null, null, null, String(item.valueDriverInputs.strategicJustification),
      ])
    }
  }
  write(decisions, ++decisionRow, ['Action type', 'Status', 'Due date', 'Owner', null, 'Recorded action'], true)
  decisionRow++
  const actions = pack.context.recordedActions ?? []
  if (!actions.length) note(decisions, decisionRow, 'No tasks or decision requests were recorded.')
  for (const action of actions) {
    decisionRow = wrappedRows(decisions, decisionRow, [
      action.kind === 'ask' ? 'Decision request' : 'Task', action.status, action.dueDate || 'Not set',
      action.owner || 'Unassigned', null, action.text,
    ])
  }
  note(comparison, 5, 'Each challenge changes only the disputed inputs. Values are saved snapshots and stay separate from the editable forecast.')
  note(comparison, 6, 'The difference is the proposed figure less the saved figure. Select a reference to inspect its source and response.')
  write(comparison, 7, ['Case', 'Source reference', 'Measure', 'Unit', 'Saved', 'Proposed', 'Difference'], true)
  let challengeRow = 8
  for (const issue of disputes) {
    const reference = linkedEvidenceReference(records, issue.validationId)
    const source = records.findIndex(record => !!issue.validationId && record.id === issue.validationId)
    const measurements = [
      ...issue.changes.map(change => ({ label: change.label, unit: change.unit, before: change.saved, after: change.proposed })),
      { label: 'Annual net after adoption', unit: issue.currency, before: issue.before.netAnnualBenefit, after: issue.after.netAnnualBenefit },
      { label: 'Year 1 net', unit: issue.currency, before: issue.before.firstYearNet, after: issue.after.firstYearNet },
      { label: 'Payback', unit: 'Months', before: issue.before.paybackMonths, after: issue.after.paybackMonths },
    ]
    for (const measure of measurements) {
      const r = challengeRow++
      const fraction = measure.unit === 'fraction'
      const format = fraction ? percentage : amount
      const noPayback = (net: number | null) => measure.label === 'Payback' && net !== null && net <= 0 ? 'No payback' : unknown
      write(comparison, r, [issue.title, reference || 'Source needed', measure.label, fraction ? 'Share' : measure.unit,
        measure.before ?? noPayback(issue.before.netAnnualBenefit), measure.after ?? noPayback(issue.after.netAnnualBenefit), null])
      if (reference && source >= 0) registerLink(comparison.getCell('C' + r), reference, source)
      for (const name of ['F', 'G']) {
        const cell = comparison.getCell(name + r)
        cell.numFmt = format
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
        if (measure.label === 'Year 1 net') cell.font = font(navy, true)
      }
      if (measure.label === 'Year 1 net') comparison.getCell('H' + r).fill = fill(amber)
      const delta = measure.before !== null && measure.after !== null ? cashDifference(measure.after, measure.before) : unknown
      formula(comparison, 'H' + r, `IF(COUNT(F${r}:G${r})=2,G${r}-F${r},"Unknown")`, delta, format)
    }
    banner(comparison, challengeRow++, 2, 8, [
      issue.sourceReference, issue.status === 'ambiguous' ? 'Conflicting figures need clarification.' : '',
      issue.manualBenefit ? 'The benefit was entered manually. Recheck the benefit before relying on this comparison.' : '',
      reference ? 'Open ' + reference + ' for the original reply.' : issue.quote,
    ].filter(Boolean).join(' · '), true)
  }
  if (!disputes.length) note(comparison, 8, 'No conflicting financial inputs were identified in this snapshot.')
  write(summary, 5, ['Scenario', 'Base'])
  const choice = summary.getCell('C5')
  choice.fill = fill(amber)
  choice.font = font('124BA6', true)
  choice.dataValidation = {
    type: 'list',
    formulae: ['"Downside,Base,Upside"'],
    allowBlank: false,
    showErrorMessage: true,
  }
  choice.alignment = { horizontal: 'center', vertical: 'middle' }
  write(summary, 6, ['Adoption shift in points', null])
  write(summary, 7, ['Extra delay in months', null])
  editable(summary.getCell('C6'), 0, 100, -100, '0.0')
  editable(summary.getCell('C7'), 0, 120, -120, '0.0')
  for (const [row, text] of [
    [5, 'Downside pairs low benefit with high investment. Upside reverses those assumptions.'],
    [6, 'Adoption stays within 0% to 100% for each case.'],
    [7, 'Benefits start between months 0 and 120. Reset both shifts to zero for recorded inputs.'],
  ] as const) {
    summary.getCell('D' + row).value = text
    summary.getCell('D' + row).font = font()
  }
  write(
    summary,
    9,
    [
      'Currency',
      'Cases',
      'Attested at export',
      'Investment',
      'Year 1 net',
      'Year 3 cumulative',
      'Year 5 cumulative',
      'Input check only',
    ],
    true,
  )
  for (const grid of [inputs, forecast]) {
    grid.getCell('B5').value = 'Scenario'
    grid.getCell('B5').font = font(navy, true)
    formula(grid, 'C5', 'Summary!$C$5', 'Base', 'General')
    grid.getCell('C5').alignment = { horizontal: 'center', vertical: 'middle' }
  }
  formula(inputs, 'D5', 'IF(C5="Downside",1,IF(C5="Base",2,IF(C5="Upside",3,0)))', 2, '0')
  note(
    inputs,
    6,
    'Leave missing figures blank. Enter zero only when confirmed. Linked base benefits come from Labour. Investment is paid upfront.',
  )
  write(
    inputs,
    7,
    [
      'Opportunity',
      'Currency',
      'At export',
      'Active benefit',
      'Low benefit',
      'Base benefit',
      'High benefit',
      'Active investment',
      'High investment',
      'Base investment',
      'Low investment',
      'Annual cost',
      'Adoption',
      'Allocation',
      'Delay in months',
      'Input status',
      'Benefit pool',
    ],
    true,
  )
  note(
    forecast,
    6,
    'Net cash includes annual operating cost from month zero. Cumulative balances include all costs and investment.',
  )
  write(
    forecast,
    7,
    [
      'Opportunity',
      'Currency',
      'Inputs',
      'Gross benefit',
      'Investment',
      'Annual cost',
      'Adoption',
      'Allocation',
      'Delay in months',
      'Realised annual benefit',
      'Annual net after costs',
      'Payback months',
      ...[1, 2, 3, 4, 5].map((year) => 'Year ' + year + ' net'),
      ...[1, 2, 3, 4, 5].map((year) => 'Year ' + year + ' cumulative'),
    ],
    true,
  )
  note(
    labour,
    5,
    'Only linked rows drive the base case. Exclude exceptions first, then apply automation to the eligible work.',
  )
  note(
    labour,
    6,
    'Released capacity has a cash value only when a cashable share is recorded. Adoption and allocation are applied on Forecast.',
  )
  write(
    labour,
    7,
    [
      'Opportunity',
      'Currency',
      'Items per year',
      'Minutes per item',
      'Cost per hour',
      'Automation rate',
      'Exception rate',
      'Cashable share',
      'Baseline hours',
      'Released hours',
      'Capacity value',
      'Cashable benefit',
      'Linked',
    ],
    true,
  )
  note(
    evidence,
    5,
    'The saved ranges include excluded cases for review only. Workbook edits never change the recorded evidence.',
  )
  write(
    evidence,
    7,
    [
      'Opportunity',
      'Currency',
      'Status',
      'Source',
      'Calculation method',
      'Assumptions',
      'Case reference',
      'Evidence references',
      'Annual benefit · low', 'Annual benefit · base', 'Annual benefit · high',
      'Investment · low', 'Investment · base', 'Investment · high',
    ],
    true,
  )
  note(
    pilots,
    5,
    'Outcomes are compared with dated targets in the recorded unit. An undated observation cannot confirm performance.',
  )
  write(
    pilots,
    7,
    [
      'Pilot',
      'Measure',
      'Unit',
      'Baseline',
      'Target',
      'Observed',
      'Observed on',
      'Direction',
      'Outcome',
      'Source reference',
    ],
    true,
  )
  let pilotIndex = 8
  for (const pilot of pack.context.pilots ?? []) {
    for (const measure of pilot.measuredOutcomes ?? []) {
      const comparison = measureComparison(measure)
      const reference = linkedEvidenceReference(records, measure.evidenceValidationId)
      write(pilots, pilotIndex++, [
        pilot.title,
        measure.measure,
        measure.unit,
        measure.baseline,
        measure.target,
        measure.observed,
        measure.observedOn ?? 'Undated',
        measure.direction ?? unknown,
        comparison.achieved == null ? 'Unconfirmed' : comparison.achieved ? 'Met' : 'Missed',
        reference ?? measure.sourceArtifactId ?? 'Not linked',
      ])
      if (reference) registerLink(pilots.getCell('K' + (pilotIndex - 1)), reference,
        records.findIndex(record => record.id === measure.evidenceValidationId))
    }
  }
  if (pilotIndex === 8) note(pilots, 8, 'No measured outcomes are recorded for this report.')
  let evidenceRow = 8
  all.forEach((item) => {
    const refs = caseReferences(records, item.id)
    const row = evidenceRow
    // Capture the saved inputs even where governance excludes this case from
    // Forecast. A lone legacy estimate is not evidence for the two range ends.
    const { benefit, investmentRange } = calculateOpportunityValue({ ...item, valueConfidence: undefined })
    evidenceRow = wrappedRows(evidence, row, [
      item.title,
      item.currency,
      excludedFromInvestment(item) ? 'Excluded' : disputedIds.has(item.id ?? '') ? 'Disputed' : item.valueValidated ? 'Attested' : 'Provisional',
      item.valueSource || 'Source needed',
      item.valueFormula || 'Method needed',
      item.assumptions?.join('\n') || 'None recorded',
      item.id ?? unknown,
      refs.length ? refs[0].reference + ' · ' + sourceStatus(refs[0].item) : 'Not linked',
      item.annualValueLow ?? unknown, benefit ?? unknown, item.annualValueHigh ?? unknown,
      item.investmentRequiredLow ?? unknown, investmentRange.base ?? unknown, item.investmentRequiredHigh ?? unknown,
    ])
    for (const name of ['J','K','L','M','N','O']) {
      const cell = evidence.getCell(name + row)
      cell.numFmt = amount
      cell.alignment = { horizontal: 'right', vertical: 'middle' }
    }
    if (refs.length) registerLink(evidence.getCell('I' + row), refs[0].reference, refs[0].number - 1)
    for (const ref of refs.slice(1)) {
      write(evidence, evidenceRow, [item.title, item.currency, 'Further source', ref.item.sourceReference, null, null, null,
        ref.reference + ' · ' + sourceStatus(ref.item)])
      registerLink(evidence.getCell('I' + evidenceRow++), ref.reference, ref.number - 1)
    }
  })
  const statuses = included.map((item) => {
    const series = investmentSeries([item], 'Base', 5)
    const group = pools.find((entry) => entry.label === sharedBenefitPool(item.valueDriverInputs))
    return !series
      ? 'Input needed'
      : group?.overAllocated || group?.currencyMismatch || group?.missing
        ? 'Check pool'
        : 'Complete'
  })

  included.forEach((item, index) => {
    const r = index + 8
    const {
      benefitRange,
      investmentRange,
      financialModel: model,
    } = calculateOpportunityValue({ ...item, valueConfidence: undefined })
    const drivers = readOperationalDrivers(item.valueDriverInputs)
    const linked = item.valueDriverInputs?.useOperationalValue === true
    const pool = sharedBenefitPool(item.valueDriverInputs)
    write(labour, r, [item.title, item.currency, ...Array<null>(10).fill(null), linked ? 'Yes' : 'No'])
    const {
      annualVolume: volume,
      minutesPerItem: minutes,
      hourlyRate: rate,
      automationRate: automation,
      exceptionRate: exceptions,
      cashableShare: share,
    } = drivers
    const baseline = volume == null || minutes == null ? null : (volume * minutes) / 60
    const hours =
      baseline == null || automation == null || exceptions == null
        ? null
        : baseline * (1 - exceptions) * automation
    const capacity = hours == null || rate == null ? null : hours * rate
    const cash = capacity == null || share == null ? null : Math.round(capacity * share * 100) / 100
    ;[volume, minutes, rate, automation, exceptions, share].forEach((value, offset) => {
      editable(
        labour.getCell(r, offset + 4),
        value,
        offset >= 3 ? 1 : 1e14,
        0,
        offset >= 3 ? percentage : amount,
      )
    })
    const guarded = (condition: string, expression: string) =>
      'IF(' + condition + ',' + expression + ',"Unknown")'
    formula(
      labour,
      'J' + r,
      guarded(`AND(COUNT(D${r}:E${r})=2,MIN(D${r}:E${r})>=0)`, `D${r}*E${r}/60`),
      baseline ?? unknown,
    )
    formula(
      labour,
      'K' + r,
      guarded(
        `AND(COUNT(J${r},G${r}:H${r})=3,MIN(G${r}:H${r})>=0,MAX(G${r}:H${r})<=1)`,
        `J${r}*(1-H${r})*G${r}`,
      ),
      hours ?? unknown,
    )
    formula(
      labour,
      'L' + r,
      guarded(`AND(COUNT(K${r},F${r})=2,F${r}>=0)`, `K${r}*F${r}`),
      capacity ?? unknown,
    )
    formula(
      labour,
      'M' + r,
      guarded(`AND(COUNT(L${r},I${r})=2,I${r}>=0,I${r}<=1)`, `ROUND(L${r}*I${r},2)`),
      cash ?? unknown,
    )
    write(inputs, r, [
      item.title,
      item.currency,
      item.valueValidated ? 'Attested' : 'Provisional',
      ...Array<null>(13).fill(null),
      pool,
    ])
    const amounts = {
      F: benefitRange.low,
      G: benefitRange.base,
      H: benefitRange.high,
      J: investmentRange.high,
      K: investmentRange.base,
      L: investmentRange.low,
    }
    for (const [letter, value] of Object.entries(amounts)) {
      if (linked && letter === 'G') formula(inputs, 'G' + r, 'Labour!M' + r, cash ?? unknown)
      else editable(inputs.getCell(letter + r), value)
    }
    editable(inputs.getCell('M' + r), model?.annualRecurringCost ?? null)
    editable(inputs.getCell('N' + r), model?.adoptionRate ?? null, 1, 0, percentage)
    editable(inputs.getCell('O' + r), model?.benefitAllocation ?? null, 1, 0, percentage)
    editable(inputs.getCell('P' + r), model?.monthsBeforeBenefits ?? null, 120)
    for (const [destination, starts, base] of [
      ['E', 'FGH', benefitRange.base],
      ['I', 'JKL', investmentRange.base],
    ] as const) {
      const cells = [...starts].map((letter) => letter + r)
      const selected = `CHOOSE(MAX(1,$D$5),${cells.join(',')})`
      const present = `CHOOSE(MAX(1,$D$5),${cells.map((cell) => 'COUNT(' + cell + ')').join(',')})`
      formula(inputs, destination + r, guarded(`AND($D$5>0,${present}=1)`, selected), base ?? unknown)
    }
    const validity = `AND(LEN(C${r})=3,COUNT(E${r},I${r},M${r}:P${r})=6,MIN(E${r},I${r},M${r}:P${r})>=0,MAX(N${r}:O${r})<=1,P${r}<=120)`
    const matching = `--($R$8:$R$${end}=R${r})`
    const poolAlert = `AND(R${r}<>"",OR(SUMPRODUCT(${matching},$O$8:$O$${end})>1.0000000001,SUMPRODUCT(${matching},--($C$8:$C$${end}<>C${r}))>0,SUMPRODUCT(${matching},--($O$8:$O$${end}=""))>0))`
    formula(
      inputs,
      'Q' + r,
      `IF(${validity},IF(${poolAlert},"Check pool","Complete"),"Input needed")`,
      statuses[index],
      'General',
    )
    const series = statuses[index] === 'Complete' ? investmentSeries([item], 'Base', 5) : null
    const cached = (value?: number | null) => (series && value != null ? value : unknown)
    write(forecast, r, [item.title, item.currency, ...Array<null>(20).fill(null)])
    formula(
      forecast,
      'D' + r,
      `IF(COUNT(Summary!$C$6:$C$7)=2,Inputs!Q${r},"Check shifts")`,
      statuses[index],
      'General',
    )
    const calc = (expression: string) => guarded(`$D${r}="Complete"`, expression)
    formula(forecast, 'E' + r, calc('Inputs!E' + r), cached(benefitRange.base))
    formula(forecast, 'F' + r, calc('Inputs!I' + r), cached(investmentRange.base))
    formula(forecast, 'G' + r, calc('Inputs!M' + r), cached(model?.annualRecurringCost))
    formula(
      forecast,
      'H' + r,
      calc(`MAX(0,MIN(1,Inputs!N${r}+Summary!$C$6/100))`),
      cached(model?.adoptionRate),
      percentage,
    )
    formula(forecast, 'I' + r, calc('Inputs!O' + r), cached(model?.benefitAllocation), percentage)
    formula(
      forecast,
      'J' + r,
      calc(`MAX(0,MIN(120,Inputs!P${r}+Summary!$C$7))`),
      cached(model?.monthsBeforeBenefits),
    )
    const annual = series ? benefitRange.base! * model!.adoptionRate! * model!.benefitAllocation! : null
    formula(forecast, 'K' + r, calc(`E${r}*H${r}*I${r}`), cached(annual))
    formula(
      forecast,
      'L' + r,
      calc(`IF(ABS(K${r}-G${r})<=8.88178419700125E-16*MAX(K${r},G${r}),0,K${r}-G${r})`),
      cached(annual == null ? null : cashDifference(annual, model!.annualRecurringCost!)),
    )
    formula(
      forecast,
      'M' + r,
      calc(`IF(L${r}<=0,"No payback",ROUND((F${r}*12+K${r}*J${r})/L${r},2))`),
      series ? (series.payback ?? 'No payback') : unknown,
    )
    for (let year = 1; year <= 5; year++) {
      const flowCol = column(12 + year)
      const totalCol = column(17 + year)
      const months = year * 12
      formula(
        forecast,
        flowCol + r,
        calc(`$K${r}*MAX(0,MIN(12,${months}-$J${r}))/12-$G${r}` + (year === 1 ? '-$F' + r : '')),
        cached(series?.annual[year - 1].net),
      )
      formula(
        forecast,
        totalCol + r,
        calc(`SUM($N${r}:${flowCol}${r})`),
        cached(series?.annual[year - 1].cumulative),
      )
    }
  })
  const currencies = [...new Set(included.map((item) => item.currency))]
  currencies.forEach((currency, index) => {
    const r = index + 10
    const group = included.filter((item) => item.currency === currency)
    const first = included.indexOf(group[0]) + 8
    const last = first + group.length - 1
    const complete = statuses.slice(first - 8, last - 7).every((item) => item === 'Complete')
    const series = complete ? investmentSeries(group, 'Base', 5) : null
    write(summary, r, [
      currency,
      group.length,
      group.filter((item) => item.valueValidated).length,
      null,
      null,
      null,
      null,
      null,
    ])
    formula(
      summary,
      'I' + r,
      `IF(COUNT(Forecast!N${first}:N${last})=C${r},"Inputs present","Check inputs")`,
      complete ? 'Inputs present' : 'Check inputs',
      'General',
    )
    for (const [target, source, result] of [
      ['E', 'F', series ? -series.points[0].balance : null],
      ['F', 'N', series?.annual[0].net],
      ['G', 'U', series?.annual[2].cumulative],
      ['H', 'W', series?.annual[4].cumulative],
    ] as const) {
      formula(
        summary,
        target + r,
        `IF($I${r}="Inputs present",SUM(Forecast!${source}${first}:${source}${last}),"Unknown")`,
        result ?? unknown,
      )
    }
  })
  if (!included.length) note(summary, 10, 'No opportunities are included in this investment model.')
  if (disputes.length) {
    const issue = disputes[0]
    const money = (n: number | null) => n === null ? unknown : n.toLocaleString('en-GB', { maximumFractionDigits: 2 })
    banner(summary, 8, 2, 9, 'For review only · ' + issue.title + ' · Year 1 net (' + issue.currency
      + ') · Saved ' + money(issue.before.firstYearNet) + ' · Challenged ' + money(issue.after.firstYearNet)
      + ' · See Challenges for the evidence.', true)
  }
  const firstNote = Math.max(12, currencies.length + 11)
  note(
    summary,
    firstNote,
    'Inputs present means a forecast can be calculated. Attestation and approval are separate checks. See Decisions for funding status.',
  )
  note(
    summary,
    firstNote + 1,
    'The forecast requires complete operating costs, adoption, allocation, delay, investment and benefit for every included case in a currency.',
  )
  note(
    summary,
    firstNote + 2,
    'Use Inputs and Labour to test assumptions. See Forecast for annual cash flow and payback. Workbook changes stay outside the report.',
  )
  note(summary, firstNote + 3, 'Report ' + pack.id + '    ' + pack.title)
  const links = [
    ['Decisions', 'Original question, exclusions, governance rationale and actions'],
    ['Challenges', 'Disputed figures and their impact on net returns and payback'],
    ['Evidence', 'Case assumptions and linked sources'],
    ['Register', 'Questions, responses and source references'],
  ]
  const chartSheets: ChartSheet[] = []
  const charts = new Set(exhibitPages(exportExhibits(pack.context)).map(page=>page.chart))
  for (const chart of charts) {
    const { kind, columns, rows } = chart
    if (kind === 'readiness' && chart.readinessSources?.length) {
      const estimates = sheet('Ratings', 'Readiness estimates and supporting passages', [28, 24, 14, 19, 40, 65])
      links.push(['Ratings', 'Source for each readiness estimate'])
      note(estimates, 5, 'These are planning estimates. Explicit ratings were stated in evidence. Inferred ratings interpret descriptions on the 1–5 scale.')
      write(estimates, 7, ['Function', 'Capability', 'Rating', 'Basis', 'Source', 'Passage'], true)
      let row = 8
      for (const item of chart.readinessSources) {
        row = wrappedRows(estimates, row, [item.functionName, item.dimension, String(item.score) + '/5',
          item.basis, item.reference || 'Unspecified', item.quote || 'No quoted passage'])
      }
    }
    const currency = chart.currency ?? ''
    const base = {readiness:'Readiness',radar:'Maturity',effort:'Effort'+currency,confidence:'Confidence'+currency,
      tornado:'Sensitivity'+currency,adoption:'Adoption'+currency,
      dependencies:'Dependencies',capacity:'Capacity',realisation:'Realisation'+currency,composition:'Benefits'+currency}[kind]
    let name = base
    for(let suffix=2;book.getWorksheet(name);suffix++) name=base+suffix
    const widths = {effort:[36,16,21,20,20,28],radar:[30,25,25,25],readiness:[34,...Array(6).fill(18)],
      tornado:[29,22,22,22,22,22],confidence:[30,16,17,17,17,48],adoption:[30,30,45],
      dependencies:[10,34,16,14,16,18,15,14],capacity:[28,14,16,16,14,19,43],realisation:[13,18,18,18,18,18,49],
      composition:[26,17,17,17,17,17,44]}[kind]
    const title = chart.title + (currency ? ' · '+currency : '')
    const grid = sheet(name,title, widths)
    grid.mergeCells(2,2,2,1+columns.length)
    grid.getCell('B2').alignment = {wrapText:true,vertical:'middle'}
    grid.getRow(2).height = Math.min(400,26*Math.ceil(title.length/65))
    chartSheets.push({name,chart,sheet:grid.id})
    links.push([name,title + ' at export'])
    banner(grid,5,2,columns.length+1,chart.note)
    if (kind === 'effort') banner(grid,6,2,columns.length+1,'X is person-days and Y is annual value. Only cases with known coordinates and positive investment have a bubble.')
    if (kind === 'composition') banner(grid,6,2,columns.length+1,'The stacked chart shows forecast components. Column D shows the separate value of released capacity.')
    write(grid,7,columns,true)
    rows.forEach((row,i)=>{
      write(grid,8+i,row)
      if (kind === 'effort') grid.getCell(8+i,6).font = font(confidenceColour(row[4]),true)
      if (kind === 'confidence') grid.getCell(8+i,3).font = font(confidenceColour(row[1]),true)
      if (kind === 'composition') {
        compositionColours.forEach((colour,j)=>{
          const cell = grid.getCell(8+i,3+j)
          cell.numFmt = amount
          cell.font = font(colour.slice(1),true)
          if(j===1) cell.fill = fill('E1E9F7')
        })
      }
      if (kind === 'capacity') {
        for (const col of [4,5,6,7]) grid.getCell(8+i,col).fill = fill(capacityColour(String(row[5])))
        grid.getCell(8+i,6).numFmt = percentage
        grid.getCell(8+i,7).font = font(navy,true)
      }
      if (kind === 'dependencies') {
        const colour = dependencyColour(row[4],row[5])
        for (const col of [2,6,7]) grid.getCell(8+i,col).font = font(colour,true)
        grid.getCell(8+i,2).fill = fill(colour)
        grid.getCell(8+i,2).font = font('FFFFFF',true)
      }
      if (kind === 'realisation') {
        for (const col of [3,4,5,6,7]) grid.getCell(8+i,col).numFmt=amount
        grid.getCell(8+i,6).font = font('5063A4',true)
        if (row[5]!=null) grid.getCell(8+i,7).fill = fill('E8DAE9')
      }
      if (kind === 'adoption') {
        grid.getCell(8+i,2).numFmt = '0.00%'
        if (row[2]) for(const col of [2,3,4]) grid.getCell(8+i,col).fill = fill('D9F2EA')
      }
      if (kind === 'tornado') for(const col of [3,4]) {
        const cell = grid.getCell(8+i,col)
        cell.numFmt = amount
        cell.font = font(Number(cell.value)<0?'A42E51':green,true)
      }
      if (kind === 'readiness' || kind === 'radar') row.slice(1).forEach((value,j)=>{
        const cell = grid.getCell(8+i,3+j)
        cell.alignment = {horizontal:'center',vertical:'middle'}
        cell.font = font(kind==='radar'?radarColours[j]:navy,true,12)
        if (kind==='readiness') cell.fill = fill(typeof value==='number' ? readinessColours[value-1] : 'EFF3F5')
      })
    })
    if (kind === 'readiness') grid.addConditionalFormatting({
      ref:'C8:H'+(7+rows.length),
      rules:readinessColours.map((colour,index)=>({
        type:'expression',priority:index+1,formulae:['C8='+(index+1)],style:{fill:fill(colour)},
      })),
    })
  }
  for (const [i, [name, caption]] of links.entries()) {
    const r = firstNote + 5 + i
    const cell = summary.getCell('B' + r)
    cell.value = { formula: `HYPERLINK("#${name}!B7","${name}")`, result: name }
    cell.font = { ...font(green, true), underline: true }
    summary.mergeCells(r,3,r,9)
    summary.getCell('C' + r).value = caption
    summary.getCell('C' + r).font = font()
    summary.getCell('C'+r).alignment={wrapText:true,vertical:'middle'}
    summary.getRow(r).height = Math.min(400,20*Math.ceil(caption.length/90))
  }
  for (const [grid, ref, formula] of [
    [summary, 'I10:I' + (9 + currencies.length), 'I10<>"Inputs present"'],
    [inputs, 'Q8:Q' + end, 'Q8<>"Complete"'],
  ] as const) {
    if (included.length)
      grid.addConditionalFormatting({
        ref,
        rules: [
          {
            type: 'expression',
            priority: 1,
            formulae: [formula],
            style: { fill: fill('FFE5DC'), font: font('952E14', true) },
          },
        ],
      })
  }
  return addWorkbookCharts(Buffer.from(await book.xlsx.writeBuffer()),chartSheets)
}
