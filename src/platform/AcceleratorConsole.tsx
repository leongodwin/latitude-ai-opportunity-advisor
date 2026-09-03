import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, CircleAlert, FileText, Sparkles, WandSparkles } from 'lucide-react'
import { apiRequest } from '../lib/api'
import type { AssessmentCockpit, SharedAssessment } from './types'

interface AcceleratorConsoleProps {
  organisationId: string
  assessment: SharedAssessment
}

interface AcceleratorRun {
  id: string
  kind: string
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancel_requested' | 'cancelled'
  progress: number
  proposalCount: number
  acceptedCount: number
  rejectedCount: number
  appliedCount: number
  failedCount: number
  durationMs: number | null
  lastError: string
  createdAt: string
  updatedAt: string
}

interface AcceleratorProposalField {
  fieldPath: string
  proposedValue: unknown
  confidence: 'unverified' | 'low' | 'medium' | 'high'
  sourceQuote: string
}

interface AcceleratorProposal {
  id: string
  runId: string
  kind: string
  title: string
  summary: string
  reviewStatus: 'pending' | 'accepted' | 'rejected' | 'superseded'
  applicationStatus: 'not_applied' | 'applied' | 'failed' | 'skipped'
  version: number
  conflicts: Array<{ reason?: string; existingResponse?: string }>
  proposedChanges: Record<string, unknown>
  fields?: AcceleratorProposalField[]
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

function summariseValue(value: unknown) {
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'object' && value) return JSON.stringify(value)
  return String(value ?? '')
}

export function AcceleratorConsole({ organisationId, assessment }: AcceleratorConsoleProps) {
  const [decisionState, setDecisionState] = useState<DecisionState | null>(null)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    void apiRequest<{ decisionState: DecisionState }>(`${pathFor(organisationId, assessment.id)}/decision-state`)
      .then((result) => {
        if (!cancelled) {
          setDecisionState(result.decisionState)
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
  }, [assessment.id, organisationId, refreshKey])

  const pendingProposals = useMemo(
    () => decisionState?.pendingProposals ?? [],
    [decisionState?.pendingProposals],
  )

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
      body: JSON.stringify({ idempotencyKey: createIdempotencyKey('launch-blueprint') }),
    })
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

  const draftEvidenceLinks = () => runAction('evidence-links', async () => {
    await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/evidence-links`, {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: createIdempotencyKey('evidence-links'),
        notes,
        sourceReference: 'Workshop notes pasted in Decision Room',
      }),
    })
    setNotes('')
  })

  const remediate = (body: Record<string, unknown>, key: string) => runAction(key, async () => {
    const result = await apiRequest<{ decisionState: DecisionState }>(`${pathFor(organisationId, assessment.id)}/decision-state/remediate`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    setDecisionState(result.decisionState)
  })

  return (
    <section className="production-data-sheet decision-room-cockpit">
      <header>
        <div><WandSparkles size={16} /><strong>Consultant acceleration</strong></div>
        <small>{pendingProposals.length} review item{pendingProposals.length === 1 ? '' : 's'} · {decisionState?.reportJobs.length ?? 0} report job{(decisionState?.reportJobs.length ?? 0) === 1 ? '' : 's'}</small>
      </header>
      {error && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {error}</div>}
      <div className="decision-room-cockpit-body">
        <div className="decision-room-cockpit-actions">
          <span>Generate reviewed accelerators</span>
          <div className="decision-governance-actions">
            <button className="secondary-button" disabled={Boolean(working)} onClick={() => void launchBlueprint()}>
              <Sparkles size={14} /> {working === 'launch-blueprint' ? 'Drafting...' : `Draft ${assessment.depth} launch blueprint`}
            </button>
            <button className="secondary-button" disabled={Boolean(working)} onClick={() => void compilePortfolio()}>
              <CheckCircle2 size={14} /> {working === 'portfolio-compiler' ? 'Compiling...' : 'Compile portfolio fields'}
            </button>
            <button className="secondary-button" disabled={Boolean(working)} onClick={() => void previewRoadmapBundle()}>
              <FileText size={14} /> {working === 'roadmap-bundle' ? 'Previewing...' : 'Preview roadmap, pilot & governance'}
            </button>
          </div>
          <label className="decision-source-form" style={{ display: 'grid', gap: '0.75rem' }}>
            <span>Paste workshop notes or baseline text</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Paste workshop notes here to create review-only linked evidence proposals."
              rows={5}
            />
            <div>
              <button className="primary-button" disabled={Boolean(working) || notes.trim().length < 20} onClick={() => void draftEvidenceLinks()}>
                <Sparkles size={14} /> {working === 'evidence-links' ? 'Linking...' : 'Draft evidence links'}
              </button>
            </div>
          </label>
        </div>
        <div className="decision-room-cockpit-meta">
          <span><strong>{decisionState?.openGates.length ?? 0}</strong> open gate{(decisionState?.openGates.length ?? 0) === 1 ? '' : 's'}</span>
          <span><strong>{decisionState?.preparationTasks.filter((item) => item.status !== 'complete' && item.status !== 'cancelled').length ?? 0}</strong> open preparation tasks</span>
          <span><strong>{decisionState?.decisionAsks.filter((item) => item.status === 'open').length ?? 0}</strong> open decision asks</span>
        </div>
      </div>

      {!!decisionState?.openGates.length && (
        <div className="decision-gap-list" style={{ marginTop: '1rem' }}>
          {decisionState.openGates.map((gate) => (
            <div key={gate.id} className="decision-gap">
              <span className="decision-gap-icon attention" aria-hidden="true">!</span>
              <span><strong>{gate.label}</strong><small>{gate.detail}</small></span>
            </div>
          ))}
        </div>
      )}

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

      {!!decisionState?.decisionAsks.length && (
        <div className="decision-room-list" style={{ marginTop: '1rem' }}>
          {decisionState.decisionAsks.slice(0, 3).map((ask) => (
            <button key={ask.id} type="button" onClick={() => void remediate({
              action: 'resolve_decision_ask',
              askId: ask.id,
              expectedVersion: ask.version,
              status: 'decided',
            }, `ask:${ask.id}`)}>
              <span className={`decision-signal ${ask.status === 'decided' ? 'ready' : 'attention'}`} />
              <span><strong>{ask.ask}</strong><small>{ask.status}{ask.dueDate ? ` · due ${ask.dueDate}` : ''}</small></span>
              <small>{ask.status === 'decided' ? 'Decided' : 'Mark decided'}</small>
            </button>
          ))}
        </div>
      )}

      <div style={{ marginTop: '1rem', display: 'grid', gap: '0.75rem' }}>
        {pendingProposals.slice(0, 8).map((proposal) => (
          <article key={proposal.id} className="decision-proposal">
            <div>
              <strong>{proposal.title}</strong>
              <p>{proposal.summary}</p>
              <small>{proposal.kind.replaceAll('_', ' ')} · {proposal.reviewStatus} · {proposal.applicationStatus}</small>
              {!!proposal.fields?.length && (
                <ul style={{ marginTop: '0.5rem' }}>
                  {proposal.fields.slice(0, 4).map((field) => (
                    <li key={`${proposal.id}:${field.fieldPath}`}>
                      <strong>{field.fieldPath}</strong>: {summariseValue(field.proposedValue)} ({field.confidence})
                    </li>
                  ))}
                </ul>
              )}
              {!!proposal.conflicts?.length && (
                <div className="workbench-error" style={{ marginTop: '0.75rem' }}>
                  <CircleAlert size={14} />
                  <span>{proposal.conflicts[0]?.reason ?? 'Conflict detected'}{proposal.conflicts[0]?.existingResponse ? ` Existing record: ${proposal.conflicts[0].existingResponse}` : ''}</span>
                </div>
              )}
            </div>
            <div className="decision-proposal-actions">
              <button className="text-button" disabled={Boolean(working)} onClick={() => void remediate({
                action: 'review_proposal',
                proposalId: proposal.id,
                expectedVersion: proposal.version,
                reviewStatus: 'rejected',
              }, `reject:${proposal.id}`)}>Reject</button>
              <button className="secondary-button" disabled={Boolean(working)} onClick={() => void remediate({
                action: 'review_proposal',
                proposalId: proposal.id,
                expectedVersion: proposal.version,
                reviewStatus: 'accepted',
              }, `accept:${proposal.id}`)}>Accept</button>
              <button className="primary-button" disabled={Boolean(working)} onClick={() => void remediate({
                action: proposal.reviewStatus === 'accepted' ? 'apply_proposal' : 'accept_and_apply_proposal',
                proposalId: proposal.id,
                ...(proposal.reviewStatus === 'accepted' ? {} : { expectedVersion: proposal.version }),
              }, `apply:${proposal.id}`)}>
                {proposal.reviewStatus === 'accepted' ? 'Apply' : 'Accept & apply'}
              </button>
            </div>
          </article>
        ))}
      </div>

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
