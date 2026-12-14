import type { AdvisorResult, ReportContext } from '../../../../../src/platform/types.ts'

export const exportFormats = ['pdf', 'summary', 'pptx', 'appendix', 'xlsx', 'technical', 'roadmap', 'evidence'] as const
export type ExportFormat = (typeof exportFormats)[number]
export const exportLabels: Record<ExportFormat, string> = {
  pdf: 'Full decision pack · PDF',
  summary: 'One page summary · PDF',
  pptx: 'Board briefing · PowerPoint',
  appendix: 'Detailed appendices · PowerPoint',
  xlsx: 'Financial model · Excel',
  technical: 'Technical design · PDF',
  roadmap: 'Delivery roadmap · PDF',
  evidence: 'Evidence appendix · PDF',
}

export function exportFileName(format: ExportFormat | 'zip', report: Pick<ExportPack, 'id' | 'version'>) {
  const extension = format === 'appendix' ? 'pptx' : format === 'xlsx' || format === 'pptx' || format === 'zip' ? format : 'pdf'
  const name = format === 'zip' ? 'decision-pack' : format === 'pptx' ? 'board' : format
  return `Latitude-${name}-${report.id.slice(0, 8)}-v${report.version}.${extension}`
}

export interface ExportPack {
  title: string
  client: string
  accent: string // Six hexadecimal characters without the hash
  status: string // Printable label including draft or final and freshness
  version: number
  date: string // ISO date YYYY-MM-DD
  id: string
  sections: AdvisorResult
  context: ReportContext
}

// Draft preparation suggestions are distinct from tasks accepted into the register.
// Never bring a closed task back as a new proposal.
export function suggestedTasks(pack: ExportPack) {
  if (pack.context.recordedActions?.some(item => item.kind === 'task')) return []
  return [...new Set((pack.sections.decisionPack?.preparationTasks ?? [])
    .filter(row => !['closed', 'done', 'cancelled', 'complete', 'completed'].includes(row.status))
    .map(row => row.task.trim()).filter(text => text && !text.endsWith('?')))]
}
