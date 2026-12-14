import assert from 'node:assert/strict'
import test from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buildReportContext } from './report-context'
import { buildPackPdf } from './pack-pdf'
import type { ExportPack } from '../lib/export-pack'
import { evidenceReference } from '../lib/evidence-trail'
import { findFinancialDisputes } from '../lib/financial-disputes'

function sample() {
  const item = {
    id: 'o1',
    title: 'Supplier invoice review',
    description: 'The finance team has too many manual steps.',
    desiredOutcome: 'Route exceptions for review.',
    status: 'modelled',
    annualValue: 84000,
    annualValueLow: 65000,
    annualValueBase: 84000,
    annualValueHigh: 97000,
    investmentRequired: 23000,
    currency: 'GBP',
    paybackMonths: null,
    valueDriverInputs: {
      financialModel: {
        adoptionRate: 0.85,
        benefitAllocation: 0.9,
        monthsBeforeBenefits: 3,
        annualRecurringCost: 5000,
      },
    },
    valueFormula: 'Annual volume × cashable cost per transaction',
    valueSource: 'Operations baseline',
    valueConfidence: 'high',
    valueValidated: true,
    valueAssumptions: ['Vendor counts remain stable'],
    microsoftProducts: ['Power Automate'],
    solutionRationale: '[Option: ai_assisted] Extract invoice details for human review.',
    solutionControls: ['Retain traceability'],
    solutionArchitecture: 'Secure staging area for invoice documents.',
    activities: ['Open email', 'Review invoices', 'Confirm payment'],
    pilotPlan: 'Start with one supplier.',
  }
  const context = buildReportContext({
    organisationProfile: { name: 'Synthetic UK', profileSummary: 'Distribution and logistics.' },
    opportunities: [item],
    validations: [
      {
        id: 'e1',
        subjectType: 'process',
        opportunityId: 'o1',
        status: 'validated',
        outcome: 'confirmed',
        response: 'We review 200 cases',
        sourceArtifactId: 's1',
        question: 'What is the monthly volume?',
      },
    ],
    governanceDecisions: [
      { id:'d2', opportunityId:'o1', decision:'validate', createdAt:'2026-11-02',
        decidedByName:'Pilot owner', rationale:'Reopen the case for review.' },
      {
        id: 'd1',
        opportunityId: 'o1',
        decision: 'defer',
        createdAt: '2026-11-01',
        decidedByName: 'Pilot owner',
        rationale: 'Confirm the exception rate.',
      },
    ],
    roadmap: [
      {
        id: 'r1',
        title: 'Discovery',
        sequence: 1,
        ownerName: 'Ops lead',
        ownerUserId: 'user',
        status: 'ready',
        targetDate: '2026-11-20',
        startDate: '2026-11-01',
        successMeasures: ['Confirm baseline'],
      },
      {
        id: 'r2',
        title: 'Pilot',
        sequence: 2,
        status: 'draft',
        dependencyIds: ['r1'],
        targetDate: '2026-12-21',
        startDate: '2026-11-21',
        successMeasures: ['Reduce effort by 10%'],
      },
    ],
    sourceArtifacts: [
      {
        id: 's1',
        version: 3,
        title: 'Operations interview',
        kind: 'interview',
        contributor: 'Finance manager',
        capturedText: 'We review 200 cases',
      },
    ],
    numericClaims: [],
    staleDependencies: [],
  })
  const pack = {
    id: 'ab123456',
    client: 'Société Latitude UK',
    title: 'Finance operations and intelligent invoice review',
    accent: '00685b',
    status: 'Draft · stale',
    version: 7,
    date: '2026-12-13',
    sections: {
      executiveSummary:
        'Investigate billing exceptions and address cashable savings. £24,000 of implementation costs requires verification.',
      recommendations: [],
      risks: [],
      nextQuestions: [],
      decisionPack: {
        decisionAsks: ['Confirm the sponsor for a bounded pilot.'],
        recommendation: 'validate',
        rationale:
          'Stakeholders want to identify reliable automation opportunities before broadening access to invoice data.',
      },
    },
    context,
  } as unknown as ExportPack
  return pack
}

async function extract(pack: ExportPack, format: Parameters<typeof buildPackPdf>[1]) {
  const bytes = await buildPackPdf(pack, format)
  const task = getDocument({ data: new Uint8Array(bytes) })
  const pdf = await task.promise
  try {
    const pages: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      const text = content.items
        .flatMap((item) => ('str' in item ? [item.str + (item.hasEOL ? ' ' : '')] : []))
        .join('')
        .replace(/\s+/g, ' ')
      assert.match(text, /Société Latitude UK/)
      assert.match(text, /DRAFT · STALE \/ V7/)
      assert.ok(text.includes(i + ' / ' + pdf.numPages))
      pages.push(text)
    }
    return pages
  } finally {
    await task.destroy()
  }
}

test('PDF formats contain searchable versioned case content and preserve the single-page summary', async () => {
  const pack = sample()
  const full = (await extract(pack, 'pdf')).join(' ')
  for (const field of [
    'Inside this pack',
    'Gross benefit',
    '20,195',
    '7.91 months',
    'Delivery programme',
    'We review 200 cases',
    'DEFER',
    'E001',
  ]) {
    assert.ok(full.includes(field), field)
  }
  assert.match((await extract(pack, 'technical')).join(' '), /Secure staging area/)
  assert.match((await extract(pack, 'roadmap')).join(' '), /Reduce effort by 10%/)
  pack.title = 'Long title for one page '.repeat(70)
  const summary = await extract(pack, 'summary')
  assert.equal(summary.length, 1)
  assert.match(summary[0], /Pilot owner/)
})

test('PDF internal links and named destinations use the same stable evidence reference', async () => {
  const pack = sample()
  const id = 'bfe1c77a-2999-487d-908f-27571bd7bb0d'
  pack.context.evidenceAppendix[0].id = id
  const reference = evidenceReference(id, 1)
  const dest = 'evidence-' + reference
  const task = getDocument({ data: new Uint8Array(await buildPackPdf(pack, 'pdf')) })
  try {
    const pdf = await task.promise
    assert.ok(await pdf.getDestination(dest))
    let linked = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      if ((await page.getAnnotations()).some(annotation => annotation.dest === dest)) linked++
    }
    assert.ok(linked >= 2)
  } finally {
    await task.destroy()
  }
})

test('quoted evidence survives pagination while unidentified evidence stays a response', async () => {
  const pack = sample()
  const quote = 'Repeated evidence for paging. '.repeat(300) + 'End of passage'
  pack.context.evidenceAppendix[0].quote = { text: quote, offset: 0 }
  pack.context.evidenceAppendix[0].response = quote
  const pages = await extract(pack, 'evidence')
  assert.ok(pages.length > 1)
  assert.match(pages.join(' '), /End of passage/)
  pack.context.sourceArtifacts = []
  pack.context.evidenceAppendix[0].response = 'Unsupported response · Łódź · 支'
  const missing = (await extract(pack, 'evidence')).join(' ')
  assert.match(missing, /Unsupported response/)
  assert.match(missing, /Łódź/)
  assert.match(missing, /\[U\+652F\]/)
  assert.doesNotMatch(missing, /EXACT PASSAGE|End of passage/)
})

test('PDF never charts independent projections from the same shared benefit in different currencies', async () => {
  const pack = sample()
  const first = pack.context.valueRanges[0]
  first.valueDriverInputs = { ...first.valueDriverInputs, benefitPool: 'shared volume' }
  pack.context.valueRanges.push({ ...first, id: 'o2', currency: 'USD' })
  const body = (await extract(pack, 'pdf')).join(' ')
  assert.match(body, /uses different currencies/)
  assert.doesNotMatch(body, /Cumulative net return/)
})

test('a deferred funding decision leads the one page executive view and compares the attributed scenarios', async () => {
  const pack = sample()
  pack.context.governanceDecisions!.shift()
  const item = pack.context.valueRanges[0]
  item.status = 'deferred'
  item.latestDecision = 'defer'
  item.annualValueBase = 43200
  item.investmentRequiredBase = 12000
  item.valueDriverInputs = {
    useOperationalValue: true,
    operationalDrivers: { annualVolume: 36000, minutesPerItem: 8, hourlyRate: 30, automationRate: 0.5, exceptionRate: 0, cashableShare: 0.6 },
    financialModel: { adoptionRate: 0.8, benefitAllocation: 1, annualRecurringCost: 2000, monthsBeforeBenefits: 3 },
  }
  pack.context.financialDisputes = findFinancialDisputes([item], [{
    id: 'e1', opportunityId: item.id, sourceReference: 'Finance reply',
    response: 'The earlier cashable share of 60% is incorrect. Cashable share is 20%. Implementation cost is £18,000, replacing the £12,000 estimate.',
  }])
  pack.context.originalProblem = 'Staff rekey invoices and wait for a second review.'
  pack.context.intendedDecision = 'Should we fund a controlled pilot?'
  pack.context.scopeExclusions = ['Payment execution', 'Automatic approvals']
  pack.context.recordedActions = [
    { kind: 'task', text: 'Check both quotes.', owner: 'Alex Test', status: 'open', dueDate: '2027-01-15' },
    { kind: 'ask', text: 'How do we check details?', owner: 'Unassigned', status: 'open', dueDate: '' },
    { kind: 'task', text: 'How do we check details?', owner: 'Unassigned', status: 'open', dueDate: '' },
  ]
  const pages = await extract(pack, 'summary')
  assert.equal(pages.length, 1)
  const [summary] = pages
  for (const phrase of ['Funding deferred', 'Should we fund a controlled pilot?', 'Payment execution',
    'Automatic approvals', 'Scenario only', 'Finance reply', 'GBP 11,920', 'GBP -11,360',
    '7.61 months', '26.32 months', 'GBP -23,280', 'Alex Test', '2027-01-15', 'Check both quotes.']) {
    assert.ok(summary.includes(phrase), phrase)
  }
  assert.match(summary, /Staff rekey invoices and wait for a second review/)
  assert.doesNotMatch(summary, /1 delivery initiatives/)
  assert.doesNotMatch(summary, /How do we check details/)
  assert.ok(!summary.includes('Ask Finance to verify'))
  const [withoutTasks] = await extract({ ...pack, context: { ...pack.context, recordedActions: [] } }, 'summary')
  assert.ok(withoutTasks.includes('Ask Finance to verify'))
  assert.ok(summary.indexOf('Funding deferred') < summary.indexOf('GBP 11,920'))
  const full = await extract(pack, 'pdf')
  assert.ok(full.length <= 6)
  assert.doesNotMatch(full.join(' '), /How do we check details|Cumulative net return/)
})

test('delivery notes retain original instructions and do not repeat structured pilot measures', async () => {
  const pack = sample()
  pack.context.roadmapSummary[0].notes = 'Confirm baseline\nRetain a manual fallback.'
  pack.context.pilots = [{
    id: 'pilot', version: 1, title: 'Baseline run', status: 'draft',
    roadmapInitiativeId: 'r1', successMeasures: ['Confirm baseline', 'Sample 50 records'],
  }]
  const text = (await extract(pack, 'roadmap')).join(' ')
  assert.equal(text.match(/Confirm baseline/g)?.length, 1)
  assert.ok(text.includes('Retain a manual fallback.'))
  assert.ok(text.includes('Sample 50 records'))
})

test('PDF plots label zero and peak funding, and preserve a connected architecture on a single page', async () => {
  const pack = sample()
  pack.context.solutionDetail[0].solutionArchitecture = 'Source mailbox → Check invoice → Reviewer signs off → Archive evidence'
  const pages = await extract(pack, 'pdf')
  assert.ok(pages.some(page => page.includes('Source mailbox') && page.includes('Archive evidence')))
  const full = pages.join(' ')
  assert.match(full, /0 \/ Break-even/)
  assert.match(full, /Peak funding in the base scenario · GBP 24,250 at month 3/)
  assert.doesNotMatch(full, /\[U\+2192\]/)
})

test('An active case in a mixed-currency decision has scoped figures and names the actual risk', async () => {
  const pack = sample()
  pack.context.governanceDecisions = [{id:'test', opportunityId:'o1',decision:'validate',createdAt:'2026-12-13',
    rationale:'Collect evidence before funding.',decidedByName:'Alex'}]
  const focus = pack.context.valueRanges[0]
  pack.context.valueRanges.push({...focus, id:'o2',title:'Dispatch',currency:'USD'})
  pack.context.materialRisks = [{...pack.context.materialRisks![0], title:'Dispatch has no accountable owner'}]
  const [page] = await extract(pack,'summary')
  assert.match(page,/Further validation requested/)
  assert.match(page,/GBP 23,000/)
  assert.match(page,/Supplier invoice review only/)
  assert.match(page,/Dispatch has no accountable owner/)
  assert.doesNotMatch(page,/46,000/)
})

test('summary leads with the active request when the last decision deferred a different case', async () => {
  const pack = sample()
  pack.context.governanceDecisions = [{ id:'test', opportunityId:'o2', decision:'defer', createdAt:'2026-12-13',
    rationale:'Reconsider next year.', decidedByName:'Alex' }]
  pack.context.valueRanges.push({ ...pack.context.valueRanges[0], id:'o2', title:'Old scope', status:'deferred' })
  const [page] = await extract(pack,'summary')
  assert.match(page,/Supplier invoice review/)
  assert.doesNotMatch(page,/Latest decision|Funding deferred|Reconsider next year/)
})
