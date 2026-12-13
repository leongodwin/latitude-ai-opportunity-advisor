import assert from 'node:assert/strict'
import test from 'node:test'
import ExcelJS from 'exceljs'
import type { ExportPack } from '../lib/export-pack'
import { buildPackWorkbook } from './pack-xlsx'
import { evidenceReference } from '../lib/evidence-trail'

const item = {
  id: 'invoice',
  title: 'Invoice review',
  currency: 'GBP',
  valueValidated: true,
  valueConfidence: 'medium',
  annualValue: 120000,
  annualValueLow: 90000,
  annualValueBase: 120000,
  annualValueHigh: 150000,
  investmentRequired: 12000,
  investmentRequiredLow: 8000,
  investmentRequiredBase: 12000,
  investmentRequiredHigh: 16000,
  valueDriverInputs: {
    financialModel: {
      annualRecurringCost: 6000,
      adoptionRate: 0.5,
      benefitAllocation: 0.5,
      monthsBeforeBenefits: 6,
    },
  },
  assumptions: ['Annual volumes unchanged'],
  valueSource: 'Finance interview',
  paybackMonths: null,
  explicitRanges: [],
}
type Case = ExportPack['context']['valueRanges'][number]
function example(cases: Case[]): ExportPack {
  return {
    title: 'Investment model',
    client: 'Example Ltd',
    date: '2026-12-13',
    accent: '265F6D',
    status: 'Draft / stale',
    version: 3,
    id: 'report-reference',
    sections: {} as ExportPack['sections'],
    context: {
      valueRanges: cases,
      evidenceAppendix: [],
      pilots: [
        {
          id: 'pilot',
          title: 'Invoice pilot',
          status: 'review',
          version: 1,
          measuredOutcomes: [
            {
              measure: 'Processing time',
              baseline: '30',
              target: '20',
              observed: '18',
              unit: 'minutes',
              direction: 'lower',
              observedOn: '2025-12-10',
              sourceArtifactId: 'pilot-source',
            },
          ],
        },
      ],
    } as unknown as ExportPack['context'],
  }
}

async function reopen(cases: Case[]) {
  const bytes = await buildPackWorkbook(example(cases))
  const file = new ExcelJS.Workbook()
  await file.xlsx.load(bytes as unknown as Parameters<typeof file.xlsx.load>[0])
  return (name: string) => file.getWorksheet(name)!
}

test('workbook preserves formula chains, scenario and sensitivity controls, currencies, source status and pilot measures', async () => {
  const sheet = await reopen([
    item,
    { ...item, id: 'us', currency: 'USD', valueValidated: false },
    { ...item, id: 'excluded', currency: 'EUR', priorityBand: 'do_not_pursue' },
  ])
  const summary = sheet('Summary')
  assert.equal(summary.getCell('C5').dataValidation.type, 'list')
  assert.deepEqual(summary.getCell('C5').dataValidation.formulae, ['"Downside,Base,Upside"'])
  assert.match(summary.getCell('C3').text, /Example Ltd.*Draft \/ stale.*v3/)
  assert.equal(summary.getCell('B10').value, 'GBP')
  assert.equal(summary.getCell('B11').value, 'USD')
  assert.equal(summary.getCell('B12').value, null)
  assert.equal(summary.getCell('D11').value, 0)
  assert.equal(summary.getCell('F10').result, -3000)
  assert.equal(summary.getCell('G10').result, 45000)
  assert.equal(summary.getCell('H10').result, 93000)
  assert.match(summary.getCell('H10').formula, /Forecast!W8:W8/)
  assert.match(sheet('Inputs').getCell('E8').formula, /CHOOSE.*F8,G8,H8/)
  assert.equal(sheet('Inputs').getCell('N8').dataValidation.type, 'decimal')
  assert.match(sheet('Forecast').getCell('H8').formula, /Summary!\$C\$6/)
  assert.match(sheet('Forecast').getCell('J8').formula, /Summary!\$C\$7/)
  assert.equal(sheet('Forecast').getCell('M8').result, 13.5)
  assert.equal(sheet('Evidence').getCell('D10').value, 'Excluded')
  assert.equal(sheet('Evidence').getCell('E8').value, 'Finance interview')
  assert.equal(sheet('Pilots').getCell('J8').value, 'Met')
})

test('missing inputs withhold only the affected currency and zero adoption retains real costs', async () => {
  const sheet = await reopen([
    item,
    { ...item, valueDriverInputs: {} },
    {
      ...item,
      currency: 'USD',
      valueDriverInputs: { financialModel: { ...item.valueDriverInputs.financialModel, adoptionRate: 0 } },
    },
  ])
  assert.equal(sheet('Summary').getCell('F10').result, 'Unknown')
  assert.equal(sheet('Summary').getCell('I10').result, 'Check inputs')
  assert.equal(sheet('Forecast').getCell('M10').result, 'No payback')
  assert.equal(sheet('Summary').getCell('F11').result, -18000)
  assert.equal(sheet('Inputs').getCell('N9').value, null)
})

test('cashable labour inputs are linked, shared benefit overlap blocks totals, and empty exports stay explicit', async () => {
  const shared = {
    ...item,
    valueDriverInputs: {
      useOperationalValue: true,
      operationalDrivers: {
        annualVolume: 12000,
        minutesPerItem: 30,
        hourlyRate: 100,
        automationRate: 0.5,
        exceptionRate: 0.2,
        cashableShare: 0.5,
      },
      benefitPool: 'Finance',
      financialModel: { ...item.valueDriverInputs.financialModel, benefitAllocation: 0.75 },
    },
  }
  const sheet = await reopen([shared, shared])
  assert.equal(sheet('Inputs').getCell('G8').formula, 'Labour!M8')
  assert.equal(sheet('Labour').getCell('M8').result, 120000)
  assert.equal(sheet('Inputs').getCell('Q8').result, 'Check pool')
  assert.equal(sheet('Summary').getCell('F10').result, 'Unknown')
  const empty = await reopen([])
  assert.match(empty('Summary').getCell('B10').text, /No opportunities/)
})

test('unknown currencies do not fall back to GBP or allow workbook recalculation to combine cases', async () => {
  const sheet = await reopen([{ ...item, currency: '' }])
  assert.equal(sheet('Summary').getCell('B10').value, 'unknown')
  assert.equal(sheet('Summary').getCell('I10').result, 'Check inputs')
  assert.equal(sheet('Summary').getCell('F10').result, 'Unknown')
  assert.match(sheet('Inputs').getCell('Q8').formula, /LEN\(C8\)=3/)
})

test('workbook evidence and pilot links share the stable register reference and flag missing sources', async () => {
  const pack = example([item])
  const id = 'bfe1c77a-2999-487d-908f-27571bd7bb0d'
  const reference = evidenceReference(id, 1)
  pack.context.evidenceAppendix.push({
    id, opportunityId: item.id, subjectType: 'opportunity', question: 'Volume?', response: '100 per day',
    status: 'validated', outcome: 'confirmed', evidenceType: 'interview', confidence: 'high', sourceArtifactActive: false,
    sourceReference: 'Operations', observedOn: null, provenance: 'organisation',
  })
  pack.context.pilots![0].measuredOutcomes![0].evidenceValidationId = id
  const file = new ExcelJS.Workbook()
  await file.xlsx.load(await buildPackWorkbook(pack) as unknown as Parameters<typeof file.xlsx.load>[0])
  assert.equal(file.getWorksheet('Register')!.getCell('B8').text, reference)
  assert.equal(file.getWorksheet('Register')!.getCell('G8').text, '100 per day')
  const record = file.getWorksheet('Evidence')!.getCell('I8')
  assert.ok(record.text.includes(reference))
  assert.match(record.text, /Source unavailable/)
  assert.match(record.formula, /^HYPERLINK\("#Register!B8",/)
  assert.equal(file.getWorksheet('Pilots')!.getCell('K8').text, reference)
})

test('deferred funding preserves the financial challenge, original question and actions outside active totals', async () => {
  const pack = example([{
    ...item, status: 'approved', annualValue: 43200, annualValueLow: 30000, annualValueBase: 43200, annualValueHigh: 50000,
    valueDriverInputs: {
      useOperationalValue: true,
      financialModel: { annualRecurringCost: 2000, adoptionRate: 0.8, benefitAllocation: 1, monthsBeforeBenefits: 3 },
      operationalDrivers: { annualVolume: 36000, minutesPerItem: 8, hourlyRate: 30, automationRate: 0.5, exceptionRate: 0, cashableShare: 0.6 },
    },
  }])
  pack.context.intendedDecision = 'Should we fund the invoice review pilot?'
  pack.context.scopeExclusions = ['Payment execution', 'Automatic approvals']
  pack.context.recordedActions = [{ kind: 'task', text: 'Verify implementation cost', owner: 'Finance', dueDate: '2026-12-19', status: 'open' }]
  pack.context.governanceDecisions = [
    { id: 'current', opportunityId: item.id, decision: 'defer', rationale: 'Wait for Finance', decidedByName: 'Case owner', createdAt: '2026-12-13' },
    { id: 'old', opportunityId: item.id, decision: 'approve', rationale: 'Initial estimate', createdAt: '2026-12-11' },
  ]
  const original = 'Recorded explanation. '.repeat(100)
  const response = 'Implementation cost £18,000. Cashable share 20%.'
  const record = {
    id: 'initial', opportunityId: item.id, subjectType: 'opportunity', question: 'Review?', response: original,
    status: 'open', outcome: 'review', evidenceType: 'interview', confidence: 'unverified', sourceArtifactActive: true,
    sourceReference: 'Workshop', observedOn: null, provenance: 'organisation', sourceArtifactId: 's1',
  }
  pack.context.evidenceAppendix.push(record, { ...record, id: 'reply', sourceReference: 'Finance email', response })
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await buildPackWorkbook(pack) as unknown as Parameters<typeof workbook.xlsx.load>[0])
  const sheet = (name: string) => workbook.getWorksheet(name)!
  assert.match(sheet('Summary').getCell('B4').text, /Deferred/)
  assert.match(sheet('Summary').getCell('B10').text, /No opportunities/)
  assert.equal(sheet('Forecast').getCell('B8').value, null)
  assert.match(sheet('Decisions').getCell('B5').text, /fund the invoice/)
  assert.match(sheet('Decisions').getCell('B6').text, /Payment execution/)
  assert.equal(sheet('Decisions').getCell('C8').text, 'Deferred')
  assert.equal(sheet('Decisions').getCell('G8').text, 'Wait for Finance')
  assert.equal(sheet('Decisions').getCell('G11').text, 'Verify implementation cost')
  assert.equal(sheet('Decisions').getCell('E11').text, 'Finance')
  const rows = sheet('Challenges')
  const values = (r: number) => [rows.getCell('D' + r).text, rows.getCell('F' + r).value, rows.getCell('G' + r).value]
  assert.deepEqual(values(8), ['Implementation cost', 12000, 18000])
  assert.deepEqual(values(9), ['Cashable share', 0.6, 0.2])
  assert.deepEqual(values(10), ['Annual net after adoption', 32560, 9520])
  assert.deepEqual(values(11), ['Year 1 net', 11920, -11360])
  assert.equal(rows.getCell('H11').result, -23280)
  assert.deepEqual(values(12), ['Payback', 7.61, 26.32])
  const target = Number(rows.getCell('C8').formula.match(/#Register!B(\d+)/)?.[1])
  assert.ok(target > 9)
  assert.equal(sheet('Register').getCell('G' + target).text, response)
  assert.equal(sheet('Register').getCell('D' + target).text, 'Finance email')
  assert.equal(Array.from({ length: target - 8 }, (_, i) => sheet('Register').getCell('G' + (i + 8)).text).join(''), original)
  assert.deepEqual(['J','K','L','M','N','O'].map(col=>sheet('Evidence').getCell(col+'8').value),
    [30000,43200,50000,8000,12000,16000])
  assert.match(sheet('Evidence').getCell('I9').formula, new RegExp('#Register!B' + target))
  assert.ok((sheet('Forecast').pageSetup.fitToWidth ?? 0) > 1)
  assert.equal(sheet('Forecast').pageSetup.printTitlesColumn, 'A:B')
})
