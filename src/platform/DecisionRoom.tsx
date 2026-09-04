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
  ReadinessState,
  RoadmapInitiativeRecord,
  SharedAssessment,
  ValidationRecord,
  WorkflowCapabilities,
} from './types'
import { CaseDrawer } from './workflow/CaseDrawer'

interface DecisionRoomProps {
  organisationId: string
  assessment: SharedAssessment
  onNavigate: (view: ViewId) => void
  capabilities: WorkflowCapabilities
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
  artifacts: SourceArtifact[]
  claims: NumericClaim[]
  profile: OrganisationProfile & { name?: string; industry?: string; employeeCount?: number | null; profileVersion?: number; version?: number; updatedAt?: string }
  readiness: ReadinessState
  decisions: Array<{ id: string; opportunityId?: string | null; decision: 'approve' | 'validate' | 'defer' | 'reject'; rationale: string; createdAt: string; decidedByName?: string }>
  cockpit: AssessmentCockpit
}

interface SourceArtifact {
  id: string
  kind: 'document' | 'interview' | 'workshop' | 'system' | 'data_extract' | 'other'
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

function pathFor(organisationId: string, assessmentId: string) {
  return `/api/organisations/${organisationId}/assessments/${assessmentId}`
}

function formatValueRange(opportunity: ProductionOpportunity) {
  const low = opportunity.annualValueLow
  const base = opportunity.annualValueBase ?? opportunity.annualValue
  const high = opportunity.annualValueHigh
  if (low !== undefined && low !== null && high !== undefined && high !== null) {
    return `${opportunity.currency} ${Math.round(low).toLocaleString()}-${Math.round(high).toLocaleString()}`
  }
  if (base !== undefined && base !== null) return `${opportunity.currency} ${Math.round(base).toLocaleString()}`
  return 'Value unknown'
}

function groupedCurrencySummary(opportunities: ProductionOpportunity[]) {
  const groups = new Map<string, { currency: string; validated: number; provisional: number; unknown: number }>()
  for (const opportunity of opportunities) {
    const row = groups.get(opportunity.currency) ?? {
      currency: opportunity.currency,
      validated: 0,
      provisional: 0,
      unknown: 0,
    }
    const value = opportunity.annualValueBase ?? opportunity.annualValue
    if (value === null || value === undefined) row.unknown += 1
    else if (opportunity.valueValidated) row.validated += value
    else row.provisional += value
    groups.set(opportunity.currency, row)
  }
  return [...groups.values()]
}

export function DecisionRoom({
  organisationId,
  assessment,
  onNavigate,
  capabilities,
}: DecisionRoomProps) {
  const [data, setData] = useState<RoomData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [partialErrors, setPartialErrors] = useState<string[]>([])
  const [working, setWorking] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [artifactTitle, setArtifactTitle] = useState('')
  const [artifactKind, setArtifactKind] = useState<SourceArtifact['kind']>('document')
  const [artifactUri, setArtifactUri] = useState('')
  const [selectedOpportunityId, setSelectedOpportunityId] = useState<string | null>(null)
  const [drawerSource, setDrawerSource] = useState<string | undefined>()
  const [governing, setGoverning] = useState(false)
  const [governanceRationaleByCase, setGovernanceRationaleByCase] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const path = pathFor(organisationId, assessment.id)
    const loaders = [
      apiRequest<{ opportunities: ProductionOpportunity[] }>(`${path}/opportunities`).then((value) => ['opportunities', value] as const),
      apiRequest<{ validations: ValidationRecord[] }>(`${path}/validations`).then((value) => ['validations', value] as const),
      apiRequest<{ initiatives: RoadmapInitiativeRecord[] }>(`${path}/roadmap`).then((value) => ['initiatives', value] as const),
      apiRequest<{ items: DiscoveryItem[] }>(`${path}/discovery`).then((value) => ['discovery', value] as const),
      apiRequest<{ items: KnowledgeItem[] }>(`/api/organisations/${organisationId}/knowledge`).then((value) => ['knowledge', value] as const),
      apiRequest<{ artifacts: SourceArtifact[] }>(`${path}/source-artifacts`).then((value) => ['artifacts', value] as const),
      apiRequest<{ claims: NumericClaim[] }>(`${path}/numeric-claims`).then((value) => ['claims', value] as const),
      apiRequest<RoomData['progress']>(`${path}/progress`).then((value) => ['progress', value] as const),
      apiRequest<{ profile: RoomData['profile'] }>(`/api/organisations/${organisationId}/profile`).then((value) => ['profile', value] as const),
      apiRequest<ReadinessState>(`${path}/readiness`).then((value) => ['readiness', value] as const),
      apiRequest<{ decisions: RoomData['decisions'] }>(`${path}/governance-decisions`).then((value) => ['decisions', value] as const),
      apiRequest<{ cockpit: AssessmentCockpit }>(`${path}/cockpit`).then((value) => ['cockpit', value] as const),
    ]
    void Promise.allSettled(loaders).then((results) => {
      if (cancelled) return
      const failed = results
        .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
        .map((result) => result.reason instanceof Error ? result.reason.message : 'A decision-room read failed.')
      const values = new Map<string, unknown>()
      results.forEach((result) => {
        if (result.status === 'fulfilled') values.set(result.value[0], result.value[1])
      })
      const opportunities = (values.get('opportunities') as { opportunities: ProductionOpportunity[] } | undefined)?.opportunities ?? []
      setData({
        opportunities,
        validations: (values.get('validations') as { validations: ValidationRecord[] } | undefined)?.validations ?? [],
        initiatives: (values.get('initiatives') as { initiatives: RoadmapInitiativeRecord[] } | undefined)?.initiatives ?? [],
        discovery: (values.get('discovery') as { items: DiscoveryItem[] } | undefined)?.items ?? [],
        knowledge: (values.get('knowledge') as { items: KnowledgeItem[] } | undefined)?.items ?? [],
        artifacts: (values.get('artifacts') as { artifacts: SourceArtifact[] } | undefined)?.artifacts ?? [],
        claims: (values.get('claims') as { claims: NumericClaim[] } | undefined)?.claims ?? [],
        progress: (values.get('progress') as RoomData['progress'] | undefined) ?? {
          progress: assessment.progress,
          breakdown: assessment.progressBreakdown ?? {},
          readiness: assessment.readiness ?? 'building',
        },
        profile: (values.get('profile') as { profile: RoomData['profile'] } | undefined)?.profile ?? {
          profileSummary: '',
          operatingModel: '',
          primaryLocation: '',
          annualRevenueBand: '',
          technologyLandscape: '',
          strategicPriorities: [],
          businessConstraints: [],
          microsoftContext: {},
          aiMaturity: null,
          dataMaturity: null,
          automationMaturity: null,
          governanceMaturity: null,
          maturityNotes: '',
          profileVersion: 0,
          profileUpdatedBy: null,
        },
        readiness: (values.get('readiness') as ReadinessState | undefined) ?? {
          ready: false,
          blockers: [],
          gates: [],
        },
        decisions: (values.get('decisions') as { decisions: RoomData['decisions'] } | undefined)?.decisions ?? [],
        cockpit: (values.get('cockpit') as { cockpit: AssessmentCockpit } | undefined)?.cockpit ?? {
          progress: assessment.progress,
          readinessState: assessment.readiness ?? 'building',
          gatesPassed: 0,
          gatesTotal: 0,
          blockers: [],
          nextActions: [],
          preparation: { openTasks: 0, overdueTasks: 0, openAsks: 0, overdueAsks: 0, nextDueDate: null },
          effortRemaining: { openItems: 0, level: 'moderate', label: 'Effort not calculated' },
        },
      })
      setPartialErrors(failed)
      setError(null)
    }).catch((loadError) => {
      if (!cancelled) {
        setError(loadError instanceof Error ? loadError.message : 'Decision Room data could not be loaded.')
      }
    })
    return () => {
      cancelled = true
    }
  }, [assessment.id, assessment.progress, assessment.progressBreakdown, assessment.readiness, organisationId, refreshKey])

  const opportunities = useMemo(() => data?.opportunities ?? [], [data?.opportunities])
  const selectedOpportunity = opportunities.find((item) => item.id === selectedOpportunityId) ?? null
  const governanceRationale = selectedOpportunityId ? governanceRationaleByCase[selectedOpportunityId] ?? '' : ''
  const currencyGroups = useMemo(() => groupedCurrencySummary(opportunities), [opportunities])
  const pendingClaims = data?.claims.filter((item) => item.validationStatus === 'pending') ?? []
  const microsoftMapped = opportunities.filter((item) => item.microsoftProducts.length > 0).length
  const roadmapReady = data?.initiatives.filter((item) =>
    (item.status === 'ready' || item.status === 'in_progress')
    && Boolean(item.ownerUserId)
    && Boolean(item.targetDate)
    && item.successMeasures.length > 0,
  ).length ?? 0
  const coveredOpportunities = opportunities.filter((opportunity) =>
    data?.validations.some((item) =>
      item.opportunityId === opportunity.id
      && (item.status === 'validated' || item.outcome === 'confirmed')
      && Boolean(item.sourceReference.trim() || item.sourceArtifactId),
    ),
  ).length
  const evidenceCoverage = opportunities.length
    ? Math.round((coveredOpportunities / opportunities.length) * 100)
    : 0
  const workQueue = useMemo(() => {
    const gateItems = (data?.readiness.gates ?? [])
      .filter((gate) => !gate.passed)
      .map((gate) => ({
        id: `gate:${gate.id}:${gate.targetId ?? 'assessment'}`,
        title: gate.label,
        detail: gate.detail,
        targetId: gate.targetId ?? null,
        route: gate.scope === 'roadmap' ? 'roadmap' as ViewId : gate.targetId ? 'portfolio' as ViewId : 'assessment' as ViewId,
        materiality: gate.reasonCode ?? 'readiness gate',
      }))
    const caseItems = opportunities
      .filter((item) => !item.ownerUserId || !item.nextStep || !item.microsoftProducts.length || !item.valueValidated)
      .slice(0, 8)
      .map((item) => ({
        id: `case:${item.id}`,
        title: item.title,
        detail: !item.ownerUserId
          ? 'Assign accountable owner'
          : !item.valueValidated
            ? 'Value needs explicit attestation'
            : !item.microsoftProducts.length
              ? 'Microsoft pathway needs review'
              : 'Next validation step missing',
        targetId: item.id,
        route: 'portfolio' as ViewId,
        materiality: formatValueRange(item),
      }))
    return [...gateItems, ...caseItems].slice(0, 10)
  }, [data?.readiness.gates, opportunities])

  const recordGovernanceDecision = async (
    decision: 'approve' | 'validate' | 'defer' | 'reject',
  ) => {
    if (governing || !selectedOpportunityId || governanceRationale.trim().length < 8 || !capabilities.canRecordGovernance) {
      setError('Select an opportunity and provide at least 8 characters of rationale before recording a decision.')
      return
    }
    setGoverning(true)
    try {
      const result = await apiRequest<{
        decision: RoomData['decisions'][number]
        readiness: ReadinessState
      }>(`${pathFor(organisationId, assessment.id)}/governance-decisions`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          opportunityId: selectedOpportunityId,
          rationale: governanceRationale.trim(),
          ...((decision === 'approve' || decision === 'reject') && selectedOpportunity
            ? { expectedVersion: selectedOpportunity.version }
            : {}),
        }),
      })
      setData((current) => current ? {
        ...current,
        decisions: [result.decision, ...current.decisions],
        readiness: result.readiness,
      } : current)
      setGovernanceRationaleByCase((current) => ({
        ...current,
        [selectedOpportunityId]: '',
      }))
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
      setError(null)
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
          <span className="breadcrumb-line">{assessment.name} <span aria-hidden="true">/</span> Decisions</span>
          <h1>Leadership decision brief</h1>
          <p>One presentation-ready view of decisions, uncertainty, supporting evidence and the next consultant action.</p>
        </div>
        <div className="heading-actions">
          <span className="data-label">Finalisation is publication, not approval</span>
          <button className="secondary-button" onClick={() => onNavigate('report')}>
            <FileText size={15} /> Executive report
          </button>
        </div>
      </div>

      {error && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {error}</div>}
      {partialErrors.length > 0 && (
        <div className="workbench-error" role="alert">
          <CircleAlert size={14} />
          <span>{partialErrors.length} decision-room section{partialErrors.length === 1 ? '' : 's'} could not load. Available records remain visible; retry after the backend stream finishes wiring.</span>
        </div>
      )}
      {notice && <div className="workbench-success" role="status">{notice}</div>}

      <section className="decision-room-hero">
        <div>
          <h2>{selectedOpportunity ? selectedOpportunity.title : 'Select the case leadership should decide'}</h2>
          <p>
            {selectedOpportunity
              ? selectedOpportunity.leadershipRationale || selectedOpportunity.desiredOutcome || selectedOpportunity.description
              : 'No case is selected by default. Choose a target in place so rationale, readiness gates and history stay tied to the correct opportunity.'}
          </p>
          {data?.progress && <div className="decision-room-progress"><strong>{data.progress.progress}% ready</strong><span>{data.progress.readiness.replaceAll('_', ' ')}</span></div>}
        </div>
        <div className="decision-room-hero-actions">
          <button className="primary-button" onClick={() => onNavigate('portfolio')}>
            Open case workspace <ArrowRight size={15} />
          </button>
          <button className="secondary-button" onClick={() => onNavigate('roadmap')}>
            Delivery plan <Route size={15} />
          </button>
        </div>
      </section>

      <div className="decision-room-metrics">
        <div>
          <small>Annual value ranges</small>
          <strong>{currencyGroups.length ? currencyGroups.map((group) => `${group.currency} ${Math.round(group.validated + group.provisional).toLocaleString()}`).join(' / ') : 'Not modelled'}</strong>
          <span>{currencyGroups.length > 1 ? 'Mixed currencies shown separately' : 'Validated and provisional separated below'}</span>
        </div>
        <div><small>Evidence coverage</small><strong>{evidenceCoverage}%</strong><span>{coveredOpportunities}/{opportunities.length || 0} cases with attributable evidence</span></div>
        <div><small>Microsoft fit</small><strong>{microsoftMapped}/{opportunities.length || 0}</strong><span>Opportunities mapped to products</span></div>
        <div><small>Roadmap ready</small><strong>{roadmapReady}</strong><span>Initiatives with owner, date and measure</span></div>
      </div>
      {currencyGroups.length > 0 && (
        <section className="production-data-sheet workflow-currency-ledger">
          <header><div><BarChart3 size={16} /><strong>Currency-safe value ledger</strong></div><small>Capacity is not added to monetary value</small></header>
          <div>
            {currencyGroups.map((group) => (
              <span key={group.currency}>
                <strong>{group.currency}</strong>
                <small>Validated {Math.round(group.validated).toLocaleString()} · provisional {Math.round(group.provisional).toLocaleString()} · {group.unknown} unknown</small>
              </span>
            ))}
          </div>
        </section>
      )}

      <div className="decision-room-workbench">
        <section className="production-data-sheet decision-room-card">
          <header><div><Target size={16} /><strong>Consultant work queue</strong></div><small>{workQueue.length} actionable item{workQueue.length === 1 ? '' : 's'}</small></header>
          {workQueue.length ? (
            <div className="decision-room-list">
              {workQueue.map((item, index) => (
                <button
                  key={item.id}
                  className={item.targetId === selectedOpportunityId ? 'is-selected' : undefined}
                  onClick={() => {
                    if (item.targetId) {
                      setSelectedOpportunityId(item.targetId)
                      setDrawerSource(item.title)
                    } else {
                      onNavigate(item.route)
                    }
                  }}
                >
                  <span className="decision-signal attention" />
                  <span><strong>{item.title}</strong><small>{item.detail} · {item.materiality}</small></span>
                  <small>{index + 1}/{workQueue.length}</small>
                </button>
              ))}
            </div>
          ) : (
            <div className="production-stage-empty"><h2>No immediate blockers</h2><p>Open the proposal queue or case workspace to keep refining the reviewed assessment record.</p></div>
          )}
        </section>

        <section className="production-data-sheet decision-room-card">
          <header><div><ShieldCheck size={16} /><strong>Readiness gates</strong></div><small>{data?.readiness.ready ? 'Ready to approve' : `${data?.readiness.blockers.length ?? 0} blocker${(data?.readiness.blockers.length ?? 0) === 1 ? '' : 's'}`}</small></header>
          <div className="decision-gap-list">
            {(data?.readiness.gates ?? []).map((gate) => <DecisionGap key={`${gate.id}:${gate.targetId ?? 'assessment'}`} label={gate.label} value={gate.detail} tone={gate.passed ? 'good' : 'attention'} />)}
          </div>
          <div className="decision-room-card-footer"><button className="secondary-button" onClick={() => onNavigate('value')}><BarChart3 size={14} /> Open value</button><button className="secondary-button" onClick={() => onNavigate('roadmap')}><Route size={14} /> Open roadmap</button></div>
        </section>
      </div>

      {selectedOpportunity && (
        <CaseDrawer
          opportunity={selectedOpportunity}
          gates={data?.readiness.gates ?? []}
          validations={data?.validations ?? []}
          sourceLabel={drawerSource}
          queuePosition={workQueue.findIndex((item) => item.targetId === selectedOpportunity.id) >= 0 ? `${workQueue.findIndex((item) => item.targetId === selectedOpportunity.id) + 1}/${workQueue.length}` : undefined}
          onClose={() => {
            setSelectedOpportunityId(null)
            setDrawerSource(undefined)
          }}
          onNavigate={(target) => onNavigate(target)}
        />
      )}

      {data?.cockpit && (
        <section className="production-data-sheet decision-room-cockpit">
          <header>
            <div><Target size={16} /><strong>Completion cockpit</strong></div>
            <small>{data.cockpit.gatesPassed}/{data.cockpit.gatesTotal} gates passed · {data.cockpit.effortRemaining.label}</small>
          </header>
          <div className="decision-room-cockpit-body">
            <div className="decision-room-cockpit-actions">
              <span>One next action</span>
              <ol>
                {(data.cockpit.nextActions.length ? data.cockpit.nextActions.slice(0, 1) : ['Review the first open work-queue item.']).map((action) => <li key={action}>{action}</li>)}
              </ol>
            </div>
            <div className="decision-room-cockpit-meta">
              <span><strong>{data.cockpit.preparation.openTasks}</strong> open preparation task{data.cockpit.preparation.openTasks === 1 ? '' : 's'}{data.cockpit.preparation.overdueTasks ? ` (${data.cockpit.preparation.overdueTasks} overdue)` : ''}</span>
              <span><strong>{data.cockpit.preparation.openAsks}</strong> open decision ask{data.cockpit.preparation.openAsks === 1 ? '' : 's'}{data.cockpit.preparation.overdueAsks ? ` (${data.cockpit.preparation.overdueAsks} overdue)` : ''}</span>
              {data.cockpit.preparation.nextDueDate && <span>Next due <strong>{data.cockpit.preparation.nextDueDate}</strong></span>}
            </div>
          </div>
        </section>
      )}

      {capabilities.canUseWorkflowWorkbench ? (
        <AcceleratorConsole organisationId={organisationId} assessment={assessment} />
      ) : (
        <section className="production-data-sheet workflow-opt-in-note">
          <header><div><Sparkles size={16} /><strong>Consultant workflow pilot</strong></div><small>Organisation opt-in is off by default</small></header>
          <p className="production-sheet-note">Admins can enable the reviewed accelerator workbench from Workspace admin. Safety fixes, explicit decisions and honest readiness remain active for every organisation.</p>
        </section>
      )}

      <section className="production-data-sheet decision-room-governance">
        <header><div><ShieldCheck size={16} /><strong>Governance record</strong></div><small>{data?.readiness.ready ? 'All approval gates passed' : `${data?.readiness.blockers.length ?? 0} approval gate${(data?.readiness.blockers.length ?? 0) === 1 ? '' : 's'} open`}</small></header>
        <p className="production-sheet-note">Choose one opportunity and record the leadership rationale. Approve is enabled only when every readiness gate passes.</p>
        <div className="decision-governance-target">
          <label>
            <span>Decision target</span>
            <select
              value={selectedOpportunityId ?? ''}
              onChange={(event) => {
                setSelectedOpportunityId(event.target.value || null)
                setDrawerSource('governance selector')
              }}
              aria-label="Decision target opportunity"
              disabled={governing}
            >
              <option value="">Select an opportunity</option>
              {opportunities.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <div className="decision-governance-target-summary">
            <strong>{selectedOpportunity?.title ?? 'No opportunity selected'}</strong>
            <small>{selectedOpportunity?.nextStep || 'Select an opportunity to see its next step, readiness and history.'}</small>
          </div>
        </div>
        <label className="decision-governance-rationale">
          <span>Leadership rationale</span>
          <textarea
            value={governanceRationale}
            onChange={(event) => {
              if (!selectedOpportunityId) return
              setGovernanceRationaleByCase((current) => ({
                ...current,
                [selectedOpportunityId]: event.target.value,
              }))
            }}
            placeholder="Record why this selected opportunity is approved, validated next, deferred or rejected."
            rows={3}
            disabled={!selectedOpportunityId || governing}
            aria-label="Leadership rationale"
          />
        </label>
        <div className="decision-governance-actions">
          <button className="primary-button" disabled={!capabilities.canRecordGovernance || !data?.readiness.ready || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('approve')}>Approve</button>
          <button className="secondary-button" disabled={!capabilities.canRecordGovernance || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('validate')}>Validate next</button>
          <button className="secondary-button" disabled={!capabilities.canRecordGovernance || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('defer')}>Defer</button>
          <button className="text-button" disabled={!capabilities.canRecordGovernance || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('reject')}>Reject</button>
        </div>
        {!capabilities.canRecordGovernance && <p className="production-sheet-note">Your role can inspect decisions but cannot record governance outcomes.</p>}
        {!!data?.decisions.length && (
          <div className="decision-history">
            {data.decisions.slice(0, 6).map((item) => (
              <span key={item.id}>
                <strong>{item.decision}</strong>
                <small>{opportunities.find((opportunity) => opportunity.id === item.opportunityId)?.title ?? 'Assessment'} · {item.decidedByName ?? 'Recorded user'} · {new Date(item.createdAt).toLocaleString()}</small>
                <small>{item.rationale}</small>
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="production-data-sheet decision-room-sources">
        <header><div><FileText size={16} /><strong>Evidence register</strong></div><small>{data?.artifacts.length ?? 0} source{data?.artifacts.length === 1 ? '' : 's'} · {pendingClaims.length} numeric claim{pendingClaims.length === 1 ? '' : 's'} to validate</small></header>
        <form className="decision-source-form" onSubmit={(event) => void addArtifact(event)}>
          <select value={artifactKind} onChange={(event) => setArtifactKind(event.target.value as SourceArtifact['kind'])} aria-label="Evidence type"><option value="document">Document</option><option value="interview">Interview</option><option value="workshop">Workshop</option><option value="system">System observation</option><option value="data_extract">Data extract</option><option value="other">Other</option></select>
          <input value={artifactTitle} onChange={(event) => setArtifactTitle(event.target.value)} placeholder="Add a source, workshop or document" aria-label="Evidence title" />
          <input value={artifactUri} onChange={(event) => setArtifactUri(event.target.value)} placeholder="Reference or link (optional)" aria-label="Evidence reference" />
          <button className="secondary-button" disabled={working || artifactTitle.trim().length < 2}>Register source</button>
        </form>
        {data?.artifacts.length ? <div className="decision-source-list">{data.artifacts.slice(0, 8).map((artifact) => <span key={artifact.id}><strong>{artifact.title}</strong><small>{artifact.kind.replace('_', ' ')} · v{artifact.version}</small></span>)}</div> : <p className="production-sheet-note">Register the meeting, document or system observation behind a decision so later proposals can point back to an accountable source.</p>}
      </section>
    </div>
  )
}

function DecisionGap({ label, value, tone }: { label: string; value: string; tone: 'good' | 'attention' }) {
  return <div className="decision-gap"><span className={`decision-gap-icon ${tone}`} aria-hidden="true">{tone === 'good' ? '✓' : '!'}</span><span><strong>{label}</strong><small>{value}</small></span></div>
}
