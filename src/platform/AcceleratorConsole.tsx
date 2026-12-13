import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, CircleAlert, FileText, Sparkles, WandSparkles } from 'lucide-react'
import { ApiError, apiRequest } from '../lib/api'
import type {
  AcceleratorApplyResult,
  AcceleratorProposal,
  AcceleratorRun,
  AssessmentCockpit,
  SharedAssessment,
} from './types'
import { ReviewQueue } from './workflow/ReviewQueue'
import { applyCommand, proposalPriority, successfullyReviewed } from './workflow/reviewPriorities'
import { useAuth } from '../auth/authContext'
import { useRecoverableDraft } from '../hooks/useRecoverableDraft'
import { DraftStatus } from './workflow/DraftStatus'

interface AcceleratorConsoleProps {
  organisationId: string
  assessment: SharedAssessment
  onApplied?: () => void
}

interface DecisionWorkItem {
  id: string
  task?: string
  ask?: string
  status: string
  dueDate: string | null
  ownerLabel?: string
  version: number
}

interface DecisionState {
  progress: {
    progress: number
    readiness: string
  }
  readiness: {
    ready: boolean
    blockers: string[]
    gates: Array<{ id: string; label: string; passed: boolean; detail: string }>
  }
  cockpit: AssessmentCockpit
  openGates: Array<{ id: string; label: string; detail: string }>
  preparationTasks: DecisionWorkItem[]
  decisionAsks: DecisionWorkItem[]
  pendingProposals: AcceleratorProposal[]
  acceleratorRuns: AcceleratorRun[]
  reportJobs: AcceleratorRun[]
  pilotPlans: Array<{ id: string; title: string; status: string }>
  governanceItems: Array<{ id: string; title: string; status: string }>
}

function createIdempotencyKey(prefix: string) {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}:${random}`
}

function pathFor(organisationId: string, assessmentId: string) {
  return `/api/organisations/${organisationId}/assessments/${assessmentId}`
}

export function AcceleratorConsole({ organisationId, assessment, onApplied }: AcceleratorConsoleProps) {
  const { session } = useAuth()
  const capture = useRecoverableDraft(`latitude-draft:${session.user.id}:${organisationId}:${assessment.id}:capture`, {
    notes: '', sourceTitle: '', sourcePerson: '', sourceDate: '', sourceType: 'workshop',
    question: '', answer: '', questions: [] as string[],
  })
  const { notes, sourceTitle, sourcePerson, sourceDate, sourceType } = capture.value
  const setNotes = (notes: string) => capture.setValue((current) => ({ ...current, notes }))
  const setSourceTitle = (sourceTitle: string) => capture.setValue((current) => ({ ...current, sourceTitle }))
  const setSourcePerson = (sourcePerson: string) => capture.setValue((current) => ({ ...current, sourcePerson }))
  const setSourceDate = (sourceDate: string) => capture.setValue((current) => ({ ...current, sourceDate }))
  const [captureNotice, setCaptureNotice] = useState<string | null>(null)
  const [decisionState, setDecisionState] = useState<DecisionState | null>(null)
  const [runs, setRuns] = useState<AcceleratorRun[]>([])
  const [proposals, setProposals] = useState<AcceleratorProposal[]>([])
  const [proposalTotal, setProposalTotal] = useState(0)
  const [proposalOffset, setProposalOffset] = useState(0)
  const [proposalLimit, setProposalLimit] = useState(200)
  const [showLaunchBrief, setShowLaunchBrief] = useState(false)
  const [launchGoals, setLaunchGoals] = useState([assessment.launchConfig?.intendedDecision, assessment.launchConfig?.brief, ...(assessment.launchConfig?.targetOutcomes ?? [])].filter(Boolean).join('\n').slice(0,2000))
  const [launchExclusions, setLaunchExclusions] = useState(assessment.launchConfig?.scopeExclusions?.join('\n') ?? '')
  const [launchConstraints, setLaunchConstraints] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [applyResults, setApplyResults] = useState<AcceleratorApplyResult[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    const path = pathFor(organisationId, assessment.id)
    const loadProposalPage = async () => {
      try {
        return await apiRequest<{
          items: AcceleratorProposal[]
          total: number
          limit: number
          offset: number
        }>(`${path}/accelerators/proposals?limit=${proposalLimit}&offset=${proposalOffset}`)
      } catch (proposalError) {
        if (proposalError instanceof ApiError && proposalError.status === 404) {
          const fallback = await apiRequest<{
            runs: AcceleratorRun[]
            proposals: AcceleratorProposal[]
          }>(`${path}/accelerators`)
          if (!cancelled) setRuns(fallback.runs)
          return {
            items: fallback.proposals,
            total: fallback.proposals.length,
            limit: fallback.proposals.length || proposalLimit,
            offset: 0,
          }
        }
        throw proposalError
      }
    }

    void Promise.all([
      apiRequest<{ decisionState: DecisionState }>(`${path}/decision-state`),
      apiRequest<{ runs: AcceleratorRun[] }>(`${path}/accelerators`).catch(() => ({ runs: [] })),
      loadProposalPage(),
    ])
      .then(([stateResult, runResult, proposalResult]) => {
        if (!cancelled) {
          setDecisionState(stateResult.decisionState)
          setRuns((current) => runResult.runs.length ? runResult.runs : current)
          setProposals(proposalResult.items)
          setProposalTotal(proposalResult.total)
          setProposalLimit(proposalResult.limit || proposalLimit)
          setProposalOffset(proposalResult.offset)
          setError(null)
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Decision state could not be loaded.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [assessment.id, organisationId, proposalLimit, proposalOffset, refreshKey])

  const pendingProposals = useMemo(() => proposals.filter(item => proposalPriority(item).flags.open), [proposals])

  const refresh = () => setRefreshKey((value) => value + 1)

  const runAction = async (key: string, action: () => Promise<void>) => {
    if (working) return
    setWorking(key)
    try {
      await action()
      refresh()
      setError(null)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'The accelerator action could not be completed.')
    } finally {
      setWorking(null)
    }
  }

  const launchBlueprint = () => runAction('launch-blueprint', async () => {
    await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/launch-blueprint`, {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: createIdempotencyKey('launch-blueprint'),
        goals: launchGoals,
        exclusions: launchExclusions.split('\n').map((item) => item.trim()).filter(Boolean),
        technologyConstraints: launchConstraints.split('\n').map((item) => item.trim()).filter(Boolean),
        depth: assessment.depth,
      }),
    })
    setLaunchGoals('')
    setLaunchExclusions('')
    setLaunchConstraints('')
    setShowLaunchBrief(false)
  })

  const compilePortfolio = () => runAction('portfolio-compiler', async () => {
    await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/portfolio-compiler`, {
      method: 'POST',
      body: JSON.stringify({ idempotencyKey: createIdempotencyKey('portfolio-compiler') }),
    })
  })

  const previewRoadmapBundle = () => runAction('roadmap-bundle', async () => {
    await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/roadmap-bundle`, {
      method: 'POST',
      body: JSON.stringify({ idempotencyKey: createIdempotencyKey('roadmap-bundle') }),
    })
  })

  const suggestQuestions = () => runAction('capture-questions', async () => {
    const result = await apiRequest<{ result: { nextQuestions: string[] } }>(`${pathFor(organisationId, assessment.id)}/advisor`, {
      method: 'POST',
      body: JSON.stringify({
        question: 'Suggest up to five short interview questions that would most improve this investment decision pack. Prioritise unresolved evidence, value drivers, solution constraints and delivery decisions. Return them in nextQuestions.',
        evidence: { suppliedConversation: notes, assessmentVersion: assessment.version },
      }),
    })
    capture.setValue((current) => ({ ...current, questions: result.result.nextQuestions, question: result.result.nextQuestions[0] ?? current.question }))
  })

  const appendAnswer = () => {
    const exchange = `Question — ${capture.value.question.trim()}\n${sourcePerson.trim() || 'Respondent'} — ${capture.value.answer.trim()}`
    if (notes.length + exchange.length + 2 > 20_000) { setError('Capture this conversation before adding more answers.'); return }
    capture.setValue((current) => ({ ...current, notes: [current.notes, exchange].filter(Boolean).join('\n\n'), answer: '', question: '', sourceTitle: current.sourceTitle || 'Assessment evidence conversation' }))
  }

  const draftEvidenceLinks = () => runAction('evidence-links', async () => {
    const payload = {
      notes, sourceType, contributor: sourcePerson,
      sourceReference: [sourceTitle.trim(), sourcePerson.trim(), sourceDate].filter(Boolean).join(' · '),
      observedOn: sourceDate || undefined,
    }
    // Identical retries reuse the same capture and proposals after a lost response.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)))
    const commandId = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    const result = await apiRequest<{ proposals: AcceleratorProposal[]; run: AcceleratorRun }>(`${pathFor(organisationId, assessment.id)}/accelerators/evidence-links`, {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: `capture:${commandId}`,
        ...payload,
      }),
    })
    if (result.run.status !== 'completed') throw new Error('Source processing is still in progress. Your capture draft is retained. Retry shortly to retrieve the completed proposals.')
    setCaptureNotice(`Source captured. ${result.proposals.length} draft evidence links are available for review. ${result.proposals.length ? 'Inspect quotes, inferred links and conflicts in the review queue.' : 'Add relevant processes or opportunities and review the captured text for evidence that needs manual linking.'}`)
    capture.discard()
  })

  const remediate = (body: Record<string, unknown>, key: string) => runAction(key, async () => {
    const result = await apiRequest<{ decisionState: DecisionState }>(`${pathFor(organisationId, assessment.id)}/decision-state/remediate`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    setDecisionState(result.decisionState)
  })

  const submitApplication = async (items: ReturnType<typeof applyCommand>[]) => {
    const result = await apiRequest<{ results: AcceleratorApplyResult[] }>(
      `${pathFor(organisationId, assessment.id)}/accelerators/proposals/apply`, {
        method: 'POST', body: JSON.stringify({ commandId: createIdempotencyKey('apply-reviewed'), items }),
      })
    onApplied?.()
    return result.results
  }

  const reviewProposals = (
    items: AcceleratorProposal[],
    action: 'accepted' | 'rejected',
    applyQuotes = false,
  ) => runAction(`review:${action}`, async () => {
    if (applyQuotes && (action !== 'accepted' || !items.every(item => proposalPriority(item).flags.verified && item.reviewStatus === 'pending'))) {
      throw new Error('Only pending, verified exact quotations can be reviewed and applied in one step.')
    }
    const body = {
      commandId: createIdempotencyKey(`review-${action}`),
      items: items.map((proposal) => ({
        proposalId: proposal.id,
        expectedVersion: proposal.version,
        action,
      })),
    }
    try {
      const result = await apiRequest<{ results: AcceleratorApplyResult[] }>(`${pathFor(organisationId, assessment.id)}/accelerators/proposals/review`, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      setApplyResults(result.results)
      if (applyQuotes) {
        const commands = successfullyReviewed(items, result.results)
        if (!commands.length) return
        const skipped = result.results.filter(row => !commands.some(command => command.proposalId === row.itemId))
        try {
          setApplyResults([...skipped, ...await submitApplication(commands)])
        } catch {
          refresh()
          throw new Error('Review was recorded. Check the refreshed queue before retrying application.')
        }
      }
    } catch (reviewError) {
      if (!(reviewError instanceof ApiError && reviewError.status === 404)) throw reviewError
      await Promise.all(body.items.map((item) =>
        apiRequest(`${pathFor(organisationId, assessment.id)}/decision-state/remediate`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'review_proposal',
            proposalId: item.proposalId,
            expectedVersion: item.expectedVersion,
            reviewStatus: item.action,
          }),
        }),
      ))
    }
  })

  const applyProposals = (items: AcceleratorProposal[]) => runAction('apply-reviewed', async () => {
    setApplyResults(await submitApplication(items.map(item => applyCommand(item))))
  })

  const reviewFields = (
    proposal: AcceleratorProposal,
    decisions: Array<{ fieldPath: string; decision: 'accepted' | 'rejected' | 'edited'; proposedValue?: unknown }>,
  ) => runAction(`fields:${proposal.id}`, async () => {
    await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/proposals/${proposal.id}/fields/review`, {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion: proposal.version,
        decisions,
      }),
    })
  })

  const changeProposalPage = (offset: number, showAll = false) => {
    setProposalOffset(offset)
    if (showAll) setProposalLimit(Math.min(200, Math.max(proposalTotal, 50)))
  }

  return (
    <section className="production-data-sheet decision-room-cockpit">
      <header>
        <div><WandSparkles size={16} /><strong>Consultant acceleration</strong></div>
        <small>{pendingProposals.length} open accelerator proposal{pendingProposals.length === 1 ? '' : 's'} on this page · {decisionState?.reportJobs.length ?? 0} report job{(decisionState?.reportJobs.length ?? 0) === 1 ? '' : 's'}</small>
      </header>
      {error && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {error}</div>}
      <div className="decision-room-cockpit-body">
        <div className="decision-room-cockpit-actions">
          <span>Draft proposals for review</span>
          <div className="decision-governance-actions">
            <button className="secondary-button" disabled={Boolean(working)} onClick={() => setShowLaunchBrief((value) => !value)}>
              <Sparkles size={14} /> Scope launch blueprint
            </button>
            <button className="secondary-button" disabled={Boolean(working)} onClick={() => void compilePortfolio()}>
              <CheckCircle2 size={14} /> {working === 'portfolio-compiler' ? 'Compiling...' : 'Compile portfolio fields'}
            </button>
            <button className="secondary-button" disabled={Boolean(working)} onClick={() => void previewRoadmapBundle()}>
              <FileText size={14} /> {working === 'roadmap-bundle' ? 'Previewing...' : 'Preview roadmap, pilot & governance'}
            </button>
          </div>
          {showLaunchBrief && (
            <div className="workflow-launch-brief">
              <label>
                Goals and intended decision
                <textarea value={launchGoals} onChange={(event) => setLaunchGoals(event.target.value)} rows={3} placeholder="One goal per line. Example: decide whether finance invoice triage merits a 90-day pilot." />
              </label>
              <label>
                Scope exclusions
                <textarea value={launchExclusions} onChange={(event) => setLaunchExclusions(event.target.value)} rows={2} placeholder="Areas deliberately out of scope, with rationale." />
              </label>
              <label>
                Profile reuse and technology constraints
                <textarea value={launchConstraints} onChange={(event) => setLaunchConstraints(event.target.value)} rows={2} placeholder="Reuse the current organisation profile; note known systems, policy limits or unavailable evidence." />
              </label>
              <button className="primary-button" disabled={Boolean(working) || launchGoals.trim().length < 4} onClick={() => void launchBlueprint()}>
                {working === 'launch-blueprint' ? 'Drafting...' : `Create reviewed ${assessment.depth} blueprint proposals`}
              </button>
            </div>
          )}
          <div className="decision-source-form" style={{ display: 'grid', gap: '0.75rem' }}>
            <strong>Capture evidence from supplied material</strong>
            <DraftStatus {...capture} />
            {captureNotice && <p role="status">{captureNotice}</p>}
            <label>Source format<select value={sourceType} disabled={Boolean(working)} onChange={(event) => capture.setValue((current) => ({ ...current, sourceType: event.target.value }))}><option value="workshop">Workshop notes</option><option value="email">Email response</option><option value="teams_transcript">Teams transcript</option><option value="qa">Question and answer conversation</option><option value="document">Document text</option></select></label>
            {sourceType === 'qa' && <div className="production-data-sheet">
              <button type="button" className="secondary-button" disabled={Boolean(working) || Boolean(capture.value.answer?.trim())} onClick={() => void suggestQuestions()}>Suggest questions from assessment gaps</button>
              <small>AI question suggestions use the workspace advisor connection. You can also write a question directly.</small>
              {capture.value.questions?.map((question) => <button type="button" className="text-button" key={question} disabled={Boolean(working)} onClick={() => capture.setValue((current) => ({ ...current, question }))}>{question}</button>)}
              <label>Question<textarea value={capture.value.question ?? ''} disabled={Boolean(working)} onChange={(event) => capture.setValue((current) => ({ ...current, question: event.target.value }))} rows={2} /></label>
              <label>Respondent answer<textarea value={capture.value.answer ?? ''} disabled={Boolean(working)} onChange={(event) => capture.setValue((current) => ({ ...current, answer: event.target.value }))} rows={3} /></label>
              <button type="button" className="secondary-button" disabled={Boolean(working) || !capture.value.question?.trim() || !capture.value.answer?.trim()} onClick={appendAnswer}>Add answer to source conversation</button>
            </div>}
            <label>Import text or transcript<input type="file" accept=".txt,.md,.vtt,.eml" disabled={Boolean(working)} onChange={async (event) => {
              const file = event.currentTarget.files?.[0]
              if (!file) return
              if (file.size > 100_000) { setError('Choose a text file under 100 KB.'); return }
              try {
                const text = await file.text()
                if (notes.length + text.length + 2 > 20_000) { setError('This capture accepts 20,000 characters. Split the material into titled sections.'); return }
                capture.setValue((current) => ({ ...current, notes: [current.notes, text].filter(Boolean).join('\n\n'), sourceTitle: current.sourceTitle || file.name, sourceType: file.name.toLowerCase().endsWith('.vtt') ? 'teams_transcript' : file.name.toLowerCase().endsWith('.eml') ? 'email' : current.sourceType }))
              } catch { setError('The file could not be read. Paste the source text into the capture field.'); }
            }} /></label>
            <div className="workflow-source-meta">
              <input value={sourceTitle} maxLength={240} disabled={Boolean(working)} onChange={(event) => setSourceTitle(event.target.value)} placeholder="Source title" aria-label="Evidence source title" />
              <input value={sourcePerson} onChange={(event) => setSourcePerson(event.target.value)} placeholder="Person / role quoted" aria-label="Workshop contributor" />
              <input type="date" value={sourceDate} onChange={(event) => setSourceDate(event.target.value)} aria-label="Workshop date" />
            </div>
            <label>Source text<textarea
              value={notes}
              disabled={Boolean(working)}
              maxLength={20_000}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Paste the email, transcript, workshop notes or question and answer exchange. Keep speaker names, timestamps and original wording to support review."
              rows={5}
            /></label>
            <small>{notes.length.toLocaleString()} / 20,000 characters. The original text is registered as a source and proposed links retain exact quotes.</small>
            {capture.value.answer?.trim() && <p role="status">Add the current answer to the source conversation before capturing evidence.</p>}
            <div>
              <button className="primary-button" disabled={Boolean(working) || Boolean(capture.value.answer?.trim()) || notes.trim().length < 20 || sourceTitle.trim().length < 2} onClick={() => void draftEvidenceLinks()}>
                <Sparkles size={14} /> {working === 'evidence-links' ? 'Linking...' : 'Draft evidence links'}
              </button>
            </div>
          </div>
        </div>
        <div className="decision-room-cockpit-meta">
          <span><strong>{decisionState?.preparationTasks.filter((item) => item.status !== 'complete' && item.status !== 'cancelled').length ?? 0}</strong> open preparation tasks</span>
          <span><strong>{decisionState?.decisionAsks.filter((item) => item.status === 'open').length ?? 0}</strong> open decision asks</span>
        </div>
      </div>

      {!!decisionState?.preparationTasks.length && (
        <div className="decision-room-list" style={{ marginTop: '1rem' }}>
          {decisionState.preparationTasks.slice(0, 4).map((task) => (
            <button key={task.id} type="button" onClick={() => void remediate({
              action: 'close_preparation_task',
              taskId: task.id,
              expectedVersion: task.version,
              status: 'complete',
            }, `task:${task.id}`)}>
              <span className={`decision-signal ${task.status === 'complete' ? 'ready' : 'attention'}`} />
              <span><strong>{task.task}</strong><small>{task.status}{task.dueDate ? ` · due ${task.dueDate}` : ''}</small></span>
              <small>{task.status === 'complete' ? 'Completed' : 'Mark complete'}</small>
            </button>
          ))}
        </div>
      )}

      <ReviewQueue
        proposals={proposals}
        runs={runs}
        total={proposalTotal}
        offset={proposalOffset}
        limit={proposalLimit}
        working={working}
        results={applyResults}
        onPage={changeProposalPage}
        onFieldReview={reviewFields}
        onReview={reviewProposals}
        onApply={applyProposals}
      />

      {!!decisionState?.acceleratorRuns.length && (
        <div className="decision-history" style={{ marginTop: '1rem' }}>
          {decisionState.acceleratorRuns.slice(0, 6).map((run) => (
            <span key={run.id}>
              <strong>{run.kind.replaceAll('_', ' ')}</strong>
              <small>{run.status} · {run.acceptedCount}/{run.proposalCount} accepted · {run.appliedCount} applied</small>
            </span>
          ))}
        </div>
      )}
    </section>
  )
}
