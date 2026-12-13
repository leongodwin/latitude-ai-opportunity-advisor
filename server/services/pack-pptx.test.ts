import test from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { buildPackSlides } from './pack-pptx'
import { buildReportContext } from './report-context'
import { buildDeterministicAdvisorReport } from './deterministic-report'
import type { ExportPack } from '../lib/export-pack'
import { evidenceReference } from '../lib/evidence-trail'

function sample(): ExportPack {
  const context = buildReportContext({
    opportunities: [
      {
        id: 'case-1',
        title: 'Invoice validation',
        status: 'modelled',
        priorityBand: 'now',
        description: 'The finance team checks every invoice against an order by hand.',
        desiredOutcome: 'Route exceptions to the right person and release time for supplier enquiries.',
        microsoftProducts: ['Power Automate'],
        solutionRationale: 'Use the existing approval process for low confidence matches.',
        valueValidated: false,
        valueConfidence: 'medium',
        valueAssumptions: ['Gradual launch'],
        currency: 'GBP',
        annualValue: 120000,
        annualValueLow: 60000,
        annualValueBase: 120000,
        annualValueHigh: 180000,
        investmentRequired: 12000,
        paybackMonths: 1,
        valueDriverInputs: {
          financialModel: {
            annualRecurringCost: 6000,
            adoptionRate: 0.5,
            benefitAllocation: 0.5,
            monthsBeforeBenefits: 6,
          },
        },
      },
    ],
    validations: [
      {
        status: 'open',
        subjectType: 'opportunity',
        opportunityId: 'case-1',
        outcome: 'review',
        evidenceType: 'interview',
        sourceReference: 'Finance manager',
        confidence: 'low',
        question: 'How many invoices do you receive?',
        response: 'Over 400 each week.',
        observedOn: null,
      },
    ],
    roadmap: [
      {
        id: 'pilot-1',
        title: 'Invoice pilot',
        stage: 'quick_win',
        status: 'draft',
        ownerName: 'Test owner',
        ownerUserId: 'user-1',
        targetDate: '2027-02-01',
        startDate: '2027-01-01',
        successMeasures: ['Error rate'],
        currency: 'GBP',
        expectedValue: null,
      },
    ],
    numericClaims: [],
    staleDependencies: [],
  })
  const sections = buildDeterministicAdvisorReport(context)
  return {
    context: context as ExportPack['context'],
    sections,
    id: 'report-1',
    title: 'Finance investment review',
    client: 'Sample & Co',
    status: 'Draft, stale',
    date: '2026-12-12',
    version: 2,
    accent: '19766C',
  }
}

test('PowerPoint retains source links, dates, signed cash flow, native chart data and status on every slide', async () => {
  const pack = sample()
  const file = await buildPackSlides(pack)
  const parts = unzipSync(file)
  for (const name of Object.keys(parts).filter((name) => /\.xml$/.test(name)))
    new SaxesParser().write(strFromU8(parts[name])).close()
  const slides = Object.keys(parts)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map((key) => strFromU8(parts[key]))
  assert.ok(slides.length >= 6)
  for (const slide of slides) {
    assert.match(slide, /Draft, stale/)
    assert.match(slide, /Sample &amp; Co/)
    assert.match(slide, /2026-12-12/)
  }
  assert.match(slides.join(''), /<a:tbl>/)
  assert.match(slides.join(''), /E001/)
  assert.match(slides.join(''), /Target milestone/)
  assert.match(slides.join(''), /Decision path/)
  assert.match(slides.join(''), /13.5 months/)
  assert.match(slides.join(''), /-3,000/)
  assert.match(strFromU8(parts['ppt/charts/chart1.xml']), /<c:lineChart>/)
  const workbook = Object.keys(parts).find((key) => /^ppt\/embeddings\/.+\.xlsx$/.test(key))
  assert.ok(workbook)
  const workbookXml = strFromU8(unzipSync(parts[workbook])['xl/worksheets/sheet1.xml'])
  assert.match(workbookXml, /-3000/)
  assert.match(workbookXml, /-12000/)
  assert.match(workbookXml, /Source\s+Finance investment review/)
  assert.match(workbookXml, /Report report-1/)
})

test('blocks incomplete forecasts and keeps full long evidence in slide notes', async () => {
  const pack = sample()
  pack.context.valueRanges[0].valueDriverInputs = {}
  pack.context.evidenceAppendix[0].response = 'Detailed witness response '.repeat(150) + 'End of quote.'
  pack.context.evidenceAppendix = Array.from({ length: 7 }, (_, n) => ({
    ...pack.context.evidenceAppendix[0],
    id: String(n),
  }))
  const parts = unzipSync(await buildPackSlides(pack))
  assert.ok(!parts['ppt/charts/chart1.xml'])
  const combined = Object.keys(parts)
    .filter((name) => /^ppt\/(notesSlides|slides)\/.+\.xml$/.test(name))
    .map((key) => strFromU8(parts[key]))
    .join('')
  assert.match(combined, /Forecast unavailable/)
  assert.match(combined, /E007/)
  assert.match(combined, /End of quote\./)
})

test('board citations retain the validation reference and jump to its correct register slide', async () => {
  const pack = sample()
  const id = 'bfe1c77a-2999-487d-908f-27571bd7bb0d'
  const record = pack.context.evidenceAppendix[0]
  pack.context.evidenceAppendix = [
    ...Array.from({ length: 5 }, () => ({ ...record, opportunityId: null })), { ...record, id },
  ]
  const reference = evidenceReference(id, 1)
  const files = unzipSync(await buildPackSlides(pack))
  const slides = Object.keys(files).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path) && strFromU8(files[path]).includes(reference))
  const register = slides.find(path => strFromU8(files[path]).includes('Evidence register'))
  const source = slides.find(path => strFromU8(files[path]).includes('Decision path'))
  assert.ok(register && source)
  assert.match(strFromU8(files[source]), /hlinkClick/)
  const rels = source.replace('slides/', 'slides/_rels/') + '.rels'
  assert.ok(strFromU8(files[rels]).includes(register.split('/').pop()!))
})

test('currency portfolios get separate embedded charts and excluded cases stay out of forecasts', async () => {
  const pack = sample()
  const original = pack.context.valueRanges[0]
  pack.context.valueRanges.push(
    { ...original, id: 'case-2', currency: 'USD' },
    { ...original, id: 'case-3', currency: 'JPY', priorityBand: 'do_not_pursue' },
  )
  const parts = unzipSync(await buildPackSlides(pack))
  const charts = Object.keys(parts)
    .filter((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name))
    .map((key) => strFromU8(parts[key]))
  assert.equal(charts.length, 2)
  assert.match(charts[0], /GBP/)
  assert.match(charts[1], /USD/)
  assert.ok(!charts.join('').includes('JPY'))
})

test('deferred cases lead with the recorded decision and retain the disputed model only as a sensitivity', async () => {
  const pack = sample()
  const id = 'bfe1c77a-2999-487d-908f-27571bd7bb0d'
  const task = { kind: 'task' as const, text: 'Review the quote', owner: 'Finance lead', dueDate: '2026-12-21', status: 'open' }
  const context = buildReportContext({
    opportunities: [{
      id: 'c1', title: 'Invoice checks', currency: 'GBP', annualValue: 43200, investmentRequired: 12000,
      valueDriverInputs: {
        useOperationalValue: true,
        operationalDrivers: { annualVolume: 36000, minutesPerItem: 8, hourlyRate: 30, automationRate: 0.5, exceptionRate: 0, cashableShare: 0.6 },
        financialModel: { monthsBeforeBenefits: 3, annualRecurringCost: 2000, adoptionRate: 0.8, benefitAllocation: 1 },
      },
      status: 'modelled', valueAssumptions: [], valueConfidence: 'high', paybackMonths: null, valueValidated: false,
    }],
    validations: [{ id, subjectType: 'opportunity', opportunityId: 'c1', sourceReference: 'Finance interview',
      response: 'Cashable share is 20%. Implementation cost is £18,000.', question: 'Cost?', status: 'open', outcome: 'review' }],
    numericClaims: [], staleDependencies: [], roadmap: [],
    intendedDecision: 'Decide on the pilot', scopeExclusions: ['Automatic payments'],
    recordedActions: [task, task, { ...task, kind: 'ask', text: 'Approve funding' }],
    governanceDecisions: [{ id: 'g1', opportunityId: 'c1', decision: 'defer', createdAt: '2026-12-13', rationale: 'Check the quote.' }],
  })
  const parts = unzipSync(await buildPackSlides({
    ...pack, id, context: context as ExportPack['context'], sections: buildDeterministicAdvisorReport(context),
  }))
  const slide = (n: number) => strFromU8(parts['ppt/slides/slide' + n + '.xml'])
  assert.match(slide(1), /Funding deferred.*Check the quote.*Decide on the pilot.*Automatic payments/s)
  for (const value of ['23,280', '12,000', '18,000', '60%', '20%', '11,920', '-11,360', '77,040', '7,680', evidenceReference(id, 1)])
    assert.ok(slide(2).includes(value), value)
  assert.match(slide(3), /sensitivity.*month 3.*-12,500.*7.61 months.*-18,500.*26.32 months/s)
  const chartPaths = Object.keys(parts).filter(name => /^ppt\/charts\/chart\d+\.xml$/.test(name))
  assert.equal(chartPaths.length, 1)
  const chart = strFromU8(parts[chartPaths[0]])
  assert.match(chart, /<c:pt idx="3"><c:v>-12500<\/c:v>/)
  assert.match(chart, /<c:pt idx="36"><c:v>7680<\/c:v>/)
  assert.match(chart, /Break-even/)
  const workbook = Object.keys(parts).find(key => key.endsWith('.xlsx'))!
  const sheet = strFromU8(unzipSync(parts[workbook])['xl/worksheets/sheet1.xml'])
  assert.equal(sheet.match(/<c r="D\d+"><v>0<\/v>/g)?.length, 37)
  const combined = Object.entries(parts).filter(([name]) => /^ppt\/(notesSlides|slides)\/.+\.xml$/.test(name)).map(([,data]) => strFromU8(data)).join('')
  assert.ok(!combined.includes(id))
  assert.doesNotMatch(combined, /Approve funding|Cumulative cash flow in GBP/)
  assert.match(combined, /Finance lead.*2026-12-21/s)
  assert.equal(combined.match(/Review the quote/g)?.length, 2) // One slide and its notes.
  const fallback = unzipSync(await buildPackSlides({
    ...pack, context: { ...context, recordedActions: [] } as ExportPack['context'], sections: buildDeterministicAdvisorReport(context),
  }))
  assert.ok(Object.entries(fallback).some(([path, data]) => /^ppt\/slides\/slide\d+\.xml$/.test(path)
    && /Reconcile the .* with Finance.*To confirm.*To confirm.*proposed/s.test(strFromU8(data))))
})
