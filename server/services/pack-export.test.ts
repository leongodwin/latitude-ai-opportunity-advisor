import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { exportFileName, exportFormats, type ExportPack } from '../lib/export-pack'
import { buildDeterministicAdvisorReport } from './deterministic-report'
import { buildPackExport, exportSchema } from './pack-export'
import { buildReportContext } from './report-context'

function sample(): ExportPack {
  const context = buildReportContext({
    originalProblem: 'Invoice review takes too long.',
    opportunities: [], validations: [], roadmap: [], numericClaims: [], staleDependencies: [],
  })
  return {
    context: context as ExportPack['context'],
    sections: buildDeterministicAdvisorReport(context),
    id: 'ab123456-0000', title: 'Invoice pilot', client: 'Review client',
    accent: '17585B', status: 'DRAFT', version: 3, date: '2026-12-13',
  }
}

test('ZIP accepts only a nonempty, unique selection of known deliverables with one version', () => {
  const options = { format: 'zip', expectedVersion: 3 }
  for (const formats of [undefined, null, [], ['pdf', 'pdf'], ['unknown'], ['../../a'], ['zip'], [...exportFormats, 'pdf']]) {
    assert.equal(exportSchema.safeParse({ ...options, formats }).success, false)
  }
  assert.equal(exportSchema.safeParse({ format: 'zip', formats: ['pdf'] }).success, false)
  assert.equal(exportSchema.safeParse({ ...options, format: 'pdf', formats: ['pdf'] }).success, false)
  assert.equal(exportSchema.safeParse({ ...options, formats: ['pdf'], accent: 'red' }).success, false)
  assert.equal(exportSchema.safeParse({ ...options, formats: ['pdf'] }).success, true)
})

test('complete ZIP contains eight versioned, readable files with shared branding', async () => {
  const pack = sample()
  const input = exportSchema.parse({ format: 'zip', expectedVersion: pack.version, formats: exportFormats })
  const files = unzipSync(await buildPackExport(pack, input))
  assert.equal(exportFileName('zip', pack), 'Latitude-decision-pack-ab123456-v3.zip')
  assert.deepEqual(Object.keys(files), exportFormats.map(key => exportFileName(key, pack)))
  assert.equal(exportFileName('pptx', pack), 'Latitude-board-ab123456-v3.pptx')
  assert.equal(exportFileName('appendix', pack), 'Latitude-appendix-ab123456-v3.pptx')
  assert.notDeepEqual(files[exportFileName('pptx', pack)], files[exportFileName('appendix', pack)])
  for (const [name, file] of Object.entries(files)) {
    assert.match(name, /^Latitude-\w+-ab123456-v3\.(pdf|pptx|xlsx)$/)
    if (name.endsWith('.pdf')) {
      assert.equal(strFromU8(file.subarray(0, 5)), '%PDF-')
      assert.match(strFromU8(file.subarray(-12)), /%%EOF/)
    } else {
      const parts = unzipSync(file)
      const xml = strFromU8(parts[name.endsWith('.pptx') ? 'ppt/slides/slide1.xml' : 'xl/sharedStrings.xml'])
      assert.match(xml, /Review client/)
      assert.match(xml, /DRAFT/)
      assert.match(xml, /Version 3|v3/)
    }
  }
})

test('custom ZIP contains only the requested subset and single downloads remain PDFs', async () => {
  const pack = sample()
  const options = { expectedVersion: pack.version }
  const subset = exportSchema.parse({ ...options, format: 'zip', formats: ['roadmap', 'summary'] })
  const files = unzipSync(await buildPackExport(pack, subset))
  assert.deepEqual(Object.keys(files), ['Latitude-roadmap-ab123456-v3.pdf', 'Latitude-summary-ab123456-v3.pdf'])
  const individual = await buildPackExport(pack, exportSchema.parse({ ...options, format: 'summary' }))
  assert.equal(individual.subarray(0, 5).toString(), '%PDF-')
})
