import assert from 'node:assert/strict'
import test from 'node:test'
import { SaxesParser } from 'saxes'
import { strFromU8, unzipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buildReportContext } from './report-context'
import { buildDeterministicAdvisorReport } from './deterministic-report'
import { buildPackWorkbook } from './pack-xlsx'
import { buildPackSlides } from './pack-pptx'
import { buildPackPdf } from './pack-pdf'
import { boardExhibits, exhibitPages } from './pack-exhibits'
import type { ExportPack } from '../lib/export-pack'
import type { ChartExhibit } from '../lib/chart-contract'

const charts: ChartExhibit[] = [
  {
    kind: 'effort',
    title: 'Investment by effort',
    currency: 'GBP',
    note: 'Illustrative effort',
    columns: ['Case', 'Days', 'Value', 'Cost', 'Confidence', 'Quadrant'],
    rows: [
      ['A & B', 8, 10000, 2500, 'high', 'Quick wins'],
      ['Unknown time', null, 500, 300, 'medium', 'Missing effort'],
    ],
  },
  {
    kind: 'radar',
    title: 'Maturity review',
    columns: ['Dimension', 'Baseline', 'Target', 'Pilot'],
    note: 'Organisation profile',
    rows: [
      ['AI', 3, 5, 4],
      ['Automation', 2, 5, 3],
      ['Governance', 4, 5, null],
      ['Data', 1, 4, 3],
    ],
  },
  {
    kind: 'readiness',
    title: 'Team readiness',
    columns: ['Team', 'Data', 'Skills', 'Tech', 'Controls', 'Sponsor', 'Change'],
    note: 'Reported levels',
    rows: Array.from({ length: 8 }, (_, i) => ['Department ' + (i + 1), 1, 2, 3, null, 4, 5]),
  },
]
const context = buildReportContext({
  opportunities: [],
  validations: [],
  roadmap: [],
  numericClaims: [],
  staleDependencies: [],
})
const financial: ChartExhibit[] = [
  {
    kind: 'tornado',
    title: 'Investment sensitivity',
    currency: 'GBP',
    note: 'One driver at a time',
    columns: ['Driver', 'Low delta', 'High delta', 'Base', 'Low', 'High'],
    rows: [
      ['Licence costs', 300, -300, 400, '900', '1100'],
      ['Adoption', -150, 150, 400, '30%', '50%'],
    ],
  },
  {
    kind: 'confidence',
    title: 'Evidence confidence',
    currency: 'GBP',
    note: 'Disputed returns',
    columns: ['Case', 'Confidence', 'Base', 'Downside', 'Upside', 'Source'],
    rows: [
      ['Reduce invoices', 'disputed', 300, -120, 550, 'Review'],
      ['Payroll', 'unverified', 0, null, null, null],
    ],
  },
  {
    kind: 'adoption',
    title: 'Adoption and returns',
    currency: 'GBP',
    note: 'Pilot',
    columns: ['Adoption', 'Net', 'Marker'],
    rows: [
      [0, -120, ''],
      [0.25, 0, 'Break-even'],
      [0.5, 120, 'Plan'],
      [1, 360, ''],
    ],
  },
]
const pack: ExportPack = {
  title: 'Planning',
  status: 'Draft',
  version: 1,
  id: 'test',
  client: 'Sample',
  date: '2026-12-13',
  accent: '0E665D',
  sections: buildDeterministicAdvisorReport(context),
  context: { ...(context as ExportPack['context']), chartExhibits: charts },
}

test('Investment exhibits skip empty charts and paginate long groups', () => {
  assert.equal(exhibitPages(charts).length, 4)
  assert.equal(exhibitPages([{ ...charts[0], rows: [['Unknown', null, 500, 50]] }]).length, 0)
  assert.deepEqual(exhibitPages(), [])
})

test('Benefit stacks keep released capacity separate from the financial forecast', async () => {
  const chartExhibits: ChartExhibit[] = [
    {
      kind: 'composition',
      currency: 'GBP',
      title: 'Benefit composition',
      columns: ['Case', 'Cash', 'Capacity', 'Margin', 'Avoidance', 'Unclassified', 'Source'],
      note: 'Capacity remains separate',
      rows: [
        ['Invoices', 8000, 1500, null, null, null, 'Labour'],
        ['Sales', 200, null, 450, 350, 100, 'Estimate'],
      ],
    },
  ]
  const labels: string[] = []
  const [page] = exhibitPages(chartExhibits)
  page.draw({
    label(text) {
      labels.push(text)
    },
    box() {},
    dot() {},
    line() {},
  })
  for (const expected of ['8,000', '1,500', '1,100']) assert.ok(labels.includes(expected))
  assert.ok(!labels.includes('9,500'))
  const data = { ...pack, context: { ...pack.context, chartExhibits } }
  const xlsx = unzipSync(await buildPackWorkbook(data))
  const xml = Object.entries(xlsx)
    .filter(([p]) => p.startsWith('xl/charts/'))
    .map(([, v]) => strFromU8(v))
    .join(' ')
  assert.match(xml, /<c:grouping val="stacked"\/>.*Cash.*Margin.*Avoidance.*Unclassified/)
  assert.doesNotMatch(xml, /Capacity|1500|\$D\$8/)
})

test('Delivery charts retain separate months, blockers and missing actuals in roadmap, slides and workbook', async () => {
  const chartExhibits: ChartExhibit[] = [
    {
      kind: 'dependencies',
      title: 'Critical path',
      note: 'Immediate handovers',
      columns: ['No', 'Name', 'After', 'Days', 'Path', 'Status', 'Target', 'Slack'],
      rows: [
        [1, 'Set up', '', 15, 'Critical', 'blocked', '2026-10-15', 0],
        [2, 'Launch', '1', 20, 'Critical', 'waiting', '2026-11-05', 0],
      ],
    },
    {
      kind: 'capacity',
      title: 'Team capacity',
      note: 'Person-days',
      columns: ['Role', 'Month', 'Required', 'Available', 'Utilisation', 'Status', 'Workstreams'],
      rows: Array.from({ length: 7 }, (_, i) => [
        'Specialist',
        '2026-0' + (i + 1),
        10,
        5,
        2,
        'Over capacity',
        'Launch',
      ]),
    },
    {
      kind: 'realisation',
      title: 'Realisation forecast',
      currency: 'GBP',
      note: 'Actuals are separate',
      columns: ['Quarter', 'Spend', 'Cost', 'Forecast', 'Net', 'Reported', 'Source'],
      rows: [
        ['2026 Q4', 300, 100, 40, -360, 0, 'Set up'],
        ['2027 Q1', 0, 100, 480, 20, null, 'Launch'],
      ],
    },
  ]
  assert.equal(exhibitPages(chartExhibits).length, 4)
  const data = { ...pack, context: { ...pack.context, chartExhibits } }
  const xlsx = unzipSync(await buildPackWorkbook(data))
  const pptx = unzipSync(await buildPackSlides(data))
  const chartText = Object.entries(xlsx)
    .filter(([p]) => p.startsWith('xl/charts/'))
    .map(([, v]) => strFromU8(v))
    .join(' ')
  assert.match(chartText, /<c:barChart>.*Reported.*<c:lineChart>.*-360/)
  const slideText = Object.entries(pptx)
    .filter(([p]) => /^ppt\/slides\/slide\d+.xml$/.test(p))
    .map(([, v]) => strFromU8(v))
    .join(' ')
  assert.match(slideText, /blocked.*waiting.*Over capacity.*2026-07.*Realisation forecast.*Unknown/s)
  const task = getDocument({ data: new Uint8Array(await buildPackPdf(data, 'roadmap')) })
  const doc = await task.promise
  let text = ''
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      text += (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ')
    }
  } finally {
    await task.destroy()
  }
  assert.match(text, /Critical path.*waiting.*Team capacity.*2026-07.*Realisation forecast.*Observed.*Unknown/s)
})

test('Case examples stay bounded in the board deck and preserve case and currency detail in Excel', async () => {
  const chartExhibits = [
    ...financial,
    { ...financial[2], title: 'Another case' },
    { ...financial[2], currency: 'USD' },
  ]
  assert.equal(boardExhibits(chartExhibits).length, 4)
  assert.equal(exhibitPages(chartExhibits).length, 5)
  const data = { ...pack, context: { ...pack.context, chartExhibits } }
  const xlsx = unzipSync(await buildPackWorkbook(data))
  const pptx = unzipSync(await buildPackSlides(data))
  const chartText = Object.entries(xlsx)
    .filter(([p]) => p.startsWith('xl/charts/'))
    .map(([, v]) => strFromU8(v))
    .join(' ')
  assert.match(chartText, /<c:barChart>.*stacked.*clustered.*<c:scatterChart>/)
  assert.match(chartText, /'AdoptionGBP2'!\$B\$8:\$B\$11/)
  assert.match(chartText, /'AdoptionUSD'!\$C\$8:\$C\$11/)
  const slideText = Object.entries(pptx)
    .filter(([p]) => /^ppt\/slides\/slide\d+.xml$/.test(p))
    .map(([, v]) => strFromU8(v))
    .join(' ')
  assert.match(slideText, /Licence costs.*\+300.*-300.*disputed.*Break-even/s)
  assert.doesNotMatch(slideText, /Another case/)
})

test('Charts use editable shapes, workbook references and native data visualisation', async () => {
  const pptx = unzipSync(await buildPackSlides(pack))
  const xlsx = unzipSync(await buildPackWorkbook(pack))
  for (const files of [pptx, xlsx])
    for (const [path, content] of Object.entries(files)) {
      if (path.endsWith('.xml') || path.endsWith('.rels'))
        new SaxesParser({ xmlns: true }).write(strFromU8(content)).close()
    }
  const fonts = strFromU8(xlsx['xl/styles.xml']).match(/<font>.*?<\/font>/g) ?? []
  assert.ok(fonts.length)
  for (const font of fonts) assert.doesNotMatch(font, /<color .*?<sz |<name .*?<b\/>/)
  const slides = Object.entries(pptx)
    .filter(([path]) => /^ppt\/slides\/slide\d+.xml$/.test(path))
    .map(([, data]) => strFromU8(data))
    .join(' ')
  assert.match(slides, /Investment by effort.*ellipse.*Maturity review.*Team readiness.*Department 8/s)
  const data = Object.entries(xlsx)
    .filter(([path]) => path.startsWith('xl/charts/'))
    .map(([, data]) => strFromU8(data))
    .join(' ')
  assert.match(data, /<c:bubbleChart>/)
  assert.match(data, /<c:radarChart>/)
  assert.match(data, /'EffortGBP'!\$C\$8:\$C\$8/)
  assert.match(data, /A &amp; B/)
  assert.doesNotMatch(data, /Unknown time/)
  assert.ok(
    Object.entries(xlsx).some(([p, data]) => p.startsWith('xl/worksheets/') && strFromU8(data).includes('C8:H15')),
  )
})
test('Decision PDF includes the linked planning views and preserves missing ratings', async () => {
  const task = getDocument({ data: new Uint8Array(await buildPackPdf(pack, 'pdf')), useSystemFonts: true })
  const doc = await task.promise
  let text = ''
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      text += (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ')
    }
  } finally {
    await task.destroy()
  }
  assert.match(text, /Investment by effort.*Quick wins.*Maturity review.*Unknown.*Department 8/s)
})

test('readiness estimates have a workbook trail with basis, source version and passage', async () => {
  const chart: ChartExhibit = { ...charts[2], readinessSources: [{
    functionName: 'Department 1', dimension: 'Skills', score: 2, basis: 'inferred',
    reference: 'Interview · v4', quote: 'Skills are basic',
  }] }
  const data = { ...pack, context: { ...pack.context, chartExhibits: [chart] } }
  const slides = unzipSync(await buildPackSlides(data, 'full'))
  assert.ok(Object.entries(slides).some(([path, file]) =>
    path.startsWith('ppt/slides/slide') && strFromU8(file).includes('See Ratings in Excel for the source of each planning estimate')))
  const xlsx = unzipSync(await buildPackWorkbook(data))
  assert.match(strFromU8(xlsx['xl/workbook.xml']), /name="Ratings"/)
  assert.match(strFromU8(xlsx['xl/sharedStrings.xml']), /inferred.*Interview · v4.*Skills are basic/s)
})
