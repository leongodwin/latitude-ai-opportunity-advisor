import { ReportCharts } from './ReportCharts'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  FilePlus2,
  FileText,
  RefreshCw,
  Server,
  Sparkles,
} from 'lucide-react'
import { ApiError, apiRequest } from '../lib/api'
import { InvestmentOutlook, PortfolioMatrix } from './InvestmentCharts'
import { useAuth } from '../auth/authContext'
import { useRecoverableDraft } from '../hooks/useRecoverableDraft'
import { DraftStatus } from './workflow/DraftStatus'
import { EvidenceAppendix, GovernanceHistory, ReportTrails } from './workflow/CaseTrail'
import { Programme } from './workflow/Programme'
import { ProcessDiagrams } from './workflow/ProcessDiagrams'
import { ExecutiveDecision, ExportTools } from './workflow/ExecutiveDecision'
import { excludedFromInvestment } from '../../server/lib/investment-charts'
import { unmarkedRationale } from '../../server/lib/solution-options'
import type { ReportContext, ReportSolutionDetail, SharedAssessment, SharedReport } from './types'

function ReportChapter({ id, label, meta, children }: {
  id: string; label: string; meta?: string; children: ReactNode
}) {
  return (
    <details className="pack-chapter" id={'pack-' + id}>
      <summary><strong>{label}</strong>{meta && <span>{meta}</span>}</summary>
      {children}
    </details>
  )
}

function revealTarget(target: HTMLElement) {
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true
  }
}

// Keep native details mounted for anchors, keyboard navigation and printing.
// Printing temporarily opens nested disclosures, then restores the reader's view.
function useReportOutline(reportId?: string) {
  const ref = useRef<HTMLElement>(null)
  const disclosures = () => Array.from(ref.current?.querySelectorAll('details') ?? [])
  useEffect(() => {
    if (!reportId) return
    let closed: HTMLDetailsElement[] = []
    const beforePrint = () => {
      closed = disclosures().filter(item => !item.open)
      closed.forEach(item => { item.open = true })
    }
    const afterPrint = () => {
      closed.forEach(item => { item.open = false })
      closed = []
    }
    const navigate = () => {
      const target = document.getElementById(window.location.hash.slice(1))
      if (!target || !ref.current?.contains(target)) return
      revealTarget(target)
      const focus = target instanceof HTMLDetailsElement ? target.querySelector('summary') : target
      focus?.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    navigate()
    window.addEventListener('hashchange', navigate)
    window.addEventListener('beforeprint', beforePrint)
    window.addEventListener('afterprint', afterPrint)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('beforeprint', beforePrint)
      window.removeEventListener('afterprint', afterPrint)
    }
  }, [reportId])
  const toggle = (open: boolean) => disclosures().forEach(item => { item.open = open })
  return { ref, toggle }
}

const displayRecordText = (text: string) => text.replace(/\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/gi, 'linked record')
const displayOwner = (text: string) => text && displayRecordText(text) === text ? text : 'Owner to assign'
const countLabel = (count: number, label: string, plural = label + 's') => count + ' ' + (count === 1 ? label : plural)

function formatMaturity(value: number | null) {
  return value === null ? 'Not assessed' : value.toFixed(1)
}

function formatOutcome(
  low: number | null | undefined,
  base: number | null | undefined,
  high: number | null | undefined,
  currency: string,
  suffix = '',
) {
  const values = [low, base, high].filter((value): value is number => value !== null && value !== undefined)
  if (!values.length) return 'Not quantified'
  const format = (value: number) => `${currency ? `${currency} ` : ''}${Math.round(value).toLocaleString('en-GB')}`
  if (values.length === 1 && base != null) return `${format(base)}${suffix}`
  if (values.length < 3) return `Low ${low == null ? 'unknown' : format(low)} / base ${base == null ? 'unknown' : format(base)} / high ${high == null ? 'unknown' : format(high)}${suffix}`
  return `Low ${format(values[0])} / base ${format(values[1])} / high ${format(values[2])}${suffix}`
}

async function boundedRequest<T>(path: string, options: RequestInit, timeoutMs = 40_000): Promise<T> {
  let timer: number | undefined
  try {
    return await Promise.race([
      apiRequest<T>(path, options),
      new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Report generation timed out. The draft can be retried; no report was saved by the browser.')), timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

interface SharedReportsProps {
  organisationId: string
  organisationName: string
  assessment: SharedAssessment
  canGenerate: boolean
  onNotify: (message: string) => void
}
interface PreparationTask {
  id: string
  task: string
  ownerUserId: string | null
  ownerLabel: string
  status: 'open' | 'in_progress' | 'blocked' | 'complete' | 'cancelled'
  dueDate: string | null
  version: number
}
interface DecisionAsk {
  id: string
  ask: string
  ownerUserId: string | null
  ownerLabel: string
  status: 'open' | 'decided' | 'deferred' | 'cancelled'
  dueDate: string | null
  version: number
}
interface ReportJob {
  id: string
  kind: string
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancel_requested' | 'cancelled'
  progress: number
  retryCount: number
  lastError: string
  createdAt: string
}

export function SharedReports({
  organisationId,
  organisationName,
  assessment,
  canGenerate,
  onNotify,
}: SharedReportsProps) {
  const { mode, session } = useAuth()
  const [reports, setReports] = useState<SharedReport[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState(`${assessment.name} · Executive report`)
  const [focus, setFocus] = useState(
    'Summarise the strongest evidence-backed opportunities, unresolved risks, and the decisions leadership should make next.',
  )
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [jobs, setJobs] = useState<ReportJob[]>([])
  const [currentTasks, setPreparationTasks] = useState<PreparationTask[]>([])
  const [currentAsks, setDecisionAsks] = useState<DecisionAsk[]>([])
  const [editingText, setEditingText] = useState(false)
  const [savingEdits, setSavingEdits] = useState(false)

  const loadReports = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      let refreshError: string | null = null
      if (canGenerate && !quiet) {
        await apiRequest(`/api/organisations/${organisationId}/assessments/${assessment.id}/reports/refresh`,{ method:'POST' })
          .catch(()=>{ refreshError='The working pack could not refresh. Showing the last saved reports.' })
      }
      const [result, preparation, jobResult] = await Promise.all([
        apiRequest<{ reports: SharedReport[] }>(`/api/organisations/${organisationId}/reports?assessmentId=${assessment.id}`),
        apiRequest<{ tasks: PreparationTask[]; decisionAsks: DecisionAsk[] }>(
          `/api/organisations/${organisationId}/assessments/${assessment.id}/preparation`,
        ),
        apiRequest<{ jobs: ReportJob[] }>(
          `/api/organisations/${organisationId}/assessments/${assessment.id}/report-jobs`,
        ),
      ])
      const assessmentReports = result.reports.filter(
        (report) => report.assessmentId === assessment.id,
      )
      setReports(assessmentReports)
      setSelectedId((current) =>
        assessmentReports.some((report) => report.id === current)
          ? current
          : assessmentReports[0]?.id ?? null,
      )
      setPreparationTasks(preparation.tasks)
      setDecisionAsks(preparation.decisionAsks)
      setJobs(jobResult.jobs)
      if (!quiet) setError(refreshError)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Reports could not be loaded',
      )
    } finally {
      setLoading(false)
    }
  }, [assessment.id, organisationId,canGenerate])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadReports(), 0)
    return () => window.clearTimeout(timer)
  }, [loadReports])

  useEffect(() => {
    const pending = jobs.some((job) => job.status === 'pending' || job.status === 'running' || job.status === 'cancel_requested')
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadReports(true)
    },pending ? 4000 : 30_000)
    return () => window.clearInterval(timer)
  }, [jobs, loadReports])

  const selected = useMemo(
    () => reports.find((report) => report.id === selectedId) ?? null,
    [reports, selectedId],
  )
  const narrativeDraft = useRecoverableDraft(`latitude-draft:${session.user.id}:${organisationId}:${assessment.id}:report:${selected?.id ?? 'none'}`, { executiveSummary: selected?.sections.executiveSummary ?? '' }, selected?.version ?? 0)
  const { ref: outlineRef, toggle: toggleOutline } = useReportOutline(selected?.id)
  useEffect(() => {
    if (narrativeDraft.dirty || selected?.sections.reviewNarrative) {
      const summary = document.getElementById('pack-summary')
      if (summary) revealTarget(summary)
    }
  }, [narrativeDraft.dirty, selected?.id, selected?.sections.reviewNarrative])
  const editedSummary = narrativeDraft.value.executiveSummary
  const setEditedSummary = (executiveSummary: string) => narrativeDraft.setValue({ executiveSummary })
  const editingNarrative = editingText || narrativeDraft.dirty
  const cannotFinalise = narrativeDraft.dirty || savingEdits || selected?.isFresh===false || !!selected?.sections.reviewNarrative
  const editActions = canGenerate && selected?.model==='working-draft' && selected.status==='draft' && selected.isFresh
  const preparationTasks = editActions ? currentTasks : []
  const decisionAsks = editActions ? currentAsks : []
  const decisionPack = selected?.sections.decisionPack
    ? {
        ...selected.sections.decisionPack,
        provenance: selected.sections.decisionPack.provenance ?? [],
        nextActions: selected.sections.decisionPack.nextActions ?? [],
        decisionAsks: selected.sections.decisionPack.decisionAsks ?? [],
        preparationTasks: selected.sections.decisionPack.preparationTasks ?? [],
        risksControls: selected.sections.decisionPack.risksControls ?? [],
        quantifiedOutcome: {
          ...selected.sections.decisionPack.quantifiedOutcome,
        },
      }
    : null
  const recommendations = (selected?.sections.recommendations ?? []).map((item) => ({
    ...item,
    evidence: item.evidence ?? [],
  }))
  const risks = selected?.sections.risks ?? []
  const nextQuestions = selected?.sections.nextQuestions ?? []
  const materialRisks = selected?.sections.materialRisks ?? []
  const reportContext = selected?.sections.reportContext
    ? {
        ...selected.sections.reportContext,
        baseline: {
          ...selected.sections.reportContext.baseline,
          strategicPriorities:
            selected.sections.reportContext.baseline.strategicPriorities ?? [],
          businessConstraints:
            selected.sections.reportContext.baseline.businessConstraints ?? [],
          microsoftContext:
            selected.sections.reportContext.baseline.microsoftContext ?? {},
        },
        solutionDetail: (selected.sections.reportContext.solutionDetail ?? []).map((detail) => ({
          ...detail,
          microsoftProducts: detail.microsoftProducts ?? [],
          solutionPrerequisites: detail.solutionPrerequisites ?? [],
          solutionControls: detail.solutionControls ?? [],
        })),
        valueRanges: selected.sections.reportContext.valueRanges ?? [],
        currencySummaries: selected.sections.reportContext.currencySummaries ?? [],
        isMixedCurrency: selected.sections.reportContext.isMixedCurrency ?? false,
        roadmapSummary: (selected.sections.reportContext.roadmapSummary ?? []).map((item) => ({
          ...item,
          successMeasures: item.successMeasures ?? [],
        })),
        decisions: selected.sections.reportContext.decisions ?? [],
        evidenceAppendix: selected.sections.reportContext.evidenceAppendix ?? [],
        decisionReadiness: selected.sections.reportContext.decisionReadiness,
      }
    : null
  const sourceArtifacts = reportContext?.sourceArtifacts ?? []
  const collaborationNotes = reportContext?.collaborationNotes ?? []
  const microsoftContext = reportContext?.baseline.microsoftContext ?? {}
  const tracked = new Set([...(decisionPack?.preparationTasks.map(item => item.task) ?? []),
    ...(decisionPack?.decisionAsks ?? []), ...nextQuestions])
  const additionalActions = [...new Set(decisionPack?.nextActions ?? [])].filter(text => !tracked.has(text))

  const generateReport = async (event: React.FormEvent) => {
    event.preventDefault()
    setGenerating(true)
    setError(null)
    try {
      const result = await boundedRequest<{ job: ReportJob }>(
        `/api/organisations/${organisationId}/reports`,
        {
          method: 'POST',
          body: JSON.stringify({
            assessmentId: assessment.id,
            title,
            focus,
            idempotencyKey: `report:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`,
          }),
        },
      )
      setJobs((current) => [result.job, ...current.filter((job) => job.id !== result.job.id)])
      setCreating(false)
      onNotify('Report job started')
    } catch (generateError) {
      setError(
        generateError instanceof ApiError
          ? generateError.message
          : 'The report could not be queued',
      )
    } finally {
      setGenerating(false)
    }
  }

  const updateReportJob = async (job: ReportJob, action: 'retry' | 'cancel') => {
    try {
      const result = await apiRequest<{ job: ReportJob }>(
        `/api/organisations/${organisationId}/assessments/${assessment.id}/report-jobs/${job.id}/${action}`,
        { method: 'POST' },
      )
      setJobs((current) => current.map((item) => item.id === result.job.id ? result.job : item))
      void loadReports()
    } catch (jobError) {
      setError(jobError instanceof Error ? jobError.message : 'The report job could not be updated')
    }
  }

  const finaliseReport = async () => {
    if (!selected || cannotFinalise) return
    try {
      const result = await apiRequest<{ report: SharedReport }>(
        `/api/organisations/${organisationId}/reports/${selected.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'final',
            expectedVersion: selected.version,
          }),
        },
      )
      setReports((current) =>
        current.map((report) =>
          report.id === result.report.id ? { ...report, ...result.report } : report,
        ),
      )
      onNotify('Report marked final')
    } catch (finaliseError) {
      setError(
        finaliseError instanceof Error
          ? finaliseError.message
          : 'The report could not be finalised',
      )
    }
  }

  const saveReportEdits = async () => {
    if (!selected || selected.status !== 'draft' || narrativeDraft.conflict) return
    setSavingEdits(true)
    try {
      const updatedSections = {
        executiveSummary: editedSummary,
      }
      const result = await apiRequest<{ report: SharedReport }>(
        `/api/organisations/${organisationId}/reports/${selected.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            sections: updatedSections,
            expectedVersion: selected.version,
          }),
        },
      )
      setReports((current) =>
        current.map((report) =>
          report.id === result.report.id ? { ...report, ...result.report } : report,
        ),
      )
      setEditingText(false)
      narrativeDraft.markSaved({ executiveSummary: editedSummary })
      onNotify('Saved changes to executive report narrative')
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'Could not save report edits',
      )
    } finally {
      setSavingEdits(false)
    }
  }

  const updatePreparationTask = async (
    task: PreparationTask,
    changes: Partial<Pick<PreparationTask, 'status' | 'ownerLabel' | 'dueDate'>>,
  ) => {
    if (Object.entries(changes).every(([key,value])=>task[key as keyof PreparationTask]===value)) return
    try {
      const result = await apiRequest<{ task: PreparationTask }>(
        `/api/organisations/${organisationId}/assessments/${assessment.id}/preparation-tasks/${task.id}`,
        { method: 'PATCH', body: JSON.stringify({ ...changes, expectedVersion: task.version }) },
      )
      setPreparationTasks((current) => current.map((item) => item.id === task.id ? result.task : item))
      await loadReports()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Preparation task could not be updated')
    }
  }

  const updateDecisionAsk = async (
    ask: DecisionAsk,
    changes: Partial<Pick<DecisionAsk, 'status' | 'ownerLabel' | 'dueDate'>>,
  ) => {
    if (Object.entries(changes).every(([key,value])=>ask[key as keyof DecisionAsk]===value)) return
    try {
      const result = await apiRequest<{ decisionAsk: DecisionAsk }>(
        `/api/organisations/${organisationId}/assessments/${assessment.id}/decision-asks/${ask.id}`,
        { method: 'PATCH', body: JSON.stringify({ ...changes, expectedVersion: ask.version }) },
      )
      setDecisionAsks((current) => current.map((item) => item.id === ask.id ? result.decisionAsk : item))
      await loadReports()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Decision ask could not be updated')
    }
  }

  return (
    <div className="page report-page shared-report-page">
      <div className="page-heading">
        <div>
          <span className="back-line">Shared assessment <ArrowRight size={13} /></span>
          <h1>Executive reporting</h1>
          <div className="heading-meta">
            <p>The working pack updates automatically. Final reports stay fixed.</p>
            <span className="production-data-mark">{mode === 'demo' ? 'Synthetic demonstration' : 'Shared production record'}</span>
          </div>
        </div>
        <div className="heading-actions">
          <button
            className="secondary-button"
            onClick={() => void loadReports()}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          {canGenerate && (
            <button
              className="primary-button"
              onClick={() => setCreating((current) => !current)}
            >
              <FilePlus2 size={16} /> Generate report
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="report-generation-error" role="alert">
          <CircleAlert size={15} /> {error}
        </div>
      )}

      {!!jobs.length && (
        <section className="production-data-sheet">
          <header>
            <div><Server size={16} /><strong>Report jobs</strong></div>
            <small>Persisted progress, retry and cancellation</small>
          </header>
          <div className="decision-room-list">
            {jobs.slice(0, 6).map((job) => (
              <div key={job.id} className="decision-proposal">
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                <span className={`decision-signal ${job.status === 'completed' ? 'ready' : job.status === 'failed' ? 'attention' : 'warning'}`} />
                <span>
                  <strong>{job.kind.replaceAll('_', ' ')}</strong>
                  <small>{job.status} · {job.progress}% · retry {job.retryCount}</small>
                  {job.lastError && <small>{job.lastError}</small>}
                </span>
                </div>
                <span style={{ display: 'flex', gap: '0.5rem' }}>
                  {(job.status === 'pending' || job.status === 'running') && (
                    <button type="button" className="text-button" onClick={() => {
                      void updateReportJob(job, 'cancel')
                    }}>
                      Cancel
                    </button>
                  )}
                  {(job.status === 'failed' || job.status === 'cancelled') && (
                    <button type="button" className="secondary-button" onClick={() => {
                      void updateReportJob(job, 'retry')
                    }}>
                      Retry
                    </button>
                  )}
                  <button type="button" className="secondary-button" onClick={() => void loadReports()}>
                    Refresh
                  </button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {creating && (
        <form className="report-generation-sheet" onSubmit={generateReport}>
          <div>
            <Sparkles size={17} />
            <span>
              <strong>Generate a draft from the assessment evidence</strong>
              <small>
                The draft uses assessment metadata, organisation knowledge and
                the evidence & decisions log, plus validated opportunities,
                Microsoft solution mappings, value models and roadmap records.
                Review every recommendation before sharing it.
              </small>
            </span>
          </div>
          <label>
            Report title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              minLength={2}
              maxLength={180}
              required
            />
          </label>
          <label>
            Leadership focus
            <textarea
              value={focus}
              onChange={(event) => setFocus(event.target.value)}
              maxLength={1000}
              rows={3}
            />
          </label>
          <button
            className="primary-button"
            disabled={generating}
            type="submit"
          >
            {generating ? 'Generating evidence report…' : 'Generate draft'}
            <ArrowRight size={15} />
          </button>
        </form>
      )}

      <div className="shared-report-layout">
        <aside className="report-contents report-register">
          <header>
            <h2>Report register</h2>
            <span>{reports.length}</span>
          </header>
          {loading ? (
            <p>Synchronising reports…</p>
          ) : reports.length ? (
            reports.map((report) => (
              <button
                key={report.id}
                aria-current={selectedId === report.id ? 'true' : undefined}
                className={selectedId === report.id ? 'active' : ''}
                onClick={() => { setEditingText(false); setSelectedId(report.id) }}
              >
                <FileText size={14} />
                <span>
                  <strong>{report.title}</strong>
                  <small>
                    {report.model==='working-draft' && report.status==='draft'?'Working draft':report.status} · assessment v{report.sourceVersion}
                    {report.isFresh === false ? ' · stale' : ' · current'}
                  </small>
                </span>
                <em>v{report.version}</em>
              </button>
            ))
          ) : (
            <div className="report-empty">
              <FileText size={18} />
              <strong>No shared reports</strong>
              <p>Generate a draft when the assessment has enough evidence for a useful leadership discussion.</p>
            </div>
          )}
        </aside>

        {selected ? (
          <article className="report-document shared-report-document" key={selected.id} ref={outlineRef}
            onClick={event => {
              const anchor = event.target instanceof Element && event.target.closest('a[href^="#"]')
              if (!(anchor instanceof HTMLAnchorElement)) return
              const target = document.getElementById(anchor.hash.slice(1))
              if (target && event.currentTarget.contains(target)) revealTarget(target)
            }}>
            <ExecutiveDecision report={selected} organisationName={organisationName}/>
            <ExportTools key={selected.id} report={selected} organisationId={organisationId}
              organisationName={organisationName} blocked={narrativeDraft.dirty || savingEdits} />
            {selected.status==='draft' && canGenerate && <div className="pack-toolbar">
              {selected.sections.reviewNarrative && <p role="status">Your commentary was retained after a source change. Review and save it before marking this version final.</p>}
              <button type="button" className="secondary-button" onClick={()=>{
                setEditingText(true)
                window.requestAnimationFrame(()=>{
                  const editor = document.querySelector<HTMLTextAreaElement>('.executive-summary textarea')
                  if (editor) { revealTarget(editor); editor.focus() }
                })
              }}>
                <Sparkles size={14}/> {editingNarrative?'Review summary below':'Edit narrative'}
              </button>
              <button className="secondary-button" type="button" onClick={()=>void finaliseReport()}
                disabled={cannotFinalise}><Check size={14}/> Mark report final</button>
            </div>}
            {selected.isFresh === false && (
              <div className="report-fallback-notice" role="status">
                <CircleAlert size={15} />
                <span>This snapshot is stale: the assessment or organisation profile has changed since it was generated. Generate a new snapshot before finalising.</span>
              </div>
            )}

            {(selected.sections.generatedWithFallback || selected.model === 'deterministic-fallback') && (
              <div className="report-fallback-notice" role="status">
                <CircleAlert size={15} />
                <span>
                  AI synthesis was unavailable when this report was generated. Every statement
                  was assembled directly from persisted assessment records instead.
                  {!!selected.sections.modelAttempts?.length && (
                    <>
                      {' '}Tried: {selected.sections.modelAttempts.map((attempt) => `${attempt.model}${attempt.error ? ` (${attempt.error})` : ''}`).join('; ')}.
                    </>
                  )}
                </span>
              </div>
            )}

            <nav className="pack-outline" aria-label="Report sections">
              <strong>Review the detail</strong>
              <button className="text-button" type="button" onClick={() => toggleOutline(true)}>Expand all</button>
              <button className="text-button" type="button" onClick={() => toggleOutline(false)}>Collapse all</button>
            </nav>
            <ReportChapter id="summary" label="Executive summary and recommendations" meta={countLabel(recommendations.length, 'recommendation')}>
              <section className="report-section executive-summary">
                <h2>Executive summary</h2>
                {decisionPack && <p className="report-appendix-meta">{decisionPack.confidence} confidence · {decisionPack.recommendation}</p>}
                <DraftStatus {...narrativeDraft} />
                {editingNarrative && selected.status==='draft' && canGenerate ? (
                  <div style={{ marginTop: '0.8rem', display: 'grid', gap: '8px' }}>
                    <textarea
                      value={editedSummary}
                      aria-label="Executive summary"
                      maxLength={12000}
                      disabled={savingEdits || selected.status !== 'draft'}
                      onChange={(e) => setEditedSummary(e.target.value)}
                      rows={6}
                      style={{ width: '100%', padding: '10px', fontSize: '13px', lineHeight: '1.6', borderRadius: '4px', border: '1px solid var(--line)' }}
                    />
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={savingEdits || narrativeDraft.conflict || !editedSummary.trim()}
                        onClick={() => void saveReportEdits()}
                      >
                        {savingEdits ? 'Saving…' : 'Save summary edits'}
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => { narrativeDraft.discard(); setEditingText(false) }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="report-lead">{selected.sections.executiveSummary}</p>
                )}
                {decisionPack && (
                  <details className="pack-record">
                    <summary>Recorded recommendation and calculation notes</summary>
                    {!selected.sections.executiveSummary.includes(decisionPack.rationale) && <p>{decisionPack.rationale}</p>}
                    <p>{decisionPack.solutionPathway}</p>
                    <ul>{decisionPack.provenance.map((text, index) => <li key={index}>{text}</li>)}</ul>
                    <p>
                      Annual value {formatOutcome(decisionPack.quantifiedOutcome.annualValueLow, decisionPack.quantifiedOutcome.annualValueBase, decisionPack.quantifiedOutcome.annualValueHigh, decisionPack.quantifiedOutcome.currency)} ·
                      Investment {formatOutcome(decisionPack.quantifiedOutcome.investmentLow, decisionPack.quantifiedOutcome.investmentBase, decisionPack.quantifiedOutcome.investmentHigh, decisionPack.quantifiedOutcome.currency)} ·
                      Payback {formatOutcome(decisionPack.quantifiedOutcome.paybackMonthsLow, decisionPack.quantifiedOutcome.paybackMonthsBase, decisionPack.quantifiedOutcome.paybackMonthsHigh, '', ' months')}
                    </p>
                  </details>
                )}
              </section>
              <section className="report-section report-opportunities">
                <h2>Recommendations</h2>
                <div className="report-opportunity-list">
                  {recommendations.map((item, index) => (
                    <div key={`${item.title}-${index}`}>
                      <span className="report-rank">{index + 1}</span>
                      <span>
                        <small>{item.confidence} confidence</small>
                        <strong>{item.title}</strong>
                        <p>{item.rationale}</p>
                      </span>
                      <details className="report-evidence-count">
                        <summary>{item.evidence.length} supporting notes</summary>
                        {item.evidence.map((text,i)=><p key={i}>{displayRecordText(text)}</p>)}
                      </details>
                    </div>
                  ))}
                </div>
              </section>
            </ReportChapter>
            {decisionPack &&
              <ReportChapter id="actions" label="Decisions and next actions" meta={countLabel(decisionPack.preparationTasks.length, 'task')}>
                  <section className="report-section report-decision-pack">
                    <div className="report-pack-grid">
                      <div><h3>Decisions requested</h3><ol>{(decisionAsks.length ? decisionAsks.map((item) => item.ask) : decisionPack.decisionAsks).map((ask, index) => {
                        const record = decisionAsks[index]
                        return <li key={record?.id ?? index}>{ask}{record && <><input defaultValue={record.ownerLabel} placeholder="Owner" onBlur={(event) => void updateDecisionAsk(record, { ownerLabel: event.currentTarget.value })} aria-label={`Decision ask owner: ${ask}`} /><select value={record.status} onChange={(event) => void updateDecisionAsk(record, { status: event.target.value as DecisionAsk['status'] })} aria-label={`Decision ask status: ${ask}`}><option value="open">Open</option><option value="decided">Decided</option><option value="deferred">Deferred</option><option value="cancelled">Cancelled</option></select><input type="date" defaultValue={record.dueDate ?? ''} onBlur={(event) => void updateDecisionAsk(record, { dueDate: event.currentTarget.value || null })} aria-label={`Decision ask due date: ${ask}`} /></>}</li>
                      })}</ol></div>
                      <div><h3>Preparation checklist</h3><ul>{(preparationTasks.length ? preparationTasks : decisionPack.preparationTasks).length ? (preparationTasks.length ? preparationTasks.map((item) => <li key={item.id}><strong>{item.task}</strong> <small><input defaultValue={item.ownerLabel} placeholder="Owner" onBlur={(event) => void updatePreparationTask(item, { ownerLabel: event.currentTarget.value })} aria-label={`Preparation task owner: ${item.task}`} /> · <select value={item.status} onChange={(event) => void updatePreparationTask(item, { status: event.target.value as PreparationTask['status'] })} aria-label={`Preparation task status: ${item.task}`}><option value="open">Open</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="complete">Complete</option><option value="cancelled">Cancelled</option></select> · <input type="date" defaultValue={item.dueDate ?? ''} onBlur={(event) => void updatePreparationTask(item, { dueDate: event.currentTarget.value || null })} aria-label={`Preparation task due date: ${item.task}`} /></small></li>) : decisionPack.preparationTasks.map((item) => <li key={`${item.task}-${item.owner}`}><strong>{item.task}</strong> <small>{displayOwner(item.owner)} · {item.status} · {item.dueDate || 'Due date to assign'}</small></li>)) : <li>No preparation tasks are recorded.</li>}</ul></div>
                      {!!additionalActions.length && <div><h3>Other actions</h3><ul>{additionalActions.map(action => <li key={action}>{action}</li>)}</ul></div>}
                    </div>
                  </section>
              </ReportChapter>
            }
            <ReportChapter id="risks" label="Risks and outstanding questions" meta={countLabel(materialRisks.length || risks.length, 'risk')}>
              <section className="report-section report-decisions">
                <div>
                  <h3>Material risks</h3>
                  {materialRisks.length ? (
                    <ol>
                      {materialRisks.map((risk) => (
                        <li key={risk.id}><strong>{risk.title}</strong> <small>{risk.severity} severity · {risk.likelihood} likelihood</small><p>{displayRecordText(risk.description)} <strong>Impact:</strong> {risk.impact} <strong>Mitigation:</strong> {risk.mitigation}</p></li>
                      ))}
                    </ol>
                  ) : risks.length ? (
                    <ol>
                      {risks.map((risk) => <li key={risk}>{displayRecordText(risk)}</li>)}
                    </ol>
                  ) : <p>No risks were asserted by the available evidence.</p>}
                  {!!decisionPack?.risksControls.length && <details className="pack-record">
                    <summary>Proposed controls</summary>
                    <ul>{decisionPack.risksControls.map((item, index) =>
                      <li key={index}><strong>{item.risk}</strong> {item.control || 'To confirm'}</li>)}</ul>
                  </details>}
                </div>
                <div>
                  <h3>Questions before approval</h3>
                  {nextQuestions.length ? (
                    <ol>
                      {nextQuestions.map((question) => (
                        <li key={question}>{question}</li>
                      ))}
                    </ol>
                  ) : <p>No further questions were generated.</p>}
                </div>
              </section>
            </ReportChapter>
            {reportContext && (
              <>
                {!!reportContext.valueRanges.length &&
                  <ReportChapter id="trails" label="Case decision trails" meta={countLabel(reportContext.valueRanges.length, 'case')}>
                      <section className="report-section">
                        <h2>From business problem to investment decision</h2>
                        <p className="report-lead">Inspect each stage of the recorded case. References lead to the evidence appendix.</p>
                        <ReportTrails key={selected.id} context={reportContext} />
                      </section>
                  </ReportChapter>
                }
                <ReportCharts context={reportContext}/>
                <ReportChapter id="finance" label="Financial model and cash flow" meta={countLabel(reportContext.valueRanges.filter(row => !excludedFromInvestment(row)).length, 'active case')}>
                  <section className="report-section report-cashflow-section">
                    <h2>Cash flow after costs</h2>
                    <p className="report-lead">
                      Projections calculated from recorded financial assumptions, grouped by currency.
                    </p>
                    <InvestmentOutlook key={selected.id+':'+selected.version} items={reportContext.valueRanges} disputes={reportContext.financialDisputes} />
                  </section>
                  <section className="report-section report-value-ranges">
                    <h2>Recorded assumptions and ranges</h2>
                    {reportContext.valueRanges.length ? (
                      <div className="report-ledger">
                        {reportContext.valueRanges.map((range, index) => (
                          <div key={range.id ?? index} className="report-ledger-row">
                            <span><strong>{range.title}</strong><small>{excludedFromInvestment(range) ? 'Excluded from active funding · ' : ''}{range.valueConfidence} confidence · {range.valueValidated ? 'validated' : 'not yet validated'}</small></span>
                            <span>Gross annual benefit {formatOutcome(range.annualValueLow, range.annualValueBase ?? (range.annualValueLow == null && range.annualValueHigh == null ? range.annualValue : null), range.annualValueHigh, range.currency, '/yr')}
                              {range.calculation && <small>First year net return {formatOutcome(range.calculation.netValueRange.low, range.calculation.netValueRange.base, range.calculation.netValueRange.high, range.currency)}</small>}
                              {range.calculation?.financialModel && <small>Adoption {range.calculation.financialModel.adoptionRate == null ? 'unknown' : `${range.calculation.financialModel.adoptionRate * 100}%`} · benefit allocation {range.calculation.financialModel.benefitAllocation == null ? 'unknown' : `${range.calculation.financialModel.benefitAllocation * 100}%`} · annual operating cost {range.calculation.financialModel.annualRecurringCost ?? 'unknown'} {range.currency} · benefit delay {range.calculation.financialModel.monthsBeforeBenefits ?? 'unknown'} months</small>}
                            </span>
                            <span>{range.validationCoverage ? `${range.validationCoverage.confirmed}/${range.validationCoverage.total} validations confirmed` : range.paybackMonths !== null ? `${range.paybackMonths} mo payback` : 'Payback unknown'}<small>{range.valueSource || 'Source not recorded'}{range.valueFormula ? ` · ${range.valueFormula}` : ''}</small></span>
                          </div>
                        ))}
                      </div>
                    ) : <p>No opportunity yet has a quantified value.</p>}
                  </section>
                  <section className="report-section report-portfolio-matrix-section">
                    <h2>Business value and implementation feasibility</h2>
                    {reportContext ? <PortfolioMatrix key={selected.id} context={reportContext} /> : <p>Opportunity scores are unavailable for this report.</p>}
                  </section>
                </ReportChapter>
                <ReportChapter id="technical" label="Solution options, design and licensing">
                  <section className="report-section report-solution-detail">
                    <h2>Solution design and controls</h2>
                    <p className="report-lead">
                      Recorded solution details with indicative comparisons and diagrams generated from this snapshot. Proposed designs require technical review.
                    </p>
                    {reportContext.solutionDetail.length || reportContext.valueRanges.length ? (
                      <div className="report-solution-list">
                        {reportContext.solutionDetail.map((detail, index) => (
                          <TechnicalBlueprintCard key={detail.id ?? index} detail={detail} baseline={reportContext.baseline} />
                        ))}
                        {reportContext.valueRanges.filter(item => item.id && !reportContext.solutionDetail.some(detail => detail.id === item.id)).map(item => (
                          <article className="report-solution-blueprint" key={item.id}>
                            <h3>{item.title}</h3>
                            <p>No recorded solution. The following alternatives require review.</p>
                            <ProcessDiagrams item={item} profile={reportContext.baseline} report />
                          </article>
                        ))}
                      </div>
                    ) : <p>No cases recorded for comparison.</p>}
                  </section>
                </ReportChapter>
                <ReportChapter id="delivery" label="Delivery roadmap and pilot results" meta={countLabel(reportContext.roadmapSummary.length, 'initiative')}>
                  <section className="report-section report-pilot-metrics-section">
                    <h2>Delivery timeline and measured pilot outcomes</h2>
                    <p className="report-lead">
                        Compare the recorded baseline and target with results for each pilot period.
                    </p>
                    <Programme initiatives={reportContext.roadmapSummary} pilots={reportContext.pilots} sources={sourceArtifacts} evidence={reportContext.evidenceAppendix}/>
                    {!reportContext.pilots?.length&&<PilotSuccessMetricsScorecard items={reportContext.roadmapSummary} />}
                  </section>
                  <section className="report-section report-roadmap">
                    <h2>Milestone sequence and readiness</h2>
                    {reportContext.roadmapSummary.length ? (
                      <div className="report-ledger">
                        {reportContext.roadmapSummary.map((item) => (
                          <div key={item.id} className="report-ledger-row">
                            <span><strong>{item.title}</strong><small>#{item.sequence} · {item.stage.replaceAll('_', ' ') || 'Stage not set'}</small></span>
                            <span>{item.status.replaceAll('_', ' ')}{item.targetDate ? ` · ${item.targetDate}` : ' · No target date'}</span>
                            <span>{item.ownerAssigned ? 'Owner assigned' : 'No owner assigned'} · {item.successMeasures.length ? `${item.successMeasures.length} measures` : 'No measures'}</span>
                          </div>
                        ))}
                      </div>
                    ) : <p>No roadmap initiatives have been recorded yet.</p>}
                  </section>
                </ReportChapter>
                <ReportChapter id="history" label="Governance and readiness" meta={countLabel(reportContext.governanceDecisions?.length ?? 0, 'decision')}>
                  <section className="report-section report-signoff-section">
                    <h2>Leadership decisions</h2>
                    {reportContext.governanceDecisions === undefined ?
                      <p>Governance history is unavailable for this snapshot.</p> :
                      reportContext.governanceDecisions.length ?
                        reportContext.governanceDecisions.map(record => <div key={record.id}>
                          <strong>{record.opportunityId
                            ? reportContext.valueRanges.find(row => row.id === record.opportunityId)?.title || 'Case unavailable'
                            : 'Assessment decision'}</strong>
                          <GovernanceHistory decisions={[record]} />
                        </div>) : <p>No governance decisions on record at generation time.</p>}
                  </section>
                  {reportContext.decisionReadiness && (
                    <section className="report-section report-readiness">
                      <h2>What must be true before approval</h2>
                      <div className="report-ledger">
                        {reportContext.decisionReadiness.gates.map((gate) => (
                          <div key={gate.id} className="report-ledger-row">
                            <span><strong>{gate.passed ? '✓' : '!'}</strong><small>{gate.label}</small></span>
                            <span>{gate.detail}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                  <section className="report-section report-decisions-log">
                    <h2>Decision notes from validation records</h2>
                    {reportContext.decisions.length ? (
                      <ol>
                        {reportContext.decisions.map((decision, index) => (
                          <li key={`${decision.question}-${index}`}>
                            <strong>{decision.question}:</strong> {decision.response} ({decision.outcome})
                          </li>
                        ))}
                      </ol>
                    ) : <p>No decision notes recorded.</p>}
                  </section>
                </ReportChapter>
                <ReportChapter id="evidence" label="Evidence, sources and notes" meta={countLabel(reportContext.evidenceAppendix.length, 'record')}>
                  <section className="report-section report-evidence-appendix">
                    <h2>Evidence register</h2>
                    {reportContext.evidenceAppendix.length ? (
                      <EvidenceAppendix context={reportContext} />
                    ) : <p>No evidence has been recorded for this assessment yet.</p>}
                    {sourceArtifacts.length > 0 && (
                      <div className="report-source-register">
                        <h3>Source register</h3>
                        <ul>{sourceArtifacts.map((artifact) => (
                          <li key={artifact.id}><strong>{artifact.title}</strong> <small>{artifact.kind.replaceAll('_', ' ')} · v{artifact.version ?? '—'}{artifact.uri ? ` · ${artifact.uri}` : ''}</small></li>
                        ))}</ul>
                      </div>
                    )}
                    {collaborationNotes.length > 0 && (
                      <div className="report-source-register">
                        <h3>Collaboration notes</h3>
                        <ul>{collaborationNotes.map((note, index) => <li key={`${note.body}-${index}`}><strong>{note.status}</strong> · {note.body}</li>)}</ul>
                      </div>
                    )}
                  </section>
                </ReportChapter>
                <ReportChapter id="baseline" label="Organisation and scope">
                  <section className="report-section report-baseline">
                    <h2>Organisation at the time of review</h2>
                    <p className="report-lead">
                      {reportContext.baseline.profileSummary || 'No organisation profile summary has been recorded yet.'}
                    </p>
                    <div className="report-finding-band">
                      <div><strong>{formatMaturity(reportContext.baseline.aiMaturity)}</strong><span>AI maturity</span></div>
                      <div><strong>{formatMaturity(reportContext.baseline.dataMaturity)}</strong><span>Data maturity</span></div>
                      <div><strong>{formatMaturity(reportContext.baseline.automationMaturity)}</strong><span>Automation maturity</span></div>
                      <div><strong>{formatMaturity(reportContext.baseline.governanceMaturity)}</strong><span>Governance maturity</span></div>
                    </div>
                    {reportContext.baseline.strategicPriorities.length > 0 && (
                      <p className="report-appendix-meta">
                        Strategic priorities: {reportContext.baseline.strategicPriorities.join(', ')}
                      </p>
                    )}
                    {reportContext.baseline.businessConstraints.length > 0 && (
                      <p className="report-appendix-meta">
                        Constraints: {reportContext.baseline.businessConstraints.join(', ')}
                      </p>
                    )}
                    {(reportContext.baseline.operatingModel || reportContext.baseline.technologyLandscape) && (
                      <p className="report-appendix-meta">
                        {reportContext.baseline.operatingModel && `Operating model: ${reportContext.baseline.operatingModel}. `}
                        {reportContext.baseline.technologyLandscape && `Technology landscape: ${reportContext.baseline.technologyLandscape}.`}
                      </p>
                    )}
                    {Object.keys(microsoftContext).length > 0 && (
                      <p className="report-appendix-meta">
                        Microsoft context: {Object.entries(microsoftContext).map(([key, value]) => `${key}: ${String(value)}`).join(' · ')}
                      </p>
                    )}
                  </section>
                </ReportChapter>
              </>
            )}
          </article>
        ) : (
          <section className="shared-report-placeholder">
            <FileText size={24} />
            <h2>Build the report from shared evidence</h2>
            <p>
              Reports are snapshots of the assessment at a point in time. They
              record the source version, model route, author and publication
              state so leaders can see what supports each recommendation.
            </p>
          </section>
        )}
      </div>

      {selected && (
        <div className="report-command-bar">
          <span>
            {selected.status === 'final' ? <Check size={14} /> : <i />}
            {selected.status === 'final'
              ? 'Final report'
              : 'Draft awaiting human approval'}
          </span>
          {selected.status === 'draft' && canGenerate && selected.isFresh !== false && (
            <button className="secondary-button" disabled={cannotFinalise} onClick={() => void finaliseReport()}>
              Mark final
            </button>
          )}
          <button className="secondary-button" disabled={narrativeDraft.dirty} onClick={()=>window.print()}>Print</button>
          <button className="primary-button" onClick={() => document.querySelector<HTMLSelectElement>('#pack-download select')?.focus()}>
            <Download size={15} /> Export options
          </button>
        </div>
      )}
    </div>
  )
}

function TechnicalBlueprintCard({ detail, baseline }: { detail: ReportSolutionDetail; baseline: ReportContext['baseline'] }) {
  const sections = [
    ['Architecture', detail.solutionArchitecture],
    ['Rationale', unmarkedRationale(detail)],
    ['Prerequisites', detail.solutionPrerequisites.join('\n')],
    ['Controls', detail.solutionControls.join('\n')],
    ['Licensing', detail.licensingConsiderations],
    ['Implementation', detail.implementationConsiderations],
    ['Pilot plan', detail.pilotPlan],
    ['Leadership rationale', detail.leadershipRationale],
  ]
  return <article className="report-solution-blueprint">
    <header><h3>{detail.title}</h3><p>{detail.microsoftProducts.join(', ') || 'Products to confirm'} · {detail.solutionConfidence} confidence</p></header>
    <ProcessDiagrams item={detail} activities={detail.activities} profile={baseline} report />
    {sections.map(([label, content]) => <section key={label} className="blueprint-section"><h4>{label}</h4><p style={{ whiteSpace: 'pre-line' }}>{content || `Capture and review the ${label.toLowerCase()} for this opportunity.`}</p></section>)}
  </article>
}


function PilotSuccessMetricsScorecard({ items }: { items: ReportContext['roadmapSummary'] }) {
  return (
    <div>
      {items.map((item) => (
        <section key={item.id}>
          <h3>{item.title}</h3>
          <p>{item.status} · {item.targetDate || 'Target date to confirm'}</p>
          {item.successMeasures.length
            ? <ul>{item.successMeasures.map((measure) => <li key={measure}>{measure}</li>)}</ul>
            : <p>Record the baseline, target, measurement period and source before evaluating the pilot.</p>}
        </section>
      ))}
      {!items.length && <p>Agree a pilot and record its baseline, target and measurement method.</p>}
    </div>
  )
}
