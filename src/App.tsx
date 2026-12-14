import { assessmentId as primaryDemoKey } from './demo/ids.json'
import { useRemoteRefresh } from './hooks/useWorkspaceReads'
import { changedReads } from './lib/workspaceReads'
import { Component, Suspense, lazy, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from 'react'
import { readWorkspaceLink,writeWorkspaceLink } from './lib/workspace-link'
import {
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Compass,
  Database,
  FileText,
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
import { usePersistentState } from './hooks/usePersistentState'
import type { ViewId } from './types'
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
  const { mode, session, signOut } = useAuth()
  const [entry,setEntry]=useState(()=>mode==='authenticated'?readWorkspaceLink(window.location.search):null)
  const [linkError,setLinkError]=useState('')
  const [view, setView] = usePersistentState<ViewId>(
    mode === 'demo' ? 'latitude-demo-view' : 'latitude-current-view',
    mode === 'demo' ? 'decision' : 'dashboard',
  )
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [adminTab, setAdminTab] = useState<AdminTab>('knowledge')
  const [toast, setToast] = useState<string | null>(null)
  const [selectedAssessment, setSelectedAssessment] =
    usePersistentState<SharedAssessment | null>(
      'latitude-selected-shared-assessment:'+(mode === 'demo' ? primaryDemoKey : session.user.id),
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
  const [demoCase,setDemoCase]=useState<string|null>(null)
  const route=readWorkspaceLink(window.location.search)
  const targetCaseId=mode === "demo" ? demoCase : route && !route.invalid && route.assessmentId===activeAssessment?.id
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
    if (entry || !primaryOrganisation) {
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
    primaryOrganisation,
    selectedAssessment?.id,
    selectedAssessment?.version,
    setSelectedAssessment,
  ])

  const navigate = (nextView: ViewId, caseId?:string, targetOrField:SharedAssessment|string|null=activeAssessment) => {
    if(mode==='demo' && nextView==='admin') return notify('Workspace settings are unavailable in this read-only demonstration.')
    const target=typeof targetOrField==='string'?activeAssessment:targetOrField
    const field=typeof targetOrField==='string'?targetOrField:undefined
    if(mode==='demo')setDemoCase(caseId ?? null)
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

  if (mode === 'demo' && !activeAssessment) {
    return <main className="auth-loading" role="status">
      {toast || 'Opening the Northstar demonstration…'}
      <button className="secondary-button" onClick={() => void signOut()}>Exit demonstration</button>
    </main>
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
          {mode === 'demo' && <div className="demo-notice">Synthetic demonstration · Read only <button onClick={() => void signOut()}>Exit demonstration</button></div>}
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
            !activeAssessment ? (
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
            (primaryOrganisation && activeAssessment ? (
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
            ) : (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before reviewing its process context."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ))}
          {view === 'portfolio' && (
            primaryOrganisation && activeAssessment ? (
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
            (primaryOrganisation && activeAssessment ? (
              <LazyStage>
                <DecisionRoom
                  key={`${session.user.id}:${activeContext?.scopeKey}`}
                  organisationId={primaryOrganisation.id}
                  assessment={activeAssessment}
                  onNavigate={navigate}
                  capabilities={capabilities}
                />
              </LazyStage>
            ) : (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before opening the leadership decision room."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ))}
          {view === 'value' &&
            (primaryOrganisation && activeAssessment ? (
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
            ) : (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before reviewing value readiness."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
            ))}
          {view === 'roadmap' &&
            (primaryOrganisation && activeAssessment ? (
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
            (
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
            ) : (
              <ProductionStageNotice
                title="No assessment selected"
                description="Create or select an assessment before generating an executive report."
                actionLabel="Open client portfolio"
                onAction={() => navigate('dashboard')}
              />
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
                mode === 'authenticated' || item.id !== 'admin',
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
                : 'Northstar Services'}
            </p>
            <strong>
              {mode === 'authenticated'
                ? 'Shared knowledge workspace'
                : 'Five investment cases'}
            </strong>
            <button
              onClick={() =>
                onNavigate(mode === 'authenticated' ? 'admin' : 'assessment')
              }
            >
              {mode === 'authenticated'
                ? 'Manage knowledge base'
                : 'Open assessment'}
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
  const { mode } = useAuth()
  const [query, setQuery] = useState('')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const searchResults = useMemo(() => {
    const clean = query.trim().toLowerCase()
    if (!clean) return []
    return navItems
      .filter(item => mode !== 'demo' || item.id !== 'admin')
      .filter((item) => item.label.toLowerCase().includes(clean) || item.id.includes(clean))
      .slice(0, 5)
  }, [query, mode])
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
  const [sharedLoading, setSharedLoading] = useState(true)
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
    ['owner', 'admin', 'consultant'].includes(primaryOrganisation?.role ?? '')
  useEffect(() => {
    if (!primaryOrganisation) return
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
            : 'Explore the Northstar assessment, compare investment cases and download the decision pack.'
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
                setCreating(true)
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
  const canManageAccess =
    mode === 'authenticated' &&
    ['owner', 'admin'].includes(primaryOrganisation?.role ?? '')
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
          mode === 'authenticated'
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
      {sharedAssessment ? (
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
      {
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
        {canEdit && <button className="secondary-button" onClick={onManageWorkspace}>
          Edit organisation library
        </button>}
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
