import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  FilePlus2,
  FileText,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { ApiError, apiRequest } from '../lib/api'
import type { SharedAssessment, SharedReport } from './types'

interface SharedReportsProps {
  organisationId: string
  organisationName: string
  assessment: SharedAssessment
  canGenerate: boolean
  onNotify: (message: string) => void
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

  const loadReports = useCallback(async () => {
    setLoading(true)
    try {
      const result = await apiRequest<{ reports: SharedReport[] }>(
        `/api/organisations/${organisationId}/reports`,
      )
      const assessmentReports = result.reports.filter(
        (report) => report.assessmentId === assessment.id,
      )
      setReports(assessmentReports)
      setSelectedId((current) =>
        assessmentReports.some((report) => report.id === current)
          ? current
          : assessmentReports[0]?.id ?? null,
      )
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

  const selected = useMemo(
    () => reports.find((report) => report.id === selectedId) ?? null,
    [reports, selectedId],
  )

  const generateReport = async (event: React.FormEvent) => {
    event.preventDefault()
    setGenerating(true)
    setError(null)
    try {
      const result = await apiRequest<{ report: SharedReport }>(
        `/api/organisations/${organisationId}/reports`,
        {
          method: 'POST',
          body: JSON.stringify({
            assessmentId: assessment.id,
            title,
            focus,
          }),
        },
      )
      setReports((current) => [result.report, ...current])
      setSelectedId(result.report.id)
      setCreating(false)
      onNotify('Evidence-backed report generated')
    } catch (generateError) {
      setError(
        generateError instanceof ApiError
          ? generateError.message
          : 'The report could not be generated',
      )
    } finally {
      setGenerating(false)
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
                  <span>Model route<strong>{selected.model ?? 'Not recorded'}</strong></span>
                </div>
              </div>
            </header>

            <section className="report-section executive-summary">
              <div className="report-section-heading">
                <span>EXECUTIVE SUMMARY</span>
                <small>TRACEABLE SYNTHESIS</small>
              </div>
              <h2>What the current evidence supports</h2>
              <p className="report-lead">{selected.sections.executiveSummary}</p>
              <div className="report-finding-band">
                <div>
                  <strong>{selected.sections.recommendations.length}</strong>
                  <span>recommendations</span>
                </div>
                <div>
                  <strong>{selected.sections.risks.length}</strong>
                  <span>material risks</span>
                </div>
                <div>
                  <strong>{selected.sections.nextQuestions.length}</strong>
                  <span>next questions</span>
                </div>
                <div>
                  <strong>v{selected.sourceVersion}</strong>
                  <span>assessment source</span>
                </div>
              </div>
            </section>

            <section className="report-section report-opportunities">
              <div className="report-section-heading">
                <span>RECOMMENDATIONS</span>
                <small>EVIDENCE / CONFIDENCE / ACTION</small>
              </div>
              <h2>Priorities remain bounded by the evidence</h2>
              <div className="report-opportunity-list">
                {selected.sections.recommendations.map((item, index) => (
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

            <section className="report-section report-decisions">
              <div>
                <h3>Material risks</h3>
                {selected.sections.risks.length ? (
                  <ol>
                    {selected.sections.risks.map((risk) => <li key={risk}>{risk}</li>)}
                  </ol>
                ) : <p>No risks were asserted by the available evidence.</p>}
              </div>
              <div>
                <h3>Questions before approval</h3>
                {selected.sections.nextQuestions.length ? (
                  <ol>
                    {selected.sections.nextQuestions.map((question) => (
                      <li key={question}>{question}</li>
                    ))}
                  </ol>
                ) : <p>No further questions were generated.</p>}
              </div>
            </section>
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
          {selected.status === 'draft' && canGenerate && (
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
