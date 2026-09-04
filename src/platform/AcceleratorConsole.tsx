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

interface AcceleratorConsoleProps {
  organisationId: string
  assessment: SharedAssessment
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

export function AcceleratorConsole({ organisationId, assessment }: AcceleratorConsoleProps) {
  const [decisionState, setDecisionState] = useState<DecisionState | null>(null)
  const [runs, setRuns] = useState<AcceleratorRun[]>([])
  const [proposals, setProposals] = useState<AcceleratorProposal[]>([])
  const [proposalTotal, setProposalTotal] = useState(0)
  const [proposalOffset, setProposalOffset] = useState(0)
  const [proposalLimit, setProposalLimit] = useState(50)
  const [showLaunchBrief, setShowLaunchBrief] = useState(false)
  const [launchGoals, setLaunchGoals] = useState('')
  const [launchExclusions, setLaunchExclusions] = useState('')
  const [launchConstraints, setLaunchConstraints] = useState('')
  const [notes, setNotes] = useState('')
  const [sourceTitle, setSourceTitle] = useState('')
  const [sourcePerson, setSourcePerson] = useState('')
  const [sourceDate, setSourceDate] = useState('')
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

  const pendingProposals = useMemo(
    () => proposals.length ? proposals : decisionState?.pendingProposals ?? [],
    [decisionState?.pendingProposals, proposals],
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
      body: JSON.stringify({
        idempotencyKey: createIdempotencyKey('launch-blueprint'),
        goals: launchGoals.split('\n').map((item) => item.trim()).filter(Boolean),
        exclusions: launchExclusions.split('\n').map((item) => item.trim()).filter(Boolean),
        technologyConstraints: launchConstraints,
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

  const draftEvidenceLinks = () => runAction('evidence-links', async () => {
    await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/evidence-links`, {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: createIdempotencyKey('evidence-links'),
        notes,
        sourceReference: [
          sourceTitle.trim() || 'Workshop notes',
          sourcePerson.trim() ? `captured from ${sourcePerson.trim()}` : '',
          sourceDate ? `on ${sourceDate}` : '',
        ].filter(Boolean).join(' '),
        observedOn: sourceDate || undefined,
      }),
    })
    setNotes('')
    setSourceTitle('')
    setSourcePerson('')
    setSourceDate('')
  })

  const remediate = (body: Record<string, unknown>, key: string) => runAction(key, async () => {
    const result = await apiRequest<{ decisionState: DecisionState }>(`${pathFor(organisationId, assessment.id)}/decision-state/remediate`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    setDecisionState(result.decisionState)
  })

  const reviewProposals = (
    items: AcceleratorProposal[],
    action: 'accepted' | 'rejected',
  ) => runAction(`review:${action}`, async () => {
    const body = {
      commandId: createIdempotencyKey(`review-${action}`),
      items: items.map((proposal) => ({
        proposalId: proposal.id,
        expectedVersion: proposal.version,
        action,
      })),
    }
    try {
      await apiRequest(`${pathFor(organisationId, assessment.id)}/accelerators/proposals/review`, {
        method: 'POST',
        body: JSON.stringify(body),
      })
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
    const result = await apiRequest<{
      results: AcceleratorApplyResult[]
      failed: AcceleratorApplyResult[]
    }>(`${pathFor(organisationId, assessment.id)}/accelerators/proposals/apply`, {
      method: 'POST',
      body: JSON.stringify({
        commandId: createIdempotencyKey('apply-reviewed'),
        items: items.map((proposal) => ({
          proposalId: proposal.id,
          expectedVersion: proposal.version,
        })),
      }),
    })
    setApplyResults([...(result.results ?? []), ...(result.failed ?? [])])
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
    if (showAll) setProposalLimit(Math.max(proposalTotal, 50))
  }

  return (
    <section className="production-data-sheet decision-room-cockpit">
      <header>
        <div><WandSparkles size={16} /><strong>Consultant acceleration</strong></div>
        <small>{pendingProposals.length} visible review item{pendingProposals.length === 1 ? '' : 's'} · {decisionState?.reportJobs.length ?? 0} report job{(decisionState?.reportJobs.length ?? 0) === 1 ? '' : 's'}</small>
      </header>
      {error && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {error}</div>}
      <div className="decision-room-cockpit-body">
        <div className="decision-room-cockpit-actions">
          <span>Generate reviewed accelerators</span>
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
          <label className="decision-source-form" style={{ display: 'grid', gap: '0.75rem' }}>
            <span>Paste workshop notes or baseline text</span>
            <div className="workflow-source-meta">
              <input value={sourceTitle} onChange={(event) => setSourceTitle(event.target.value)} placeholder="Source title" aria-label="Workshop source title" />
              <input value={sourcePerson} onChange={(event) => setSourcePerson(event.target.value)} placeholder="Person / role quoted" aria-label="Workshop contributor" />
              <input type="date" value={sourceDate} onChange={(event) => setSourceDate(event.target.value)} aria-label="Workshop date" />
            </div>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Paste titled workshop notes with exact quotes. Accepted output remains review-only evidence until separately attested."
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

      <ReviewQueue
        proposals={pendingProposals}
        runs={runs}
        total={proposalTotal || pendingProposals.length}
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
