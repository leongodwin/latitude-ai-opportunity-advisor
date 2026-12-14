import { useRemoteRefresh } from './hooks/useWorkspaceReads'
import { changedReads } from './lib/workspaceReads'
import { Component, Suspense, lazy, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from 'react'
import { readWorkspaceLink,writeWorkspaceLink } from './lib/workspace-link'
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Compass,
  Database,
  Download,
  FileText,
  Filter,
  Layers3,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Map,
  Menu,
  Plus,
  Route,
  Search,
  Settings2,
  Share2,
  Sparkles,
  Target,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from './auth/authContext'
import { activitySnapshot, ApiError, apiRequest, type RequestActivitySnapshot } from './lib/api'

const AssessmentAssistant = lazy(() => import('./platform/AssessmentAssistant'))

interface ReportErrorBoundaryState {
  error: Error | null
}

export class ReportErrorBoundary extends Component<{ children: ReactNode, workspace?: boolean }, ReportErrorBoundaryState> {
  state: ReportErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ReportErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Latitude failed to render', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <section className="shared-report-placeholder" role="alert">
          <CircleAlert size={24} />
          <h2>{this.props.workspace ? 'Workspace could not be displayed' : 'Executive report could not be displayed'}</h2>
          <p>{this.state.error.message}</p>
          <button className="primary-button" onClick={() => window.location.reload()}>Reload Latitude</button>
        </section>
      )
    }
    return this.props.children
  }
}
import type { ActiveAssessmentContext, MembershipRole, SharedAssessment, WorkflowCapabilities } from './platform/types'
import type { AdminTab } from './platform/WorkspaceAdmin'
import {
  clients,
  functionAreas,
  invoiceActivities,
  maturity,
  opportunities,
  roadmap,
} from './data/knowledge'
import { usePersistentState } from './hooks/usePersistentState'
import {
  formatCurrency,
  paybackMonths,
  totalAnnualValue,
  totalInvestment,
  weightedConfidence,
} from './lib/scoring'
import type { Activity, Opportunity, ViewId } from './types'

const SharedReports = lazy(() =>
  import('./platform/SharedReports').then((module) => ({ default: module.SharedReports })),
)
const SharedWorkbench = lazy(() =>
  import('./platform/SharedWorkbench').then((module) => ({ default: module.SharedWorkbench })),
)
const DecisionRoom = lazy(() =>
  import('./platform/DecisionRoom').then((module) => ({ default: module.DecisionRoom })),
)
const GuidedDiscovery = lazy(() =>
  import('./platform/GuidedDiscovery').then((module) => ({ default: module.GuidedDiscovery })),
)
const WorkspaceAdmin = lazy(() =>
  import('./platform/WorkspaceAdmin').then((module) => ({ default: module.WorkspaceAdmin })),
)
const ProductionProcessStage = lazy(() =>
  import('./platform/ProductionStages').then((module) => ({ default: module.ProductionProcessStage })),
)
const ProductionOpportunitiesStage = lazy(() =>
  import('./platform/ProductionStages').then((module) => ({ default: module.ProductionOpportunitiesStage })),
)
const ProductionValueStage = lazy(() =>
  import('./platform/ProductionStages').then((module) => ({ default: module.ProductionValueStage })),
)
const ProductionRoadmapStage = lazy(() =>
  import('./platform/ProductionStages').then((module) => ({ default: module.ProductionRoadmapStage })),
)

const navItems: Array<{
  id: ViewId
  label: string
  icon: typeof LayoutDashboard
}> = [
  { id: 'dashboard', label: 'Client portfolio', icon: LayoutDashboard },
  { id: 'assessment', label: 'Assessment', icon: Map },
  { id: 'process', label: 'Process', icon: Layers3 },
  { id: 'portfolio', label: 'Opportunities', icon: Target },
  { id: 'decision', label: 'Decision Room', icon: Sparkles },
  { id: 'value', label: 'Value', icon: BarChart3 },
  { id: 'roadmap', label: 'Roadmap', icon: Route },
  { id: 'report', label: 'Executive report', icon: FileText },
  { id: 'admin', label: 'Workspace admin', icon: Settings2 },
]

const assessmentSteps = [
  'Organisation',
  'Functions',
  'Roles',
  'Processes',
  'Opportunities',
  'Value',
  'Roadmap',
]

const flightPathStages: Array<{ id: ViewId; label: string }> = [
  { id: 'decision', label: 'Decision Room' },
  { id: 'assessment', label: 'Discovery' },
  { id: 'process', label: 'Process' },
  { id: 'portfolio', label: 'Opportunities' },
  { id: 'value', label: 'Value' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'report', label: 'Executive report' },
]

function buildCapabilities(
  role: MembershipRole | undefined,
  flags?: { workflowWorkbench?: boolean; analytics?: boolean },
): WorkflowCapabilities {
  const canAdmin = role === 'owner' || role === 'admin'
  const canConsult = canAdmin || role === 'consultant'
  const canContribute = canConsult || role === 'participant'
  return {
    canManageWorkspace: canAdmin,
    canEditAssessment: canConsult,
    canContributeEvidence: canContribute,
    canReviewProposals: canConsult,
    canRecordGovernance: canConsult,
    canGenerateReports: canConsult,
    canUseWorkflowWorkbench: canConsult && Boolean(flags?.workflowWorkbench),
    analyticsEnabled: Boolean(flags?.analytics),
  }
}

function isWorkflowFlagEnabled(context: unknown, key: string) {
  return Boolean(
    context &&
      typeof context === 'object' &&
      key in context &&
      (context as Record<string, unknown>)[key] === true,
  )
}

function useRequestActivity() {
  const [activity, setActivity] = useState<RequestActivitySnapshot>(activitySnapshot)

  useEffect(() => {
    const listener = (event: Event) => {
      setActivity((event as CustomEvent<RequestActivitySnapshot>).detail)
    }
    window.addEventListener('latitude:request-activity', listener)
    window.queueMicrotask(()=>setActivity(activitySnapshot()))
    return () => window.removeEventListener('latitude:request-activity', listener)
  }, [])

  return activity
}

function LazyStage({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="production-stage-notice" aria-live="polite">
          <Sparkles size={23} aria-hidden="true" />
          <div>
            <h2>Loading workflow surface</h2>
            <p>Preparing the scoped assessment workspace.</p>
          </div>
        </div>
      }
    >
      {children}
    </Suspense>
  )
}

function AssessmentFlightPath({ currentView, assessmentName, onNavigate }: {
  currentView: ViewId
  assessmentName: string
  onNavigate: (view: ViewId) => void
}) {
  return (
    <nav className="assessment-flight-path" aria-label="Assessment workspace">
      <div className="flight-path-assessment-tag">
        <Compass size={14} />
        <strong title={assessmentName}>{assessmentName}</strong>
      </div>
      <div className="flight-path-steps">
        {flightPathStages.map(stage => (
          <button key={stage.id} type="button"
            aria-current={stage.id === currentView ? 'page' : undefined}
            className={'flight-path-step' + (stage.id === currentView ? ' active' : '')}
            onClick={() => onNavigate(stage.id)}>
            {stage.label}
          </button>
        ))}
      </div>
    </nav>
  )
}

function App() {
  const { mode, session } = useAuth()
  const [entry,setEntry]=useState(()=>mode==='authenticated'?readWorkspaceLink(window.location.search):null)
  const [linkError,setLinkError]=useState('')
  const [view, setView] = usePersistentState<ViewId>(
    'latitude-current-view',
    'dashboard',
  )
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [adminTab, setAdminTab] = useState<AdminTab>('knowledge')
  const [toast, setToast] = useState<string | null>(null)
  const [selectedAssessment, setSelectedAssessment] =
    usePersistentState<SharedAssessment | null>(
      'latitude-selected-shared-assessment:'+session.user.id,
      null,
    )
  const [selectedOrganisationId, setSelectedOrganisationId] =
    usePersistentState<string | null>('latitude-selected-organisation:'+session.user.id, null)
  const [workflowSettingsFlags, setWorkflowSettingsFlags] = useState({
    workflowPilot: false,
    analytics: false,
  })
  const primaryOrganisation =
    session.organisations.find(
      (organisation) => organisation.id === selectedOrganisationId,
    ) ?? session.organisations[0]
  const activeAssessment =
    mode === 'authenticated' &&
    primaryOrganisation &&
    selectedAssessment?.organisationId === primaryOrganisation.id
      ? selectedAssessment
      : null
  const organisationWorkflowContext =
    (primaryOrganisation as typeof primaryOrganisation & {
      workflowContext?: unknown
      settings?: unknown
      featureFlags?: unknown
    })?.workflowContext ??
    (primaryOrganisation as typeof primaryOrganisation & { settings?: unknown })?.settings ??
    (primaryOrganisation as typeof primaryOrganisation & { featureFlags?: unknown })?.featureFlags
  const capabilities = useMemo(
    () =>
      buildCapabilities(primaryOrganisation?.role, {
        workflowWorkbench: isWorkflowFlagEnabled(
          organisationWorkflowContext,
          'latitudeWorkflowWorkbench',
        ) || isWorkflowFlagEnabled(organisationWorkflowContext, 'localWorkflowPilotEnabled') || workflowSettingsFlags.workflowPilot,
        analytics: isWorkflowFlagEnabled(
          organisationWorkflowContext,
          'workflowAnalyticsEnabled',
        ) || isWorkflowFlagEnabled(organisationWorkflowContext, 'enabled') || workflowSettingsFlags.analytics,
      }),
    [organisationWorkflowContext, primaryOrganisation?.role, workflowSettingsFlags.analytics, workflowSettingsFlags.workflowPilot],
  )
  const activeContext = useMemo<ActiveAssessmentContext | null>(() => {
    if (!primaryOrganisation) return null
    return {
      organisation: primaryOrganisation,
      assessment: activeAssessment,
      capabilities,
      scopeKey: `${primaryOrganisation.id}:${activeAssessment?.id ?? 'no-assessment'}`,
    }
  }, [activeAssessment, capabilities, primaryOrganisation])
  const requestActivity = useRequestActivity()
  const [focusField,setFocusField]=useState<string>()
  const route=readWorkspaceLink(window.location.search)
  const targetCaseId=route && !route.invalid && route.assessmentId===activeAssessment?.id
    && route.organisationId===primaryOrganisation?.id && route.view===view ? route.caseId : null
  const assessmentPath=activeAssessment && primaryOrganisation
    ? `/api/organisations/${primaryOrganisation.id}/assessments/${activeAssessment.id}` : ''

  const progressRefresh = useRemoteRefresh(assessmentPath, "progress")
  useEffect(()=>{
    if (!assessmentPath || entry) return
    let generation=0
    let timer:number|undefined
    const refresh=()=>{
      const request=++generation
      void apiRequest<{progress:number;breakdown:Record<string,number>;readiness:SharedAssessment['readiness']}>(assessmentPath+'/progress')
        .then(result=>{
          if(request!==generation) return
          setSelectedAssessment(previous=>{
            if(!previous || assessmentPath!==`/api/organisations/${previous.organisationId}/assessments/${previous.id}`) return previous
            if(previous.progress===result.progress && previous.readiness===result.readiness &&
              JSON.stringify(previous.progressBreakdown)===JSON.stringify(result.breakdown))return previous
            return {...previous,progress:result.progress,progressBreakdown:result.breakdown,readiness:result.readiness}
          })
        }).catch(()=>{if(request===generation)setToast('Progress could not refresh. Showing the last recorded value.')})
    }
    const saved=(event:Event)=>{
      const path=(event as CustomEvent<string>).detail
      const changed = changedReads(assessmentPath, path)
      if(changed === 'all' || changed.includes('progress')){
        generation++
        window.clearTimeout(timer)
        timer=window.setTimeout(refresh,120)
      }
    }
    refresh()
    window.addEventListener('latitude:record-saved',saved)
    return ()=>{generation++;window.clearTimeout(timer);window.removeEventListener('latitude:record-saved',saved)}
  },[assessmentPath,entry,progressRefresh,activeAssessment?.version,setSelectedAssessment])

  useEffect(()=>{
    if(mode!=='authenticated')return
    const back=()=>{
      const link=readWorkspaceLink(window.location.search)
      setLinkError('')
      setEntry(link)
      if(!link)setView('dashboard')
    }
    window.addEventListener('popstate',back)
    return ()=>window.removeEventListener('popstate',back)
  },[mode,setView])

  useEffect(()=>{
    if(!entry)return
    let cancelled=false
    const open=async()=>{
      if(entry.invalid || !session.organisations.some(o=>o.id===entry.organisationId))throw new Error('Unavailable workspace')
      const {assessments}=await apiRequest<{assessments:SharedAssessment[]}>(`/api/organisations/${entry.organisationId}/assessments`)
      const selected=assessments.find(item=>item.id===entry.assessmentId && item.organisationId===entry.organisationId)
      if(!selected)throw new Error('Unavailable assessment')
      if(cancelled)return
      setSelectedOrganisationId(entry.organisationId)
      setSelectedAssessment(selected)
      setFocusField(entry.field)
      setView(entry.view)
      setEntry(null)
    }
    void open().catch(()=>{if(!cancelled)setLinkError('This link is invalid or you no longer have access to this assessment.')})
    return ()=>{cancelled=true}
  },[entry,session.organisations,setSelectedAssessment,setSelectedOrganisationId,setView])

  useEffect(() => {
    if (
      mode === 'authenticated' &&
      primaryOrganisation &&
      primaryOrganisation.id !== selectedOrganisationId
    ) {
      setSelectedOrganisationId(primaryOrganisation.id)
    }
  }, [mode, primaryOrganisation, selectedOrganisationId, setSelectedOrganisationId])

  useEffect(() => {
    if (mode !== 'authenticated' || !primaryOrganisation) {
      window.queueMicrotask(() => setWorkflowSettingsFlags({ workflowPilot: false, analytics: false }))
      return
    }
    let cancelled = false
    void apiRequest<{
      settings: { enabled?: boolean; localWorkflowPilotEnabled?: boolean }
      consent?: { granted?: boolean }
    }>(`/api/organisations/${primaryOrganisation.id}/telemetry/settings`)
      .then((result) => {
        if (!cancelled) {
          setWorkflowSettingsFlags({
            workflowPilot: Boolean(result.settings.localWorkflowPilotEnabled),
            analytics: Boolean(result.settings.enabled && result.consent?.granted),
          })
        }
      })
      .catch(() => {
        if (!cancelled) setWorkflowSettingsFlags({ workflowPilot: false, analytics: false })
      })
    return () => {
      cancelled = true
    }
  }, [mode, primaryOrganisation])

  useEffect(() => {
    if (entry || mode !== 'authenticated' || !primaryOrganisation) {
      return
    }
    let cancelled = false
    void apiRequest<{ assessments: SharedAssessment[] }>(
      `/api/organisations/${primaryOrganisation.id}/assessments`,
    )
      .then((result) => {
        if (!cancelled) {
          const nextAssessment =
            result.assessments.find(
              (assessment) => assessment.id === selectedAssessment?.id,
            ) ??
            result.assessments[0] ??
            null
          if (nextAssessment?.id !== selectedAssessment?.id || nextAssessment?.version !== selectedAssessment?.version) {
            setSelectedAssessment(nextAssessment)
          }
        }
      })
      .catch((error) => {
        if (cancelled) {
          return
        }
        setToast(
          error instanceof Error
            ? error.message
            : 'Shared assessments could not be loaded.',
        )
        window.setTimeout(() => setToast(null), 5000)
      })
    return () => {
      cancelled = true
    }
  }, [
    entry,
    mode,
    primaryOrganisation,
    selectedAssessment?.id,
    selectedAssessment?.version,
    setSelectedAssessment,
  ])

  const navigate = (nextView: ViewId, caseId?:string, targetOrField:SharedAssessment|string|null=activeAssessment) => {
    const target=typeof targetOrField==='string'?activeAssessment:targetOrField
    const field=typeof targetOrField==='string'?targetOrField:undefined
    setFocusField(field)
    if(mode==='authenticated')writeWorkspaceLink(nextView,primaryOrganisation?.id,target?.id,caseId,false,field)
    if (nextView === 'admin') setAdminTab('profile')
    setView(nextView)
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  const navigateToAdmin = (tab: AdminTab) => {
    if(mode==='authenticated')writeWorkspaceLink('admin',primaryOrganisation?.id,activeAssessment?.id)
    setAdminTab(tab)
    setView('admin')
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  const notify = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(null), 2600)
  }

  if(entry)return <main className="page" aria-live="polite"><h1>{linkError || 'Opening your assessment…'}</h1>
    {linkError&&<button className="primary-button" onClick={()=>{setLinkError('');setEntry(null);navigate('dashboard')}}>Return to client portfolio</button>}
  </main>
  return (
    <>
      <div
        className="design-contract"
        aria-hidden="true"
        dangerouslySetInnerHTML={{
          __html:
            '<!-- THESIS: The organisation is a surveyed landscape whose value zones can be traced from activity to roadmap; this refuses the generic SaaS card grid. OWN-WORLD: Cool mineral survey sheets, deep blueprint ink, teal validation marks, ochre value contours, fine coordinate rules, registration crosses, and clipped paper layers. STORY: A consultant sees where evidence is incomplete, validates the operating model, and turns discovered value into an executive decision. FIRST VIEWPORT: A fixed survey-instrument navigation rail frames a wide client operating map, with decision work pinned to its eastern edge and a clear new-assessment action in the header. FORM: Operating Model Survey Atlas, layered workspace staging, assigned direction seed 5b9f046c. -->',
        }}
      />
      <div className="app-shell">
        <Sidebar
          view={view}
          onNavigate={navigate}
          mobileOpen={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          assessmentProgress={activeAssessment?.progress}
          selectedOrganisationId={primaryOrganisation?.id ?? null}
          onSelectOrganisation={id=>{setSelectedOrganisationId(id);setSelectedAssessment(null);writeWorkspaceLink('dashboard');setView('dashboard')}}
        />
        <main className="main-canvas">
          <Topbar
            onOpenMenu={() => setMobileNavOpen(true)}
            onNotify={notify}
            onNavigate={navigate}
            requestActivity={requestActivity}
            activeAssessment={activeAssessment}
            assistant={mode === 'authenticated' && activeAssessment && activeAssessment.status !== 'archived'
              && capabilities.canEditAssessment && view !== 'dashboard' && view !== 'admin' && (
                <Suspense fallback={null}>
                  <AssessmentAssistant key={session.user.id + assessmentPath} scope={assessmentPath}
                    userId={session.user.id} name={activeAssessment.name} target={targetCaseId}
                    onNavigate={navigate} />
                </Suspense>
              )}
          />
          {activeAssessment && ['assessment', 'process', 'portfolio', 'value', 'roadmap', 'decision', 'report'].includes(view) && (
            <AssessmentFlightPath
              currentView={view}
              assessmentName={activeAssessment.name}
              onNavigate={navigate}
            />
          )}
          {view === 'dashboard' && (
            <Dashboard
              onNavigate={navigate}
              onNotify={notify}
              selectedAssessment={activeAssessment}
              onSelectAssessment={setSelectedAssessment}
              activeContext={activeContext}
            />
          )}
          {view === 'assessment' && (
            mode === 'authenticated' && !activeAssessment ? (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create your first assessment from the client portfolio before recording evidence."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ) : (
              <Assessment
                onNavigate={navigate}
                onManageAccess={() => navigateToAdmin('access')}
                sharedAssessment={activeAssessment}
                activeContext={activeContext}
              />
            )
          )}
          {view === 'process' &&
            (mode === 'authenticated' && primaryOrganisation && activeAssessment ? (
              <LazyStage>
                <ProductionProcessStage
                  key={`${session.user.id}:${activeContext?.scopeKey}`}
                  organisationId={primaryOrganisation.id}
                  assessment={activeAssessment}
                  onNavigate={navigate}
                  canEdit={capabilities.canEditAssessment}
                  canContribute={capabilities.canContributeEvidence}
                  onNotify={notify}
                />
              </LazyStage>
            ) : mode === 'authenticated' ? (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before reviewing its process context."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ) : (
              <Assessment
                onNavigate={navigate}
                onManageAccess={() => navigateToAdmin('access')}
                sharedAssessment={activeAssessment}
                activeContext={activeContext}
              />
            ))}
          {view === 'portfolio' && (
            mode === 'demo' ? (
              <Portfolio onNavigate={navigate} />
            ) : primaryOrganisation && activeAssessment ? (
              <LazyStage>
                <ProductionOpportunitiesStage
                  targetCaseId={targetCaseId} targetField={focusField}
                  key={`${session.user.id}:${activeContext?.scopeKey}`}
                  organisationId={primaryOrganisation.id}
                  assessment={activeAssessment}
                  onNavigate={navigate}
                  canEdit={capabilities.canEditAssessment}
                  onNotify={notify}
                />
              </LazyStage>
            ) : (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before reviewing opportunities."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            )
          )}
          {view === 'decision' &&
            (mode === 'authenticated' && primaryOrganisation && activeAssessment ? (
              <LazyStage>
                <DecisionRoom
                  key={`${session.user.id}:${activeContext?.scopeKey}`}
                  organisationId={primaryOrganisation.id}
                  assessment={activeAssessment}
                  onNavigate={navigate}
                  capabilities={capabilities}
                />
              </LazyStage>
            ) : mode === 'authenticated' ? (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before opening the leadership decision room."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ) : (
              <Portfolio onNavigate={navigate} />
            ))}
          {view === 'value' &&
            (mode === 'authenticated' && primaryOrganisation && activeAssessment ? (
              <LazyStage>
                <ProductionValueStage
                  targetCaseId={targetCaseId} targetField={focusField}
                  key={`${session.user.id}:${activeContext?.scopeKey}`}
                  organisationId={primaryOrganisation.id}
                  assessment={activeAssessment}
                  onNavigate={navigate}
                  canEdit={capabilities.canEditAssessment}
                />
              </LazyStage>
            ) : mode === 'authenticated' ? (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before reviewing value readiness."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ) : (
              <Portfolio onNavigate={navigate} />
            ))}
          {view === 'roadmap' &&
            (mode === 'demo' ? (
              <Roadmap onNavigate={navigate} />
            ) : primaryOrganisation && activeAssessment ? (
              <LazyStage>
                <ProductionRoadmapStage
                  targetCaseId={targetCaseId} targetField={focusField}
                  key={`${session.user.id}:${activeContext?.scopeKey}`}
                  organisationId={primaryOrganisation.id}
                  assessment={activeAssessment}
                  onNavigate={navigate}
                  canEdit={capabilities.canEditAssessment}
                />
              </LazyStage>
            ) : (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before drafting a roadmap."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ))}
          {view === 'report' &&
            (mode === 'authenticated' &&
            primaryOrganisation &&
            activeAssessment ? (
              <LazyStage>
                <ReportErrorBoundary>
                  <SharedReports
                    key={activeAssessment.id}
                    organisationId={primaryOrganisation.id}
                    organisationName={primaryOrganisation.name}
                    assessment={activeAssessment}
                    canGenerate={capabilities.canGenerateReports}
                    onNotify={notify}
                  />
                </ReportErrorBoundary>
              </LazyStage>
            ) : mode === 'authenticated' ? (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before generating an executive report."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ) : (
              <Report onNotify={notify} />
            ))}
          {view === 'admin' &&
            (mode === 'authenticated' && primaryOrganisation ? (
              <LazyStage>
                <WorkspaceAdmin
                  organisationId={primaryOrganisation.id}
                  organisationName={primaryOrganisation.name}
                  role={primaryOrganisation.role}
                  currentUserId={session.user.id}
                  onNotify={notify}
                  initialTab={adminTab}
                />
              </LazyStage>
            ) : (
              <Dashboard
                onNavigate={navigate}
                onNotify={notify}
                selectedAssessment={activeAssessment}
                onSelectAssessment={setSelectedAssessment}
                activeContext={activeContext}
              />
            ))}
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Check size={16} aria-hidden="true" />
          {toast}
        </div>
      )}
    </>
  )
}

interface SidebarProps {
  view: ViewId
  onNavigate: (view: ViewId) => void
  mobileOpen: boolean
  onClose: () => void
  assessmentProgress?: number
  selectedOrganisationId: string | null
  onSelectOrganisation: (organisationId: string) => void
}

function Sidebar({
  view,
  onNavigate,
  mobileOpen,
  onClose,
  assessmentProgress,
  selectedOrganisationId,
  onSelectOrganisation,
}: SidebarProps) {
  const { mode, session, signOut } = useAuth()
  const primaryOrganisation =
    session.organisations.find(
      (organisation) => organisation.id === selectedOrganisationId,
    ) ?? session.organisations[0]
  const initials = session.user.displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <>
      <button
        className={`nav-scrim ${mobileOpen ? 'is-open' : ''}`}
        onClick={onClose}
        aria-label="Close navigation"
      />
      <aside className={`sidebar ${mobileOpen ? 'is-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Compass size={23} strokeWidth={1.7} />
            <span />
          </div>
          <div>
            <strong>Latitude</strong>
            <small>Opportunity advisor</small>
          </div>
          <button
            className="mobile-close"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X size={19} />
          </button>
        </div>

        <label className="workspace-switcher">
          <span className="client-monogram compact">{initials}</span>
          <span>
            <small>Consultancy workspace</small>
            <select
              aria-label="Select organisation workspace"
              value={selectedOrganisationId ?? primaryOrganisation?.id ?? ''}
              onChange={(event) => onSelectOrganisation(event.target.value)}
            >
              {session.organisations.length ? (
                session.organisations.map((organisation) => (
                  <option key={organisation.id} value={organisation.id}>
                    {organisation.name}
                  </option>
                ))
              ) : (
                <option value="">Personal workspace</option>
              )}
            </select>
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </label>

        <nav aria-label="Primary navigation">
          <p className="nav-label">Workspace</p>
          {navItems
            .filter(
              (item) =>
                (mode === 'authenticated' || item.id !== 'admin') &&
                (mode === 'authenticated' ||
                  !['process', 'value'].includes(item.id)),
            )
            .map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                className={view === item.id ? 'active' : ''}
                onClick={() => onNavigate(item.id)}
              >
                <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                <span>{item.label}</span>
                {item.id === 'assessment' &&
                  assessmentProgress !== undefined && (
                    <em title="Overall assessment completion" aria-label={assessmentProgress+'% assessment complete'}>{assessmentProgress}%</em>
                  )}
              </button>
            )
          })}
        </nav>

        <div className="sidebar-lower">
          <div className="method-mark">
            <div className="method-coordinates">51.5072° N · 0.1276° W</div>
            <p>
              {mode === 'authenticated'
                ? 'Your organisation methodology'
                : 'Your methodology library contains'}
            </p>
            <strong>
              {mode === 'authenticated'
                ? 'Shared knowledge workspace'
                : '20 functions · 186 processes'}
            </strong>
            <button
              onClick={() =>
                onNavigate(mode === 'authenticated' ? 'admin' : 'assessment')
              }
            >
              {mode === 'authenticated'
                ? 'Manage knowledge base'
                : 'Open knowledge base'}
            </button>
          </div>
          <div className="profile-row">
            <span className="avatar">{initials}</span>
            <span>
              <strong>{session.user.displayName}</strong>
              <small>
                {mode === 'demo'
                  ? 'Synthetic demonstration'
                  : primaryOrganisation?.role ?? 'Member'}
              </small>
            </span>
            <button
              className="signout-button"
              onClick={() => void signOut()}
              aria-label={mode === 'demo' ? 'Exit demonstration' : 'Sign out'}
              title={mode === 'demo' ? 'Exit demonstration' : 'Sign out'}
            >
              <LogOut size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}

interface TopbarProps {
  assistant: ReactNode
  onOpenMenu: () => void
  onNotify: (message: string) => void
  onNavigate: (view: ViewId) => void
  requestActivity: RequestActivitySnapshot
  activeAssessment: SharedAssessment | null
}

function Topbar({
  assistant,
  onOpenMenu,
  onNotify,
  onNavigate,
  requestActivity,
  activeAssessment,
}: TopbarProps) {
  const [query, setQuery] = useState('')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const searchResults = useMemo(() => {
    const clean = query.trim().toLowerCase()
    if (!clean) return []
    return navItems
      .filter((item) => item.label.toLowerCase().includes(clean) || item.id.includes(clean))
      .slice(0, 5)
  }, [query])
  const statusCopy =
    requestActivity.status === 'dirty'
      ? 'Unsaved draft'
      : requestActivity.status === 'saving'
        ? 'Saving changes'
        : requestActivity.status === 'saved'
          ? 'Last change saved'
          : requestActivity.status === 'conflict'
            ? 'Review changes'
            : requestActivity.status === 'failed'
              ? 'Save failed'
              : activeAssessment
                ? `Assessment v${activeAssessment.version}`
                : 'No active assessment'

  const runSearch = (event: React.FormEvent) => {
    event.preventDefault()
    if (!query.trim()) return
    if (searchResults[0]) {
      onNavigate(searchResults[0].id)
      setPaletteOpen(false)
      setQuery('')
      return
    }
    setPaletteOpen(true)
  }

  return (
    <header className="topbar">
      <button
        className="icon-button mobile-menu"
        onClick={onOpenMenu}
        aria-label="Open navigation"
      >
        <Menu size={21} />
      </button>
      <form className="search-shell" onSubmit={runSearch}>
        <Search size={17} aria-hidden="true" />
        <input
          aria-label="Search clients, processes and opportunities"
          placeholder="Search clients, processes, opportunities..."
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setPaletteOpen(Boolean(event.target.value.trim()))
          }}
          onFocus={() => setPaletteOpen(Boolean(query.trim()))}
        />
        <kbd>⌘ K</kbd>
        {paletteOpen && (
          <div className="command-results" role="listbox">
            {searchResults.length ? searchResults.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onNavigate(item.id)
                    setQuery('')
                    setPaletteOpen(false)
                  }}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </button>
              )
            }) : (
              <p>No matching workspace route. Search currently covers navigation only.</p>
            )}
          </div>
        )}
      </form>
      <div className="topbar-actions">
        {assistant}
        <span className={`synced-mark ${requestActivity.status}`}>
          <i />
          {statusCopy}
        </span>
        <button
          className="icon-button notification-button"
          onClick={() => onNotify('Notifications are not configured for this workspace yet. Use the work queue for current actions.')}
          aria-label="Notifications"
        >
          <Bell size={18} />
          <span />
        </button>
        <button className="help-button" onClick={() => onNotify('Help is in the assessment guide; contextual help links are not configured yet.')}>
          ?
        </button>
      </div>
    </header>
  )
}

function ProductionStageNotice({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string
  description: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="page">
      <PageHeading
        title={title}
        description={description}
        dataLabel="Shared production records"
        action={null}
      />
      <section className="production-stage-notice">
        <Database size={25} aria-hidden="true" />
        <div>
          <h2>Start from an organisation-owned assessment</h2>
          <p>
            Demonstration records are kept separate from authenticated
            workspaces so example findings cannot be mistaken for client
            evidence.
          </p>
        </div>
        <button className="primary-button" onClick={onAction}>
          {actionLabel} <ArrowRight size={16} />
        </button>
      </section>
    </div>
  )
}

interface DashboardProps {
  onNavigate: (view: ViewId,caseId?:string,target?:SharedAssessment) => void
  onNotify: (message: string) => void
  selectedAssessment: SharedAssessment | null
  onSelectAssessment: (assessment: SharedAssessment) => void
  activeContext: ActiveAssessmentContext | null
}

function Dashboard({
  onNavigate,
  onNotify,
  selectedAssessment,
  onSelectAssessment,
  activeContext,
}: DashboardProps) {
  const { mode, session } = useAuth()
  const primaryOrganisation = activeContext?.organisation ?? session.organisations[0]
  const [records, setSharedAssessments] =
    useState<SharedAssessment[]>([])
  const sharedAssessments=records.map(row=>row.id===selectedAssessment?.id && row.organisationId===selectedAssessment.organisationId
    ? {...row,progress:selectedAssessment.progress} : row)
  const [sharedLoading, setSharedLoading] = useState(mode === 'authenticated')
  const [sharedError, setSharedError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [newAssessmentName, setNewAssessmentName] = useState('')
  const [newAssessmentDepth, setNewAssessmentDepth] = useState<
    'rapid' | 'standard' | 'deep'
  >('standard')
  const [newAssessmentBrief, setNewAssessmentBrief] = useState('')
  const [newAssessmentDecision, setNewAssessmentDecision] = useState('')
  const [newAssessmentOutcomes, setNewAssessmentOutcomes] = useState('')
  const [newAssessmentExclusions, setNewAssessmentExclusions] = useState('')
  const canCreateAssessment =
    mode === 'demo' ||
    ['owner', 'admin', 'consultant'].includes(primaryOrganisation?.role ?? '')
  const activeValue = clients.reduce(
    (sum, client) => sum + client.potentialValue,
    0,
  )

  useEffect(() => {
    if (mode !== 'authenticated' || !primaryOrganisation) return
    let cancelled = false
    void apiRequest<{ assessments: typeof sharedAssessments }>(
      `/api/organisations/${primaryOrganisation.id}/assessments`,
    )
      .then((result) => {
        if (!cancelled) {
          setSharedAssessments(result.assessments)
          if (
            result.assessments.length &&
            !result.assessments.some(
              (assessment) => assessment.id === selectedAssessment?.id,
            )
          ) {
            onSelectAssessment(result.assessments[0])
          }
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setSharedError(
            error instanceof Error
              ? error.message
              : 'Shared assessments could not be loaded',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setSharedLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    mode,
    onSelectAssessment,
    primaryOrganisation,
    selectedAssessment?.id,
  ])

  const createSharedAssessment = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!primaryOrganisation) return
    setSharedLoading(true)
    setSharedError(null)
    try {
      const result = await apiRequest<{
        assessment: (typeof sharedAssessments)[number]
      }>(`/api/organisations/${primaryOrganisation.id}/assessments`, {
        method: 'POST',
        body: JSON.stringify({
          name: newAssessmentName,
          depth: newAssessmentDepth,
          brief: newAssessmentBrief.trim() || undefined,
          intendedDecision: newAssessmentDecision.trim() || undefined,
          targetOutcomes: newAssessmentOutcomes.split('\n').map((item) => item.trim()).filter(Boolean),
          scopeExclusions: newAssessmentExclusions.split('\n').map((item) => item.trim()).filter(Boolean),
          processGranularity: newAssessmentDepth,
        }),
      })
      setSharedAssessments((current) => [result.assessment, ...current])
      onSelectAssessment(result.assessment)
      setCreating(false)
      setNewAssessmentName('')
      setNewAssessmentBrief('')
      setNewAssessmentDecision('')
      setNewAssessmentOutcomes('')
      setNewAssessmentExclusions('')
      onNotify('Shared assessment created')
      onNavigate('decision',undefined,result.assessment)
    } catch (error) {
      setSharedError(
        error instanceof ApiError
          ? error.message
          : 'The assessment could not be created',
      )
    } finally {
      setSharedLoading(false)
    }
  }

  return (
    <div className="page dashboard-page">
      <PageHeading
        title="Client portfolio"
        description={
          mode === 'authenticated'
            ? 'Create an assessment, bring the right people in, and build a shared evidence record.'
            : 'Four active engagements, translated from operating detail into decisions.'
        }
        dataLabel={
          mode === 'authenticated'
            ? 'Shared production records'
            : 'Synthetic demonstration data'
        }
        action={canCreateAssessment ? (
          <button
            className="primary-button"
            onClick={() => {
              if (mode === 'demo') {
                onNotify('New demonstration workspace created')
                onNavigate('assessment')
              } else {
                setCreating(true)
              }
            }}
          >
            <Plus size={17} />
            New assessment
          </button>
        ) : null}
      />

      {mode === 'authenticated' && (
        <section className="shared-workspace">
          <div className="shared-workspace-heading">
            <span className="shared-live-mark"><i /> SHARED POSTGRESQL WORKSPACE</span>
            <strong>{primaryOrganisation?.name}</strong>
            <small>
              {sharedLoading
                ? 'Synchronising assessments...'
                : `${sharedAssessments.length} shared assessment${sharedAssessments.length === 1 ? '' : 's'}`}
            </small>
            <p>One shared place to organise assessment work and keep decisions traceable.</p>
          </div>

          {creating ? (
            <form onSubmit={createSharedAssessment} className="shared-create-form">
              <div className="form-guidance">
                <strong>Start a shared assessment</strong>
                <small>
                  Choose a depth that matches the time and evidence available.
                  You can add contributors and build detail as the work progresses.
                </small>
              </div>
              <label>
                Assessment name
                <input
                  value={newAssessmentName}
                  onChange={(event) => setNewAssessmentName(event.target.value)}
                  placeholder="e.g. FY27 AI opportunity assessment"
                  minLength={2}
                  maxLength={160}
                  required
                  autoFocus
                />
              </label>
              <label>
                Assessment depth
                <select
                  value={newAssessmentDepth}
                  onChange={(event) =>
                    setNewAssessmentDepth(
                      event.target.value as typeof newAssessmentDepth,
                    )
                  }
                >
                  <option value="rapid">Rapid · 30–45 minutes</option>
                  <option value="standard">Standard · 2–3 hours</option>
                  <option value="deep">Deep · Consultancy engagement</option>
                </select>
              </label>
              <label>
                Brief
                <textarea
                  value={newAssessmentBrief}
                  onChange={(event) => setNewAssessmentBrief(event.target.value)}
                  placeholder="What is being assessed, and why now?"
                  rows={3}
                />
              </label>
              <label>
                Intended decision
                <input
                  value={newAssessmentDecision}
                  onChange={(event) => setNewAssessmentDecision(event.target.value)}
                  placeholder="e.g. Decide whether to fund two 90-day pilots"
                  maxLength={240}
                />
              </label>
              <div className="production-form-grid">
                <label>
                  Target outcomes
                  <textarea
                    value={newAssessmentOutcomes}
                    onChange={(event) => setNewAssessmentOutcomes(event.target.value)}
                    placeholder="One outcome per line"
                    rows={3}
                  />
                </label>
                <label>
                  Scope exclusions
                  <textarea
                    value={newAssessmentExclusions}
                    onChange={(event) => setNewAssessmentExclusions(event.target.value)}
                    placeholder="One exclusion per line"
                    rows={3}
                  />
                </label>
              </div>
              <button
                className="primary-button"
                type="submit"
                disabled={sharedLoading}
              >
                Create assessment <ArrowRight size={15} />
              </button>
              <button
                className="text-button"
                type="button"
                onClick={() => setCreating(false)}
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="shared-assessment-strip">
              {sharedError ? (
                <div className="shared-error" role="alert">
                  <CircleAlert size={15} />
                  {sharedError}
                </div>
              ) : sharedAssessments.length ? (
                sharedAssessments.map((assessment) => (
                  <button
                    key={assessment.id}
                    className={
                      selectedAssessment?.id === assessment.id ? 'active' : ''
                    }
                    onClick={() => {
                      onSelectAssessment(assessment)
                      onNavigate('decision',undefined,assessment)
                    }}
                  >
                    <span className="shared-depth">{assessment.depth}</span>
                    <strong>{assessment.name}</strong>
                    <small>
                      {assessment.status.replaceAll('_',' ')} · {assessment.progress}% · version{' '}
                      {assessment.version}
                    </small>
                    <ChevronRight size={15} />
                  </button>
                ))
              ) : (
                <div className="shared-empty">
                  <Database size={17} />
                  <span>
                    <strong>No shared assessments yet</strong>
                    <small>Create one to establish the organisation workspace.</small>
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {mode === 'authenticated' ? (
        <ProductionPortfolio
          assessments={sharedAssessments}
          loading={sharedLoading}
          error={sharedError}
          canCreate={canCreateAssessment}
          onCreate={() => setCreating(true)}
          onOpen={(assessment) => {
            onSelectAssessment(assessment)
            onNavigate('decision',undefined,assessment)
          }}
          onManageWorkspace={() => onNavigate('admin')}
        />
      ) : (
        <>
          <section className="portfolio-summary" aria-label="Portfolio summary">
            <div>
              <small>Active assessments</small>
              <strong>4</strong>
              <span>2 need a decision this week</span>
            </div>
            <div>
              <small>Potential annual value</small>
              <strong>{formatCurrency(activeValue, true)}</strong>
              <span>Across modelled opportunities</span>
            </div>
            <div>
              <small>Opportunities mapped</small>
              <strong>71</strong>
              <span>19 validated by clients</span>
            </div>
            <div>
              <small>Evidence confidence</small>
              <strong>74%</strong>
              <span>Up 6 points this month</span>
            </div>
          </section>

          <div className="dashboard-focus-grid">
            <section className="atlas-panel">
              <div className="panel-heading">
                <div>
                  <h2>Northstar operating model</h2>
                  <p>Value contours across validated functions</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => onNavigate('assessment')}
                >
                  Open assessment <ArrowUpRight size={15} />
                </button>
              </div>
              <OperatingAtlas onNavigate={onNavigate} />
              <div className="atlas-legend" aria-label="Map legend">
                <span><i className="legend-value" /> Annual value</span>
                <span><i className="legend-validated" /> Client validated</span>
                <span><i className="legend-review" /> Evidence needed</span>
                <span className="atlas-scale">0 — 25 — 50 processes</span>
              </div>
            </section>

            <section className="decision-panel">
              <div className="panel-heading">
                <div>
                  <h2>Decision register</h2>
                  <p>Work that will change the recommendation</p>
                </div>
                <span className="count-badge">4 open</span>
              </div>
              <div className="decision-list">
                <button onClick={() => onNavigate('assessment')}>
                  <span className="decision-symbol urgent">!</span>
                  <span>
                    <strong>Confirm invoice exception rate</strong>
                    <small>Northstar · Finance · Due today</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
                <button onClick={() => onNavigate('portfolio')}>
                  <span className="decision-symbol">?</span>
                  <span>
                    <strong>Approve opportunity shortlist</strong>
                    <small>Hale Manufacturing · 8 items</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
                <button onClick={() => onNavigate('assessment')}>
                  <span className="decision-symbol">↗</span>
                  <span>
                    <strong>Invite operations participant</strong>
                    <small>Meridian Living · Discovery gap</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
                <button onClick={() => onNavigate('roadmap')}>
                  <span className="decision-symbol">◇</span>
                  <span>
                    <strong>Review roadmap dependency</strong>
                    <small>Northstar · Governance owner</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              </div>
              <div className="advisor-note">
                <Sparkles size={18} aria-hidden="true" />
                <p>
                  <strong>Advisor signal</strong>
                  Finance validation would increase Northstar’s confidence-adjusted
                  value by approximately {formatCurrency(92000)}.
                </p>
              </div>
            </section>
          </div>

          <section className="client-ledger">
            <div className="panel-heading">
              <div>
                <h2>Engagement ledger</h2>
                <p>Assessment progress and next material decision</p>
              </div>
              <div className="ledger-tools">
                <button className="icon-text-button">
                  <Filter size={15} /> Filter
                </button>
                <button className="icon-text-button">
                  <Layers3 size={15} /> All clients
                </button>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Assessment</th>
                    <th>Progress</th>
                    <th>Potential value</th>
                    <th>Next decision</th>
                    <th><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {clients.map((client) => (
                    <tr
                      key={client.id}
                      onClick={() => onNavigate('assessment')}
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') onNavigate('assessment')
                      }}
                    >
                      <td>
                        <div className="client-cell">
                          <span className={`client-monogram ${client.id}`}>
                            {client.monogram}
                          </span>
                          <span>
                            <strong>{client.name}</strong>
                            <small>{client.industry} · {client.employees} people</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <strong>{client.depth}</strong>
                        <small>{client.opportunities || '—'} opportunities</small>
                      </td>
                      <td>
                        <div className="progress-cell">
                          <span>
                            <i style={{ width: `${client.progress}%` }} />
                          </span>
                          <small>{client.progress}%</small>
                        </div>
                      </td>
                      <td>
                        <strong>
                          {client.potentialValue
                            ? formatCurrency(client.potentialValue, true)
                            : 'Not modelled'}
                        </strong>
                        <small className={`status-text ${client.status.toLowerCase().replaceAll(' ', '-')}`}>
                          {client.status}
                        </small>
                      </td>
                      <td>
                        <strong>{client.nextDecision}</strong>
                        <small>Lead: {client.lead}</small>
                      </td>
                      <td><ChevronRight size={17} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function ProductionPortfolio({
  assessments,
  loading,
  error,
  canCreate,
  onCreate,
  onOpen,
  onManageWorkspace,
}: {
  assessments: SharedAssessment[]
  loading: boolean
  error: string | null
  canCreate: boolean
  onCreate: () => void
  onOpen: (assessment: SharedAssessment) => void
  onManageWorkspace: () => void
}) {
  if (loading || error) return null

  if (!assessments.length) {
    return (
      <section className="production-onboarding">
        <div>
          <h2>Your production workspace is ready</h2>
          <p>
            This workspace is empty by design. Start with the organisation
            knowledge, create an assessment for a real piece of work, then
            invite the people who can confirm facts and make decisions.
          </p>
          <ol>
            <li><span>1</span> Check the organisation knowledge</li>
            <li><span>2</span> Create the first assessment</li>
            <li><span>3</span> Invite evidence contributors</li>
          </ol>
        </div>
        <div className="production-onboarding-actions">
          {canCreate && (
            <button className="primary-button" onClick={onCreate}>
              <Plus size={16} /> Create assessment
            </button>
          )}
          <button className="secondary-button" onClick={onManageWorkspace}>
            <Settings2 size={16} /> Review workspace
          </button>
        </div>
      </section>
    )
  }

  const active = assessments.filter(
    (assessment) => !['complete', 'archived'].includes(assessment.status),
  )
  const averageProgress = Math.round(
    assessments.reduce((total, assessment) => total + assessment.progress, 0) /
      assessments.length,
  )
  const inReview = assessments.filter(
    (assessment) => assessment.status === 'review',
  ).length
  const latestUpdate = assessments.reduce((latest, assessment) =>
    new Date(assessment.updatedAt) > new Date(latest.updatedAt)
      ? assessment
      : latest,
  )

  return (
    <>
      <section className="portfolio-summary" aria-label="Portfolio summary">
        <div>
          <small>Active assessments</small>
          <strong>{active.length}</strong>
          <span>{assessments.length} total production records</span>
        </div>
        <div>
          <small>Average progress</small>
          <strong>{averageProgress}%</strong>
          <span>Across shared assessments</span>
        </div>
        <div>
          <small>In review</small>
          <strong>{inReview}</strong>
          <span>Awaiting assessment decisions</span>
        </div>
        <div>
          <small>Last updated</small>
          <strong>{new Date(latestUpdate.updatedAt).toLocaleDateString()}</strong>
          <span>{latestUpdate.name}</span>
        </div>
      </section>

      <section className="client-ledger production-assessment-ledger">
        <div className="panel-heading">
          <div>
            <h2>Assessment register</h2>
            <p>Organisation-owned records, ordered by latest update</p>
          </div>
          <span className="production-data-mark">Shared production records</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Depth</th>
                <th>Progress</th>
                <th>Status</th>
                <th>Last updated</th>
                <th><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {assessments.map((assessment) => (
                <tr
                  key={assessment.id}
                  onClick={() => onOpen(assessment)}
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') onOpen(assessment)
                  }}
                >
                  <td>
                    <strong>{assessment.name}</strong>
                    <small>Version {assessment.version}</small>
                  </td>
                  <td><strong>{assessment.depth}</strong></td>
                  <td>
                    <div className="progress-cell">
                      <span><i style={{ width: `${assessment.progress}%` }} /></span>
                      <small>{assessment.progress}%</small>
                    </div>
                  </td>
                  <td>
                    <span className="assessment-status">
                      {assessment.status.replaceAll('_',' ')}
                    </span>
                  </td>
                  <td>
                    <strong>
                      {new Date(assessment.updatedAt).toLocaleDateString()}
                    </strong>
                    <small>
                      {new Date(assessment.updatedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </small>
                  </td>
                  <td><ChevronRight size={17} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function OperatingAtlas({
  onNavigate,
}: {
  onNavigate: (view: ViewId) => void
}) {
  return (
    <div className="operating-atlas">
      <svg viewBox="0 0 800 400" role="img" aria-label="Operating model value map">
        <defs>
          <pattern id="minorGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="currentColor" strokeWidth="0.4" />
          </pattern>
          <pattern id="majorGrid" width="100" height="100" patternUnits="userSpaceOnUse">
            <rect width="100" height="100" fill="url(#minorGrid)" />
            <path d="M 100 0 L 0 0 0 100" fill="none" stroke="currentColor" strokeWidth="0.8" />
          </pattern>
        </defs>
        <rect width="800" height="400" fill="url(#majorGrid)" className="atlas-grid-fill" />
        <path className="contour contour-a" d="M44 273 C118 201, 178 340, 282 278 S437 135, 536 215 S694 301, 776 222" />
        <path className="contour contour-b" d="M41 305 C127 234, 197 371, 305 304 S439 173, 545 245 S677 342, 780 257" />
        <path className="contour contour-c" d="M86 109 C196 45, 251 149, 355 94 S548 21, 727 104" />
        <path className="network-line primary" d="M137 176 L309 135 L433 211 L618 150 L690 279" />
        <path className="network-line" d="M309 135 L280 296 L433 211 L520 320 L690 279" />
        <path className="network-line" d="M137 176 L201 326 L280 296" />
        <circle cx="137" cy="176" r="42" className="value-zone zone-high" />
        <circle cx="309" cy="135" r="51" className="value-zone zone-mid" />
        <circle cx="433" cy="211" r="38" className="value-zone zone-high" />
        <circle cx="618" cy="150" r="32" className="value-zone zone-mid" />
        <circle cx="690" cy="279" r="28" className="value-zone zone-low" />
        <g className="registration-mark" transform="translate(56 54)">
          <path d="M-10 0 H10 M0 -10 V10" />
          <circle r="5" />
        </g>
        <g className="registration-mark" transform="translate(742 346)">
          <path d="M-10 0 H10 M0 -10 V10" />
          <circle r="5" />
        </g>
      </svg>
      <button className="map-node finance" onClick={() => onNavigate('assessment')}>
        <span className="node-pin validated" />
        <strong>Finance</strong>
        <small>7 opportunities · {formatCurrency(386000, true)}</small>
      </button>
      <button className="map-node sales" onClick={() => onNavigate('portfolio')}>
        <span className="node-pin validated" />
        <strong>Sales</strong>
        <small>5 opportunities · {formatCurrency(274000, true)}</small>
      </button>
      <button className="map-node operations" onClick={() => onNavigate('portfolio')}>
        <span className="node-pin review" />
        <strong>Operations</strong>
        <small>4 opportunities · {formatCurrency(248000, true)}</small>
      </button>
      <button className="map-node service" onClick={() => onNavigate('portfolio')}>
        <span className="node-pin validated" />
        <strong>Customer service</strong>
        <small>4 opportunities · {formatCurrency(168000, true)}</small>
      </button>
      <button className="map-node people" onClick={() => onNavigate('roadmap')}>
        <span className="node-pin validated" />
        <strong>People & culture</strong>
        <small>2 opportunities · {formatCurrency(94000, true)}</small>
      </button>
      <div className="map-title-block">
        <span>NORTHSTAR / OPERATING SURVEY</span>
        <small>Revision 07 · Synthetic demonstration</small>
      </div>
    </div>
  )
}

interface AssessmentProps {
  onNavigate: (view: ViewId) => void
  onManageAccess: () => void
  sharedAssessment: SharedAssessment | null
  activeContext: ActiveAssessmentContext | null
}

function Assessment({
  onNavigate,
  onManageAccess,
  sharedAssessment,
  activeContext,
}: AssessmentProps) {
  const { mode, session } = useAuth()
  const primaryOrganisation = activeContext?.organisation ?? session.organisations[0]
  const canEditAssessment =
    mode === 'demo' ||
    Boolean(activeContext?.capabilities.canEditAssessment)
  const canManageAccess =
    mode === 'authenticated' &&
    ['owner', 'admin'].includes(primaryOrganisation?.role ?? '')
  const [activities, setActivities] = usePersistentState<Activity[]>(
    `latitude-invoice-activities:${activeContext?.scopeKey ?? 'demo'}`,
    invoiceActivities,
  )
  const [selectedFunction, setSelectedFunction] = useState('finance')
  const [customFunctions, setCustomFunctions] = usePersistentState<string[]>(
    `latitude-custom-functions:${activeContext?.scopeKey ?? 'demo'}`,
    [],
  )
  const [response, setResponse] = usePersistentState(
    `latitude-exception-response:${activeContext?.scopeKey ?? 'demo'}`,
    '',
  )
  const [questionResolved, setQuestionResolved] = usePersistentState(
    `latitude-exception-resolved:${activeContext?.scopeKey ?? 'demo'}`,
    false,
  )
  const [evidenceName, setEvidenceName] = usePersistentState<string | null>(
    `latitude-evidence-name:${activeContext?.scopeKey ?? 'demo'}`,
    null,
  )
  const [libraryOpen, setLibraryOpen] = useState(false)

  const confirmed = activities.filter(
    (activity) => activity.validation === 'Confirmed',
  ).length

  const updateValidation = (
    id: string,
    validation: Activity['validation'],
  ) => {
    setActivities((current) =>
      current.map((activity) =>
        activity.id === id ? { ...activity, validation } : activity,
      ),
    )
  }

  const addCustomFunction = () => {
    const name = `Client-specific function ${customFunctions.length + 1}`
    setCustomFunctions((current) => [...current, name])
    setSelectedFunction(`custom-${customFunctions.length}`)
  }

  return (
    <div className="page assessment-page">
      <PageHeading
        title={sharedAssessment?.name ?? 'Northstar Services'}
        description={
          sharedAssessment
            ? `${sharedAssessment.depth} assessment · ${sharedAssessment.status} · version ${sharedAssessment.version}`
            : 'Deep consultancy assessment · Professional services · 420 people'
        }
        back="Client portfolio"
        dataLabel={
          sharedAssessment
            ? 'Shared production record'
            : 'Synthetic demonstration data'
        }
        action={
          <div className="heading-actions">
            {canManageAccess && (
              <button
                className="secondary-button"
                onClick={onManageAccess}
              >
                <Users size={16} /> Invite participant
              </button>
            )}
            <button
              className="primary-button"
              onClick={() => {
                if (mode === 'demo') {
                  onNavigate('portfolio')
                  return
                }
                document
                  .getElementById('guided-discovery')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              {mode === 'demo' ? 'Review opportunities' : 'Review shortlist'}
              <ArrowRight size={16} />
            </button>
          </div>
        }
      />

      {mode === 'demo' && <AssessmentRail activeStep={3} />}

      {mode === 'demo' ? (
        <div className="assessment-workspace">
        <aside className="function-index">
          <div className="index-heading">
            <div>
              <h2>Operating model</h2>
              <p>8 functions · 62 roles</p>
            </div>
            {canEditAssessment && (
              <button aria-label="Add function" onClick={addCustomFunction}>
                <Plus size={16} />
              </button>
            )}
          </div>
          <div className="function-list">
            {functionAreas.map((item) => (
              <button
                key={item.id}
                className={selectedFunction === item.id ? 'active' : ''}
                onClick={() => setSelectedFunction(item.id)}
              >
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.roles} roles · {item.processes} processes</small>
                </span>
                <i style={{ '--completion': `${item.completion}%` } as React.CSSProperties} />
              </button>
            ))}
            {customFunctions.map((name, index) => (
              <button
                key={`${name}-${index}`}
                className={selectedFunction === `custom-${index}` ? 'active' : ''}
                onClick={() => setSelectedFunction(`custom-${index}`)}
              >
                <span>
                  <strong>{name}</strong>
                  <small>0 roles · 0 processes</small>
                </span>
                <i style={{ '--completion': '0%' } as React.CSSProperties} />
              </button>
            ))}
          </div>
          {canEditAssessment && (
            <button className="add-outline-button" onClick={addCustomFunction}>
              <Plus size={15} /> Add client-specific function
            </button>
          )}
        </aside>

        <section className="process-sheet">
          <div className="sheet-coordinate coordinate-top">FIN / AP / P-04</div>
          <div className="sheet-coordinate coordinate-side">REV 07</div>
          <div className="process-heading">
            <div>
              <span className="breadcrumb-line">
                Finance <ChevronRight size={13} /> Accounts payable
              </span>
              <h2>Invoice processing</h2>
              <p>
                10 activities mapped · {confirmed} client confirmed · 1 material
                question open
              </p>
            </div>
            <button
              className="icon-text-button"
              onClick={() => setLibraryOpen((current) => !current)}
              aria-expanded={libraryOpen}
            >
              <Layers3 size={15} /> Process library
            </button>
          </div>

          {libraryOpen && (
            <div className="process-library-drawer">
              <span>Suggested from the finance knowledge library</span>
              <button onClick={() => setLibraryOpen(false)}>Supplier onboarding</button>
              <button onClick={() => setLibraryOpen(false)}>Payment run</button>
              <button onClick={() => setLibraryOpen(false)}>Expense processing</button>
            </div>
          )}

          <div className="process-route" aria-label="Invoice process activities">
            {activities.map((activity, index) => (
              <div className="activity-row" key={activity.id}>
                <div className="route-index">
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  {index < activities.length - 1 && <i />}
                </div>
                <div className="activity-copy">
                  <strong>{activity.name}</strong>
                  <small>{activity.currentState}</small>
                </div>
                <span
                  className={`opportunity-tag ${activity.opportunity
                    .toLowerCase()
                    .replaceAll(' ', '-')
                    .replaceAll('+', 'plus')}`}
                >
                  {activity.opportunity}
                </span>
                <select
                  aria-label={`Validation for ${activity.name}`}
                  value={activity.validation}
                  disabled={!canEditAssessment}
                  onChange={(event) =>
                    updateValidation(
                      activity.id,
                      event.target.value as Activity['validation'],
                    )
                  }
                  className={`validation-select ${activity.validation.toLowerCase()}`}
                >
                  <option>Confirmed</option>
                  <option>Partial</option>
                  <option>Review</option>
                </select>
              </div>
            ))}
          </div>
          {canEditAssessment && (
            <button
              className="add-activity-button"
              onClick={() =>
                setActivities((current) => [
                  ...current,
                  {
                    id: `custom-${Date.now()}`,
                    name: 'New client-specific activity',
                    currentState: 'Describe current state',
                    opportunity: 'No opportunity',
                    validation: 'Review',
                  },
                ])
              }
            >
              <Plus size={15} /> Add activity
            </button>
          )}
        </section>

        <aside className="advisor-rail">
          <div className="advisor-heading">
            <span><Sparkles size={17} /></span>
            <div>
              <h2>Advisor</h2>
              <p>Progressive discovery</p>
            </div>
          </div>

          {!questionResolved ? (
            <div className="advisor-question">
              <span className="question-type">MATERIAL QUESTION</span>
              <h3>How often does an invoice need manual exception handling?</h3>
              <p>
                This changes the achievable automation rate, annual saving and
                payback period for intelligent invoice handling.
              </p>
              <label htmlFor="exception-rate">Exception rate</label>
              <div className="answer-field">
                <input
                  id="exception-rate"
                  aria-label="Exception rate"
                  value={response}
                  onChange={(event) => setResponse(event.target.value)}
                  placeholder="e.g. approximately 18%"
                  disabled={!canEditAssessment}
                />
                <button
                  aria-label="Submit answer"
                  disabled={!canEditAssessment || !response.trim()}
                  onClick={() => setQuestionResolved(true)}
                >
                  <ArrowRight size={17} />
                </button>
              </div>
              <label className="evidence-button">
                <Plus size={14} />
                {evidenceName ?? 'Attach supporting evidence'}
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg"
                  disabled={!canEditAssessment}
                  onChange={(event) =>
                    setEvidenceName(event.target.files?.[0]?.name ?? null)
                  }
                />
              </label>
            </div>
          ) : (
            <div className="advisor-question resolved">
              <span className="question-type"><Check size={13} /> ANSWER RECORDED</span>
              <h3>Assumption updated to {response}</h3>
              <p>
                The estimated annual value remains within the current range.
                Confidence increased from medium to high.
              </p>
              {canEditAssessment && (
                <button
                  className="evidence-button"
                  onClick={() => setQuestionResolved(false)}
                >
                  Change answer
                </button>
              )}
            </div>
          )}

          <div className="advisor-finding">
            <div className="finding-title">
              <Target size={16} />
              <strong>Opportunity signal</strong>
            </div>
            <h3>Intelligent invoice handling</h3>
            <p>
              Seven activities form one coherent AI + automation opportunity.
              The existing SharePoint and Power Platform environment improves
              delivery fit.
            </p>
            <div className="finding-value">
              <span>
                <small>Potential annual value</small>
                <strong>{formatCurrency(214000)}</strong>
              </span>
              <span>
                <small>Opportunity score</small>
                <strong>91 / 100</strong>
              </span>
            </div>
            <button onClick={() => onNavigate('portfolio')}>
              Open business case <ArrowRight size={15} />
            </button>
          </div>

          <div className="assumption-note">
            <CircleAlert size={16} />
            <p>
              <strong>Assumption discipline</strong>
              Estimates are not guaranteed outcomes. Material decisions require
              client validation.
            </p>
          </div>
        </aside>
        </div>
      ) : sharedAssessment ? (
        <ProductionAssessmentOverview
          assessment={sharedAssessment}
          onManageWorkspace={() => onNavigate('admin')}
          organisationId={primaryOrganisation?.id ?? ''}
          canEdit={
            primaryOrganisation
              ? ['owner', 'admin', 'consultant', 'participant'].includes(
                  primaryOrganisation.role,
                )
              : false
          }
        />
      ) : null}

      {mode === 'authenticated' &&
        primaryOrganisation &&
        sharedAssessment && (
          <LazyStage>
            <SharedWorkbench
              organisationId={primaryOrganisation.id}
              assessment={sharedAssessment}
              userId={session.user.id}
              canContribute={activeContext?.capabilities.canContributeEvidence ?? primaryOrganisation.role !== 'viewer'}
              canResolveAll={activeContext?.capabilities.canEditAssessment ?? ['owner', 'admin', 'consultant'].includes(
                primaryOrganisation.role,
              )}
            />
          </LazyStage>
        )}
    </div>
  )
}

function ProductionAssessmentOverview({
  assessment,
  onManageWorkspace,
  organisationId,
  canEdit,
}: {
  assessment: SharedAssessment
  onManageWorkspace: () => void
  organisationId: string
  canEdit: boolean
}) {
  return (
    <>
      <section
        className="portfolio-summary production-assessment-summary"
        aria-label="Assessment summary"
      >
        <div>
          <small>Progress</small>
          <strong>{assessment.progress}%</strong>
          <span>Recorded assessment completion</span>
        </div>
        <div>
          <small>Status</small>
          <strong>{assessment.status.replaceAll('_',' ')}</strong>
          <span>Current workflow state</span>
        </div>
        <div>
          <small>Depth</small>
          <strong>{assessment.depth}</strong>
          <span>Assessment method</span>
        </div>
        <div>
          <small>Version</small>
          <strong>{assessment.version}</strong>
          <span>
            Updated {new Date(assessment.updatedAt).toLocaleDateString()}
          </span>
        </div>
      </section>
      <section className="production-stage-notice production-evidence-note">
        <Lightbulb size={25} aria-hidden="true" />
        <div>
          <h2>Start with suggestions, not a blank page</h2>
          <p>
            Review the guided library above to find roles and use cases worth
            discussing. Add evidence only after you know which opportunities
            are relevant.
          </p>
        </div>
        <button className="secondary-button" onClick={onManageWorkspace}>
          Edit organisation library
        </button>
      </section>
      <LazyStage>
        <GuidedDiscovery
          organisationId={organisationId}
          assessmentId={assessment.id}
          canEdit={canEdit}
        />
      </LazyStage>
    </>
  )
}

function AssessmentRail({ activeStep }: { activeStep: number }) {
  return (
    <nav className="assessment-rail" aria-label="Assessment progress">
      {assessmentSteps.map((step, index) => (
        <div
          key={step}
          className={`${index < activeStep ? 'complete' : ''} ${index === activeStep ? 'active' : ''}`}
        >
          <span>{index < activeStep ? <Check size={13} /> : index + 1}</span>
          <small>{step}</small>
          {index < assessmentSteps.length - 1 && <i />}
        </div>
      ))}
    </nav>
  )
}

function Portfolio({ onNavigate }: { onNavigate: (view: ViewId) => void }) {
  const [filter, setFilter] = useState<'All' | Opportunity['stage']>('All')
  const [selectedId, setSelectedId] = useState(opportunities[0].id)

  const filtered = useMemo(
    () =>
      filter === 'All'
        ? opportunities
        : opportunities.filter((item) => item.stage === filter),
    [filter],
  )
  const selected =
    opportunities.find((item) => item.id === selectedId) ?? opportunities[0]
  const annualValue = totalAnnualValue(opportunities)
  const investment = totalInvestment(opportunities)

  return (
    <div className="page portfolio-page">
      <PageHeading
        title="Opportunity portfolio"
        description="Northstar Services · Evidence-adjusted priorities across the operating model"
        back="Assessment"
        action={
          <button
            className="primary-button"
            onClick={() => onNavigate('roadmap')}
          >
            Build roadmap <ArrowRight size={16} />
          </button>
        }
      />

      <section className="portfolio-summary opportunity-summary">
        <div>
          <small>Modelled annual value</small>
          <strong>{formatCurrency(annualValue, true)}</strong>
          <span>{formatCurrency(weightedConfidence(opportunities), true)} confidence-adjusted</span>
        </div>
        <div>
          <small>Estimated investment</small>
          <strong>{formatCurrency(investment, true)}</strong>
          <span>Across 8 modelled initiatives</span>
        </div>
        <div>
          <small>Portfolio return</small>
          <strong>{(annualValue / investment).toFixed(1)}×</strong>
          <span>Illustrative first-year value / investment</span>
        </div>
        <div>
          <small>Quick wins</small>
          <strong>{opportunities.filter((item) => item.stage === 'Quick win').length}</strong>
          <span>{formatCurrency(opportunities.filter((item) => item.stage === 'Quick win').reduce((sum, item) => sum + item.annualValue, 0), true)} annual value</span>
        </div>
      </section>

      <div className="portfolio-analysis">
        <section className="matrix-panel">
          <div className="panel-heading">
            <div>
              <h2>Value / implementation effort</h2>
              <p>Select a plotted opportunity to inspect the evidence</p>
            </div>
            <span className="axis-note">Bubble size = annual value</span>
          </div>
          <OpportunityMatrix
            selectedId={selected.id}
            onSelect={setSelectedId}
          />
        </section>

        <aside className="opportunity-inspector">
          <div className="inspector-heading">
            <span className="score-stamp">{selected.score}</span>
            <div>
              <small>{selected.function} / {selected.process}</small>
              <h2>{selected.title}</h2>
            </div>
          </div>
          <p className="inspector-description">{selected.description}</p>
          <div className="inspector-measures">
            <span>
              <small>Annual value</small>
              <strong>{formatCurrency(selected.annualValue)}</strong>
            </span>
            <span>
              <small>Investment</small>
              <strong>{formatCurrency(selected.investment)}</strong>
            </span>
            <span>
              <small>Payback</small>
              <strong>{paybackMonths(selected)} months</strong>
            </span>
            <span>
              <small>Confidence</small>
              <strong>{selected.confidence}</strong>
            </span>
          </div>
          <div className="solution-route">
            <span>BUSINESS PROBLEM</span>
            <strong>{selected.activity}</strong>
            <i />
            <span>REQUIRED CAPABILITY</span>
            <strong>{selected.capability}</strong>
            <i />
            <span>MICROSOFT SOLUTION</span>
            <strong>{selected.solution}</strong>
          </div>
          <div className="evidence-strip">
            <small>Evidence and assumptions</small>
            <p>{selected.provenance}</p>
          </div>
          <button
            className="inspector-action"
            onClick={() => onNavigate('report')}
          >
            Review full business case <ArrowRight size={15} />
          </button>
        </aside>
      </div>

      <section className="opportunity-ledger">
        <div className="panel-heading">
          <div>
            <h2>Prioritisation ledger</h2>
            <p>Every recommendation remains traceable to process evidence</p>
          </div>
          <div className="filter-tabs" aria-label="Opportunity stage filter">
            {(['All', 'Quick win', 'Near-term', 'Strategic', 'Monitor'] as const).map(
              (stage) => (
                <button
                  key={stage}
                  className={filter === stage ? 'active' : ''}
                  onClick={() => setFilter(stage)}
                >
                  {stage}
                </button>
              ),
            )}
          </div>
        </div>
        <div className="opportunity-list">
          {filtered.map((item) => (
            <button
              key={item.id}
              className={selected.id === item.id ? 'selected' : ''}
              onClick={() => setSelectedId(item.id)}
            >
              <span className="score-cell">{item.score}</span>
              <span className="opportunity-name">
                <strong>{item.title}</strong>
                <small>{item.function} · {item.process}</small>
              </span>
              <span>
                <small>Type</small>
                <strong>{item.type}</strong>
              </span>
              <span>
                <small>Annual value</small>
                <strong>{formatCurrency(item.annualValue)}</strong>
              </span>
              <span>
                <small>Readiness</small>
                <strong>{item.readiness}%</strong>
              </span>
              <span className={`stage-chip ${item.stage.toLowerCase().replaceAll(' ', '-')}`}>
                {item.stage}
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

function OpportunityMatrix({
  selectedId,
  onSelect,
}: {
  selectedId: string
  onSelect: (id: string) => void
}) {
  return (
    <div className="opportunity-matrix">
      <div className="matrix-quadrant top-left">STRATEGIC BETS</div>
      <div className="matrix-quadrant top-right">PRIORITISE</div>
      <div className="matrix-quadrant bottom-left">MONITOR</div>
      <div className="matrix-quadrant bottom-right">FOUNDATIONAL</div>
      <span className="matrix-axis y">BUSINESS VALUE</span>
      <span className="matrix-axis x">LOWER EFFORT →</span>
      {opportunities.map((item, index) => {
        const size = 32 + item.annualValue / 9500
        return (
          <button
            key={item.id}
            className={`${selectedId === item.id ? 'selected' : ''} risk-${item.risk.toLowerCase()}`}
            style={{
              width: size,
              height: size,
              left: `${13 + (100 - item.complexity) * 0.75}%`,
              bottom: `${10 + item.score * 0.72}%`,
              '--delay': `${index * 55}ms`,
            } as React.CSSProperties}
            onClick={() => onSelect(item.id)}
            aria-label={`${item.title}, score ${item.score}, annual value ${formatCurrency(item.annualValue)}`}
          >
            {item.score}
          </button>
        )
      })}
    </div>
  )
}

function Roadmap({ onNavigate }: { onNavigate: (view: ViewId) => void }) {
  const periods = ['Now', 'Q4 2026', 'Q1 2027', 'Q2 2027'] as const

  return (
    <div className="page roadmap-page">
      <PageHeading
        title="12-month roadmap"
        description="Northstar Services · Sequenced by value, readiness and dependency"
        back="Opportunity portfolio"
        action={
          <button
            className="primary-button"
            onClick={() => onNavigate('report')}
          >
            Prepare executive report <ArrowRight size={16} />
          </button>
        }
      />

      <div className="roadmap-advisory">
        <div>
          <Compass size={21} />
          <p>
            <strong>Recommended route</strong>
            Begin with two bounded workflow pilots while establishing the
            governance and data foundations required by later AI initiatives.
          </p>
        </div>
        <span>7 initiatives · {formatCurrency(902000)} modelled annual value</span>
      </div>

      <section className="roadmap-sheet">
        <div className="roadmap-grid">
          {periods.map((period, periodIndex) => (
            <div className="roadmap-column" key={period}>
              <div className="period-heading">
                <span>{String(periodIndex + 1).padStart(2, '0')}</span>
                <div>
                  <strong>{period}</strong>
                  <small>
                    {periodIndex === 0
                      ? '0–30 days'
                      : `${periodIndex * 3}-${periodIndex * 3 + 3} months`}
                  </small>
                </div>
              </div>
              <div className="period-track">
                {roadmap
                  .filter((item) => item.period === period)
                  .map((item) => (
                    <article
                      key={item.id}
                      className={`initiative ${item.stage.toLowerCase().replaceAll(' ', '-')}`}
                    >
                      <div className="initiative-state">
                        <span>{item.stage}</span>
                        <i>{item.status}</i>
                      </div>
                      <h3>{item.title}</h3>
                      <p>{item.owner}</p>
                      {item.value > 0 && (
                        <strong>{formatCurrency(item.value)} / year</strong>
                      )}
                      {item.dependency && (
                        <small className="dependency">
                          <Route size={12} /> Depends on governance
                        </small>
                      )}
                    </article>
                  ))}
              </div>
            </div>
          ))}
        </div>
        <div className="dependency-line line-one" aria-hidden="true" />
        <div className="dependency-line line-two" aria-hidden="true" />
      </section>

      <div className="roadmap-lower">
        <section className="readiness-table">
          <div className="panel-heading">
            <div>
              <h2>Delivery conditions</h2>
              <p>Foundations that determine whether value can be realised</p>
            </div>
          </div>
          <div className="condition-row">
            <span className="condition-status good"><Check size={14} /></span>
            <span>
              <strong>Executive sponsorship</strong>
              <small>COO named as accountable sponsor</small>
            </span>
            <em>Ready</em>
          </div>
          <div className="condition-row">
            <span className="condition-status warning">!</span>
            <span>
              <strong>Data ownership</strong>
              <small>Skills and delivery data owners not agreed</small>
            </span>
            <em>Action needed</em>
          </div>
          <div className="condition-row">
            <span className="condition-status warning">!</span>
            <span>
              <strong>Responsible AI controls</strong>
              <small>Human review and escalation thresholds required</small>
            </span>
            <em>Action needed</em>
          </div>
          <div className="condition-row">
            <span className="condition-status good"><Check size={14} /></span>
            <span>
              <strong>Microsoft foundation</strong>
              <small>M365, SharePoint and Power Platform already adopted</small>
            </span>
            <em>Ready</em>
          </div>
        </section>

        <section className="maturity-panel">
          <div className="panel-heading">
            <div>
              <h2>AI maturity baseline</h2>
              <p>Level 3 · Adopting</p>
            </div>
            <span className="maturity-level">2.9 / 5</span>
          </div>
          <div className="maturity-bars">
            {maturity.map((item) => (
              <div key={item.dimension}>
                <span>
                  <strong>{item.dimension}</strong>
                  <small>{item.score.toFixed(1)}</small>
                </span>
                <i><b style={{ width: `${item.score * 20}%` }} /></i>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}

function Report({ onNotify }: { onNotify: (message: string) => void }) {
  const reportSections = [
    'Cover',
    'Executive summary',
    'Top opportunities',
  ]

  return (
    <div className="page report-page">
      <PageHeading
        title="Executive report"
        description="Northstar Services · Assessment revision 07"
        back="Roadmap"
        action={
          <div className="heading-actions">
            <button
              className="secondary-button"
              onClick={() => onNotify('Secure review link copied')}
            >
              <Share2 size={16} /> Share review
            </button>
            <button className="primary-button" onClick={() => window.print()}>
              <Download size={16} /> Export report
            </button>
          </div>
        }
      />

      <div className="report-layout">
        <aside className="report-contents">
          <h2>Report contents</h2>
          {reportSections.map((item, index) => (
            <a
              key={item}
              href={index === 0 ? '#report-cover' : index === 1 ? '#report-0' : '#report-4'}
              className={index === 0 ? 'active' : ''}
            >
              <span>{String(index + 1).padStart(2, '0')}</span>
              {item}
            </a>
          ))}
          <div className="report-status">
            <Check size={16} />
            <p>
            <strong>Preview ready</strong>
            3 rendered sections
            </p>
          </div>
        </aside>

        <article className="report-document">
          <header className="report-cover" id="report-cover">
            <div className="report-brand">
              <Compass size={24} />
              <strong>Latitude</strong>
            </div>
            <div className="cover-map" aria-hidden="true">
              <svg viewBox="0 0 700 300">
                <path d="M16 191 C100 107 180 255 271 179 S421 66 506 147 S626 233 690 170" />
                <path d="M12 225 C108 139 187 289 290 211 S430 101 518 181 S627 269 696 202" />
                <path d="M72 78 C167 14 264 123 352 69 S523 19 657 83" />
                <circle cx="145" cy="170" r="35" />
                <circle cx="317" cy="137" r="50" />
                <circle cx="487" cy="174" r="29" />
              </svg>
            </div>
            <div className="report-title">
              <p>Prepared for Northstar Services · Synthetic demonstration</p>
              <h1>AI & Automation<br />Opportunity Assessment</h1>
              <div>
                <span>Assessment date<strong>02 September 2026</strong></span>
                <span>Prepared by<strong>Arcline Advisory</strong></span>
                <span>Classification<strong>Leadership confidential</strong></span>
              </div>
            </div>
          </header>

          <section className="report-section executive-summary" id="report-0">
            <div className="report-section-heading">
              <span>EXECUTIVE SUMMARY</span>
              <small>NORTHSTAR / REV 07</small>
            </div>
            <h2>A practical route to {formatCurrency(1240000, true)} in modelled annual value</h2>
            <p className="report-lead">
              Northstar has a credible opportunity to reduce administrative
              effort, improve service responsiveness and strengthen delivery
              decisions. The strongest immediate case is not broad AI
              transformation—it is a focused sequence of governed workflow
              improvements built on technology already in place.
            </p>
            <div className="report-finding-band">
              <div>
                <strong>24</strong>
                <span>opportunities identified</span>
              </div>
              <div>
                <strong>{formatCurrency(902000, true)}</strong>
                <span>value in the recommended roadmap</span>
              </div>
              <div>
                <strong>3</strong>
                <span>high-confidence quick wins</span>
              </div>
              <div>
                <strong>2.9 / 5</strong>
                <span>AI maturity · Adopting</span>
              </div>
            </div>
            <div className="report-columns">
              <div>
                <h3>What we recommend now</h3>
                <p>
                  Pilot intelligent invoice handling and employee lifecycle
                  orchestration while establishing a small, accountable AI
                  governance forum.
                </p>
              </div>
              <div>
                <h3>What we would not implement yet</h3>
                <p>
                  Defer contract obligation analysis and cash-flow prediction
                  until data quality, risk thresholds and accountable owners
                  are established.
                </p>
              </div>
            </div>
          </section>

          <section className="report-section report-opportunities" id="report-4">
            <div className="report-section-heading">
              <span>TOP OPPORTUNITIES</span>
              <small>VALUE / FEASIBILITY / EVIDENCE</small>
            </div>
            <h2>The first three moves are bounded, measurable and ready to validate</h2>
            <div className="report-opportunity-list">
              {opportunities.slice(0, 3).map((item, index) => (
                <div key={item.id}>
                  <span className="report-rank">{index + 1}</span>
                  <span>
                    <small>{item.function} · {item.type}</small>
                    <strong>{item.title}</strong>
                    <p>{item.nextStep}</p>
                  </span>
                  <span className="report-value">
                    <strong>{formatCurrency(item.annualValue)}</strong>
                    <small>annual value · score {item.score}</small>
                  </span>
                </div>
              ))}
            </div>
            <footer>
              <p>
                Values are estimates, not guaranteed outcomes. Each business
                case identifies organisation-provided data, calculations,
                benchmarks, AI estimates and assumptions.
              </p>
              <span>08</span>
            </footer>
          </section>
        </article>
      </div>
    </div>
  )
}

interface PageHeadingProps {
  title: string
  description: string
  back?: string
  action: React.ReactNode
  dataLabel?: string
}

function PageHeading({
  title,
  description,
  back,
  action,
  dataLabel = 'Synthetic demonstration data',
}: PageHeadingProps) {
  return (
    <div className="page-heading">
      <div>
        {back && (
          <span className="back-line">
            {back} <ChevronRight size={13} />
          </span>
        )}
        <h1>{title}</h1>
        <div className="heading-meta">
          <p>{description}</p>
          <span
            className={
              dataLabel === 'Synthetic demonstration data'
                ? 'demo-data-mark'
                : 'production-data-mark'
            }
          >
            {dataLabel}
          </span>
        </div>
      </div>
      {action}
    </div>
  )
}

export default App
