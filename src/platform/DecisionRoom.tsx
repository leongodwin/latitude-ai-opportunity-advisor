import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  CircleAlert,
  FileText,
  Route,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import type { ViewId } from '../types'
import { AcceleratorConsole } from './AcceleratorConsole'
import type {
  AssessmentCockpit,
  DiscoveryItem,
  KnowledgeItem,
  OrganisationProfile,
  ProductionOpportunity,
  RoadmapInitiativeRecord,
  SharedAssessment,
  ValidationRecord,
} from './types'

interface DecisionRoomProps {
  organisationId: string
  assessment: SharedAssessment
  onNavigate: (view: ViewId) => void
}

interface RoomData {
  progress: {
    progress: number
    breakdown: Record<string, number>
    readiness: string
  }
  opportunities: ProductionOpportunity[]
  validations: ValidationRecord[]
  initiatives: RoadmapInitiativeRecord[]
  discovery: DiscoveryItem[]
  knowledge: KnowledgeItem[]
  proposals: GeneratedProposal[]
  artifacts: SourceArtifact[]
  claims: NumericClaim[]
  profile: OrganisationProfile & { name?: string; industry?: string; employeeCount?: number | null; profileVersion?: number; version?: number; updatedAt?: string }
  readiness: {
    ready: boolean
    blockers: string[]
    gates: Array<{ id: string; label: string; passed: boolean; detail: string }>
  }
  decisions: Array<{ id: string; decision: 'approve' | 'validate' | 'defer' | 'reject'; rationale: string; createdAt: string; decidedByName?: string }>
  cockpit: AssessmentCockpit
}

interface SourceArtifact {
  id: string
  kind: 'document' | 'interview' | 'system' | 'data_extract' | 'other'
  title: string
  uri: string
  status: 'active' | 'archived'
  version: number
}

interface NumericClaim {
  id: string
  fieldPath: string
  claimedValue: number
  unit: string
  validationStatus: 'pending' | 'confirmed' | 'rejected'
}

interface GeneratedProposal {
  id: string
  targetType: string
  targetId: string | null
  operation: string
  proposedChanges: Record<string, unknown>
  rationale: string
  model: string
  status: 'pending' | 'accepted' | 'rejected' | 'superseded'
  version: number
  provenance: Array<{ fieldPath: string; sourceQuote: string; confidence: string }>
}

export function DecisionRoom({ organisationId, assessment, onNavigate }: DecisionRoomProps) {
  const [data, setData] = useState<RoomData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [artifactTitle, setArtifactTitle] = useState('')
  const [artifactKind, setArtifactKind] = useState<SourceArtifact['kind']>('document')
  const [artifactUri, setArtifactUri] = useState('')
  const [governing, setGoverning] = useState(false)
  const [selectedOpportunityId, setSelectedOpportunityId] = useState<string | null>(null)
  const [governanceRationale, setGovernanceRationale] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const [remediating, setRemediating] = useState(false)

  useEffect(() => {
    let cancelled = false
    const path = `/api/organisations/${organisationId}/assessments/${assessment.id}`
    void Promise.all([
      apiRequest<{ opportunities: ProductionOpportunity[] }>(`${path}/opportunities`),
      apiRequest<{ validations: ValidationRecord[] }>(`${path}/validations`),
      apiRequest<{ initiatives: RoadmapInitiativeRecord[] }>(`${path}/roadmap`),
      apiRequest<{ items: DiscoveryItem[] }>(`${path}/discovery`),
      apiRequest<{ items: KnowledgeItem[] }>(`/api/organisations/${organisationId}/knowledge`),
      apiRequest<{ proposals: GeneratedProposal[] }>(`${path}/proposals`),
      apiRequest<{ artifacts: SourceArtifact[] }>(`${path}/source-artifacts`),
      apiRequest<{ claims: NumericClaim[] }>(`${path}/numeric-claims`),
      apiRequest<RoomData['progress']>(`${path}/progress`),
      apiRequest<{ profile: RoomData['profile'] }>(`/api/organisations/${organisationId}/profile`),
      apiRequest<RoomData['readiness']>(`${path}/readiness`),
      apiRequest<{ decisions: RoomData['decisions'] }>(`${path}/governance-decisions`),
      apiRequest<{ cockpit: AssessmentCockpit }>(`${path}/cockpit`),
    ])
      .then(([opportunities, validations, roadmap, discovery, knowledge, proposals, artifacts, claims, progress, profile, readiness, decisions, cockpit]) => {
        if (!cancelled) {
          setData({
            opportunities: opportunities.opportunities,
            validations: validations.validations,
            initiatives: roadmap.initiatives,
            discovery: discovery.items,
            knowledge: knowledge.items,
            proposals: proposals.proposals,
            artifacts: artifacts.artifacts,
            claims: claims.claims,
            progress,
            profile: profile.profile,
            readiness,
            decisions: decisions.decisions,
            cockpit: cockpit.cockpit,
          })
          setSelectedOpportunityId((current) =>
            current && opportunities.opportunities.some((item) => item.id === current)
              ? current
              : opportunities.opportunities[0]?.id ?? null,
          )
          setError(null)
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Decision Room data could not be loaded.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [assessment.id, organisationId, refreshKey])

  const composeRoadmapAndAsks = async () => {
    if (composing) return
    setComposing(true)
    try {
      const preview = await apiRequest<{
        roadmapDrafts: Array<{ opportunityId: string }>
        decisionAskDrafts: Array<{ ask: string }>
      }>(`${pathFor(organisationId, assessment.id)}/roadmap-composer/preview`)
      if (!preview.roadmapDrafts.length && !preview.decisionAskDrafts.length) {
        setError(null)
        setComposing(false)
        return
      }
      await apiRequest(`${pathFor(organisationId, assessment.id)}/roadmap-composer/apply`, {
        method: 'POST',
        body: JSON.stringify({
          opportunityIds: preview.roadmapDrafts.map((draft) => draft.opportunityId),
          decisionAsks: preview.decisionAskDrafts.map((draft) => draft.ask),
        }),
      })
      setRefreshKey((value) => value + 1)
      setError(null)
    } catch (composeError) {
      setError(composeError instanceof Error ? composeError.message : 'Roadmap and decision asks could not be composed.')
    } finally {
      setComposing(false)
    }
  }

  const generateRemediationAsks = async () => {
    if (remediating || !data) return
    setRemediating(true)
    try {
      const openGates = (data.readiness.gates ?? []).filter((g) => !g.passed)
      const asks = openGates.map((gate) => {
        if (gate.id === 'evidence') return 'Conduct 30-min process owner walkthrough to confirm evidence for unverified activities'
        if (gate.id === 'owners') return 'Appoint accountable department business owners for candidate opportunities'
        if (gate.id === 'value') return 'Request finance controller review to validate low, base, and high outcome assumptions'
        if (gate.id === 'solutions') return 'Confirm Microsoft architecture prerequisites and licensing with enterprise IT'
        if (gate.id === 'roadmap') return 'Review and validate milestone dates and pilot scope with steering committee'
        return `Governance follow-up required: ${gate.label} - ${gate.detail}`
      })

      if (asks.length > 0) {
        await apiRequest(`${pathFor(organisationId, assessment.id)}/roadmap-composer/apply`, {
          method: 'POST',
          body: JSON.stringify({
            opportunityIds: [],
            decisionAsks: asks,
          }),
        })
        setRefreshKey((v) => v + 1)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate remediation asks')
    } finally {
      setRemediating(false)
    }
  }

  const opportunities = data?.opportunities ?? []
  const validated = useMemo(
    () => data?.validations.filter((item) => item.outcome === 'confirmed' || item.status === 'validated').length ?? 0,
    [data?.validations],
  )
  const microsoftMapped = opportunities.filter((item) => item.microsoftProducts.length > 0).length
  const roadmapReady = data?.initiatives.filter((item) =>
    (item.status === 'ready' || item.status === 'in_progress')
    && Boolean(item.ownerUserId)
    && Boolean(item.targetDate)
    && item.successMeasures.length > 0,
  ).length ?? 0
  const shortlisted = data?.discovery.filter((item) => item.kind === 'use_case' && item.status === 'selected').length ?? 0
  const annualValue = opportunities.reduce(
    (sum, item) => sum + (item.annualValueBase ?? item.annualValue ?? 0),
    0,
  )
  const pendingProposals = data?.proposals.filter((item) => item.status === 'pending') ?? []
  const pendingClaims = data?.claims.filter((item) => item.validationStatus === 'pending') ?? []
  const selectedOpportunity = opportunities.find((item) => item.id === selectedOpportunityId) ?? null
  const overlapPairs = opportunities.flatMap((left, index) =>
    opportunities.slice(index + 1).filter((right) => {
      const leftWords = new Set(left.title.toLowerCase().split(/\W+/).filter((word) => word.length > 4))
      const shared = right.title.toLowerCase().split(/\W+/).filter((word) => leftWords.has(word))
      return shared.length > 0
    }).map((right) => `${left.title} / ${right.title}`),
  )
  const coveredOpportunities = opportunities.filter((opportunity) =>
    data?.validations.some((item) =>
      item.opportunityId === opportunity.id
      && (item.outcome === 'confirmed' || item.status === 'validated')
      && Boolean(item.sourceReference.trim() || (
        item.sourceArtifactId
        && data.artifacts.some((artifact) => artifact.id === item.sourceArtifactId && artifact.status === 'active')
      )),
    ),
  ).length
  const evidenceCoverage = opportunities.length
    ? Math.round((coveredOpportunities / opportunities.length) * 100)
    : 0

  const draftPacks = async () => {
    if (!opportunities.length || working) return
    setWorking(true)
    try {
      const results = await Promise.all(opportunities
        .filter((opportunity) => !pendingProposals.some((proposal) => proposal.targetId === opportunity.id))
        .map((opportunity) => apiRequest<{ proposal: GeneratedProposal }>(`${pathFor(organisationId, assessment.id)}/proposals`, {
          method: 'POST',
          body: JSON.stringify({
            targetType: 'opportunity',
            targetId: opportunity.id,
            operation: 'update',
            proposedChanges: {
              desiredOutcome: opportunity.desiredOutcome || `Improve ${opportunity.title.toLowerCase()}.`,
              nextStep: opportunity.nextStep || 'Confirm owner, evidence and pilot scope with leadership.',
              status: opportunity.status === 'candidate' ? 'review' : opportunity.status,
            },
            rationale: 'Structured opportunity-pack draft generated from the current production record. Review each field before accepting.',
            model: 'latitude-deterministic-pack-v1',
          }),
        })))
      const created = results.map((result) => result.proposal)
      setData((current) => current ? { ...current, proposals: [...created, ...current.proposals] } : current)
    } catch (draftError) {
      setError(draftError instanceof Error ? draftError.message : 'Opportunity pack could not be drafted.')
    } finally {
      setWorking(false)
    }
  }

  const reviewProposal = async (proposal: GeneratedProposal, action: 'accept' | 'reject') => {
    setWorking(true)
    try {
      await apiRequest(`${pathFor(organisationId, assessment.id)}/proposals/${proposal.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: proposal.version }),
      })
      setData((current) => current ? { ...current, proposals: current.proposals.map((item) => item.id === proposal.id ? { ...item, status: action === 'accept' ? 'accepted' : 'rejected', version: item.version + 1 } : item) } : current)
      if (action === 'accept') setRefreshKey((value) => value + 1)
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Proposal review could not be saved.')
    } finally {
      setWorking(false)
    }

  }

  const recordGovernanceDecision = async (
    decision: 'approve' | 'validate' | 'defer' | 'reject',
  ) => {
    if (governing || !selectedOpportunityId || governanceRationale.trim().length < 8) {
      setError('Select an opportunity and provide at least 8 characters of rationale before recording a decision.')
      return
    }
    setGoverning(true)
    try {
      const result = await apiRequest<{
        decision: RoomData['decisions'][number]
        readiness: RoomData['readiness']
      }>(`${pathFor(organisationId, assessment.id)}/governance-decisions`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          opportunityId: selectedOpportunityId,
          rationale: governanceRationale.trim(),
        }),
      })
      setData((current) => current ? {
        ...current,
        decisions: [result.decision, ...current.decisions],
        readiness: result.readiness,
      } : current)
      setGovernanceRationale('')
      setNotice(`${decision[0].toUpperCase()}${decision.slice(1)} recorded for ${opportunities.find((item) => item.id === selectedOpportunityId)?.title ?? 'the selected opportunity'}.`)
      setRefreshKey((value) => value + 1)
      setError(null)
    } catch (decisionError) {
      setNotice(null)
      setError(decisionError instanceof Error ? decisionError.message : 'Governance decision could not be saved.')
    } finally {
      setGoverning(false)
    }
  }

  const addArtifact = async (event: React.FormEvent) => {
    event.preventDefault()
    if (artifactTitle.trim().length < 2 || working) return
    setWorking(true)
    try {
      const result = await apiRequest<{ artifact: SourceArtifact }>(`${pathFor(organisationId, assessment.id)}/source-artifacts`, {
        method: 'POST',
        body: JSON.stringify({ kind: artifactKind, title: artifactTitle.trim(), uri: artifactUri.trim() }),
      })
      setData((current) => current ? { ...current, artifacts: [result.artifact, ...current.artifacts] } : current)
      setArtifactTitle('')
      setArtifactUri('')
    } catch (artifactError) {
      setError(artifactError instanceof Error ? artifactError.message : 'Source artifact could not be saved.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="page production-stage-page decision-room-page">
      <div className="page-heading">
        <div>
          <span className="breadcrumb-line">{assessment.name} <span aria-hidden="true">/</span> Leadership view</span>
          <h1>Decision Room</h1>
          <p>A concise readout of what leadership can decide now, what remains a hypothesis and what should happen next.</p>
        </div>
        <div className="heading-actions">
          <span className="data-label">Traceable assessment record</span>
          <button className="secondary-button" onClick={() => onNavigate('report')}>
            <FileText size={15} /> Executive report
          </button>
        </div>
      </div>

      {error && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {error}</div>}
      {notice && <div className="workbench-success" role="status">{notice}</div>}

      <section className="decision-room-hero">
        <div>
          <span className="eyebrow"><Sparkles size={14} /> Leadership decision brief</span>
          <h2>{opportunities.length ? `${opportunities.length} opportunities are in view` : 'Build the first decision-ready opportunity'}</h2>
          <p>
            Use this room to move from a long assessment record to a small set of explicit decisions.
            Every number remains labelled as validated, estimated or still requiring evidence.
          </p>
          {data?.progress && <div className="decision-room-progress"><strong>{data.progress.progress}% ready</strong><span>{data.progress.readiness.replaceAll('_', ' ')}</span></div>}
        </div>
        <div className="decision-room-hero-actions">
          <button className="secondary-button" onClick={() => void draftPacks()} disabled={!opportunities.length || working}>
            <Sparkles size={15} /> {working ? 'Drafting...' : 'Draft opportunity packs'}
          </button>
          <button className="primary-button" onClick={() => onNavigate('portfolio')}>
            Review opportunities <ArrowRight size={15} />
          </button>
          <button className="text-button" onClick={() => onNavigate('assessment')}>
            Add evidence
          </button>
        </div>
      </section>

      {data?.profile && (
        <section className="production-data-sheet decision-room-profile">
          <header><div><Target size={16} /><strong>Organisation context</strong></div><small>Profile v{data.profile.profileVersion ?? data.profile.version}</small></header>
          <p>{data.profile.profileSummary || 'No profile summary has been recorded yet. Decisions remain intentionally conservative until context is supplied.'}</p>
          <div className="decision-profile-meta">
            {data.profile.name && <span><strong>{data.profile.name}</strong><small>{data.profile.industry || 'Industry not recorded'}</small></span>}
            {data.profile.operatingModel && <span><strong>Operating model</strong><small>{data.profile.operatingModel}</small></span>}
            {data.profile.technologyLandscape && <span><strong>Technology landscape</strong><small>{data.profile.technologyLandscape}</small></span>}
          </div>
        </section>
      )}

      <div className="decision-room-metrics">
        <div><small>Potential annual value</small><strong>{opportunities.length ? `${opportunities[0]?.currency ?? 'GBP'} ${Math.round(annualValue).toLocaleString()}` : 'Not modelled'}</strong><span>Current opportunity hypotheses</span></div>
        <div><small>Evidence coverage</small><strong>{evidenceCoverage}%</strong><span>{validated} confirmed validation record{validated === 1 ? '' : 's'}</span></div>
        <div><small>Microsoft fit</small><strong>{microsoftMapped}/{opportunities.length || 0}</strong><span>Opportunities mapped to products</span></div>
        <div><small>Roadmap ready</small><strong>{roadmapReady}</strong><span>Initiative{roadmapReady === 1 ? '' : 's'} with a next move</span></div>
      </div>

      <div className="decision-room-grid">
        <section className="production-data-sheet decision-room-card">
          <header><div><Target size={16} /><strong>Decisions to make</strong></div><small>{opportunities.length} in portfolio</small></header>
          {opportunities.length ? (
            <div className="decision-room-list">
              {opportunities.slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  className={item.id === selectedOpportunityId ? 'is-selected' : undefined}
                  aria-pressed={item.id === selectedOpportunityId}
                  onClick={() => {
                    setSelectedOpportunityId(item.id)
                    onNavigate('portfolio')
                  }}
                >
                  <span className={`decision-signal ${item.valueValidated ? 'ready' : 'attention'}`} />
                  <span><strong>{item.title}</strong><small>{item.nextStep || 'Confirm owner, evidence and next action.'}{item.annualValueLow != null && item.annualValueHigh != null ? ` · ${item.currency} ${Math.round(item.annualValueLow).toLocaleString()}–${Math.round(item.annualValueHigh).toLocaleString()} range` : ''}</small></span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          ) : (
            <div className="production-stage-empty"><h2>No opportunities promoted</h2><p>{shortlisted ? `${shortlisted} shortlisted use case${shortlisted === 1 ? '' : 's'} can be promoted.` : 'Start with guided discovery to create a focused shortlist.'}</p><button className="primary-button" onClick={() => onNavigate('assessment')}>Open discovery <ArrowRight size={15} /></button></div>
          )}
        </section>
        {overlapPairs.length > 0 && <section className="decision-room-overlap"><strong>Portfolio check: possible overlap</strong><span>{overlapPairs[0]} share language and may benefit from one common foundation. Confirm whether they are separate decisions or one larger initiative.</span></section>}

        <section className="production-data-sheet decision-room-card">
          <header><div><ShieldCheck size={16} /><strong>Confidence and gaps</strong></div><small>What to resolve before approval</small></header>
          <div className="decision-gap-list">
            {(data?.readiness.gates ?? []).map((gate) => <DecisionGap key={gate.id} label={gate.label} value={gate.detail} tone={gate.passed ? 'good' : 'attention'} />)}
          </div>
          <div className="decision-room-card-footer"><button className="secondary-button" onClick={() => onNavigate('value')}><BarChart3 size={14} /> Open value</button><button className="secondary-button" onClick={() => onNavigate('roadmap')}><Route size={14} /> Open roadmap</button></div>
        </section>
      </div>
      {data?.cockpit && (
        <section className="production-data-sheet decision-room-cockpit">
          <header>
            <div><Target size={16} /><strong>Completion cockpit</strong></div>
            <small>{data.cockpit.gatesPassed}/{data.cockpit.gatesTotal} gates passed · {data.cockpit.effortRemaining.label}</small>
          </header>
          <div className="decision-room-cockpit-body">
            <div className="decision-room-cockpit-actions">
              <span>Suggested next actions</span>
              <ol>
                {data.cockpit.nextActions.map((action) => <li key={action}>{action}</li>)}
              </ol>
            </div>
            <div className="decision-room-cockpit-meta">
              <span><strong>{data.cockpit.preparation.openTasks}</strong> open preparation task{data.cockpit.preparation.openTasks === 1 ? '' : 's'}{data.cockpit.preparation.overdueTasks ? ` (${data.cockpit.preparation.overdueTasks} overdue)` : ''}</span>
              <span><strong>{data.cockpit.preparation.openAsks}</strong> open decision ask{data.cockpit.preparation.openAsks === 1 ? '' : 's'}{data.cockpit.preparation.overdueAsks ? ` (${data.cockpit.preparation.overdueAsks} overdue)` : ''}</span>
              {data.cockpit.preparation.nextDueDate && <span>Next due <strong>{data.cockpit.preparation.nextDueDate}</strong></span>}
            </div>
          </div>
          <div className="decision-room-card-footer">
            <button className="secondary-button" disabled={composing || !opportunities.length} onClick={() => void composeRoadmapAndAsks()}>
              <Sparkles size={14} /> {composing ? 'Composing...' : 'Compose roadmap & decision asks'}
            </button>
            <button
              className="secondary-button"
              disabled={remediating || !opportunities.length}
              onClick={() => void generateRemediationAsks()}
            >
              <Target size={14} /> {remediating ? 'Generating asks...' : 'Auto-generate remediation asks for open gates'}
            </button>
          </div>
        </section>
      )}
      <AcceleratorConsole organisationId={organisationId} assessment={assessment} />
      <section className="production-data-sheet decision-room-governance">
        <header><div><ShieldCheck size={16} /><strong>Governance record</strong></div><small>{data?.readiness.ready ? 'All approval gates passed' : `${data?.readiness.blockers.length ?? 0} approval gate${(data?.readiness.blockers.length ?? 0) === 1 ? '' : 's'} open`}</small></header>
        <p className="production-sheet-note">Choose one opportunity and record the leadership rationale. Approve is enabled only when every readiness gate passes.</p>
        <div className="decision-governance-target">
          <label>
            <span>Decision target</span>
            <select
              value={selectedOpportunityId ?? ''}
              onChange={(event) => setSelectedOpportunityId(event.target.value || null)}
              aria-label="Decision target opportunity"
            >
              <option value="" disabled>Select an opportunity</option>
              {opportunities.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <div className="decision-governance-target-summary">
            <strong>{selectedOpportunity?.title ?? 'No opportunity selected'}</strong>
            <small>{selectedOpportunity?.nextStep || 'Select an opportunity to see its next step.'}</small>
          </div>
        </div>
        <label className="decision-governance-rationale">
          <span>Leadership rationale</span>
          <textarea
            value={governanceRationale}
            onChange={(event) => setGovernanceRationale(event.target.value)}
            placeholder="Record why this opportunity is approved, validated next, deferred or rejected."
            rows={3}
            aria-label="Leadership rationale"
          />
        </label>
        <div className="decision-governance-actions">
          <button className="primary-button" disabled={!data?.readiness.ready || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('approve')}>Approve</button>
          <button className="secondary-button" disabled={governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('validate')}>Validate next</button>
          <button className="secondary-button" disabled={governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('defer')}>Defer</button>
          <button className="text-button" disabled={governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('reject')}>Reject</button>
        </div>
        {!!data?.decisions.length && <div className="decision-history">{data.decisions.slice(0, 4).map((item) => <span key={item.id}><strong>{item.decision}</strong><small>{new Date(item.createdAt).toLocaleString()}</small></span>)}</div>}
      </section>
      <section className="production-data-sheet decision-room-proposals">
        <header><div><Sparkles size={16} /><strong>Review queue</strong></div><small>{pendingProposals.length} pending proposal{pendingProposals.length === 1 ? '' : 's'}</small></header>
        {pendingProposals.length ? pendingProposals.map((proposal) => (
          <article key={proposal.id} className="decision-proposal">
            <div><strong>{opportunities.find((item) => item.id === proposal.targetId)?.title ?? 'Opportunity update'}</strong><p>{proposal.rationale}</p><small>{Object.keys(proposal.proposedChanges).join(' · ')} · Review-only draft</small></div>
            <div className="decision-proposal-actions"><button className="text-button" disabled={working} onClick={() => void reviewProposal(proposal, 'reject')}>Reject</button><button className="primary-button" disabled={working} onClick={() => void reviewProposal(proposal, 'accept')}>Accept fields</button></div>
          </article>
        )) : <p className="production-sheet-note">Drafting creates a reviewable pack from the opportunity records. Nothing changes until a consultant accepts the proposed fields.</p>}
      </section>
      <section className="production-data-sheet decision-room-sources">
        <header><div><FileText size={16} /><strong>Evidence register</strong></div><small>{data?.artifacts.length ?? 0} source{data?.artifacts.length === 1 ? '' : 's'} · {pendingClaims.length} numeric claim{pendingClaims.length === 1 ? '' : 's'} to validate</small></header>
        <form className="decision-source-form" onSubmit={(event) => void addArtifact(event)}>
          <select value={artifactKind} onChange={(event) => setArtifactKind(event.target.value as SourceArtifact['kind'])} aria-label="Evidence type"><option value="document">Document</option><option value="interview">Interview</option><option value="system">System observation</option><option value="data_extract">Data extract</option><option value="other">Other</option></select>
          <input value={artifactTitle} onChange={(event) => setArtifactTitle(event.target.value)} placeholder="Add a source, workshop or document" aria-label="Evidence title" />
          <input value={artifactUri} onChange={(event) => setArtifactUri(event.target.value)} placeholder="Reference or link (optional)" aria-label="Evidence reference" />
          <button className="secondary-button" disabled={working || artifactTitle.trim().length < 2}>Register source</button>
        </form>
        {data?.artifacts.length ? <div className="decision-source-list">{data.artifacts.slice(0, 4).map((artifact) => <span key={artifact.id}><strong>{artifact.title}</strong><small>{artifact.kind.replace('_', ' ')}</small></span>)}</div> : <p className="production-sheet-note">Register the meeting, document or system observation behind a decision so later proposals can point back to an accountable source.</p>}
      </section>
    </div>
  )
}

function pathFor(organisationId: string, assessmentId: string) {
  return `/api/organisations/${organisationId}/assessments/${assessmentId}`
}

function DecisionGap({ label, value, tone }: { label: string; value: string; tone: 'good' | 'attention' }) {
  return <div className="decision-gap"><span className={`decision-gap-icon ${tone}`} aria-hidden="true">{tone === 'good' ? '✓' : '!'}</span><span><strong>{label}</strong><small>{value}</small></span></div>
}
