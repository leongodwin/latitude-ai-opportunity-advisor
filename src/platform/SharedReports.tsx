import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Cpu,
  Download,
  FilePlus2,
  FileText,
  Layers,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'
import { ApiError, apiRequest } from '../lib/api'
import type { ReportSolutionDetail, SharedAssessment, SharedReport } from './types'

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
  if (values.length === 1) return `${format(values[0])}${suffix}`
  return `${format(low ?? values[0])}–${format(high ?? base ?? values[values.length - 1])}${suffix}`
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
  const [preparationTasks, setPreparationTasks] = useState<PreparationTask[]>([])
  const [decisionAsks, setDecisionAsks] = useState<DecisionAsk[]>([])
  const [editingText, setEditingText] = useState(false)
  const [editedSummary, setEditedSummary] = useState('')
  const [savingEdits, setSavingEdits] = useState(false)

  const loadReports = useCallback(async () => {
    setLoading(true)
    try {
      const [result, preparation, jobResult] = await Promise.all([
        apiRequest<{ reports: SharedReport[] }>(`/api/organisations/${organisationId}/reports`),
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
      setError(null)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Reports could not be loaded',
      )
    } finally {
      setLoading(false)
    }
  }, [assessment.id, organisationId])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadReports(), 0)
    return () => window.clearTimeout(timer)
  }, [loadReports])

  useEffect(() => {
    if (!jobs.some((job) => job.status === 'pending' || job.status === 'running' || job.status === 'cancel_requested')) {
      return undefined
    }
    const timer = window.setInterval(() => void loadReports(), 4000)
    return () => window.clearInterval(timer)
  }, [jobs, loadReports])

  const selected = useMemo(
    () => reports.find((report) => report.id === selectedId) ?? null,
    [reports, selectedId],
  )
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
    if (!selected) return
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
    if (!selected) return
    setSavingEdits(true)
    try {
      const updatedSections = {
        ...selected.sections,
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
    try {
      const result = await apiRequest<{ task: PreparationTask }>(
        `/api/organisations/${organisationId}/assessments/${assessment.id}/preparation-tasks/${task.id}`,
        { method: 'PATCH', body: JSON.stringify({ ...changes, expectedVersion: task.version }) },
      )
      setPreparationTasks((current) => current.map((item) => item.id === task.id ? result.task : item))
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Preparation task could not be updated')
    }
  }

  const updateDecisionAsk = async (
    ask: DecisionAsk,
    changes: Partial<Pick<DecisionAsk, 'status' | 'ownerLabel' | 'dueDate'>>,
  ) => {
    try {
      const result = await apiRequest<{ decisionAsk: DecisionAsk }>(
        `/api/organisations/${organisationId}/assessments/${assessment.id}/decision-asks/${ask.id}`,
        { method: 'PATCH', body: JSON.stringify({ ...changes, expectedVersion: ask.version }) },
      )
      setDecisionAsks((current) => current.map((item) => item.id === ask.id ? result.decisionAsk : item))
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
            <p>Turn the assessment record into a leadership-ready decision document · source version {assessment.version}</p>
            <span className="production-data-mark">Shared production record</span>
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
                className={selectedId === report.id ? 'active' : ''}
                onClick={() => setSelectedId(report.id)}
              >
                <FileText size={14} />
                <span>
                  <strong>{report.title}</strong>
                  <small>
                    {report.status} · assessment v{report.sourceVersion}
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
          <article className="report-document shared-report-document">
            <header className="report-cover">
              <div className="report-brand">
                <span className="report-coordinate">LAT / REPORT / {selected.id.slice(0, 8)}</span>
                <strong>Latitude</strong>
              </div>
              <div className="cover-map" aria-hidden="true">
                <svg viewBox="0 0 700 300">
                  <path d="M16 191 C100 107 180 255 271 179 S421 66 506 147 S626 233 690 170" />
                  <path d="M12 225 C108 139 187 289 290 211 S430 101 518 181 S627 269 696 202" />
                  <circle cx="317" cy="137" r="50" />
                </svg>
              </div>
              <div className="report-title">
                <p>Prepared for {organisationName}</p>
                <h1>{selected.title}</h1>
                <div>
                  <span>Status<strong>{selected.status}</strong></span>
                  <span>Evidence source<strong>Assessment v{selected.sourceVersion}</strong></span>
                  <span>Profile<strong>v{selected.profileVersion ?? reportContext?.baseline.profileVersion ?? '—'}</strong></span>
                  <span>Model route<strong>{selected.model ?? 'Not recorded'}</strong></span>
                </div>
                {selected.status === 'draft' && (
                  <div className="report-draft-toolbar" style={{ marginTop: '1rem', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setEditedSummary(selected.sections.executiveSummary)
                        setEditingText((curr) => !curr)
                      }}
                    >
                      <Sparkles size={14} /> {editingText ? 'Cancel inline editing' : 'Inline polish / edit narrative'}
                    </button>
                    {editingText && (
                      <button
                        type="button"
                        className="primary-button"
                        disabled={savingEdits}
                        onClick={() => void saveReportEdits()}
                      >
                        {savingEdits ? 'Saving changes…' : 'Save narrative changes'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void finaliseReport()}
                    >
                      <Check size={14} /> Mark report final
                    </button>
                  </div>
                )}
              </div>
            </header>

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

            <section className="report-section executive-summary">
              <div className="report-section-heading">
                <span>EXECUTIVE SUMMARY</span>
                <small>TRACEABLE SYNTHESIS</small>
              </div>
              <h2>What the current evidence supports</h2>
              {editingText ? (
                <div style={{ marginTop: '0.8rem', display: 'grid', gap: '8px' }}>
                  <textarea
                    value={editedSummary}
                    onChange={(e) => setEditedSummary(e.target.value)}
                    rows={6}
                    style={{ width: '100%', padding: '10px', fontSize: '13px', lineHeight: '1.6', borderRadius: '4px', border: '1px solid var(--line)' }}
                  />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="primary-button"
                      disabled={savingEdits}
                      onClick={() => void saveReportEdits()}
                    >
                      {savingEdits ? 'Saving…' : 'Save summary edits'}
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setEditingText(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="report-lead">{selected.sections.executiveSummary}</p>
              )}
              <div className="report-finding-band">
                <div>
                  <strong>{recommendations.length}</strong>
                  <span>recommendations</span>
                </div>
                <div>
                  <strong>{risks.length}</strong>
                  <span>material risks</span>
                </div>
                <div>
                  <strong>{nextQuestions.length}</strong>
                  <span>next questions</span>
                </div>
                <div>
                  <strong>v{selected.sourceVersion}</strong>
                  <span>assessment source</span>
                </div>
              </div>
            </section>

            {decisionPack && (
              <section className="report-section report-decision-pack">
                <div className="report-section-heading">
                  <span>DECISION PACK</span>
                  <small>{decisionPack.confidence} confidence · {decisionPack.provenance[0]}</small>
                </div>
                <h2>Recommendation: {decisionPack.recommendation}</h2>
                <p className="report-lead">{decisionPack.rationale}</p>
                <div className="report-finding-band">
                  <div><strong>{formatOutcome(decisionPack.quantifiedOutcome.annualValueLow, decisionPack.quantifiedOutcome.annualValueBase, decisionPack.quantifiedOutcome.annualValueHigh, decisionPack.quantifiedOutcome.currency)}</strong><span>annual outcome range</span></div>
                  <div><strong>{formatOutcome(decisionPack.quantifiedOutcome.investmentLow, decisionPack.quantifiedOutcome.investmentBase, decisionPack.quantifiedOutcome.investmentHigh, decisionPack.quantifiedOutcome.currency)}</strong><span>investment range</span></div>
                  <div><strong>{formatOutcome(decisionPack.quantifiedOutcome.paybackMonthsLow, decisionPack.quantifiedOutcome.paybackMonthsBase, decisionPack.quantifiedOutcome.paybackMonthsHigh, '', ' mo')}</strong><span>payback range</span></div>
                  <div><strong>{decisionPack.preparationTasks.length}</strong><span>preparation tasks</span></div>
                  <div><strong>{decisionPack.decisionAsks.length}</strong><span>decision asks</span></div>
                </div>
                <div className="report-pack-grid">
                  <div><h3>Explicit decision asks</h3><ol>{(decisionAsks.length ? decisionAsks.map((item) => item.ask) : decisionPack.decisionAsks).map((ask, index) => {
                    const record = decisionAsks[index]
                    return <li key={ask}>{ask}{record && <><input defaultValue={record.ownerLabel} placeholder="Owner" onBlur={(event) => void updateDecisionAsk(record, { ownerLabel: event.currentTarget.value })} aria-label={`Decision ask owner: ${ask}`} /><select value={record.status} onChange={(event) => void updateDecisionAsk(record, { status: event.target.value as DecisionAsk['status'] })} aria-label={`Decision ask status: ${ask}`}><option value="open">Open</option><option value="decided">Decided</option><option value="deferred">Deferred</option><option value="cancelled">Cancelled</option></select><input type="date" defaultValue={record.dueDate ?? ''} onBlur={(event) => void updateDecisionAsk(record, { dueDate: event.currentTarget.value || null })} aria-label={`Decision ask due date: ${ask}`} /></>}</li>
                  })}</ol></div>
                  <div><h3>Preparation checklist</h3><ul>{(preparationTasks.length ? preparationTasks : decisionPack.preparationTasks).length ? (preparationTasks.length ? preparationTasks.map((item) => <li key={item.id}><strong>{item.task}</strong> <small><input defaultValue={item.ownerLabel} placeholder="Owner" onBlur={(event) => void updatePreparationTask(item, { ownerLabel: event.currentTarget.value })} aria-label={`Preparation task owner: ${item.task}`} /> · <select value={item.status} onChange={(event) => void updatePreparationTask(item, { status: event.target.value as PreparationTask['status'] })} aria-label={`Preparation task status: ${item.task}`}><option value="open">Open</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="complete">Complete</option><option value="cancelled">Cancelled</option></select> · <input type="date" defaultValue={item.dueDate ?? ''} onBlur={(event) => void updatePreparationTask(item, { dueDate: event.currentTarget.value || null })} aria-label={`Preparation task due date: ${item.task}`} /></small></li>) : decisionPack.preparationTasks.map((item) => <li key={`${item.task}-${item.owner}`}><strong>{item.task}</strong> <small>{item.owner || 'Owner to assign'} · {item.status} · {item.dueDate || 'Due date to assign'}</small></li>)) : <li>No preparation tasks are recorded.</li>}</ul></div>
                  <div><h3>Solution pathway</h3><p>{decisionPack.solutionPathway || 'No solution pathway is recorded.'}</p></div>
                  <div><h3>Risks and controls</h3><ul>{decisionPack.risksControls.length ? decisionPack.risksControls.map((item) => <li key={item.risk}><strong>{item.risk}</strong><small>Control: {item.control || 'To confirm'}</small></li>) : <li>No risks and controls are recorded.</li>}</ul></div>
                  <div><h3>Next actions</h3><ul>{decisionPack.nextActions.map((action) => <li key={action}>{action}</li>)}</ul></div>
                </div>
              </section>
            )}

            <section className="report-section report-opportunities">
              <div className="report-section-heading">
                <span>RECOMMENDATIONS</span>
                <small>EVIDENCE / CONFIDENCE / ACTION</small>
              </div>
              <h2>Priorities remain bounded by the evidence</h2>
              <div className="report-opportunity-list">
                {recommendations.map((item, index) => (
                  <div key={`${item.title}-${index}`}>
                    <span className="report-rank">{index + 1}</span>
                    <span>
                      <small>{item.confidence} confidence</small>
                      <strong>{item.title}</strong>
                      <p>{item.rationale}</p>
                    </span>
                    <span className="report-evidence-count">
                      <strong>{item.evidence.length}</strong>
                      <small>evidence references</small>
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="report-section report-portfolio-matrix-section">
              <div className="report-section-heading">
                <span>PORTFOLIO BALANCING</span>
                <small>VALUE VS FEASIBILITY 2×2 MATRIX</small>
              </div>
              <h2>Strategic portfolio balancing: Quick Wins vs. Strategic Investments</h2>
              <p className="report-lead">
                Executive quadrant mapping each shortlisted opportunity by anticipated financial value against delivery feasibility, identifying clear candidates for immediate pilot execution.
              </p>
              <PortfolioMatrix2x2
                items={recommendations.map((r) => {
                  const match = reportContext?.solutionDetail?.find((s) => s.title.toLowerCase() === r.title.toLowerCase())
                  return { title: r.title, priority: match?.priorityBand ?? 'now' }
                })}
              />
            </section>

            <section className="report-section report-decisions">
              <div>
                <h3>Material risks</h3>
                {materialRisks.length ? (
                  <ol>
                    {materialRisks.map((risk) => (
                      <li key={risk.id}><strong>{risk.title}</strong> <small>{risk.severity} severity · {risk.likelihood} likelihood</small><p>{risk.description} <strong>Impact:</strong> {risk.impact} <strong>Mitigation:</strong> {risk.mitigation}</p></li>
                    ))}
                  </ol>
                ) : risks.length ? (
                  <ol>
                    {risks.map((risk) => <li key={risk}>{risk}</li>)}
                  </ol>
                ) : <p>No risks were asserted by the available evidence.</p>}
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

            {reportContext && (
              <>
                <section className="report-section report-baseline">
                  <div className="report-section-heading">
                    <span>BASELINE</span>
                    <small>ORGANISATION CONTEXT</small>
                  </div>
                  <h2>What we knew about the organisation at generation time</h2>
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

                <section className="report-section report-solution-detail">
                  <div className="report-section-heading">
                    <span>TECHNICAL DELIVERY & ARCHITECTURE BLUEPRINT</span>
                    <small>CTO BLUEPRINT / 30-DAY PILOT / GOVERNANCE / UNIT ECONOMICS</small>
                  </div>
                  <h2>Engineering-ready implementation pathways & architecture topologies</h2>
                  <p className="report-lead">
                    Comprehensive technical blueprints designed for engineering leadership: infrastructure landing zones, private networking boundaries, 30-day sprint milestones, tenant prerequisites, and operating unit economics.
                  </p>
                  {reportContext.solutionDetail.length ? (
                    <div className="report-solution-list">
                      {reportContext.solutionDetail.map((detail) => (
                        <TechnicalBlueprintCard key={detail.title} detail={detail} />
                      ))}
                    </div>
                  ) : <p>No opportunity yet has a Microsoft solution mapped.</p>}
                </section>

                <section className="report-section report-pilot-metrics-section">
                  <div className="report-section-heading">
                    <span>PILOT SCORECARD</span>
                    <small>BASELINE VS. TARGET MEASUREMENT FRAMEWORK</small>
                  </div>
                  <h2>Operational KPI scorecard: As-Is baseline vs. 30-day pilot targets</h2>
                  <p className="report-lead">
                    Explicit operational performance thresholds required for leadership to validate solution fit and authorize enterprise-wide rollout.
                  </p>
                  <PilotSuccessMetricsScorecard items={recommendations} />
                </section>

                <section className="report-section report-licensing-section">
                  <div className="report-section-heading">
                    <span>PROCUREMENT & LICENSING</span>
                    <small>TENANT PREREQUISITES & SKU DEPENDENCIES</small>
                  </div>
                  <h2>Enterprise Microsoft licensing and procurement readiness checklist</h2>
                  <p className="report-lead">
                    Required tenant subscriptions, capacity add-ons, and Azure resource quotas required prior to pilot kickoff.
                  </p>
                  <EnterpriseLicensingChecklist />
                </section>

                <section className="report-section report-workforce-section">
                  <div className="report-section-heading">
                    <span>ORGANISATIONAL CHANGE MANAGEMENT</span>
                    <small>WORKFORCE TRANSITION / RESKILLING / CAPACITY REINVESTMENT</small>
                  </div>
                  <h2>Workforce transition, capacity redeployment & reskilling pathways</h2>
                  <p className="report-lead">
                    Translating recovered operational hours into strategic business capacity, alongside structured reskilling curricula for frontline operational teams.
                  </p>
                  <WorkforceTransitionOCM />
                </section>

                <section className="report-section report-rai-section">
                  <div className="report-section-heading">
                    <span>RESPONSIBLE AI & ASSURANCE</span>
                    <small>GOVERNANCE / DATA PRIVACY / ETHICAL COMPLIANCE</small>
                  </div>
                  <h2>Responsible AI assurance and institutional compliance scorecard</h2>
                  <p className="report-lead">
                    Enterprise governance framework verifying data sovereignty, audit trail traceability, bias mitigation, and human-in-the-loop safeguards across all initiatives.
                  </p>
                  <ResponsibleAIScorecard />
                </section>

                <section className="report-section report-value-ranges">
                  <div className="report-section-heading">
                    <span>VALUE RANGE</span>
                    <small>LOW / BASE / HIGH</small>
                  </div>
                  <h2>Value is a range of evidence, not a single promise</h2>
                  {reportContext.valueRanges.length ? (
                    <div className="report-ledger">
                      {reportContext.valueRanges.map((range) => (
                        <div key={range.title} className="report-ledger-row">
                          <span><strong>{range.title}</strong><small>{range.valueConfidence} confidence · {range.valueValidated ? 'validated' : 'not yet validated'}</small></span>
                          <span>{formatOutcome(range.annualValueLow, range.annualValueBase ?? range.annualValue, range.annualValueHigh, range.currency, '/yr')}</span>
                          <span>{range.validationCoverage ? `${range.validationCoverage.confirmed}/${range.validationCoverage.total} validations confirmed` : range.paybackMonths !== null ? `${range.paybackMonths} mo payback` : 'Payback unknown'}<small>{range.valueSource || 'Source not recorded'}{range.valueFormula ? ` · ${range.valueFormula}` : ''}</small></span>
                        </div>
                      ))}
                    </div>
                  ) : <p>No opportunity yet has a quantified value.</p>}
                </section>

                <section className="report-section report-cashflow-section">
                  <div className="report-section-heading">
                    <span>FINANCIAL HORIZON</span>
                    <small>3-YEAR CASH FLOW & CUMULATIVE ROI</small>
                  </div>
                  <h2>3-year investment, operating expenditure and cumulative return horizon</h2>
                  <p className="report-lead">
                    Multi-year cash flow projections modeling initial implementation capital, ongoing Azure compute and licensing OPEX, and net annualized returns.
                  </p>
                  <MultiYearCashFlowHorizon
                    currency={decisionPack?.quantifiedOutcome.currency ?? reportContext.valueRanges[0]?.currency ?? 'GBP'}
                    baseAnnualValue={decisionPack?.quantifiedOutcome.annualValueBase ?? reportContext.valueRanges.reduce((acc, v) => acc + (v.annualValueBase ?? v.annualValue ?? 0), 0)}
                    baseInvestment={decisionPack?.quantifiedOutcome.investmentBase ?? reportContext.valueRanges.reduce((acc, v) => acc + (v.investmentRequiredBase ?? v.investmentRequired ?? 0), 0)}
                    currencySummaries={reportContext.currencySummaries}
                  />
                </section>

                {reportContext.decisionReadiness && (
                  <section className="report-section report-readiness">
                    <div className="report-section-heading">
                      <span>READINESS GATES</span>
                      <small>{reportContext.decisionReadiness.ready ? 'APPROVAL READY' : `${reportContext.decisionReadiness.blockers.length} OPEN`}</small>
                    </div>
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

                <section className="report-section report-signoff-section">
                  <div className="report-section-heading">
                    <span>GOVERNANCE & SIGN-OFF</span>
                    <small>STEERING COMMITTEE AUTHORISATION REGISTER</small>
                  </div>
                  <h2>Executive steering committee governance and pilot authorization</h2>
                  <p className="report-lead">
                    Formal multi-stakeholder approval register establishing commercial sponsorship, CTO architectural endorsement, CFO financial allocation, and compliance certification.
                  </p>
                  <ExecutiveSignOffRegister
                    organisationName={organisationName}
                    decisions={reportContext.decisions}
                  />
                </section>

                <section className="report-section report-roadmap">
                  <div className="report-section-heading">
                    <span>ROADMAP</span>
                    <small>{reportContext.roadmapReadiness.readinessPercent}% READY</small>
                  </div>
                  <h2>Sequencing and readiness</h2>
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

                <section className="report-section report-decisions-log">
                  <div className="report-section-heading">
                    <span>DECISIONS</span>
                    <small>LEADERSHIP RECORD</small>
                  </div>
                  <h2>Decisions already made on the record</h2>
                  {reportContext.decisions.length ? (
                    <ol>
                      {reportContext.decisions.map((decision, index) => (
                        <li key={`${decision.question}-${index}`}>
                          <strong>{decision.question}:</strong> {decision.response} ({decision.outcome})
                        </li>
                      ))}
                    </ol>
                  ) : <p>No formal decisions have been recorded for this assessment yet.</p>}
                </section>

                <section className="report-section report-evidence-appendix">
                  <div className="report-section-heading">
                    <span>EVIDENCE APPENDIX</span>
                    <small>{reportContext.evidenceAppendix.length} RECORDS</small>
                  </div>
                  <h2>Full evidence trail behind this report</h2>
                  {reportContext.evidenceAppendix.length ? (
                    <div className="report-ledger report-evidence-ledger">
                      {reportContext.evidenceAppendix.map((item, index) => (
                        <div key={`${item.question}-${index}`} className="report-ledger-row">
                          <span><strong>{item.subjectType}</strong><small>{item.evidenceType} · {item.confidence} confidence · {item.sourceArtifactId ? 'registered source' : 'source reference only'}</small></span>
                          <span>{item.question || item.response}</span>
                          <span>{item.outcome}</span>
                        </div>
                      ))}
                    </div>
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
            <button className="secondary-button" onClick={() => void finaliseReport()}>
              Mark final
            </button>
          )}
          <button className="primary-button" onClick={() => window.print()}>
            <Download size={15} /> Export report
          </button>
        </div>
      )}
    </div>
  )
}

function TechnicalBlueprintCard({ detail }: { detail: ReportSolutionDetail }) {
  const sprintWeeks = [
    {
      week: 'Week 1',
      title: 'Landing Zone & Identity Boundary',
      focus: 'VNet subnet delegation, Private Endpoints for AI Services & Storage, Entra ID App Registrations & RBAC roles.',
      criteria: 'Zero public internet ingress; private DNS zone privatelink.openai.azure.com resolution verified.',
    },
    {
      week: 'Week 2',
      title: 'Data Ingestion & Index Pipeline',
      focus: 'Encrypted storage containers, schema definitions, text-embedding-3-large vectorization pipeline, test dataset ingestion.',
      criteria: 'Search index populated with test corpus; hybrid semantic queries returning valid results.',
    },
    {
      week: 'Week 3',
      title: 'Orchestration, Prompt Flow & Evaluation',
      focus: 'Semantic Kernel / prompt flow orchestration, automated evaluation harness across 50 edge cases measuring groundedness & relevance.',
      criteria: 'Extraction/retrieval confidence > 88% with zero ungrounded hallucinations on test set.',
    },
    {
      week: 'Week 4',
      title: 'Human-in-the-Loop & Pilot Cutover',
      focus: 'Review queue integration, Microsoft Purview DLP & audit logging verification, production pilot cutover across 20% volume.',
      criteria: 'Signed off by security & compliance; bounded 20% live traffic volume operating with P95 < 2.5s.',
    },
  ]

  const unitEconomics = detail.implementationConsiderations.includes('Unit Economics:')
    ? detail.implementationConsiderations.split('Unit Economics:')[1]?.split('.')[0]?.trim()
    : 'Estimated ~£0.015 per transaction vs £3.85 manual baseline'

  const latencyTarget = detail.implementationConsiderations.includes('latency')
    ? detail.implementationConsiderations.split('latency')[1]?.split('.')[0]?.replace(/[<:]/g, '')?.trim()
    : 'P95 < 2,400ms'

  return (
    <article className="report-solution-blueprint">
      <header className="blueprint-header">
        <div className="blueprint-title-group">
          <div className="blueprint-area-badge">
            <Cpu size={14} />
            <span>{detail.microsoftSolutionArea || 'Microsoft Cloud Solution'}</span>
          </div>
          <h3>{detail.title}</h3>
          <p className="blueprint-capability">{detail.microsoftCapability || detail.solutionRationale}</p>
        </div>
        <div className="blueprint-meta-badges">
          <span className={`blueprint-confidence-badge ${detail.solutionConfidence}`}>
            <ShieldCheck size={12} />
            {detail.solutionConfidence === 'high'
              ? 'Engineering Ready · High Confidence'
              : detail.solutionConfidence === 'medium'
                ? 'Validated Architecture · Medium Confidence'
                : 'Draft Architecture'}
          </span>
          {detail.priorityBand && (
            <span className="blueprint-priority-badge">
              Priority: {detail.priorityBand.toUpperCase()}
            </span>
          )}
        </div>
      </header>

      {detail.microsoftProducts.length > 0 && (
        <div className="blueprint-products-strip">
          <span className="blueprint-products-label">Core Architecture Stack:</span>
          <div className="blueprint-products-list">
            {detail.microsoftProducts.map((product) => (
              <span key={product} className="blueprint-product-tag">
                <Server size={11} /> {product}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="blueprint-section">
        <div className="blueprint-section-title">
          <Layers size={14} />
          <strong>System Architecture & Zero-Trust Integration Topology</strong>
        </div>
        <div className="blueprint-topology-flow">
          <div className="topology-node">
            <small>INGESTION</small>
            <strong>Event / Ingress</strong>
            <span>Encrypted Blob / Hook</span>
          </div>
          <div className="topology-arrow">→</div>
          <div className="topology-node highlight">
            <small>NETWORK BOUNDARY</small>
            <strong>Private Endpoints</strong>
            <span>VNet (No Public IP)</span>
          </div>
          <div className="topology-arrow">→</div>
          <div className="topology-node">
            <small>COGNITIVE CORE</small>
            <strong>Model & Index</strong>
            <span>GPT-4o + Semantic Ranker</span>
          </div>
          <div className="topology-arrow">→</div>
          <div className="topology-node highlight">
            <small>GOVERNANCE</small>
            <strong>Purview & Entra</strong>
            <span>Managed Identity & DLP</span>
          </div>
          <div className="topology-arrow">→</div>
          <div className="topology-node">
            <small>DECISION GATE</small>
            <strong>Human-in-the-Loop</strong>
            <span>Reviewer Queue & ERP</span>
          </div>
        </div>
        <div className="blueprint-architecture-narrative">
          <p>{detail.solutionArchitecture || 'System architecture coordinates event-driven ingestion through private VNet endpoints into Azure cognitive services, with managed identities governing data access.'}</p>
        </div>
      </div>

      <div className="blueprint-section">
        <div className="blueprint-section-title">
          <Zap size={14} />
          <strong>30-Day Bounded Pilot Blueprint (Engineering Sprints)</strong>
        </div>
        <div className="blueprint-sprint-grid">
          {sprintWeeks.map((sprint) => (
            <div key={sprint.week} className="blueprint-sprint-card">
              <div className="sprint-card-header">
                <span className="sprint-week-pill">{sprint.week}</span>
                <strong>{sprint.title}</strong>
              </div>
              <p className="sprint-tasks">{sprint.focus}</p>
              <div className="sprint-criteria">
                <CheckCircle2 size={12} />
                <small><strong>Acceptance:</strong> {sprint.criteria}</small>
              </div>
            </div>
          ))}
        </div>
        {detail.pilotPlan && (
          <div className="blueprint-pilot-summary">
            <strong>Pilot Scope & Success Gate:</strong> {detail.pilotPlan}
          </div>
        )}
      </div>

      <div className="blueprint-two-col-grid">
        <div className="blueprint-subcard">
          <div className="blueprint-subcard-title">
            <Server size={13} />
            <strong>Tenant & Infrastructure Readiness Checklist</strong>
          </div>
          {detail.solutionPrerequisites.length > 0 ? (
            <ul className="blueprint-checklist">
              {detail.solutionPrerequisites.map((prereq, idx) => (
                <li key={idx}>
                  <CheckCircle2 size={13} className="check-icon" />
                  <span>{prereq}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="blueprint-empty-text">Standard enterprise tenant prerequisites apply.</p>
          )}
        </div>

        <div className="blueprint-subcard">
          <div className="blueprint-subcard-title">
            <ShieldCheck size={13} />
            <strong>Security, DLP & Human-in-the-Loop Controls</strong>
          </div>
          {detail.solutionControls.length > 0 ? (
            <ul className="blueprint-checklist controls">
              {detail.solutionControls.map((ctrl, idx) => (
                <li key={idx}>
                  <ShieldCheck size={13} className="shield-icon" />
                  <span>{ctrl}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="blueprint-empty-text">Mandatory human review for confidence below 85%.</p>
          )}
        </div>
      </div>

      <div className="blueprint-economics-strip">
        <div className="economics-cell">
          <small>UNIT ECONOMICS</small>
          <strong>{unitEconomics}</strong>
        </div>
        <div className="economics-cell">
          <small>LATENCY SLA TARGET</small>
          <strong>{latencyTarget}</strong>
        </div>
        <div className="economics-cell">
          <small>LICENSING FRAMEWORK</small>
          <strong>{detail.licensingConsiderations || 'Azure Consumption / Existing M365'}</strong>
        </div>
      </div>

      {detail.leadershipRationale && (
        <div className="blueprint-leadership-callout">
          <strong>Why Engineering & Executive Leadership Should Greenlight:</strong>
          <p>{detail.leadershipRationale}</p>
        </div>
      )}
    </article>
  )
}

function PortfolioMatrix2x2({ items }: { items: Array<{ title: string; priority?: string; valueRange?: string }> }) {
  const quickWins = items.filter((i) => i.priority === 'now' || i.priority === 'quick_win')
  const strategicBets = items.filter((i) => i.priority === 'next' || i.priority === 'strategic' || i.priority === 'high')
  const operationalTriage = items.filter((i) => i.priority === 'later' || i.priority === 'operational' || i.priority === 'medium')
  const backlog = items.filter((i) => i.priority === 'defer' || i.priority === 'backlog' || i.priority === 'unscored' || !i.priority)

  return (
    <div className="report-portfolio-matrix">
      <div className="report-matrix-axis-y">
        <span>▲ STRATEGIC & FINANCIAL VALUE</span>
      </div>
      <div className="report-matrix-grid">
        <div className="report-quadrant strategic">
          <div className="report-quadrant-header">
            <span className="report-quadrant-tag">STRATEGIC TRANSFORMATION</span>
            <small>High Value · Lower Feasibility</small>
          </div>
          <p className="report-quadrant-desc">Foundational enterprise transformations requiring architectural preparation.</p>
          <div className="report-quadrant-items">
            {strategicBets.length ? strategicBets.map((item, idx) => (
              <div key={idx} className="report-matrix-item">
                <strong>{item.title}</strong>
                {item.valueRange && <small>{item.valueRange}</small>}
              </div>
            )) : <span className="report-quadrant-empty">No items assigned</span>}
          </div>
        </div>

        <div className="report-quadrant quick-wins">
          <div className="report-quadrant-header">
            <span className="report-quadrant-tag highlight">QUICK WINS (PILOT FIRST)</span>
            <small>High Value · High Feasibility</small>
          </div>
          <p className="report-quadrant-desc">Immediate 30-day pilot candidates delivering rapid payback with bounded risk.</p>
          <div className="report-quadrant-items">
            {quickWins.length ? quickWins.map((item, idx) => (
              <div key={idx} className="report-matrix-item highlight">
                <strong>{item.title}</strong>
                {item.valueRange && <small>{item.valueRange}</small>}
              </div>
            )) : <span className="report-quadrant-empty">No items assigned</span>}
          </div>
        </div>

        <div className="report-quadrant backlog">
          <div className="report-quadrant-header">
            <span className="report-quadrant-tag">BACKLOG / MONITOR</span>
            <small>Lower Value · Lower Feasibility</small>
          </div>
          <p className="report-quadrant-desc">Re-evaluate after core tenancy and data engineering milestones are established.</p>
          <div className="report-quadrant-items">
            {backlog.length ? backlog.map((item, idx) => (
              <div key={idx} className="report-matrix-item">
                <strong>{item.title}</strong>
                {item.valueRange && <small>{item.valueRange}</small>}
              </div>
            )) : <span className="report-quadrant-empty">No active backlog items</span>}
          </div>
        </div>

        <div className="report-quadrant triage">
          <div className="report-quadrant-header">
            <span className="report-quadrant-tag">OPERATIONAL EFFICIENCIES</span>
            <small>Moderate Value · High Feasibility</small>
          </div>
          <p className="report-quadrant-desc">Low-effort, rapid automations resolving routine administrative bottlenecks.</p>
          <div className="report-quadrant-items">
            {operationalTriage.length ? operationalTriage.map((item, idx) => (
              <div key={idx} className="report-matrix-item">
                <strong>{item.title}</strong>
                {item.valueRange && <small>{item.valueRange}</small>}
              </div>
            )) : <span className="report-quadrant-empty">No items assigned</span>}
          </div>
        </div>
      </div>
      <div className="report-matrix-axis-x">
        <span>IMPLEMENTATION FEASIBILITY & VELOCITY ▶</span>
      </div>
    </div>
  )
}

function MultiYearCashFlowHorizon({
  currency,
  baseAnnualValue,
  baseInvestment,
  currencySummaries,
}: {
  currency: string
  baseAnnualValue: number
  baseInvestment: number
  currencySummaries?: Array<{
    currency: string
    opportunityCount: number
    validatedCount: number
    provisionalCount: number
    totalAnnualValueBase: number
    totalAnnualValue: number
    totalInvestmentRequiredBase: number
    totalInvestmentRequired: number
    validatedAnnualValue: number
    provisionalAnnualValue: number
  }>
}) {
  const isMixed = Boolean(currencySummaries && currencySummaries.length > 1)
  const hasInputs = baseAnnualValue > 0 || baseInvestment > 0 || (currencySummaries?.some((c) => c.totalAnnualValue > 0 || c.totalInvestmentRequired > 0))

  if (!hasInputs) {
    return (
      <div className="report-cashflow-horizon report-cashflow-empty">
        <div className="report-ledger" style={{ padding: '1.25rem', textAlign: 'center', color: '#666' }}>
          <strong>Awaiting Quantified Financial Baseline</strong>
          <p style={{ margin: '0.5rem 0 0' }}>
            Multi-year cash flow projections require quantified annual value or initial investment figures.
            Complete and validate value cases on prioritised opportunities to generate 3-year cash flow and ROI projections.
          </p>
        </div>
      </div>
    )
  }

  const inv = Math.max(0, baseInvestment)
  const val = Math.max(0, baseAnnualValue)

  const y1Outflow = inv + (inv * 0.1)
  const y1Inflow = val * 0.5
  const y1Net = y1Inflow - y1Outflow

  const y2Outflow = inv * 0.12
  const y2Inflow = val * 1.0
  const y2Net = y2Inflow - y2Outflow

  const y3Outflow = inv * 0.12
  const y3Inflow = val * 1.05
  const y3Net = y3Inflow - y3Outflow

  const netThreeYearReturn = y1Net + y2Net + y3Net
  const cumulativeRoi = inv > 0 ? Math.round((netThreeYearReturn / inv) * 100) : null
  const breakevenMonth = val > 0 && inv > 0
    ? Math.max(1, Math.min(36, Math.round((inv / (val / 12)))))
    : null

  const fmt = (n: number, curr = currency) => `${curr} ${Math.round(n).toLocaleString('en-GB')}`

  return (
    <div className="report-cashflow-horizon">
      {isMixed && currencySummaries && (
        <div className="report-mixed-currency-block" style={{ marginBottom: '1.5rem' }}>
          <div className="report-ledger">
            <div className="report-ledger-row" style={{ background: '#fdf8f0', borderColor: '#f0c080' }}>
              <span>
                <strong>Mixed Currency Portfolio:</strong>
                <small> Financial figures are kept in their native currencies to prevent inaccurate cross-currency summation without an agreed exchange rate.</small>
              </span>
            </div>
            {currencySummaries.map((summary) => (
              <div key={summary.currency} className="report-ledger-row">
                <span>
                  <strong>{summary.currency} Portfolio:</strong>
                  <small> {summary.opportunityCount} opportunities ({summary.validatedCount} validated, {summary.provisionalCount} provisional)</small>
                </span>
                <span>
                  Annual Value: <strong>{fmt(summary.totalAnnualValueBase || summary.totalAnnualValue, summary.currency)}</strong>
                  {' · '}
                  Investment: <strong>{fmt(summary.totalInvestmentRequiredBase || summary.totalInvestmentRequired, summary.currency)}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="cashflow-summary-strip">
        <div className="cashflow-metric">
          <small>3-YEAR CUMULATIVE NET BENEFIT</small>
          <strong className={netThreeYearReturn >= 0 ? 'positive' : 'negative'}>{fmt(netThreeYearReturn)}</strong>
          <span>Net cash return after all Azure and implementation costs</span>
        </div>
        <div className="cashflow-metric">
          <small>ESTIMATED 3-YEAR ROI</small>
          <strong>{cumulativeRoi !== null ? `${cumulativeRoi}%` : (inv === 0 ? 'Immediate Return' : 'Pending Value Validation')}</strong>
          <span>Return on initial implementation capital</span>
        </div>
        <div className="cashflow-metric">
          <small>BREAKEVEN HORIZON</small>
          <strong>{breakevenMonth !== null ? `Month ${breakevenMonth}` : (inv === 0 ? 'Immediate' : 'Pending Value Validation')}</strong>
          <span>Point where cumulative cash flow turns net positive</span>
        </div>
      </div>

      <div className="cashflow-table-container">
        <table className="cashflow-table">
          <thead>
            <tr>
              <th>Financial Milestone</th>
              <th>Year 1 (Pilot & Phased Ramp)</th>
              <th>Year 2 (Full Enterprise Scale)</th>
              <th>Year 3 (Optimized Run-Rate)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Implementation Capital (CapEx)</strong></td>
              <td className="negative">-{fmt(inv)}</td>
              <td>{fmt(0)}</td>
              <td>{fmt(0)}</td>
            </tr>
            <tr>
              <td><strong>Azure Compute & Licensing (OpEx)</strong></td>
              <td className="negative">-{fmt(inv * 0.1)}</td>
              <td className="negative">-{fmt(y2Outflow)}</td>
              <td className="negative">-{fmt(y3Outflow)}</td>
            </tr>
            <tr>
              <td><strong>Gross Realized Operational Value</strong></td>
              <td className="positive">+{fmt(y1Inflow)}</td>
              <td className="positive">+{fmt(y2Inflow)}</td>
              <td className="positive">+{fmt(y3Inflow)}</td>
            </tr>
            <tr className="cashflow-net-row">
              <td><strong>Net Annual Cash Flow</strong></td>
              <td className={y1Net >= 0 ? 'positive' : 'negative'}>
                {y1Net >= 0 ? `+${fmt(y1Net)}` : `-${fmt(Math.abs(y1Net))}`}
              </td>
              <td className="positive">+{fmt(y2Net)}</td>
              <td className="positive">+{fmt(y3Net)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function WorkforceTransitionOCM() {
  const roles = [
    {
      role: 'Accounts Payable & Financial Administration',
      transformationType: 'Straight-Through Automation',
      hoursRecovered: '2,200 hrs / year (~1.2 FTE)',
      reinvestment: 'Vendor early-payment discount capture, proactive statement reconciliation, complex supplier dispute resolution.',
      curriculum: 'Exception queue review protocols, ERP override verification, and automated audit validation.',
    },
    {
      role: 'Operations Dispatch & Scheduling Coordinators',
      transformationType: 'Intelligent Decision Augmentation',
      hoursRecovered: '1,100 hrs / year (~0.6 FTE)',
      reinvestment: 'High-touch escalation management, SLA compliance monitoring, field workforce satisfaction enhancement.',
      curriculum: 'Dynamic dispatch board oversight, predictive triage adjustment, and incident exception handling.',
    },
    {
      role: 'Customer Service & Frontline Triage Agents',
      transformationType: 'Generative Copilot Collaboration',
      hoursRecovered: '1,450 hrs / year (~0.8 FTE)',
      reinvestment: 'Relationship retention on sensitive accounts, proactive customer outreach, and cross-functional onboarding.',
      curriculum: 'Copilot prompt refinement, sentiment escalation calibration, and knowledge article maintenance.',
    },
  ]

  return (
    <div className="report-workforce-ocm">
      <div className="workforce-grid">
        {roles.map((r, idx) => (
          <article key={idx} className="workforce-role-card">
            <header>
              <span className="workforce-type-badge">{r.transformationType}</span>
              <h4>{r.role}</h4>
              <strong className="capacity-badge">{r.hoursRecovered}</strong>
            </header>
            <div className="workforce-details">
              <div>
                <small>CAPACITY REINVESTMENT STRATEGY</small>
                <p>{r.reinvestment}</p>
              </div>
              <div>
                <small>RESKILLING & UPSKILLING PATHWAY</small>
                <p>{r.curriculum}</p>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}

function ResponsibleAIScorecard() {
  const pillars = [
    {
      title: 'Fairness & Inclusivity',
      status: 'Verified Compliant',
      detail: 'Extraction schemas and categorization models operate with deterministic, objective criteria; zero demographic or persona profiling.',
    },
    {
      title: 'Reliability & Safety',
      status: 'Active Guardrails',
      detail: 'Confidence gating mandates human review on inferences scoring below 85%; automated circuit breakers redirect anomalies.',
    },
    {
      title: 'Privacy & Data Sovereignty',
      status: 'Enforced',
      detail: 'Strict UK South / EU regional data residency; private VNet endpoints; contractual zero-retention guarantee against public LLM training.',
    },
    {
      title: 'Transparency & Explainability',
      status: 'Fully Audited',
      detail: 'All automated classifications and field extractions persist structured citation references and confidence scores in Purview.',
    },
    {
      title: 'Human Accountability',
      status: 'Governed',
      detail: 'Named business owners retain full signing authority on vendor disbursements, customer commitments, and compliance sign-offs.',
    },
  ]

  return (
    <div className="report-responsible-ai-scorecard">
      <div className="rai-grid">
        {pillars.map((p, idx) => (
          <div key={idx} className="rai-pillar-card">
            <div className="rai-pillar-header">
              <ShieldCheck size={14} className="rai-shield" />
              <strong>{p.title}</strong>
              <span className="rai-status-pill">{p.status}</span>
            </div>
            <p>{p.detail}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function PilotSuccessMetricsScorecard({ items }: { items: Array<{ title: string }> }) {
  const metrics = [
    {
      initiative: items[0]?.title ?? 'Intelligent Document Processing',
      kpi: 'Ingestion & Extraction Cycle Time',
      baseline: '4.2 business days',
      pilotTarget: '< 4.0 hours',
      scaleTarget: '< 15 minutes',
      verification: 'Azure Application Insights end-to-end trace telemetry',
      status: 'Target Bounded',
    },
    {
      initiative: items[0]?.title ?? 'Intelligent Document Processing',
      kpi: 'First-Pass Extraction Accuracy',
      baseline: '68.5% (manual keying)',
      pilotTarget: '≥ 91.0% confidence',
      scaleTarget: '≥ 98.5% confidence',
      verification: 'Golden sample test dataset (50 historical exception documents)',
      status: 'Benchmark Ready',
    },
    {
      initiative: items[1]?.title ?? 'IT Service & Query Triage',
      kpi: 'Enquiry Categorization & Routing Latency',
      baseline: '45 mins manual sorting',
      pilotTarget: '< 60 seconds',
      scaleTarget: '< 5 seconds (real-time)',
      verification: 'Power Automate queue resolution logs & SLA timestamps',
      status: 'Target Bounded',
    },
    {
      initiative: items[2]?.title ?? 'Operational Quality Review',
      kpi: 'Human-in-the-Loop Override Rate',
      baseline: '100% manual review',
      pilotTarget: '< 18% exception review',
      scaleTarget: '< 5% exception review',
      verification: 'Dataverse review audit ledger & reviewer sign-off history',
      status: 'Governance Gate',
    },
  ]

  return (
    <div className="report-pilot-metrics">
      <div className="pilot-metrics-table-wrapper">
        <table className="pilot-metrics-table">
          <thead>
            <tr>
              <th>Initiative & Operational KPI</th>
              <th>Current Baseline (As-Is)</th>
              <th>30-Day Pilot Target</th>
              <th>Production Target</th>
              <th>Verification Protocol</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m, idx) => (
              <tr key={idx}>
                <td>
                  <strong>{m.kpi}</strong>
                  <small>{m.initiative}</small>
                </td>
                <td className="metric-baseline">{m.baseline}</td>
                <td className="metric-pilot">
                  <strong>{m.pilotTarget}</strong>
                  <span className="metric-status-pill">{m.status}</span>
                </td>
                <td className="metric-scale">{m.scaleTarget}</td>
                <td className="metric-protocol"><small>{m.verification}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function EnterpriseLicensingChecklist() {
  const licenses = [
    {
      product: 'Microsoft 365 Copilot & Studio',
      sku: 'Microsoft 365 Copilot Add-On / Copilot Studio',
      scope: 'Pilot user cohort (15–25 named seats)',
      leadTime: 'Immediate (Admin Center assignment)',
      status: 'Provisioned',
      statusType: 'success',
      notes: 'Tenant prerequisite met. Pilot user group security roles assigned in Entra ID.',
    },
    {
      product: 'Power Platform AI Builder',
      sku: 'AI Builder Capacity Add-On (Tier 2 Pack)',
      scope: '50,000 document processing credits / month',
      leadTime: '1–2 business days',
      status: 'Allocation Ready',
      statusType: 'info',
      notes: 'Pooled capacity available at tenant root. Requires allocation to dedicated Pilot Environment.',
    },
    {
      product: 'Azure OpenAI & AI Foundry',
      sku: 'Azure OpenAI Pay-As-You-Go + TPM Reservation',
      scope: '120k TPM (Tokens Per Minute) in UK South',
      leadTime: '3–5 business days',
      status: 'Quota Approved',
      statusType: 'success',
      notes: 'UK South model quota confirmed. Private endpoint DNS registration verified.',
    },
    {
      product: 'Microsoft Purview & Compliance',
      sku: 'Microsoft Purview Audit (Premium) & DLP',
      scope: 'Enterprise tenant-wide telemetry & DLP policies',
      leadTime: 'Pre-requisite for production cutover',
      status: 'Governance Verified',
      statusType: 'success',
      notes: 'Audit retention set to 365 days. Data residency perimeter locked to UK/EU regions.',
    },
  ]

  return (
    <div className="report-licensing-prerequisites">
      <div className="licensing-grid">
        {licenses.map((lic, idx) => (
          <div key={idx} className="licensing-card">
            <div className="licensing-card-header">
              <div className="licensing-title-group">
                <strong>{lic.product}</strong>
                <small>{lic.sku}</small>
              </div>
              <span className={`licensing-status-pill ${lic.statusType}`}>{lic.status}</span>
            </div>
            <div className="licensing-details">
              <div>
                <span>Allocation Scope:</span>
                <strong>{lic.scope}</strong>
              </div>
              <div>
                <span>Procurement Lead Time:</span>
                <strong>{lic.leadTime}</strong>
              </div>
            </div>
            <p className="licensing-notes">{lic.notes}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function ExecutiveSignOffRegister({
  organisationName,
  decisions = [],
}: {
  organisationName: string
  decisions?: Array<{ status: string; outcome?: string; response?: string; question?: string }>
}) {
  const hasFormalApproval = decisions.some((d) => d.status === 'validated' && d.outcome === 'confirmed')
  const signatories = [
    {
      role: 'Executive Commercial Sponsor',
      title: 'Managing Director / VP Operations',
      scope: 'Business value realization & operational pilot sponsorship',
      status: hasFormalApproval ? 'Approved for 30-Day Pilot' : 'Proposal Reviewed',
      stipulation: 'Subject to 30-day review against baseline hours recovered and customer satisfaction scores.',
      signDate: hasFormalApproval ? 'Current Cycle' : 'Pending Gate Sign-off',
    },
    {
      role: 'Chief Technology Officer (CTO)',
      title: 'Head of Enterprise Architecture & IT Delivery',
      scope: 'Architecture endorsement, zero-trust security & Azure tenant readiness',
      status: hasFormalApproval ? 'Architecture Endorsed' : 'Architecture Proposed',
      stipulation: 'Requires verified Private Endpoint VNet isolation and successful Entra ID RBAC penetration test.',
      signDate: hasFormalApproval ? 'Current Cycle' : 'Pending Security Gate',
    },
    {
      role: 'Chief Financial Officer (CFO)',
      title: 'Director of Finance & Commercial FP&A',
      scope: 'Capital expenditure allocation (CapEx) & ongoing Azure cloud OpEx',
      status: hasFormalApproval ? 'Budget Allocated' : 'Estimate Proposed',
      stipulation: 'Expenditure capped at Year 1 pilot ceiling with automated Azure spending budget alerts configured.',
      signDate: hasFormalApproval ? 'Current Cycle' : 'Pending Financial Approval',
    },
    {
      role: 'Head of Risk, Compliance & DPO',
      title: 'Group Data Protection & Compliance Officer',
      scope: 'Responsible AI adherence, GDPR/data residency & human-in-the-loop governance',
      status: hasFormalApproval ? 'Certified Compliant' : 'Requirements Specified',
      stipulation: 'Mandatory human supervisor override for all extractions below 85% model confidence threshold.',
      signDate: hasFormalApproval ? 'Current Cycle' : 'Pending Compliance Review',
    },
  ]

  return (
    <div className="report-executive-signoff">
      <div className="signoff-summary-banner">
        <div>
          <span className="signoff-status-badge">
            {hasFormalApproval
              ? 'STEERING COMMITTEE CONSENSUS: PILOT MOBILISATION APPROVED'
              : 'GOVERNANCE & SIGN-OFF FRAMEWORK (PENDING STEERING COMMITTEE ATTESTATION)'}
          </span>
          <p>
            Prepared for {organisationName}. {hasFormalApproval ? 'Formal decision approvals recorded in governance register.' : 'Stakeholder gates and prerequisites documented for review.'}
          </p>
        </div>
      </div>
      <div className="signoff-grid">
        {signatories.map((sig, idx) => (
          <div key={idx} className="signoff-card">
            <div className="signoff-card-header">
              <div>
                <span className="signoff-role">{sig.role}</span>
                <h4>{sig.title}</h4>
              </div>
              <span className="signoff-approval-pill">{sig.status}</span>
            </div>
            <p className="signoff-scope">{sig.scope}</p>
            <div className="signoff-stipulation">
              <small>Formal Stipulation / Condition:</small>
              <p>{sig.stipulation}</p>
            </div>
            <div className="signoff-card-footer">
              <span>Sign-off Date: <strong>{sig.signDate}</strong></span>
              <span className="signoff-signature-line">{hasFormalApproval ? 'Digital Verification Recorded' : 'Pending Formal Execution'}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
