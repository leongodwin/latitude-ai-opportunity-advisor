import type { ViewId } from '../types'

const views: ViewId[] = [
  'dashboard',
  'assessment',
  'process',
  'portfolio',
  'decision',
  'value',
  'roadmap',
  'report',
  'admin',
]
const validId = (value: string | null) =>
  value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null

const targetFields = new Set(['review','value','roadmap','solution','owner','evidence','strategicJustification','leadershipRationale','attestation','financialModel','sources','drivers'])

export function readWorkspaceLink(search: string) {
  const params = new URLSearchParams(search)
  if (!params.has('view')) return null
  const view = views.find((v) => v === params.get('view'))
  const organisationId = validId(params.get('organisationId'))
  const assessmentId = validId(params.get('assessmentId'))
  if (!view || !organisationId || !assessmentId) return { invalid: true } as const
  const field = params.get('field')
  return {
    ...(field && targetFields.has(field) ? { field } : {}),
    invalid: false,
    view,
    organisationId,
    assessmentId,
    caseId: validId(params.get('caseId')),
  } as const
}

export function caseFromLink(organisationId: string, assessmentId: string) {
  const link = readWorkspaceLink(window.location.search)
  return link && !link.invalid && link.organisationId === organisationId && link.assessmentId === assessmentId
    ? link.caseId
    : null
}

export function writeWorkspaceLink(
  view: ViewId,
  organisationId?: string,
  assessmentId?: string,
  caseId?: string | null,
  replace = false,
  field?: string,
) {
  const url = new URL(window.location.href)
  for (const key of ['view', 'organisationId', 'assessmentId', 'caseId', 'interview', 'field'])
    url.searchParams.delete(key)
  url.hash = ''
  if (organisationId && assessmentId) {
    url.searchParams.set('view', view)
    url.searchParams.set('organisationId', organisationId)
    url.searchParams.set('assessmentId', assessmentId)
    if (field && targetFields.has(field)) url.searchParams.set('field', field)
    if (caseId) url.searchParams.set('caseId', caseId)
  }
  if (url.href !== window.location.href) window.history[replace ? 'replaceState' : 'pushState']({}, '', url)
}
