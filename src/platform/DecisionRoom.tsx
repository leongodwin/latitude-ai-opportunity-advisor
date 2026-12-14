import { useWorkspaceReads } from '../hooks/useWorkspaceReads'
import { FinancialDisputes } from './workflow/FinancialDisputes'
import { findFinancialDisputes } from '../../server/lib/financial-disputes'
import { EvidenceReview } from './workflow/EvidenceReview'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  CircleAlert,
  FileText,
  ShieldCheck,
  Target,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import type { ViewId } from '../types'
import { AcceleratorConsole } from './AcceleratorConsole'
import type {
  AssessmentCockpit,
  ProductionOpportunity,
  ReadinessState,
  RoadmapInitiativeRecord,
  SharedAssessment,
  ValidationRecord,
  WorkflowCapabilities,
} from './types'
import { decisionActions } from './workflow/decisionActions'
import './workflow/decision-room.css'
import { CaseDrawer } from './workflow/CaseDrawer'
import { EvidenceInbox } from './workflow/EvidenceInbox'
import { LiveCaseTrail } from './workflow/CaseTrail'
import { Interviews } from './workflow/Interviews'
import { PortfolioMatrix } from './InvestmentCharts'
import { caseFromLink,writeWorkspaceLink } from '../lib/workspace-link'
import { excludedFromInvestment, summariseInvestment } from '../../server/lib/investment-charts'
import { useAuth } from '../auth/authContext'
import { useRecoverableDraft } from '../hooks/useRecoverableDraft'
import { DraftStatus } from './workflow/DraftStatus'

interface DecisionRoomProps {
  organisationId: string
  assessment: SharedAssessment
  onNavigate: (view: ViewId,caseId?:string,field?:string) => void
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
  artifacts: SourceArtifact[]
  claims: NumericClaim[]
  readiness: ReadinessState
  decisions: Array<{ id: string; opportunityId?: string | null; decision: 'approve' | 'validate' | 'defer' | 'reject'; rationale: string; createdAt: string; decidedByName?: string }>
  cockpit?: AssessmentCockpit
}

interface SourceArtifact {
  id: string
  kind: 'document' | 'interview' | 'workshop' | 'system' | 'data_extract' | 'other'
  title: string
  uri: string
  status: 'active' | 'archived'
  version: number
  excerpt?: string
  contributor?: string
  metadata?: { sourceType?: string; capturedText?: string }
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

function recordedAmount(value: number | null, count: number) {
  if (!count) return 'None'
  return value == null ? 'Pending' : value.toLocaleString('en-GB',{maximumFractionDigits:2})
}

export function DecisionRoom({
  organisationId,
  assessment,
  onNavigate,
  capabilities,
}: DecisionRoomProps) {
  const scope = `${organisationId}:${assessment.id}`
  const { session } = useAuth()
  const [snapshot, setSnapshot] = useState<{ scope: string; data: RoomData } | null>(null)
  const data = snapshot?.scope === scope ? snapshot.data : null
  const setData = (update: (current: RoomData | null) => RoomData | null) => setSnapshot((current) => {
    const next = update(current?.scope === scope ? current.data : null)
    return next ? { scope, data: next } : null
  })
  const [error, setError] = useState<string | null>(null)
  const [partialErrors, setPartialErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const path = pathFor(organisationId, assessment.id)
  const { load, refreshKey, setRefreshKey } = useWorkspaceReads(path, true)
  const [showAccelerators, setShowAccelerators] = useState(false)
  const [artifactTitle, setArtifactTitle] = useState('')
  const [artifactKind, setArtifactKind] = useState<SourceArtifact['kind']>('document')
  const [artifactUri, setArtifactUri] = useState('')
  const [selectedOpportunityId, setCaseId] = useState<string | null>(()=>caseFromLink(organisationId,assessment.id))
  const casePanel = useRef<HTMLDivElement>(null)
  const [focusRequest, requestFocus] = useState(0)
  function setSelectedOpportunityId(id:string|null){
    if (id) requestFocus(value => value + 1)
    setCaseId(id)
    writeWorkspaceLink('decision',organisationId,assessment.id,id,true)
  }
  const [drawerSource, setDrawerSource] = useState<string | undefined>()
  const [governing, setGoverning] = useState(false)
  const rationaleDraft = useRecoverableDraft<Record<string, string>>(`latitude-draft:${session.user.id}:${scope}:rationales`, {})
  const { value: governanceRationaleByCase, setValue: setGovernanceRationaleByCase } = rationaleDraft
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    window.queueMicrotask(() => { if (!cancelled) setLoading(true) })
    // The cockpit already contains the complete progress and governance gates.
    // Avoid querying those independently or fetching unused profile and discovery data.
    const loaders = [
      load<Pick<RoomData,'opportunities'>>(path+'/opportunities').then(({ opportunities }) => ({ opportunities })),
      load<Pick<RoomData,'validations'>>(path+'/validations').then(({ validations }) => ({ validations })),
      load<Pick<RoomData,'initiatives'>>(path+'/roadmap').then(({ initiatives }) => ({ initiatives })),
      load<Pick<RoomData,'artifacts'>>(path+'/source-artifacts').then(({ artifacts }) => ({ artifacts })),
      load<Pick<RoomData,'claims'>>(path+'/numeric-claims').then(({ claims }) => ({ claims })),
      load<Pick<RoomData,'decisions'>>(path+'/governance-decisions').then(({ decisions }) => ({ decisions })),
      load<Pick<RoomData,'cockpit' | 'readiness' | 'progress'>>(path+'/cockpit')
        .then(({ cockpit, readiness, progress }) => ({ cockpit, readiness, progress })),
    ]
    void Promise.allSettled(loaders).then((results) => {
      if (cancelled) return
      const names = ['Opportunities', 'Evidence', 'Roadmap', 'Sources', 'Numeric claims', 'Decisions', 'Progress and readiness']
      const failed = results.flatMap((result, index) => result.status === 'rejected'
        ? [`${names[index]} — ${result.reason instanceof Error ? result.reason.message : 'Read failed'}`] : [])
      const sections = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      setSnapshot(previous => {
        const retained = previous?.scope === scope ? previous.data : null
        const data: RoomData = {
          opportunities: [], validations: [], initiatives: [], artifacts: [], claims: [], decisions: [],
          progress: { progress: 0, breakdown: {}, readiness: 'building' },
          readiness: { ready: false, blockers: [], gates: [] },
          ...retained,
        }
        return { scope, data: Object.assign(data, ...sections) }
      })
      setPartialErrors(failed)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [load, path, refreshKey, scope])

  // Keep the mounted review panels and any text being edited during background reads.
  // Governance still waits for a successful, complete snapshot.
  const incomplete = !data || partialErrors.length > 0

  const opportunities = useMemo(() => data?.opportunities ?? [], [data?.opportunities])
  const activeCases = opportunities.filter(item => !excludedFromInvestment(item))
  const deferred = opportunities.filter(item => item.latestDecision === 'defer')
  const disputes = useMemo(() => data ? findFinancialDisputes(data.opportunities, data.validations, data.artifacts) : [], [data])
  const selectedOpportunity = opportunities.find((item) => item.id === selectedOpportunityId) ?? null
  const governanceRationale = selectedOpportunityId ? governanceRationaleByCase[selectedOpportunityId] ?? '' : ''
  const {currencySummaries: currencyGroups, warnings: valueWarnings} = useMemo(() => summariseInvestment(opportunities.filter(item => !excludedFromInvestment(item))), [opportunities])
  const pendingClaims = data?.claims.filter((item) => item.validationStatus === 'pending') ?? []
  const microsoftMapped = opportunities.filter((item) => item.microsoftProducts.length > 0).length
  const roadmapReady = data?.initiatives.filter((item) =>
    (item.status === 'ready' || item.status === 'in_progress')
    && Boolean(item.ownerUserId)
    && Boolean(item.targetDate)
    && item.successMeasures.length > 0,
  ).length ?? 0
  const coveredOpportunities = activeCases.filter((opportunity) =>
    !disputes.some(issue=>issue.opportunityId===opportunity.id) &&
    data?.validations.some((item) =>
      item.opportunityId === opportunity.id
      && item.subjectType !== 'decision' && item.confidence !== 'unverified'
      && item.status === 'validated' && item.outcome === 'confirmed'
      && data.artifacts.some(s=>s.id===item.sourceArtifactId&&s.status==='active'),
    ),
  ).length
  const evidenceCoverage = activeCases.length
    ? Math.round((coveredOpportunities / activeCases.length) * 100)
    : 0
  const workQueue = decisionActions(data?.readiness.gates ?? [], activeCases)
  const queueIds = [...new Set(workQueue.flatMap(item => item.caseId ? [item.caseId] : []))]
  const nextId = queueIds[(queueIds.indexOf(selectedOpportunityId ?? '') + 1) % queueIds.length]
  const openEvidence = data?.validations.filter(row => row.status === 'open' && row.subjectType !== 'decision').length ?? 0
  const hasCases = opportunities.length > 0
  const selectedId = selectedOpportunity?.id
  useEffect(() => {
    if (!selectedId || !casePanel.current) return
    casePanel.current.focus({ preventScroll: true })
    casePanel.current.scrollIntoView({ block: 'start' })
  }, [selectedId, focusRequest])

  function resolve(action: typeof workQueue[number]) {
    if (action.field === 'conflicts') {
      const target = document.getElementById('financial-review')
      if (target) {
        target.tabIndex = -1
        target.focus({ preventScroll: true })
        target.scrollIntoView({ block: 'start' })
        return
      }
    }
    if (action.view === 'decision' && action.caseId) {
      setDrawerSource(action.action)
      setSelectedOpportunityId(action.caseId)
      return
    }
    onNavigate(action.view === 'decision' ? 'portfolio' : action.view, action.caseId, action.field)
  }

  const recordGovernanceDecision = async (
    decision: 'approve' | 'validate' | 'defer' | 'reject',
  ) => {
    if (loading || incomplete || governing || !selectedOpportunity || !selectedOpportunityId || governanceRationale.trim().length < 8 || !capabilities.canRecordGovernance) {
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
          expectedVersion: selectedOpportunity.version,
        }),
      })
      setData((current) => current ? {
        ...current,
        decisions: [result.decision, ...current.decisions],
        readiness: result.readiness,
      } : current)
      setGovernanceRationaleByCase((current) => {
        const remaining = { ...current }
        delete remaining[selectedOpportunityId]
        return remaining
      })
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

  const interviewRef=useRef<{prepare:(opportunityId:string,question:string)=>void}>(null)
  function review(id:string){
    const record=data?.validations.find(row=>row.id===id)
    const opportunity=opportunities.find(row=>row.id===record?.opportunityId)
    if(!record || !opportunity || !capabilities.canEditAssessment || incomplete || record.status==='superseded'
      || !data?.artifacts.some(row=>row.id===record.sourceArtifactId && row.status==='active'))return null
    return <EvidenceReview key={id+'-'+record.version+'-'+opportunity.version} path={pathFor(organisationId,assessment.id)}
      record={record} opportunity={opportunity} dispute={disputes.find(row=>row.validationId===id)}
      onClarify={question=>interviewRef.current?.prepare(opportunity.id,question)}
      onChanged={message=>{setNotice(message);setRefreshKey(k=>k+1)}}/>
  }

  return (
    <div className="page production-stage-page decision-room-page">
      <div className="page-heading">
        <div>
          <span className="breadcrumb-line">{assessment.name} <span aria-hidden="true">/</span> Decisions</span>
          <h1>Leadership decision brief</h1>
          <p>{hasCases ? 'Check the evidence and record a decision for the selected case.' : 'Start with meeting notes, email replies or a transcript to draft the first case.'}</p>
        </div>
        {hasCases && !incomplete && <div className="heading-actions">
          <button className="secondary-button" onClick={() => onNavigate('report')}>
            <FileText size={15} /> Executive report
          </button>
        </div>}
      </div>

      {error && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {error}</div>}
      {partialErrors.length > 0 && (
        <div className="workbench-error" role="alert">
          <CircleAlert size={14} />
          <div><strong>Decision data is incomplete</strong><p>Previously loaded records may be out of date.</p><ul>{partialErrors.map((message) => <li key={message}>{message}</li>)}</ul><button type="button" className="secondary-button" disabled={loading} onClick={() => setRefreshKey((value) => value + 1)}>Retry data reads</button></div>
        </div>
      )}
      {loading && <p role="status">Refreshing decision data. Decisions are paused while the latest checks load.</p>}
      {notice && <div className="workbench-success" role="status">{notice}</div>}

      {!incomplete && hasCases && !activeCases.length && <p className="production-sheet-note">No active funding request. Excluded cases and disputed scenarios remain available for review.</p>}
      {!incomplete && activeCases.length>0 && data && (
        <section className="production-data-sheet decision-room-card decision-actions">
          <header>
            <div><Target size={16} /><strong>{data.readiness.ready ? 'Approval checks passed' : 'Resolve before approval'}</strong></div>
            <small>{workQueue.length} approval blockers · {openEvidence} open evidence records · {disputes.length} financial disputes{pendingClaims.length>0 && ` · ${pendingClaims.length} registered claims pending`}</small>
          </header>
          {!!workQueue.length && <div className="decision-room-list">
            {workQueue.map(item => (
              <button type="button" key={item.id + item.caseId} onClick={() => resolve(item)}>
                <span className="decision-signal attention" />
                <span><strong>{item.action} · {item.title}</strong><small>{item.detail}</small></span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            ))}
          </div>}
          <details className="decision-more">
            <summary>Approval checks and preparation · {data.progress.progress}% of assessment complete</summary>
            <p>Completion measures assessment progress. Funding requires the approval checks below and a recorded leadership decision.</p>
            <div className="decision-gap-list">
              {data.readiness.gates.map(gate => <DecisionGap key={gate.id + gate.targetId} label={gate.label} value={gate.detail} tone={gate.passed ? 'good' : 'attention'} />)}
            </div>
            {data.cockpit && <p>{data.cockpit.preparation.openTasks} open preparation tasks · {data.cockpit.preparation.openAsks} decision requests</p>}
          </details>
        </section>
      )}
      {!incomplete && disputes.length > 0 && <FinancialDisputes review={review} disputes={disputes} onOpenCase={id => setSelectedOpportunityId(id)}/>}
      {!incomplete && deferred.map(item => <section className="production-data-sheet" key={item.id}>
        <header><strong>Funding deferred · {item.title}</strong>
          <button className="secondary-button" onClick={() => setSelectedOpportunityId(item.id)}>Review case</button></header>
        <p className="production-sheet-note">{data?.decisions.find(row => row.opportunityId === item.id)?.rationale}</p>
        <p className="production-sheet-note">Excluded from investment totals. Record “Validate next” to return this case to review.</p>
      </section>)}

      {hasCases && <section className="production-data-sheet decision-target">
        <div className="decision-governance-target">
          <label>
            <span>Case to review</span>
            <select
              value={selectedOpportunityId ?? ''}
              onChange={(event) => {
                setSelectedOpportunityId(event.target.value || null)
                setDrawerSource(undefined)
              }}
              aria-label="Decision target opportunity"
              disabled={governing || incomplete}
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

      </section>}
      {selectedOpportunity && <div ref={casePanel} tabIndex={-1} className="decision-selected-case" aria-label={'Review ' + selectedOpportunity.title}>
      {selectedOpportunity && (
        <CaseDrawer
          key={selectedOpportunity.id}
          organisationId={organisationId}
          assessmentId={assessment.id}
          canEdit={capabilities.canEditAssessment && !incomplete}
          onSaved={()=>setRefreshKey(v=>v+1)}
          onNext={nextId&&nextId!==selectedOpportunity.id?()=>setSelectedOpportunityId(nextId):undefined}
          opportunity={selectedOpportunity}
          gates={data?.readiness.gates ?? []}
          sourceLabel={drawerSource}
          queuePosition={queueIds.includes(selectedOpportunity.id) ? (queueIds.indexOf(selectedOpportunity.id) + 1) + '/' + queueIds.length : undefined}
          onClose={() => {
            setSelectedOpportunityId(null)
            setDrawerSource(undefined)
          }}
          onNavigate={(target, field) => onNavigate(target, selectedOpportunity.id, field)}
        />
      )}

      <section className="production-data-sheet decision-room-governance">
        <header><div><ShieldCheck size={16} /><strong>Governance record</strong></div><small>{incomplete ? 'Awaiting complete decision data' : excludedFromInvestment(selectedOpportunity) ? 'Excluded from funding' : data?.readiness.ready ? 'All approval gates passed' : `${data?.readiness.blockers.length ?? 0} approval gates open`}</small></header>
        <DraftStatus {...rationaleDraft} />
        <p className="production-sheet-note">Record at least eight characters of rationale. Approval requires all checks for active cases to pass.</p>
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
          <button className="primary-button" disabled={loading || incomplete || !capabilities.canRecordGovernance || !data?.readiness.ready || governing || !selectedOpportunity || excludedFromInvestment(selectedOpportunity) || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('approve')}>Approve</button>
          <button className="secondary-button" disabled={loading || incomplete || !capabilities.canRecordGovernance || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('validate')}>Validate next</button>
          <button className="secondary-button" disabled={loading || incomplete || !capabilities.canRecordGovernance || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('defer')}>Defer</button>
          <button className="text-button" disabled={loading || incomplete || !capabilities.canRecordGovernance || governing || !selectedOpportunityId || governanceRationale.trim().length < 8} onClick={() => void recordGovernanceDecision('reject')}>Reject</button>
        </div>
        {!capabilities.canRecordGovernance && <p className="production-sheet-note">Your role can inspect decisions but cannot record governance outcomes.</p>}
        {data?.decisions.some(item => item.opportunityId === selectedOpportunity.id) && (
          <div className="decision-history">
            {data.decisions.filter(item => item.opportunityId === selectedOpportunity.id).slice(0, 3).map((item) => (
              <span key={item.id}>
                <strong>{item.decision}</strong>
                <small>{opportunities.find((opportunity) => opportunity.id === item.opportunityId)?.title ?? 'Assessment'} · {item.decidedByName ?? 'Recorded user'} · {new Date(item.createdAt).toLocaleString()}</small>
                <small>{item.rationale}</small>
              </span>
            ))}
          </div>
        )}
      </section>


      </div>}
      {!incomplete && data && selectedOpportunity &&
        <LiveCaseTrail key={selectedOpportunity.id + focusRequest} review={id=>disputes.some(row=>row.validationId===id)?<a href="#financial-review">Compare figures and review this statement</a>:review(id)} opportunity={selectedOpportunity} validations={data.validations} initiatives={data.initiatives}
          artifacts={data.artifacts} decisions={data.decisions}/>}
      {!incomplete && selectedOpportunityId && !selectedOpportunity && <p role="alert">The linked case is unavailable. Select another case.</p>}


      {capabilities.canEditAssessment && <EvidenceInbox key={scope} path={pathFor(organisationId,assessment.id)} assessment={assessment}
        sources={data?.artifacts ?? []} opportunities={opportunities} onChanged={()=>setRefreshKey(value=>value+1)}/>}

      {capabilities.canContributeEvidence && (hasCases || !capabilities.canEditAssessment) && <Interviews requestRef={interviewRef} path={pathFor(organisationId,assessment.id)} opportunities={opportunities} onChanged={()=>setRefreshKey(k=>k+1)}/>}

      {hasCases && !incomplete && <details className="decision-more">
        <summary>Investment totals, evidence coverage and charts</summary>
      {!incomplete && <><div className="decision-room-metrics">
        <div>
          <small>Validated annual benefit</small>
          <strong>{currencyGroups.filter(group=>group.validatedCount).map(group => group.currency+' '+recordedAmount(group.validatedAnnualValue,group.validatedCount)).join(' / ') || (activeCases.length ? 'Awaiting validation' : 'No active cases')}</strong>
          <span>Includes allocated shares of pooled benefits before adoption</span>
        </div>
        <div><small>Evidence coverage</small><strong>{evidenceCoverage}%</strong><span>{coveredOpportunities}/{activeCases.length} active cases with confirmed source evidence</span></div>
        <div><small>Microsoft fit</small><strong>{microsoftMapped}/{opportunities.length || 0}</strong><span>Opportunities mapped to products</span></div>
        <div><small>Roadmap ready</small><strong>{roadmapReady}</strong><span>Initiatives with owner, date and measure</span></div>
      </div>
      {currencyGroups.length > 0 && (
        <section className="production-data-sheet workflow-currency-ledger">
          <header><div><BarChart3 size={16} /><strong>Benefit by currency</strong></div><small>Excludes capacity gains</small></header>
          <div>
            {currencyGroups.map((group) => (
              <span key={group.currency}>
                <strong>{group.currency}</strong>
                <small>Validated {recordedAmount(group.validatedAnnualValue,group.validatedCount)} · provisional {recordedAmount(group.provisionalAnnualValue,group.provisionalCount)} · {group.opportunityCount} active</small>
              </span>
            ))}
          </div>
          {valueWarnings.map(issue=><p className="production-sheet-note" key={issue}>{issue}</p>)}
        </section>
      )}
      {data && opportunities.length > 0 && <details className="live-charts">
        <summary>Compare opportunities by value, feasibility and evidence</summary>
        <PortfolioMatrix context={{
          onOpenCase:setSelectedOpportunityId,
          valueRanges: opportunities,
          solutionDetail: opportunities,
          evidenceAppendix: data.validations.filter(item=>item.status!=='superseded').map(item=>({
            ...item, sourceArtifactActive: data.artifacts.some(source=>source.id===item.sourceArtifactId && source.status==='active'),
          })),
        }}/>
      </details>}
      </>}


      </details>}
      {capabilities.canUseWorkflowWorkbench && <details className="decision-more" onToggle={event => { if (event.currentTarget.open) setShowAccelerators(true) }}>
        <summary>Accelerator proposals and preparation tasks</summary>
        {showAccelerators && <AcceleratorConsole organisationId={organisationId} assessment={assessment} onApplied={()=>setRefreshKey(v=>v+1)} />}
      </details>}
      <details className="decision-more">
        <summary>Source register · {data?.artifacts.length ?? 0} sources</summary>
      <section className="production-data-sheet decision-room-sources">
        <header><div><FileText size={16} /><strong>Evidence register</strong></div><small>{incomplete ? 'Source and claim counts await complete data' : `${data?.artifacts.length ?? 0} sources · ${disputes.length} financial disputes · ${pendingClaims.length} separate registered claims pending`}</small></header>
        {capabilities.canEditAssessment && <form className="decision-source-form" onSubmit={(event) => void addArtifact(event)}>
          <select value={artifactKind} onChange={(event) => setArtifactKind(event.target.value as SourceArtifact['kind'])} aria-label="Evidence type"><option value="document">Document</option><option value="interview">Interview</option><option value="workshop">Workshop</option><option value="system">System observation</option><option value="data_extract">Data extract</option><option value="other">Other</option></select>
          <input value={artifactTitle} onChange={(event) => setArtifactTitle(event.target.value)} placeholder="Add a source, workshop or document" aria-label="Evidence title" />
          <input value={artifactUri} onChange={(event) => setArtifactUri(event.target.value)} placeholder="Reference or link (optional)" aria-label="Evidence reference" />
          <button className="secondary-button" disabled={working || artifactTitle.trim().length < 2}>Register source</button>
        </form>}
        {data?.artifacts.length ? <div className="decision-source-list">{data.artifacts.map((artifact) => <details key={artifact.id} id={`source-${artifact.id}`}><summary>{artifact.title}</summary><small>{artifact.metadata?.sourceType?.replaceAll('_', ' ') ?? artifact.kind.replaceAll('_', ' ')} · v{artifact.version} · {artifact.contributor || 'Contributor to confirm'}</small><p style={{ whiteSpace: 'pre-wrap', maxHeight: '24rem', overflow: 'auto' }}>{artifact.metadata?.capturedText || artifact.excerpt || 'Source text has not been captured. Review the original reference.'}</p>{artifact.uri && <p>{artifact.uri}</p>}</details>)}</div> : <p className="production-sheet-note">Register the meeting, document or system observation behind a decision so later proposals can point back to an accountable source.</p>}
      </section>

      </details>
    </div>
  )
}

function DecisionGap({ label, value, tone }: { label: string; value: string; tone: 'good' | 'attention' }) {
  return <div className="decision-gap"><span className={`decision-gap-icon ${tone}`} aria-hidden="true">{tone === 'good' ? '✓' : '!'}</span><span><strong>{label}</strong><small>{value}</small></span></div>
}
