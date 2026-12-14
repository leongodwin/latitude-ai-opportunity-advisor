import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { operationalValueMatches } from './opportunity-value'
import { exportFileName, exportFormats } from './export-pack'
import { apiTransport } from '../../src/lib/apiTransport'

const ids = JSON.parse(readFileSync('src/demo/ids.json', 'utf8'))
const root = '/api/organisations/' + ids.organisationId
const base = root + '/assessments/' + ids.assessmentId
test('synthetic charts, evidence and reports belong to one isolated assessment', async () => {
  const read = async (path: string) => {
    const result = await apiTransport(path)
    assert.equal(result.status, 200)
    return result.json()
  }
  const { opportunities } = await read(base + '/opportunities')
  const { plan } = await read(base + '/chart-plan')
  const { initiatives } = await read(base + '/roadmap')
  const { validations } = await read(base + '/validations')
  assert.equal(opportunities.length, 5)
  assert.equal(initiatives.length, 4)
  assert.deepEqual(await read(base + '/delivery/pilots'), { pilots: [] })
  for (const item of opportunities) {
    assert.ok(operationalValueMatches(item))
    assert.ok(plan.maturity.readiness['fn:' + item.functionName.toLowerCase()])
    assert.ok(plan.effort[item.id] > 0)
    assert.ok(
      validations.some(
        (v: { opportunityId: string }) => v.opportunityId === item.id,
      ),
    )
  }
  const {
    reports: [report],
  } = await read(root + '/reports?assessmentId=' + ids.assessmentId)
  assert.equal(report.assessmentId, ids.assessmentId)
  assert.ok(report.isFresh)
  const files = unzipSync(readFileSync('public/demo/pack.zip'))
  for (const format of exportFormats) {
    const file = files[exportFileName(format, report)]
    assert.ok(file.length > 1000)
    assert.equal(
      Buffer.from(file.slice(0, 2)).toString(),
      ['pptx', 'xlsx', 'appendix'].includes(format) ? 'PK' : '%P',
    )
  }
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    assert.equal(
      (await apiTransport(base + '/opportunities', { method })).status,
      403,
    )
  }
  assert.equal((await apiTransport(root + '/integrations')).status, 403)
})
