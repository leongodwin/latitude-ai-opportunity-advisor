import { unzipSync, zipSync } from 'fflate'
import {
  exportFileName,
  exportFormats,
  type ExportFormat,
} from '../../server/lib/export-pack'
import { organisationId, assessmentId } from './ids.json'
import snapshot from './snapshot.json'

const records: Record<string, unknown> = snapshot
const base = '/assessments/' + assessmentId
const report = snapshot['/reports'].reports[0]
const denied = () =>
  Response.json(
    {
      error: {
        code: 'demo_read_only',
        message: 'This demonstration is read only.',
      },
    },
    { status: 403 },
  )

async function download(options: RequestInit) {
  const { format, formats, expectedVersion } = JSON.parse(String(options.body))
  const selected: ExportFormat[] = format === 'zip' ? formats : [format]
  if (
    expectedVersion !== report.version ||
    !Array.isArray(selected) ||
    !selected.length ||
    !selected.every((key) => exportFormats.includes(key))
  )
    return denied()
  const response = await fetch('/demo/pack.zip', {
    credentials: 'omit',
    signal: options.signal,
  })
  if (!response.ok) return response
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
  const subset: Record<string, Uint8Array> = {}
  for (const key of selected) {
    const name = exportFileName(key, report)
    if (!files[name])
      return Response.json(
        {
          error: {
            message: 'Reload Latitude to get the latest demonstration pack.',
          },
        },
        { status: 409 },
      )
    subset[name] = files[name]
  }
  return new Response(
    new Uint8Array(
      format === 'zip' ? zipSync(subset) : Object.values(subset)[0],
    ),
  )
}

export function demoResponse(path: string, options: RequestInit = {}) {
  const key = path
    .split('?')[0]
    .slice(('/api/organisations/' + organisationId).length)
  const method = options.method ?? 'GET'
  if (method === 'POST' && key === '/reports/' + report.id + '/export')
    return download(options)
  if (
    method !== 'GET' &&
    !(method === 'POST' && key === base + '/delivery/validate-roadmap')
  )
    return denied()
  if (key === base + '/progress') {
    const { progress, readiness, progressBreakdown } =
      snapshot['/assessments'].assessments[0]
    return Response.json({ progress, readiness, breakdown: progressBreakdown })
  }
  return Object.hasOwn(records, key) ? Response.json(records[key]) : denied()
}
