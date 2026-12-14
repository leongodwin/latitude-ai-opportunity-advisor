import { ChartLab, type PlanningRecord } from './ChartLab'
import { useWorkspaceReads } from '../hooks/useWorkspaceReads'
import { findFinancialDisputes } from '../../server/lib/financial-disputes'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Check,
  CircleAlert,
  ClipboardList,
  FileText,
  Layers3,
  Plus,
  Route,
  Save,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import { useAuth } from '../auth/authContext'
import { mergeFields } from '../lib/draftSync'
import { useRecoverableDraft } from '../hooks/useRecoverableDraft'
import { DraftStatus } from './workflow/DraftStatus'
import { SolutionOptions } from './workflow/SolutionOptions'
import { InvestmentOutlook } from './InvestmentCharts'
import { excludedFromInvestment, summariseInvestment } from '../../server/lib/investment-charts'
import { markSolutionChoice, selectedSolutionId, unmarkedRationale, type SolutionProfile } from '../../server/lib/solution-options'
import {
  calculateOpportunityValue, hasAttestedFinancialModel,
  readFinancialModel, sharedBenefitPool, summariseBenefitPools,
} from '../../server/lib/opportunity-value'
import type { ViewId } from '../types'
import type {
  BulkOpportunityStarterPackDraft,
  DiscoveryItem,
  KnowledgeItem,
  OpportunityStarterPackDraft,
  ProductionOpportunity,
  ProductionPriorityBand,
  RoadmapInitiativeRecord,
  ValidationRecord,
  SharedAssessment,
} from './types'
import { DeliveryPreviewPanel, type RoadmapValidationFinding, RoadmapValidationPanel } from './workflow/DeliveryPanels'
import { caseFromLink } from '../lib/workspace-link'
import { ProgrammeBuilder } from './workflow/ProgrammeBuilder'
import { ProcessDiagrams } from './workflow/ProcessDiagrams'
import {
  defaultProcessTemplates,
  getActivitiesForGranularity,
  processTemplates,
  type ProcessGranularity,
} from './workflow/processTemplates'
import { getTechnicalBlueprint, valueArchetypes } from './workflow/opportunityPresets'
import { orderedActivityNames, processActivities } from '../../server/lib/process-diagrams'

import { AssumptionReview, PriorityInputs } from './workflow/AssumptionReview'
import { priorityScores, unorderedRanges } from './workflow/reviewInputs'
import './workflow/productionEditor.css'

interface ProductionStageProps {
  targetCaseId?: string | null
  targetField?: string | null
  organisationId: string
  assessment: SharedAssessment
  onNavigate: (view: ViewId, caseId?: string, field?: string) => void
  canEdit?: boolean
  canContribute?: boolean
  onNotify?: (message: string) => void
}

interface StageData {
  chartPlan?: PlanningRecord
  discovery: DiscoveryItem[]
  knowledge: KnowledgeItem[]
  opportunities: ProductionOpportunity[]
  validations: ValidationRecord[]
  initiatives: RoadmapInitiativeRecord[]
  artifacts: Array<{ id: string; title: string; kind: string; status: string }>
}

const safeOpportunityStatuses: ProductionOpportunity['status'][] = [
  'candidate',
  'review',
  'modelled',
  'prioritised',
  'rejected',
]

function safeOpportunityUpdate(input: Record<string, unknown>) {
  const next = { ...input }
  if (next.valueValidated === true) delete next.valueValidated
  if (
    next.status === 'validated' ||
    next.status === 'approved' ||
    next.status === 'archived'
  ) {
    delete next.status
  }
  return next
}

interface RoadmapMember {
  id: string
  displayName: string
  email: string
}

const pathFor = (organisationId: string, assessmentId: string) =>
  `/api/organisations/${organisationId}/assessments/${assessmentId}`


function useStageData(organisationId: string, assessmentId: string, stage: 'process' | 'portfolio' | 'value' | 'roadmap') {
  const path = pathFor(organisationId, assessmentId)
  const [data, setData] = useState<StageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { load, refreshKey, setRefreshKey } = useWorkspaceReads(path)
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [setRefreshKey])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      stage === 'portfolio' ? load<{ items: DiscoveryItem[] }>(`${path}/discovery`) : { items: [] },
      stage === 'portfolio' || stage === 'process' ? load<{ items: KnowledgeItem[] }>(
        `/api/organisations/${organisationId}/knowledge?assessmentId=${encodeURIComponent(assessmentId)}`,
      ) : { items: [] },
      load<{ opportunities: ProductionOpportunity[] }>(`${path}/opportunities`),
      load<{ validations: ValidationRecord[] }>(`${path}/validations`),
      stage === 'value' || stage === 'roadmap' ? load<PlanningRecord>(`${path}/chart-plan`) : undefined,
      stage === 'roadmap' ? load<{ initiatives: RoadmapInitiativeRecord[] }>(`${path}/roadmap`) : { initiatives: [] },
      load<{ artifacts: StageData['artifacts'] }>(`${path}/source-artifacts`),
    ])
      .then(([discovery, knowledge, opportunities, validations, chartPlan, roadmap, artifacts]) => {
        if (!cancelled) {
          setData({
            discovery: discovery.items,
            knowledge: knowledge.items,
            opportunities: opportunities.opportunities,
            validations: validations.validations,
            chartPlan,
            initiatives: roadmap.initiatives,
            artifacts: artifacts.artifacts,
          })
          setError(null)
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Production stage data could not be loaded.',
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [assessmentId, organisationId, refreshKey, load, path, stage])

  return { data, error, refresh }
}

function StageHeader({
  assessment,
  title,
  description,
  onNavigate,
}: ProductionStageProps & { title: string; description: string }) {
  const { mode } = useAuth()
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="breadcrumb-line">
            {assessment.name} <span aria-hidden="true">/</span> Assessment stages
          </span>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="heading-actions">
          <span className="data-label">{mode === 'demo' ? 'Synthetic demonstration' : 'Shared production record'}</span>
          <button className="secondary-button" onClick={() => onNavigate('assessment')}>
            <ClipboardList size={15} /> Open assessment
          </button>
        </div>
      </div>
    </>
  )
}

function StageState({
  error,
  loading,
  children,
}: {
  error: string | null
  loading: boolean
  children: React.ReactNode
}) {
  if (error) {
    return (
      <div className="production-stage-notice" role="alert">
        <CircleAlert size={23} aria-hidden="true" />
        <div>
          <h2>Stage data could not be loaded</h2>
          <p>{error} Refresh the page and try again.</p>
        </div>
      </div>
    )
  }
  if (loading) {
    return (
      <div className="production-stage-notice" aria-live="polite">
        <Sparkles size={23} aria-hidden="true" />
        <div>
          <h2>Loading shared assessment data</h2>
          <p>Reading validated work, opportunities and decisions.</p>
        </div>
      </div>
    )
  }
  return <>{children}</>
}

function useMutation(refresh: () => void) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (operation: () => Promise<void>) => {
    setSaving(true)
    setError(null)
    try {
      await operation()
      refresh()
      return true
    } catch (mutationError) {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : 'The production record could not be saved.',
      )
      return false
    } finally {
      setSaving(false)
    }
  }
  return { saving, error, run }
}

type OpportunityBatchAction = 'priority' | 'status' | 'owner' | 'nextStep' | 'enrich'

interface OpportunityBatchRecommendation {
  title: string
  description: string
  actionMode: OpportunityBatchAction
  targetIds: string[]
  buttonLabel: string
}

function buildOpportunityBatchRecommendation(
  opportunities: ProductionOpportunity[],
  selectedIds: Set<string>,
): OpportunityBatchRecommendation {
  const selected = opportunities.filter((item) => selectedIds.has(item.id))
  const focus = selected.length ? selected : opportunities.slice(0, 4)
  const hasSelection = selected.length > 0
  const count = (value: number, singular: string, plural = `${singular}s`) =>
    `${value} ${value === 1 ? singular : plural}`

  const ownerless = focus.filter((item) => !item.ownerUserId)
  if (ownerless.length) {
    return {
      title: hasSelection
        ? `${count(ownerless.length, 'selected opportunity', 'selected opportunities')} need an owner`
        : `${count(ownerless.length, 'opportunity', 'opportunities')} still need owners`,
      description: hasSelection
        ? 'Use the owner batch action to assign accountability across the selection.'
        : 'Select the ownerless rows, then assign one person to keep follow-up moving.',
      actionMode: 'owner',
      targetIds: ownerless.map((item) => item.id),
      buttonLabel: `Select ${count(ownerless.length, 'ownerless opportunity', 'ownerless opportunities')}`,
    }
  }

  const unprioritised = focus.filter((item) => item.priorityBand === 'unscored')
  if (unprioritised.length) {
    return {
      title: hasSelection
        ? `${count(unprioritised.length, 'selected opportunity', 'selected opportunities')} need a priority band`
        : `${count(unprioritised.length, 'opportunity', 'opportunities')} are unscored`,
      description: hasSelection
        ? 'Pick a band once, then apply it to the current selection.'
        : 'Select the rows you want to move, then set a shared priority band in one pass.',
      actionMode: 'priority',
      targetIds: unprioritised.map((item) => item.id),
      buttonLabel: `Select ${count(unprioritised.length, 'unscored opportunity', 'unscored opportunities')}`,
    }
  }

  const missingNextStep = focus.filter((item) => !item.nextStep.trim())
  if (missingNextStep.length) {
    return {
      title: hasSelection
        ? `${count(missingNextStep.length, 'selected opportunity', 'selected opportunities')} need a next validation`
        : `${count(missingNextStep.length, 'opportunity', 'opportunities')} need a next validation`,
      description: hasSelection
        ? 'Use the next validation batch action to seed a shared follow-up step.'
        : 'Select the rows that still need a clear follow-up step, then seed the next validation together.',
      actionMode: 'nextStep',
      targetIds: missingNextStep.map((item) => item.id),
      buttonLabel: `Select ${count(missingNextStep.length, 'opportunity needing validation', 'opportunities needing validation')}`,
    }
  }

  const needsStatus = focus.filter(
    (item) => item.status === 'candidate' || item.status === 'review',
  )
  if (needsStatus.length) {
    return {
      title: hasSelection
        ? `${count(needsStatus.length, 'selected opportunity', 'selected opportunities')} can move forward`
        : `${count(needsStatus.length, 'opportunity', 'opportunities')} can move forward`,
      description: hasSelection
        ? 'Move the current selection to the next stage when the evidence is ready.'
        : 'Select the rows that are ready, then apply one status change in a batch.',
      actionMode: 'status',
      targetIds: needsStatus.map((item) => item.id),
      buttonLabel: `Select ${count(needsStatus.length, 'ready opportunity', 'ready opportunities')}`,
    }
  }

  return {
    title: hasSelection
      ? 'Selected opportunities are broadly shaped'
      : 'Top opportunities are ready for batch refinement',
    description: hasSelection
      ? 'Use batch actions to tighten priority, owner, status or next validation on the current selection.'
      : 'Select the rows you want to refine, then use the batch tools to update them together.',
    actionMode: 'priority',
    targetIds: focus.map((item) => item.id),
    buttonLabel: hasSelection
      ? 'Keep current selection'
      : `Select top ${focus.length}`,
  }
}

export function ProductionProcessStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(
    props.organisationId,
    props.assessment.id,
    'process',
  )
  const [selectedProcessId, setSelectedProcessId] = useState<string | null>(null)
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [granularity, setGranularity] = useState<ProcessGranularity>('standard')
  const [activityName, setActivityName] = useState('')
  const [activityDescription, setActivityDescription] = useState('')
  const [bulkEvidenceIds, setBulkEvidenceIds] = useState<string[]>([])
  const [bulkEvidenceOpen, setBulkEvidenceOpen] = useState(false)
  const [bulkResponse, setBulkResponse] = useState('')
  const [bulkOutcome, setBulkOutcome] = useState<ValidationRecord['outcome']>('review')
  const [bulkSourceReference, setBulkSourceReference] = useState('')
  const [bulkEvidenceType, setBulkEvidenceType] = useState<ValidationRecord['evidenceType']>('interview')
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [intakeText, setIntakeText] = useState('')
  const [intakeSource, setIntakeSource] = useState('Process Discovery Workshop')
  const [stagedIntake, setStagedIntake] = useState<Array<{
    activityId: string
    activityName: string
    note: string
    selected: boolean
  }>>([])
  const { saving, error: saveError, run } = useMutation(refresh)
  const processes = data?.knowledge.filter((item) => item.kind === 'process') ?? []
  const functions = data?.knowledge.filter((item) => item.kind === 'function') ?? []
  const validations = data?.validations ?? []
  const selectedProcess =
    processes.find((item) => item.id === selectedProcessId) ?? processes[0]
  const existingValidation = selectedProcess
    ? validations.find((item) => item.knowledgeItemId === selectedProcess.id)
    : undefined
  const selectedFunction =
    functions.find((item) => item.id === selectedFunctionId) ??
    (selectedProcess?.parentId
      ? data?.knowledge.find(
          (item) => item.id === selectedProcess.parentId && item.kind === 'function',
        )
      : undefined) ??
    functions[0]
  const suggestedTemplates =
    processTemplates[selectedFunction?.name.toLowerCase() ?? ''] ?? defaultProcessTemplates
  const processOpportunity = selectedProcess
    ? data?.opportunities.find((item) => item.processKnowledgeId === selectedProcess.id)
    : undefined
  const activities = processActivities(data?.knowledge, selectedProcess?.id, processOpportunity?.provenance?.activitySequence)
  const sequence = orderedActivityNames(activities.map(item => item.name), processOpportunity?.provenance?.activitySequence)
  const repeatedSteps = sequence.length > activities.length
  const orderNeedsReview = new Set(activities.map(item => item.sortOrder)).size < activities.length
  const evidencePrompts = selectedProcess &&
    Array.isArray(selectedProcess.metadata.evidencePrompts)
    ? selectedProcess.metadata.evidencePrompts.filter(
      (item): item is string => typeof item === 'string',
    )
    : []

  const toggleBulkEvidenceSelection = (activityId: string, checked: boolean) => {
    setBulkEvidenceIds((current) => {
      if (checked) return current.includes(activityId) ? current : [...current, activityId]
      return current.filter((id) => id !== activityId)
    })
  }

  const submitBulkEvidence = async () => {
    if (!bulkEvidenceIds.length || bulkResponse.trim().length < 2 || saving) return
    await run(async () => {
      const result = await apiRequest<{
        validations: ValidationRecord[]
        failed: Array<{ index: number; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/validations/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          operationId: `bulk-evidence:${Date.now()}`,
          shared: {
            subjectType: 'activity',
            response: bulkResponse.trim(),
            outcome: bulkOutcome,
            evidenceType: bulkEvidenceType,
            sourceReference: bulkSourceReference.trim() || 'Process route review',
          },
          subjects: bulkEvidenceIds.map((activityId) => ({ knowledgeItemId: activityId })),
        }),
      })
      props.onNotify?.(
        `Captured evidence for ${result.validations.length} activit${result.validations.length === 1 ? 'y' : 'ies'}`
        + (result.failed.length ? `; ${result.failed.length} could not be saved` : ''),
      )
      setBulkEvidenceIds([])
      setBulkResponse('')
      setBulkSourceReference('')
      setBulkEvidenceOpen(false)
    })
  }

  const analyzeAndStageNotes = () => {
    if (!intakeText.trim() || !activities.length) return
    const lines = intakeText.split('\n').map((l) => l.trim()).filter(Boolean)
    const staged = activities.map((activity) => {
      const words = activity.name.toLowerCase().split(/\W+/).filter((w) => w.length > 3)
      const matchingLines = lines.filter((line) => {
        const lower = line.toLowerCase()
        return words.some((w) => lower.includes(w))
      })
      const note = matchingLines.length > 0
        ? matchingLines.join(' ')
        : lines[0] || `Validated during process walkthrough: ${activity.name}.`
      return {
        activityId: activity.id,
        activityName: activity.name,
        note,
        selected: true,
      }
    })
    setStagedIntake(staged)
  }

  const applyStagedIntake = async () => {
    const toApply = stagedIntake.filter((item) => item.selected)
    if (!toApply.length || saving) return
    await run(async () => {
      const result = await apiRequest<{
        validations: ValidationRecord[]
        failed: Array<{ index: number; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/validations/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          operationId: `workshop-intake:${Date.now()}`,
          shared: {
            subjectType: 'activity',
            response: intakeText.trim().slice(0, 300) || 'Recorded through workshop note intake.',
            outcome: 'review',
            evidenceType: 'workshop',
            sourceReference: intakeSource.trim() || 'Workshop intake',
          },
          subjects: toApply.map((item) => ({ knowledgeItemId: item.activityId })),
        }),
      })
      props.onNotify?.(`Applied evidence to ${result.validations.length} activit${result.validations.length === 1 ? 'y' : 'ies'} from note intake`)
      setIntakeOpen(false)
      setIntakeText('')
      setStagedIntake([])
    })
  }

  return (
    <div className="page production-stage-page">
      <StageHeader
        {...props}
        title="Process"
        description="Confirm how work happens before turning a suggestion into an opportunity."
      />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro">
          <div>
            <strong>Validate the operating model with the people who do the work</strong>
            <p>
              Processes come from the organisation knowledge base. Record a source,
              outcome and confidence for each process so opportunity decisions remain
              traceable.
            </p>
          </div>
          <div className="heading-actions">
            <button className="secondary-button" onClick={() => setLibraryOpen((value) => !value)} aria-expanded={libraryOpen}>
              <Layers3 size={15} /> Process library
            </button>
            <button className="secondary-button" onClick={() => props.onNavigate('admin')}>
              Edit knowledge base <ArrowRight size={15} />
            </button>
          </div>
        </section>
        <div className="production-stage-metrics">
          <div><small>Processes</small><strong>{processes.length}</strong><span>Organisation-owned work</span></div>
          <div><small>Validated</small><strong>{validations.filter((item) => item.outcome === 'confirmed').length}</strong><span>Attested records</span></div>
          <div><small>Needs review</small><strong>{validations.filter((item) => item.outcome === 'review' || item.outcome === 'partial').length}</strong><span>Open evidence</span></div>
        </div>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        {libraryOpen && (
          <section className="production-process-library">
            <header>
              <div><Layers3 size={16} /><strong>Starter process library</strong></div>
              <div className="production-library-controls">
                <div className="production-library-granularity" role="group" aria-label="Process depth">
                  <span className="production-granularity-label">Depth:</span>
                  <button
                    type="button"
                    className={`production-granularity-btn ${granularity === 'high' ? 'active' : ''}`}
                    onClick={() => setGranularity('high')}
                    title="High-Level (3 activities) — fast leadership discovery"
                  >
                    High-Level (3)
                  </button>
                  <button
                    type="button"
                    className={`production-granularity-btn ${granularity === 'standard' ? 'active' : ''}`}
                    onClick={() => setGranularity('standard')}
                    title="Standard (4–5 activities) — balanced operational flow"
                  >
                    Standard (4–5)
                  </button>
                  <button
                    type="button"
                    className={`production-granularity-btn ${granularity === 'detailed' ? 'active' : ''}`}
                    onClick={() => setGranularity('detailed')}
                    title="Detailed (6–8 activities) — deep-dive task decomposition"
                  >
                    Detailed (6–8)
                  </button>
                </div>
                <label className="production-library-function">
                  Function
                  <select
                    value={selectedFunction?.id ?? ''}
                    onChange={(event) => {
                      setSelectedFunctionId(event.target.value)
                      setSelectedProcessId(
                        processes.find((item) => item.parentId === event.target.value)?.id ?? null,
                      )
                    }}
                  >
                    {functions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              </div>
            </header>
            <p>
              These are editable starting points, not facts about the organisation.
              The card is the preview; choose your preferred depth (High-Level, Standard, or Detailed)
              and apply the starter pack to add the process, its typical activities, systems,
              controls and evidence prompts in one step.
            </p>
            <div className="production-library-grid">
              {suggestedTemplates.map((template) => {
                const existing = processes.find(
                  (item) =>
                    item.parentId === selectedFunction?.id &&
                    item.name.toLowerCase() === template.name.toLowerCase(),
                )
                const activeActivities = getActivitiesForGranularity(template, granularity)
                const depthLabel =
                  granularity === 'high'
                    ? 'High-Level'
                    : granularity === 'detailed'
                      ? 'Detailed'
                      : 'Standard'
                return (
                  <article key={template.name} className="production-template-card">
                    <div>
                      <strong>{template.name}</strong>
                      <small>{template.description}</small>
                      <p className="production-template-summary">
                        <strong>{activeActivities.length} starter activities</strong> ({depthLabel})
                        {template.systems.length ? ` · ${template.systems.length} typical systems` : ''}
                        {template.controls.length ? ` · ${template.controls.length} controls` : ''}
                      </p>
                      <div className="production-template-activities-preview">
                        <ol className="production-template-activity-steps">
                          {activeActivities.map((act) => (
                            <li key={act.name}>
                              <strong>{act.name}</strong>
                              {act.description ? <span className="production-activity-desc"> — {act.description}</span> : null}
                            </li>
                          ))}
                        </ol>
                      </div>
                      {(template.systems.length > 0 || template.controls.length > 0) && (
                        <div className="production-template-chips">
                          {template.systems.map((system) => (
                            <span key={system} className="production-chip production-chip-system">{system}</span>
                          ))}
                          {template.controls.map((control) => (
                            <span key={control} className="production-chip production-chip-control">{control}</span>
                          ))}
                        </div>
                      )}
                      {template.evidencePrompts.length > 0 && (
                        <ul className="production-template-prompts">
                          {template.evidencePrompts.map((prompt) => <li key={prompt}>{prompt}</li>)}
                        </ul>
                      )}
                    </div>
                    {existing ? (
                      <span className="production-status"><Check size={13} /> Added</span>
                    ) : (
                      props.canEdit && selectedFunction && (
                        <button
                          className="secondary-button"
                          disabled={saving}
                          onClick={() => void run(async () => {
                            const result = await apiRequest<{
                              process: KnowledgeItem
                              activitiesCreated: KnowledgeItem[]
                              activitiesAlreadyPresent: number
                              wasExisting: boolean
                            }>(`/api/organisations/${props.organisationId}/knowledge/process-starter-packs`, {
                              method: 'POST',
                              body: JSON.stringify({
                                parentId: selectedFunction.id,
                                name: template.name,
                                description: template.description,
                                metadata: {
                                  systems: template.systems,
                                  controls: template.controls,
                                  evidencePrompts: template.evidencePrompts,
                                },
                                assessmentId: props.assessment.id,
                                activities: activeActivities,
                              }),
                            })
                            setSelectedProcessId(result.process.id)
                            props.onNotify?.(
                              `Added starter pack "${template.name}" with ${result.activitiesCreated.length} ${depthLabel.toLowerCase()} activities`,
                            )
                          })}
                        >
                          <Plus size={14} /> Apply starter pack
                        </button>
                      )
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        )}
        <div className="assessment-workspace production-process-workspace">
          <aside className="function-index production-function-index">
            <div className="index-heading">
              <div>
                <h2>Operating model</h2>
                <p>{functions.length} functions · {processes.length} processes</p>
              </div>
            </div>
            <div className="function-list">
              {functions.map((item) => {
                const count = processes.filter((process) => process.parentId === item.id).length
                return (
                  <button
                    key={item.id}
                    className={selectedFunction?.id === item.id ? 'active' : ''}
                    onClick={() => {
                      setSelectedFunctionId(item.id)
                      setSelectedProcessId(
                        processes.find((process) => process.parentId === item.id)?.id ?? null,
                      )
                    }}
                  >
                    <span>
                      <strong>{item.name}</strong>
                      <small>{count} process{count === 1 ? '' : 'es'}</small>
                    </span>
                    <i style={{ '--completion': count ? '100%' : '0%' } as React.CSSProperties} />
                  </button>
                )
              })}
            </div>
          </aside>
          <section className="process-sheet production-process-sheet">
            <div className="sheet-coordinate coordinate-top">PROD / {selectedFunction?.name.slice(0, 3).toUpperCase() ?? '—'} / ROUTE</div>
            <div className="sheet-coordinate coordinate-side">ASSESSMENT {props.assessment.version}</div>
            <div className="process-heading">
              <div>
                <span className="breadcrumb-line">
                  {selectedFunction?.name ?? 'Function'} <ArrowRight size={11} /> Process route
                </span>
                <h2>{selectedProcess?.name ?? 'Select a process'}</h2>
                <p>
                  {selectedProcess
                    ? `${activities.length} activities mapped · ${validations.filter((item) => item.knowledgeItemId === selectedProcess.id && item.outcome === 'confirmed').length} confirmed · ${validations.filter((item) => item.knowledgeItemId === selectedProcess.id && item.outcome !== 'confirmed').length} open questions`
                    : 'Choose a function with an organisation-owned process.'}
                </p>
              </div>
              {selectedFunction && processes.filter((item) => item.parentId === selectedFunction.id).length > 1 && (
                <label className="production-process-picker">
                  Process
                  <select
                    value={selectedProcess?.id ?? ''}
                    onChange={(event) => setSelectedProcessId(event.target.value)}
                  >
                    {processes.filter((item) => item.parentId === selectedFunction.id).map((process) => (
                      <option key={process.id} value={process.id}>{process.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {selectedProcess && (props.canContribute ?? props.canEdit) && (
                <>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setIntakeOpen((value) => !value)}
                  >
                    <FileText size={14} /> {intakeOpen ? 'Close note intake' : 'Ingest notes / workshop intake'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setBulkEvidenceOpen((value) => !value)}
                  >
                    <ClipboardList size={14} /> {bulkEvidenceOpen ? 'Close bulk evidence' : `Bulk capture evidence${bulkEvidenceIds.length ? ` (${bulkEvidenceIds.length})` : ''}`}
                  </button>
                </>
              )}
            </div>
            {intakeOpen && (
              <div className="production-intake-form">
                <p>Paste interview transcripts, workshop summaries, or operating notes. Observations will be mapped to matching process activities for instant verification.</p>
                <label>
                  Raw notes / transcript
                  <textarea
                    value={intakeText}
                    onChange={(event) => setIntakeText(event.target.value)}
                    rows={4}
                    placeholder="e.g. Finance manager confirmed that invoice receiving takes 2 hours/day with 18% exception rate requiring manual query."
                  />
                </label>
                <div className="production-form-grid">
                  <label>
                    Source reference
                    <input
                      value={intakeSource}
                      onChange={(event) => setIntakeSource(event.target.value)}
                      placeholder="e.g. Discovery Workshop - Finance"
                    />
                  </label>
                  <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={!intakeText.trim()}
                      onClick={analyzeAndStageNotes}
                    >
                      <Sparkles size={14} /> Stage evidence for activities
                    </button>
                  </div>
                </div>
                {stagedIntake.length > 0 && (
                  <div className="production-intake-staged">
                    <strong>Staged evidence for {stagedIntake.length} activities:</strong>
                    <ul className="production-intake-list">
                      {stagedIntake.map((item, index) => (
                        <li key={item.activityId}>
                          <label>
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) => {
                                const checked = e.target.checked
                                setStagedIntake((curr) =>
                                  curr.map((it, i) => (i === index ? { ...it, selected: checked } : it)),
                                )
                              }}
                            />
                            <strong>{item.activityName}:</strong> {item.note}
                          </label>
                        </li>
                      ))}
                    </ul>
                    <div className="production-editor-footer">
                      <span>{stagedIntake.filter((i) => i.selected).length} activities to confirm</span>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={saving || !stagedIntake.some((i) => i.selected)}
                        onClick={() => void applyStagedIntake()}
                      >
                        {saving ? 'Applying...' : `Apply staged evidence to ${stagedIntake.filter((i) => i.selected).length} selected`}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {bulkEvidenceOpen && (
              <div className="production-bulk-evidence-form">
                <p>Check the activities this evidence covers, then record it once. Each selection creates its own traceable validation record.</p>
                <label>
                  What did you learn?
                  <textarea
                    value={bulkResponse}
                    onChange={(event) => setBulkResponse(event.target.value)}
                    rows={2}
                    minLength={2}
                    placeholder="e.g. Process owner said invoice exceptions take 2 hours/day during a walkthrough on 4 March."
                  />
                </label>
                <div className="production-form-grid">
                  <label>
                    Outcome
                    <select value={bulkOutcome} onChange={(event) => setBulkOutcome(event.target.value as ValidationRecord['outcome'])}>
                      <option value="partial">Partial</option>
                      <option value="review">Needs review</option>
                      <option value="rejected">Rejected</option>
                      <option value="not_applicable">Not applicable</option>
                    </select>
                  </label>
                  <label>
                    Evidence type
                    <select value={bulkEvidenceType} onChange={(event) => setBulkEvidenceType(event.target.value as ValidationRecord['evidenceType'])}>
                      <option value="interview">Interview</option>
                      <option value="document">Document</option>
                      <option value="system_observation">System observation</option>
                      <option value="data_extract">Data extract</option>
                      <option value="workshop">Workshop</option>
                      <option value="assumption">Assumption</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>
                <label>
                  Source reference
                  <input value={bulkSourceReference} onChange={(event) => setBulkSourceReference(event.target.value)} placeholder="Process route review" />
                </label>
                <div className="production-editor-footer">
                  <span>{bulkEvidenceIds.length} activit{bulkEvidenceIds.length === 1 ? 'y' : 'ies'} selected</span>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={!bulkEvidenceIds.length || bulkResponse.trim().length < 2 || saving}
                    onClick={() => void submitBulkEvidence()}
                  >
                    {saving ? 'Saving...' : `Apply to ${bulkEvidenceIds.length} selected`}
                  </button>
                </div>
              </div>
            )}
            {selectedProcess ? (
              <>
                {orderNeedsReview && <p className="production-sheet-note">Some activities share a position. Confirm their order with the process owner.</p>}
                {repeatedSteps && <p className="production-sheet-note">
                  <strong>{processOpportunity?.title}</strong> · {sequence.join(' → ')}. Review each distinct activity once below.
                </p>}
                <div className="process-route" aria-label={`${selectedProcess.name} activities`}>
                  {activities.length ? activities.map((activity, index) => {
                    const validation = validations.find((item) => item.knowledgeItemId === activity.id)
                    const question = validation?.question ||
                      evidencePrompts[index % Math.max(evidencePrompts.length, 1)] ||
                      `Confirm how "${activity.name}" is performed and what evidence supports it.`
                    const tag = processOpportunity?.opportunityType ?? 'No opportunity'
                    return (
                      <div className="activity-row production-activity-route-row" key={activity.id}>
                        <div className="route-index">
                          {(props.canContribute ?? props.canEdit) && (
                            <input
                              type="checkbox"
                              className="production-bulk-evidence-checkbox"
                              aria-label={`Select ${activity.name} for bulk evidence capture`}
                              checked={bulkEvidenceIds.includes(activity.id)}
                              onChange={(event) => toggleBulkEvidenceSelection(activity.id, event.target.checked)}
                            />
                          )}
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          {index < activities.length - 1 && <i />}
                        </div>
                        <div className="activity-copy">
                          <strong>{activity.name}</strong>
                          <small>{activity.description || 'No activity description recorded'}</small>
                          <em className="production-open-question">{question}</em>
                        </div>
                        <span className={`opportunity-tag ${tag.toLowerCase().replaceAll(' ', '-').replaceAll('+', 'plus')}`}>
                          {tag}
                        </span>
                        <select
                          className={`validation-select ${validation?.outcome ?? 'review'}`}
                          aria-label={`Review status for ${activity.name}`}
                          value={validation?.outcome ?? 'review'}
                          disabled={!(props.canContribute ?? props.canEdit) || saving}
                          onChange={(event) => {
                            const outcome = event.target.value as ValidationRecord['outcome']
                            void run(async () => {
                              const endpoint = validation
                                ? `${pathFor(props.organisationId, props.assessment.id)}/validations/${validation.id}`
                                : `${pathFor(props.organisationId, props.assessment.id)}/validations`
                              await apiRequest(endpoint, {
                                method: validation ? 'PATCH' : 'POST',
                                body: JSON.stringify({
                                  knowledgeItemId: activity.id,
                                  subjectType: 'activity',
                                  response: validation?.response ?? `Review status recorded for ${activity.name}.`,
                                  outcome,
                                  question,
                                  evidenceType: validation?.evidenceType ?? 'assumption',
                                  sourceReference: validation?.sourceReference ?? 'Process route review',
                                  ...(validation ? { expectedVersion: validation.version } : {}),
                                }),
                              })
                            })
                          }}
                        >
                          <option value="partial">Partial</option>
                          <option value="review">Needs review</option>
                          <option value="rejected">Rejected</option>
                          <option value="not_applicable">Not applicable</option>
                        </select>
                      </div>
                    )
                  }) : (
                    <div className="production-stage-empty">
                      <h2>No activities in this process yet</h2>
                      <p>Add the repeatable tasks people perform, then capture evidence for each route step.</p>
                    </div>
                  )}
                </div>
                {props.canEdit && (
                  <form className="production-add-activity" onSubmit={(event) => {
                    event.preventDefault()
                    if (activityName.trim().length < 2) return
                    void run(async () => {
                      await apiRequest(`/api/organisations/${props.organisationId}/knowledge`, {
                        method: 'POST',
                        body: JSON.stringify({
                          parentId: selectedProcess.id,
                          kind: 'activity',
                          name: activityName.trim(),
                          description: activityDescription.trim(),
                          assessmentId: props.assessment.id,
                        }),
                      })
                      setActivityName('')
                      setActivityDescription('')
                    })
                  }}>
                    <input value={activityName} onChange={(event) => setActivityName(event.target.value)} placeholder="Add an activity name" minLength={2} required />
                    <input value={activityDescription} onChange={(event) => setActivityDescription(event.target.value)} placeholder="Current state or outcome (optional)" />
                    <button className="primary-button" disabled={saving || activityName.trim().length < 2}><Plus size={14} /> Add activity</button>
                  </form>
                )}
              </>
            ) : (
              <div className="production-stage-empty">
                <h2>No processes have been added yet</h2>
                <p>Apply a starter pack to add a process route and its typical activities.</p>
              </div>
            )}
          </section>
          <aside className="advisor-rail production-process-rail">
            <div className="advisor-heading">
              <span><Target size={16} /></span>
              <div><h2>Evidence route</h2><p>Traceable production data</p></div>
            </div>
            <div className="production-process-rail-body">
              <strong>{processOpportunity?.opportunityType ?? 'Approach to confirm'}</strong>
              <p>{processOpportunity?.title ?? 'No opportunity linked to this process yet.'}</p>
              <small>{processOpportunity ? 'Opportunity tag is linked to the assessment record.' : 'Promote a discovery use case to connect an opportunity.'}</small>
              <div className="production-rail-stat"><span>Open questions</span><strong>{selectedProcess ? activities.filter((activity) => validations.find((item) => item.knowledgeItemId === activity.id)?.outcome !== 'confirmed').length : 0}</strong></div>
              <div className="production-rail-stat"><span>Evidence records</span><strong>{selectedProcess ? validations.filter((item) => item.knowledgeItemId === selectedProcess.id || activities.some((activity) => activity.id === item.knowledgeItemId)).length : 0}</strong></div>
            </div>
          </aside>
        </div>
        {selectedProcess && (
          <>
            <ProcessValidationForm
              key={`${selectedProcess.id}-${existingValidation?.id ?? 'new'}-${existingValidation?.version ?? 0}`}
              process={selectedProcess}
              existing={existingValidation}
              canEdit={props.canContribute ?? props.canEdit ?? false}
              saving={saving}
              artifacts={data?.artifacts ?? []}
              onSave={(input) => run(async () => {
                const endpoint = existingValidation
                  ? `${pathFor(props.organisationId, props.assessment.id)}/validations/${existingValidation.id}`
                  : `${pathFor(props.organisationId, props.assessment.id)}/validations`
                await apiRequest(endpoint, {
                  method: existingValidation ? 'PATCH' : 'POST',
                  body: JSON.stringify({
                    ...input,
                    knowledgeItemId: selectedProcess.id,
                    subjectType: 'process',
                    ...(existingValidation ? { expectedVersion: existingValidation.version } : {}),
                  }),
                })
              })}
            />
            {existingValidation && (
              <ValidationAttestationPanel
                validation={existingValidation}
                saving={saving}
                canEdit={props.canContribute ?? props.canEdit ?? false}
                onAttest={(input) => void run(async () => {
                  await apiRequest(
                    `${pathFor(props.organisationId, props.assessment.id)}/validations/${existingValidation.id}/attest`,
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        expectedVersion: existingValidation.version,
                        ...input,
                      }),
                    },
                  )
                })}
              />
            )}
          </>
        )}
      </StageState>
    </div>
  )
}

function ProcessValidationForm({
  process,
  existing,
  canEdit,
  saving,
  artifacts,
  onSave,
}: {
  process: KnowledgeItem
  existing?: ValidationRecord
  canEdit: boolean
  saving: boolean
  artifacts: Array<{ id: string; title: string; kind: string; status: string }>
  onSave: (input: Record<string, unknown>) => void
}) {
  const [response, setResponse] = useState(existing?.response ?? '')
  const [outcome, setOutcome] = useState(existing?.outcome ?? 'review')
  const [evidenceType, setEvidenceType] = useState(existing?.evidenceType ?? 'interview')
  const [sourceReference, setSourceReference] = useState(existing?.sourceReference ?? '')
  const [sourceArtifactId, setSourceArtifactId] = useState(existing?.sourceArtifactId ?? '')
  return (
    <form
      className="production-validation-sheet"
      onSubmit={(event) => {
        event.preventDefault()
        if (response.trim().length < 2) return
        onSave({
          response,
          outcome: outcome === 'confirmed' ? 'review' : outcome,
          evidenceType,
          sourceReference,
          sourceArtifactId: sourceArtifactId || null,
          confidence: 'medium',
          provenance: 'organisation',
        })
      }}
    >
      <div><div><Target size={16} /><strong>Evidence for {process.name}</strong></div><small>{existing ? 'Update the open evidence record' : 'Create an open evidence record'}</small></div>
      <label>What did the team report?<textarea value={response} onChange={(event) => setResponse(event.target.value)} rows={3} disabled={!canEdit} placeholder="Describe the current workflow, exception or constraint." /></label>
      <div className="production-form-grid">
        <label>Outcome<select value={outcome === 'confirmed' ? 'review' : outcome} onChange={(event) => setOutcome(event.target.value as ValidationRecord['outcome'])} disabled={!canEdit}><option value="partial">Partial</option><option value="review">Needs review</option><option value="rejected">Rejected</option><option value="not_applicable">Not applicable</option></select><small className="field-help">Confirmed/validated evidence is recorded through the attestation command below.</small></label>
        <label>Evidence type<select value={evidenceType} onChange={(event) => setEvidenceType(event.target.value as ValidationRecord['evidenceType'])} disabled={!canEdit}><option value="interview">Interview</option><option value="document">Document</option><option value="system_observation">System observation</option><option value="data_extract">Data extract</option><option value="workshop">Workshop</option><option value="assumption">Assumption</option></select></label>
      </div>
      <label>Source reference<input value={sourceReference} onChange={(event) => setSourceReference(event.target.value)} disabled={!canEdit} placeholder="Document name, meeting, system or link" /></label>
      <label>Registered source (optional but recommended)<select value={sourceArtifactId} onChange={(event) => setSourceArtifactId(event.target.value)} disabled={!canEdit}><option value="">No registered source</option>{artifacts.filter((artifact) => artifact.status === 'active').map((artifact) => <option key={artifact.id} value={artifact.id}>{artifact.title} · {artifact.kind.replace('_', ' ')}</option>)}</select></label>
      {canEdit && <button className="primary-button" type="submit" disabled={saving || response.trim().length < 2}>{saving ? 'Saving validation...' : 'Save validation'} <Save size={14} /></button>}
    </form>
  )
}

function ValidationAttestationPanel({
  validation,
  canEdit,
  saving,
  onAttest,
}: {
  validation: ValidationRecord
  canEdit: boolean
  saving: boolean
  onAttest: (input: Record<string, unknown>) => void
}) {
  const [rationale, setRationale] = useState('')
  const [outcome, setOutcome] = useState<'confirmed' | 'partial' | 'rejected' | 'not_applicable'>('confirmed')
  const [status, setStatus] = useState<'validated' | 'open' | 'superseded'>('validated')
  const hasActiveSource = Boolean(validation.sourceArtifactId)
  const canSubmit = canEdit && !saving && rationale.trim().length >= 8 && (outcome !== 'confirmed' || hasActiveSource) && (status !== 'validated' || hasActiveSource)
  return (
    <section data-editor-field="attestation" className="production-validation-sheet workflow-attestation-panel">
      <div><div><ShieldCheck size={16} /><strong>Evidence attestation</strong></div><small>Explicit command · v{validation.version}</small></div>
      <p className="production-sheet-note">Attestation is separate from editing an evidence record. Confirmed or validated outcomes require a source and rationale.</p>
      <div className="production-form-grid">
        <label>Outcome<select value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)} disabled={!canEdit}><option value="confirmed">Confirmed</option><option value="partial">Partial</option><option value="rejected">Rejected</option><option value="not_applicable">Not applicable</option></select></label>
        <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} disabled={!canEdit}><option value="validated">Validated</option><option value="open">Open</option><option value="superseded">Superseded</option></select></label>
      </div>
      <label>Rationale<textarea rows={2} value={rationale} onChange={(event) => setRationale(event.target.value)} disabled={!canEdit} placeholder="Why this evidence can be relied on, and what source was checked." /></label>
      {!hasActiveSource && <p className="production-sheet-note">Select an active registered source before confirming or validating this evidence.</p>}
      <button
        type="button"
        className="primary-button"
        disabled={!canSubmit}
        onClick={() => onAttest({
          outcome,
          status,
          confidence: validation.confidence === 'unverified' ? 'medium' : validation.confidence,
          rationale: rationale.trim(),
          sourceArtifactId: validation.sourceArtifactId,
          sourceReference: validation.sourceReference,
          observedOn: validation.observedOn,
        })}
      >
        {saving ? 'Attesting...' : 'Record attestation'} <ShieldCheck size={14} />
      </button>
    </section>
  )
}

export function ProductionOpportunitiesStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id, 'portfolio')
  const { saving, error: saveError, run } = useMutation(refresh)
  const [selectedId, setSelectedId] = useState<string | null>(() => props.targetCaseId ?? caseFromLink(props.organisationId, props.assessment.id))
  const [selectedOpportunityIds, setSelectedOpportunityIds] = useState<string[]>([])
  const [batchActionMode, setBatchActionMode] = useState<OpportunityBatchAction>('priority')
  const [batchPriority, setBatchPriority] = useState<ProductionPriorityBand>('next')
  const [batchStatus, setBatchStatus] = useState<ProductionOpportunity['status']>('prioritised')
  const [batchOwnerUserId, setBatchOwnerUserId] = useState('')
  const [batchNextStep, setBatchNextStep] = useState('Confirm owner, evidence and next validation step.')
  const [batchArchetype, setBatchArchetype] = useState('document_processing')
  const [batchSynthesizeSolution, setBatchSynthesizeSolution] = useState(true)
  const [starterPackItem, setStarterPackItem] = useState<DiscoveryItem | null>(null)
  const [starterPackDraft, setStarterPackDraft] = useState<OpportunityStarterPackDraft | null>(null)
  const [starterPackLoadingId, setStarterPackLoadingId] = useState<string | null>(null)
  const [starterPackError, setStarterPackError] = useState<string | null>(null)
  const [bulkPackSelection, setBulkPackSelection] = useState<string[]>([])
  const [bulkPackDrafts, setBulkPackDrafts] = useState<BulkOpportunityStarterPackDraft[] | null>(null)
  const [bulkPackIncluded, setBulkPackIncluded] = useState<Set<string>>(new Set())
  const [bulkPackLoading, setBulkPackLoading] = useState(false)
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const selectedOpportunities = useMemo(() => data?.opportunities ?? [], [data?.opportunities])
  const selectedDiscovery = useMemo(
    () => data?.discovery.filter((item) => item.kind === 'use_case' && item.status === 'selected') ?? [],
    [data?.discovery],
  )
  const selectedOpportunitySet = useMemo(() => new Set(selectedOpportunityIds), [selectedOpportunityIds])
  const selectedBatch = useMemo(
    () => selectedOpportunities.filter((item) => selectedOpportunitySet.has(item.id)),
    [selectedOpportunities, selectedOpportunitySet],
  )
  const opportunitiesByDiscovery = useMemo(
    () => new Set(selectedOpportunities.map((item) => item.discoveryItemId)),
    [selectedOpportunities],
  )
  const recommendation = useMemo(
    () => buildOpportunityBatchRecommendation(selectedOpportunities, selectedOpportunitySet),
    [selectedOpportunities, selectedOpportunitySet],
  )
  const effectiveBatchActionMode = selectedOpportunityIds.length
    ? batchActionMode
    : recommendation.actionMode
  const effectiveBatchOwnerUserId = batchOwnerUserId || (
    effectiveBatchActionMode === 'owner' ? members[0]?.id ?? '' : ''
  )
  const selected = selectedOpportunities.find(item => item.id === selectedId) ?? selectedOpportunities[0]
  const canPromote = props.canEdit ?? false
  const canBatchUpdate = props.canEdit ?? false

  useEffect(() => {
    if (!props.canEdit) return
    let cancelled = false
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => {
      if (!cancelled) {
        setMembers(result.members)
      }
    })
    return () => {
      cancelled = true
    }
  }, [props.canEdit, props.organisationId])

  const toggleOpportunitySelection = (opportunityId: string, selected: boolean) => {
    setSelectedOpportunityIds((current) => {
      if (selected) {
        return current.includes(opportunityId) ? current : [...current, opportunityId]
      }
      return current.filter((item) => item !== opportunityId)
    })
    setSelectedId(opportunityId)
  }

  const selectRecommendedSet = () => {
    setSelectedOpportunityIds(recommendation.targetIds)
    if (recommendation.targetIds[0]) {
      setSelectedId(recommendation.targetIds[0])
    }
    setBatchActionMode(recommendation.actionMode)
  }

  const clearSelection = () => setSelectedOpportunityIds([])

  const selectGaps = (
    predicate: (item: ProductionOpportunity) => boolean,
    mode: OpportunityBatchAction,
  ) => {
    const ids = selectedOpportunities.filter(predicate).map((item) => item.id)
    setSelectedOpportunityIds(ids)
    if (ids[0]) {
      setSelectedId(ids[0])
    }
    setBatchActionMode(mode)
  }

  const applyBatchAction = async () => {
    if (!canBatchUpdate || !selectedBatch.length || saving) return

    const targetItems = selectedBatch.filter((item) => {
      if (effectiveBatchActionMode === 'priority') return item.priorityBand !== batchPriority
      if (effectiveBatchActionMode === 'status') return item.status !== batchStatus
      if (effectiveBatchActionMode === 'owner') return item.ownerUserId !== (effectiveBatchOwnerUserId || null)
      if (effectiveBatchActionMode === 'enrich') return true
      return item.nextStep.trim() !== batchNextStep.trim()
    })

    if (!targetItems.length) {
      props.onNotify?.('The selected opportunities already match that batch action.')
      return
    }

    await run(async () => {
      await Promise.all(targetItems.map((item) => {
        let payload: Record<string, unknown>
        if (effectiveBatchActionMode === 'priority') {
          payload = { priorityBand: batchPriority }
        } else if (effectiveBatchActionMode === 'status') {
          payload = { status: batchStatus }
        } else if (effectiveBatchActionMode === 'owner') {
          payload = { ownerUserId: effectiveBatchOwnerUserId || null }
        } else if (effectiveBatchActionMode === 'enrich') {
          const arch = valueArchetypes[batchArchetype] ?? valueArchetypes.document_processing
          payload = {
            valueFormula: item.valueFormula || arch.valueFormula,
            valueAssumptions: [...new Set([...item.valueAssumptions, 'Confirm volume, time saving, labour rate, adoption and benefit allocation with the process owner.'])],
            nextStep: item.nextStep || 'Validate the evidence, ranges and source before marking this opportunity as value validated.',
          }
          if (batchSynthesizeSolution && !selectedSolutionId(item)) {
            const blueprint = getTechnicalBlueprint(batchArchetype, item.title)
            for (const key of Object.keys(blueprint) as Array<keyof typeof blueprint>) {
              if (!item[key]?.length) payload[key] = blueprint[key]
            }
          }
        } else {
          payload = { nextStep: batchNextStep.trim() }
        }
        return apiRequest(
          `${pathFor(props.organisationId, props.assessment.id)}/opportunities/${item.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ ...safeOpportunityUpdate(payload), expectedVersion: item.version }),
          },
        )
      }))
      props.onNotify?.(
        effectiveBatchActionMode === 'enrich'
          ? `Updated draft assumptions for ${targetItems.length} opportunity record${targetItems.length === 1 ? '' : 's'}. Existing solution choices were preserved.`
          : `Updated ${targetItems.length} opportunity record${targetItems.length === 1 ? '' : 's'}`,
      )
    })
  }

  const openStarterPack = async (item: DiscoveryItem) => {
    setStarterPackError(null)
    setStarterPackLoadingId(item.id)
    try {
      const result = await apiRequest<{ draft: OpportunityStarterPackDraft }>(
        `${pathFor(props.organisationId, props.assessment.id)}/discovery/${item.id}/opportunity-starter-pack`,
      )
      setStarterPackItem(item)
      setStarterPackDraft(result.draft)
    } catch (starterPackLoadError) {
      setStarterPackError(
        starterPackLoadError instanceof Error
          ? starterPackLoadError.message
          : 'The opportunity starter pack could not be drafted.',
      )
    } finally {
      setStarterPackLoadingId(null)
    }

  }

  const promoteSelectedUseCases = async () => {
    if (!canPromote || saving) return
    const candidates = selectedDiscovery.filter((item) => !opportunitiesByDiscovery.has(item.id))
    if (!candidates.length) return
    await run(async () => {
      await Promise.all(candidates.map((item) =>
        apiRequest<{ opportunity: ProductionOpportunity }>(
          `${pathFor(props.organisationId, props.assessment.id)}/opportunities`,
          {
            method: 'POST',
            body: JSON.stringify({
              discoveryItemId: item.id,
              nextStep: item.suggestedQuestion || 'Confirm owner, evidence and pilot scope.',
              provenance: {
                source: 'bulk_promotion',
                basis: 'Selected discovery item; review Microsoft fit and value before approval.',
              },
            }),
          },
        ),
      ))
      props.onNotify?.(`Promoted ${candidates.length} selected use case${candidates.length === 1 ? '' : 's'}; review each starter record before approval.`)
    })
  }

  const toggleBulkPackSelection = (discoveryItemId: string, checked: boolean) => {
    setBulkPackSelection((current) => {
      if (checked) return current.includes(discoveryItemId) ? current : [...current, discoveryItemId]
      return current.filter((id) => id !== discoveryItemId)
    })
  }

  const generateBulkPacks = async () => {
    if (!bulkPackSelection.length || bulkPackLoading) return
    setBulkPackLoading(true)
    setStarterPackError(null)
    try {
      const result = await apiRequest<{
        drafts: BulkOpportunityStarterPackDraft[]
        skipped: Array<{ discoveryItemId: string; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/discovery/opportunity-starter-packs/bulk`, {
        method: 'POST',
        body: JSON.stringify({ discoveryItemIds: bulkPackSelection }),
      })
      setBulkPackDrafts(result.drafts)
      setBulkPackIncluded(new Set(result.drafts.map((item) => item.discoveryItemId)))
      if (result.skipped.length) {
        props.onNotify?.(`${result.skipped.length} item${result.skipped.length === 1 ? '' : 's'} could not be drafted and were skipped.`)
      }
    } catch (bulkPackError) {
      setStarterPackError(
        bulkPackError instanceof Error ? bulkPackError.message : 'Opportunity packs could not be drafted.',
      )
    } finally {
      setBulkPackLoading(false)
    }
  }

  const applyBulkPacks = async () => {
    if (!bulkPackDrafts || saving) return
    const items = bulkPackDrafts
      .filter((item) => bulkPackIncluded.has(item.discoveryItemId))
      .map((item) => ({ discoveryItemId: item.discoveryItemId, ...item.draft }))
    if (!items.length) return
    await run(async () => {
      const result = await apiRequest<{
        opportunities: ProductionOpportunity[]
        skipped: Array<{ discoveryItemId: string; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/bulk`, {
        method: 'POST',
        body: JSON.stringify({ items }),
      })
      setBulkPackDrafts(null)
      setBulkPackSelection([])
      setBulkPackIncluded(new Set())
      props.onNotify?.(
        `Created ${result.opportunities.length} opportunit${result.opportunities.length === 1 ? 'y' : 'ies'} from reviewed packs`
        + (result.skipped.length ? `; ${result.skipped.length} skipped` : ''),
      )
    })
  }

  return (
    <div className="page production-stage-page">
      <StageHeader
        {...props}
        title="Opportunities"
        description="Promote shortlisted discovery into owned opportunities with Microsoft fit, evidence, value and priority."
      />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro">
          <div>
            <strong>
              {selectedOpportunities.length
                ? `${selectedOpportunities.length} production opportunities`
                : 'Your shortlist is ready to promote'}
            </strong>
            <p>
              Discovery is the starting point. Promote a selected use case when it is ready for an owner, Microsoft solution hypothesis and validation plan, or generate a starter pack to pre-fill a reviewable draft first.
            </p>
          </div>
          <button className="secondary-button" onClick={() => props.onNavigate('assessment')}>
            Adjust shortlist <ArrowRight size={15} />
          </button>
        </section>
        {saveError && (
          <div className="workbench-error" role="alert">
            <CircleAlert size={14} /> {saveError}
          </div>
        )}
        {starterPackError && (
          <div className="workbench-error" role="alert">
            <CircleAlert size={14} /> {starterPackError}
          </div>
        )}
        {selectedOpportunities.length > 0 && (
          <details className="editor-batch" open={selectedOpportunityIds.length > 0}>
            <summary>Batch actions · {recommendation.title}</summary>
          <section className="production-data-sheet production-accelerator">
            <div className="production-accelerator-copy">
              <span className="eyebrow">
                <Sparkles size={14} /> Next best action
              </span>
              <h2>{recommendation.title}</h2>
              <p>{recommendation.description}</p>
              <small>
                {selectedBatch.length
                  ? `${selectedBatch.length} selected record${selectedBatch.length === 1 ? '' : 's'} can be updated together.`
                  : `${recommendation.targetIds.length} record${recommendation.targetIds.length === 1 ? '' : 's'} are ready to be selected for this batch.`}
              </small>
            </div>
            <div className="production-accelerator-panel">
              <div className="production-batch-tabs" role="tablist" aria-label="Batch action type">
                <button type="button" className={effectiveBatchActionMode === 'enrich' ? 'active' : ''} onClick={() => setBatchActionMode('enrich')}>Auto-enrich</button>
                <button type="button" className={effectiveBatchActionMode === 'priority' ? 'active' : ''} onClick={() => setBatchActionMode('priority')}>Priority</button>
                <button type="button" className={effectiveBatchActionMode === 'status' ? 'active' : ''} onClick={() => setBatchActionMode('status')}>Status</button>
                <button type="button" className={effectiveBatchActionMode === 'owner' ? 'active' : ''} onClick={() => setBatchActionMode('owner')}>Owner</button>
                <button type="button" className={effectiveBatchActionMode === 'nextStep' ? 'active' : ''} onClick={() => setBatchActionMode('nextStep')}>Next validation</button>
              </div>
              <div className="production-batch-fields">
                {effectiveBatchActionMode === 'enrich' && (
                  <div className="production-batch-enrich-fields" style={{ display: 'grid', gap: '8px' }}>
                    <label>
                      Calculation archetype
                      <select value={batchArchetype} onChange={(e) => setBatchArchetype(e.target.value)} disabled={!canBatchUpdate}>
                        {Object.values(valueArchetypes).map((arch) => (
                          <option key={arch.id} value={arch.id}>{arch.name.split(' (')[0]}</option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={batchSynthesizeSolution}
                        onChange={(e) => setBatchSynthesizeSolution(e.target.checked)}
                        disabled={!canBatchUpdate}
                      />
                      <span>Fill missing solution details only for cases without a selected approach</span>
                    </label>
                  </div>
                )}
                {effectiveBatchActionMode === 'priority' && (
                  <label>
                    Priority band
                    <select value={batchPriority} onChange={(event) => setBatchPriority(event.target.value as ProductionPriorityBand)} disabled={!canBatchUpdate}>
                      <option value="now">Now</option>
                      <option value="next">Next</option>
                      <option value="later">Later</option>
                      <option value="do_not_pursue">Do not pursue</option>
                      <option value="unscored">Unscored</option>
                    </select>
                  </label>
                )}
                {effectiveBatchActionMode === 'status' && (
                  <label>
                    Status
                    <select value={batchStatus} onChange={(event) => setBatchStatus(event.target.value as ProductionOpportunity['status'])} disabled={!canBatchUpdate}>
                      <option value="candidate">Candidate</option>
                      <option value="review">Review</option>
                      <option value="modelled">Modelled</option>
                      <option value="prioritised">Prioritised</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </label>
                )}
                {effectiveBatchActionMode === 'owner' && (
                  <label>
                    Owner
                    <select value={effectiveBatchOwnerUserId} onChange={(event) => setBatchOwnerUserId(event.target.value)} disabled={!canBatchUpdate}>
                      <option value="">Unassigned</option>
                      {members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.displayName} · {member.email}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {effectiveBatchActionMode === 'nextStep' && (
                  <label className="production-batch-next-step">
                    Next validation
                    <textarea
                      value={batchNextStep}
                      onChange={(event) => setBatchNextStep(event.target.value)}
                      rows={2}
                      disabled={!canBatchUpdate}
                      placeholder="Name the next fact, owner or decision needed."
                    />
                  </label>
                )}
              </div>
              <div className="production-batch-actions">
                <button
                  className="secondary-button"
                  type="button"
                  disabled={!recommendation.targetIds.length || saving}
                  onClick={selectRecommendedSet}
                >
                  {recommendation.buttonLabel}
                </button>
                <button
                  className="primary-button"
                  type="button"
                  disabled={!canBatchUpdate || !selectedBatch.length || saving}
                  onClick={() => void applyBatchAction()}
                >
                  {saving ? 'Applying...' : effectiveBatchActionMode === 'enrich' ? `Enrich ${selectedBatch.length} selected` : `Apply to ${selectedBatch.length} selected`}
                </button>
                <button
                  className="text-button"
                  type="button"
                  disabled={!selectedOpportunityIds.length || saving}
                  onClick={clearSelection}
                >
                  Clear selection
                </button>
              </div>
              <div className="production-batch-shortcuts">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => !item.valueValidated, 'enrich')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Unmodelled
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => !item.ownerUserId, 'owner')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Owner gaps
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => item.priorityBand === 'unscored', 'priority')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Unscored
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => !item.nextStep.trim(), 'nextStep')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Need validation
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSelectedOpportunityIds(selectedOpportunities.map((item) => item.id))}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Select all
                </button>
              </div>
            </div>
          </section>
          </details>
        )}
        {starterPackItem && starterPackDraft && (
          <OpportunityStarterPackReview
            discoveryItem={starterPackItem}
            draft={starterPackDraft}
            saving={saving}
            onCancel={() => {
              setStarterPackItem(null)
              setStarterPackDraft(null)
            }}
            onConfirm={(draft) =>
              void run(async () => {
                const result = await apiRequest<{ opportunity: ProductionOpportunity }>(
                  `${pathFor(props.organisationId, props.assessment.id)}/opportunities`,
                  {
                    method: 'POST',
                    body: JSON.stringify({ discoveryItemId: starterPackItem.id, ...draft }),
                  },
                )
                setSelectedId(result.opportunity.id)
                setStarterPackItem(null)
                setStarterPackDraft(null)
                props.onNotify?.(`Opportunity "${result.opportunity.title}" created from starter pack`)
              })
            }
          />
        )}
        {selectedDiscovery.length > 0 && (
          <section className="production-data-sheet">
            <header>
              <div>
                <Sparkles size={16} />
                <strong>Shortlist hand-off</strong>
              </div>
              <small>{selectedDiscovery.length} selected use cases</small>
            </header>
            <div className="production-promotion-list">
              {canPromote && selectedDiscovery.some((item) => !opportunitiesByDiscovery.has(item.id)) && (
                <div className="production-bulk-promotion">
                  <button className="secondary-button" disabled={saving} onClick={() => void promoteSelectedUseCases()}>
                    <Sparkles size={14} /> Promote unpromoted use cases
                  </button>
                  <small>Uses shared discovery defaults; no values, owners or approvals are asserted.</small>
                </div>
              )}
              {canPromote && selectedDiscovery.some((item) => !opportunitiesByDiscovery.has(item.id)) && (
                <div className="production-bulk-promotion production-bulk-pack">
                  <button
                    className="secondary-button"
                    disabled={!bulkPackSelection.length || bulkPackLoading}
                    onClick={() => void generateBulkPacks()}
                  >
                    <Sparkles size={14} /> {bulkPackLoading ? 'Drafting packs...' : `Generate opportunity packs for ${bulkPackSelection.length || ''} selected`}
                  </button>
                  <small>Check use cases below, then draft a reviewable Microsoft solution and value hypothesis for each before creating them.</small>
                </div>
              )}
              {bulkPackDrafts && (
                <div className="production-bulk-pack-review">
                  <header>
                    <strong>{bulkPackDrafts.length} opportunity pack draft{bulkPackDrafts.length === 1 ? '' : 's'} to review</strong>
                    <button className="text-button" onClick={() => { setBulkPackDrafts(null); setBulkPackIncluded(new Set()) }}>Discard drafts</button>
                  </header>
                  <ul>
                    {bulkPackDrafts.map((item) => (
                      <li key={item.discoveryItemId}>
                        <label>
                          <input
                            type="checkbox"
                            checked={bulkPackIncluded.has(item.discoveryItemId)}
                            onChange={(event) => setBulkPackIncluded((current) => {
                              const next = new Set(current)
                              if (event.target.checked) next.add(item.discoveryItemId)
                              else next.delete(item.discoveryItemId)
                              return next
                            })}
                          />
                          <span>
                            <strong>{item.draft.title}</strong>
                            <small>{item.draft.microsoftSolutionArea} · {item.draft.opportunityType} · {item.draft.solutionConfidence}</small>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="production-batch-actions">
                    <button
                      className="primary-button"
                      disabled={saving || !bulkPackIncluded.size}
                      onClick={() => void applyBulkPacks()}
                    >
                      {saving ? 'Creating...' : `Create ${bulkPackIncluded.size} opportunit${bulkPackIncluded.size === 1 ? 'y' : 'ies'}`}
                    </button>
                  </div>
                </div>
              )}
              {selectedDiscovery.map((item) => (
                <article key={item.id}>
                  {canPromote && !opportunitiesByDiscovery.has(item.id) && (
                    <input
                      type="checkbox"
                      className="production-bulk-pack-checkbox"
                      aria-label={`Select ${item.name} for bulk opportunity pack generation`}
                      checked={bulkPackSelection.includes(item.id)}
                      onChange={(event) => toggleBulkPackSelection(item.id, event.target.checked)}
                    />
                  )}
                  <div>
                    <strong>{item.name}</strong>
                    <p>{item.description}</p>
                    <small>
                      {item.opportunityType ?? 'Approach to confirm'} · {item.notes ? 'Context added' : 'Needs context'}
                    </small>
                  </div>
                  {opportunitiesByDiscovery.has(item.id) ? (
                    <span className="production-status">
                      <Check size={13} /> Promoted
                    </span>
                  ) : canPromote ? (
                    <div className="production-promotion-actions">
                      <button
                        className="secondary-button"
                        disabled={starterPackLoadingId === item.id}
                        onClick={() => void openStarterPack(item)}
                      >
                        <Sparkles size={14} /> {starterPackLoadingId === item.id ? 'Previewing…' : 'Preview starter pack'}
                      </button>
                      <button
                        className="secondary-button"
                        disabled={saving}
                        onClick={() => void run(async () => {
                          const result = await apiRequest<{ opportunity: ProductionOpportunity }>(
                            `${pathFor(props.organisationId, props.assessment.id)}/opportunities`,
                            {
                              method: 'POST',
                              body: JSON.stringify({ discoveryItemId: item.id }),
                            },
                          )
                          setSelectedId(result.opportunity.id)
                        })}
                      >
                        <Plus size={14} /> Promote
                      </button>
                    </div>
                  ) : (
                    <span className="production-status">Awaiting consultant</span>
                  )}
                </article>
              ))}
            </div>

          </section>
        )}
        {selectedOpportunities.length ? (
          <div className="production-opportunity-workspace">
            <section className="production-data-sheet">
              <header>
                <div>
                  <Target size={16} />
                  <strong>Opportunity portfolio</strong>
                </div>
                <small>{selectedOpportunityIds.length} selected · Persistent assessment records</small>
              </header>
              <div className="production-opportunity-list">
                {selectedOpportunities.map((item) => (
                  <article
                    key={item.id}
                    className={`production-opportunity-row ${selected?.id === item.id ? 'active' : ''}`}
                  >
                    <label className="production-opportunity-select">
                      <input
                        type="checkbox"
                        checked={selectedOpportunitySet.has(item.id)}
                        onChange={(event) => toggleOpportunitySelection(item.id, event.target.checked)}
                        aria-label={`Select ${item.title}`}
                      />
                    </label>
                    <button
                      type="button"
                      className="production-opportunity-row-main"
                      onClick={() => setSelectedId(item.id)}
                    >
                      <span className="production-opportunity-type">{item.opportunityType ?? 'Unclassified'}</span>
                      <span className="production-opportunity-copy">
                        <strong>{item.title}</strong>
                        <small>
                          {item.microsoftSolutionArea || 'Microsoft solution not mapped'} · {item.priorityBand.replaceAll('_', ' ')}
                        </small>
                      </span>
                    </button>
                    <span className="production-status">{item.status}</span>
                  </article>
                ))}
              </div>
            </section>
            {selected && (
              <OpportunityEditor
                key={selected.id}
                draftScope={`${props.organisationId}:${props.assessment.id}`}
                opportunity={selected}
                targetField={props.targetCaseId === selected.id ? props.targetField : undefined}
                onNavigate={props.onNavigate}
                validations={data?.validations.filter(row=>!row.sourceArtifactId || data.artifacts.some(a=>a.id===row.sourceArtifactId && a.status==='active'))}
                knowledge={data?.knowledge}
                members={members}
                canEdit={canPromote}
                saving={saving}
                onSave={(input) =>
                  run(async () => {
                    await apiRequest(
                      `${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}`,
                      { method: 'PATCH', body: JSON.stringify({ ...safeOpportunityUpdate(input), expectedVersion: selected.version }) },
                    )
                  })
                }
              />
            )}
          </div>
        ) : (
          <div className="production-stage-empty">
            <h2>No production opportunities yet</h2>
            <p>Choose a use case in guided discovery, then promote it here to begin structured validation.</p>
            <button className="primary-button" onClick={() => props.onNavigate('assessment')}>
              Open guided discovery <ArrowRight size={15} />
            </button>
          </div>
        )}
      </StageState>
    </div>
  )
}

function OpportunityStarterPackReview({
  discoveryItem,
  draft,
  saving,
  onCancel,
  onConfirm,
}: {
  discoveryItem: DiscoveryItem
  draft: OpportunityStarterPackDraft
  saving: boolean
  onCancel: () => void
  onConfirm: (draft: OpportunityStarterPackDraft) => void
}) {
  const [edited, setEdited] = useState(draft)
  const set = <K extends keyof OpportunityStarterPackDraft>(key: K, value: OpportunityStarterPackDraft[K]) =>
    setEdited((current) => ({ ...current, [key]: value }))

  return (
    <form
      className="production-data-sheet production-starter-pack-review"
      onSubmit={(event) => { event.preventDefault(); onConfirm(edited) }}
    >
      <header>
        <div><Sparkles size={16} /><strong>Opportunity starter pack</strong></div>
        <small>Preview for "{discoveryItem.name}" · review before it becomes an assessment record</small>
      </header>
      <p className="production-sheet-note">
        This draft is a deterministic pattern match, not a validated fact. Edit anything before
        confirming, and treat the Microsoft solution hypothesis and value assumptions as starting
        points for a conversation with the process owner.
      </p>
      <label>Title<input value={edited.title} onChange={(event) => set('title', event.target.value)} minLength={2} maxLength={160} required /></label>
      <label>Description<textarea value={edited.description} onChange={(event) => set('description', event.target.value)} rows={2} /></label>
      <label>Desired outcome<textarea value={edited.desiredOutcome} onChange={(event) => set('desiredOutcome', event.target.value)} rows={2} /></label>
      <div className="production-form-grid">
        <label>Approach<select value={edited.opportunityType} onChange={(event) => set('opportunityType', event.target.value as OpportunityStarterPackDraft['opportunityType'])}>
          <option value="AI">AI</option>
          <option value="Automation">Automation</option>
          <option value="AI + Automation">AI + Automation</option>
        </select></label>
        <label>Microsoft solution area<input value={edited.microsoftSolutionArea} onChange={(event) => set('microsoftSolutionArea', event.target.value)} /></label>
      </div>
      <label>Recommended Microsoft products<input value={edited.microsoftProducts.join(', ')} onChange={(event) => set('microsoftProducts', event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} /></label>
      <label>Capability<input value={edited.microsoftCapability} onChange={(event) => set('microsoftCapability', event.target.value)} /></label>
      <label>Solution rationale<textarea value={edited.solutionRationale} onChange={(event) => set('solutionRationale', event.target.value)} rows={2} /></label>
      <label>Value assumptions<textarea value={edited.valueAssumptions.join('\n')} onChange={(event) => set('valueAssumptions', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={3} /></label>
      <label>Next validation step<textarea value={edited.nextStep} onChange={(event) => set('nextStep', event.target.value)} rows={2} /></label>
      <div className="production-editor-footer">
        <button type="button" className="secondary-button" onClick={onCancel}>Discard draft</button>
        <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Creating…' : 'Apply starter pack'} <Save size={14} /></button>
      </div>
    </form>
  )
}

export function OpportunityEditor({
  opportunity,
  stage = 'portfolio',
  renderAttestation,
  targetField,
  onNavigate,
  draftScope,
  validations = [],
  knowledge,
  members = [],
  canEdit,
  saving,
  onSave,
}: {
  opportunity: ProductionOpportunity
  stage?: 'portfolio' | 'value'
  renderAttestation?: (unsaved: boolean) => React.ReactNode
  targetField?: string | null
  onNavigate?: ProductionStageProps['onNavigate']
  draftScope: string
  validations?: ValidationRecord[]
  knowledge?: KnowledgeItem[]
  members?: RoadmapMember[]
  canEdit: boolean
  saving: boolean
  onSave: (input: Record<string, unknown>) => Promise<boolean>
}) {
  const { session } = useAuth()
  const recovery = useRecoverableDraft(`latitude-draft:${session.user.id}:${draftScope}:opportunity:${opportunity.id}`, opportunity, opportunity.version, mergeFields)
  const { value: draft, setValue: setDraft } = recovery
  const organisationId = draftScope.split(':')[0]
  const valueStage = stage === 'value'
  const editor = useRef<HTMLFormElement>(null)
  const [solutionProfile, setSolutionProfile] = useState<{ id: string, data: SolutionProfile | null } | null>(null)
  useEffect(() => {
    if (valueStage) return
    let cancelled = false
    void apiRequest<{ profile: SolutionProfile }>(`/api/organisations/${organisationId}/profile`)
      .then(result => { if (!cancelled) setSolutionProfile({ id: organisationId, data: result.profile }) })
      .catch(() => { if (!cancelled) setSolutionProfile({ id: organisationId, data: null }) })
    return () => { cancelled = true }
  }, [organisationId, valueStage])
  const currentProfile = solutionProfile?.id === organisationId ? solutionProfile.data : undefined
  const linkedProcess = knowledge?.find(item => item.kind === 'process' && item.id === draft.processKnowledgeId)
  const activities = processActivities(knowledge, linkedProcess?.id).map(item => item.name)
  const systems = Array.isArray(linkedProcess?.metadata?.systems)
    ? linkedProcess.metadata.systems.filter((value): value is string => typeof value === 'string') : []
  const selectedOption = selectedSolutionId(draft)
  const set = <K extends keyof ProductionOpportunity>(key: K, value: ProductionOpportunity[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const calculation = calculateOpportunityValue(draft)
  const payback = calculation.paybackMonths
  const invalidRange = unorderedRanges(draft).length > 0
  const assumptions = draft.valueAssumptions.map(note=>note.trim()).filter(Boolean)
  const invalidNotes = assumptions.length > 100 || assumptions.some(note=>note.length > 500)
  const paybackLabel = payback != null ? payback + ' months' : calculation.netValue == null ? 'Unknown' : 'No payback'
  useEffect(() => {
    if (!targetField || !editor.current) return
    const container = editor.current.parentElement
    const field = Array.from(container?.querySelectorAll<HTMLElement>('[data-editor-field]') ?? [])
      .find(el => el.dataset.editorField === targetField) ?? editor.current
    for(let parent: HTMLElement | null = field; parent && parent !== container; parent=parent.parentElement) {
      if(parent instanceof HTMLDetailsElement) parent.open=true
    }
    const target = targetField === 'review' ? field :
      field.querySelector<HTMLElement>('input:enabled:not([readonly]):placeholder-shown, textarea:enabled:placeholder-shown')
        ?? field.querySelector<HTMLElement>('input:enabled:not([readonly]), textarea:enabled, select:enabled, summary, button:enabled')
    target?.focus({ preventScroll: true })
    if (targetField === 'review') editor.current.scrollIntoView({block:'start'})
    else (target ?? field).scrollIntoView({ block: 'center' })
  }, [targetField, opportunity.id])
  const formatAmount = (value: number | null, unit: string) => value === null ? 'Unknown' : `${value.toLocaleString('en-GB', { maximumFractionDigits: 2 })} ${unit}`
  const blocked = !canEdit || saving || recovery.conflict || !recovery.dirty || invalidRange || invalidNotes
  return (<>
    <form ref={editor} className="production-opportunity-editor compact-editor" onSubmit={async (event) => {
      event.preventDefault()
      if (blocked) return
      const saved = await onSave({
        title: draft.title,
        description: draft.description,
        desiredOutcome: draft.desiredOutcome,
        ownerUserId: draft.ownerUserId,
        opportunityType: draft.opportunityType,
        status: draft.status,
        microsoftSolutionArea: draft.microsoftSolutionArea,
        microsoftProducts: draft.microsoftProducts,
        microsoftCapability: draft.microsoftCapability,
        solutionRationale: draft.solutionRationale,
        solutionConfidence: draft.solutionConfidence,
        solutionArchitecture: draft.solutionArchitecture ?? '',
        solutionPrerequisites: draft.solutionPrerequisites ?? [],
        solutionControls: draft.solutionControls ?? [],
        licensingConsiderations: draft.licensingConsiderations ?? '',
        implementationConsiderations: draft.implementationConsiderations ?? '',
        pilotPlan: draft.pilotPlan ?? '',
        leadershipRationale: draft.leadershipRationale ?? '',
        annualValue: draft.annualValue,
        investmentRequired: draft.investmentRequired,
        annualValueLow: draft.annualValueLow ?? null,
        annualValueBase: draft.annualValueBase ?? null,
        annualValueHigh: draft.annualValueHigh ?? null,
        investmentRequiredLow: draft.investmentRequiredLow ?? null,
        investmentRequiredBase: draft.investmentRequiredBase ?? null,
        investmentRequiredHigh: draft.investmentRequiredHigh ?? null,
        annualHoursSaved: draft.annualHoursSaved,
        paybackMonths: payback,
        valueConfidence: draft.valueConfidence,
        valueAssumptions: assumptions,
        valueDriverInputs: draft.valueDriverInputs ?? {},
        valueFormula: draft.valueFormula ?? '',
        valueSource: draft.valueSource ?? '',
        valueSourceMetadata: draft.valueSourceMetadata ?? {},
        valueScore: draft.valueScore,
        feasibilityScore: draft.feasibilityScore,
        readinessScore: draft.readinessScore,
        strategicAlignmentScore: draft.strategicAlignmentScore,
        riskScore: draft.riskScore,
        weightedScore: draft.weightedScore,
        priorityBand: draft.priorityBand,
        scoreRationale: draft.scoreRationale,
        nextStep: draft.nextStep,
      })
      if (saved) recovery.markSaved(draft)
    }}>
      <header className="editor-actions">
        {valueStage ? <div className="review-headline">
          <strong title={draft.title}>{draft.title}</strong>
          <span role="status">Year one net · {formatAmount(calculation.netValue,draft.currency)} · Payback · {paybackLabel}</span>
        </div> : <div><Target size={16} /><strong>{draft.title}</strong></div>}
        {canEdit && <button className="primary-button" type="submit" disabled={blocked}>
          <Save size={14} />{saving ? 'Saving…' : recovery.dirty ? valueStage ? 'Save value' : 'Save opportunity' : 'Saved'}
        </button>}
      </header>
      <DraftStatus {...recovery} />
      {invalidNotes && <p role="alert" className="editor-missing">Use up to 100 assumption lines of 500 characters each.</p>}
      {invalidRange && !valueStage && <p role="alert" className="editor-missing">Check the order of the limits in the value model before saving.</p>}
      {valueStage ? <AssumptionReview draft={draft} setDraft={setDraft} canEdit={canEdit && !saving}
        members={members} validations={validations} presets={valueArchetypes}
        openSolution={()=>onNavigate?.('portfolio',draft.id,'solution')}
        openEvidence={()=>onNavigate?.('decision',draft.id,'conflicts')}/> : <>
        <div className="editor-overview">
          <span>{draft.ownerUserId ? 'Owner assigned' : 'Owner needed'} · {draft.microsoftSolutionArea || 'Solution needed'}</span>
          <button type="button" className="text-button" onClick={() => onNavigate?.('value', draft.id, 'review')}>Review financial assumptions</button>
        </div>
              <label>Opportunity description<textarea value={draft.description} onChange={(event) => set('description', event.target.value)} rows={3} disabled={!canEdit} /></label>
      <label>Desired outcome<textarea value={draft.desiredOutcome} onChange={(event) => set('desiredOutcome', event.target.value)} rows={2} disabled={!canEdit} placeholder="What measurable change should this create?" /></label>
      <div className="production-form-grid">
        <label>Status<select value={safeOpportunityStatuses.includes(draft.status) ? draft.status : 'review'} onChange={(event) => set('status', event.target.value as ProductionOpportunity['status'])} disabled={!canEdit}><option value="candidate">Candidate</option><option value="review">Review</option><option value="modelled">Modelled</option><option value="prioritised">Prioritised</option><option value="rejected">Do not pursue</option></select><small className="field-help">Validated and approved are explicit attestation/governance commands, not generic edits.</small></label>
        <label>Priority band<select value={draft.priorityBand} onChange={(event) => set('priorityBand', event.target.value as ProductionPriorityBand)} disabled={!canEdit}><option value="unscored">Unscored</option><option value="now">Now</option><option value="next">Next</option><option value="later">Later</option><option value="do_not_pursue">Do not pursue</option></select></label>
      </div>
      <label data-editor-field="owner">Accountable owner<select value={draft.ownerUserId ?? ''} onChange={(event) => set('ownerUserId', event.target.value || null)} disabled={!canEdit}><option value="">Owner to assign</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName} · {member.email}</option>)}</select></label>

              <label data-editor-field="evidence">Next validation step<textarea value={draft.nextStep} onChange={(event) => set('nextStep', event.target.value)} rows={2} disabled={!canEdit} placeholder="Name the next fact, owner or decision needed." /></label>

        <details className="editor-section" data-editor-field="solution">
          <summary>Solution options, architecture and pilot</summary>
                <SolutionOptions opportunity={draft} profile={currentProfile}
        profileStatus={currentProfile === undefined ? 'Loading client technology and constraints…'
          : currentProfile === null ? 'Client profile unavailable. Check constraints and technology before relying on these suggestions.' : undefined}
        onChoose={canEdit && !saving ? changes => setDraft(current => ({ ...current, ...changes,
          leadershipRationale: current.leadershipRationale?.trim() || current.desiredOutcome?.trim().slice(0,1800) || '',
        })) : undefined}/>
      {knowledge && <details className="evidence-inbox" style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>
        <summary>Process and architecture diagrams · {draft.title}</summary>
        <ProcessDiagrams item={{ ...draft, systems }} activities={activities} profile={currentProfile ?? undefined} />
      </details>}
      <div className="production-subsection-heading"><strong>Solution fit</strong><small>Review the proposed approach and confirm any product requirements.</small></div>
      <label>Solution area<input value={draft.microsoftSolutionArea} onChange={(event) => set('microsoftSolutionArea', event.target.value)} disabled={!canEdit} placeholder="e.g. Power Platform, Dynamics 365, Fabric" /></label>
      <label>Recommended Microsoft products<input value={draft.microsoftProducts.join(', ')} onChange={(event) => set('microsoftProducts', event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} disabled={!canEdit} placeholder="Power Automate, AI Builder" /></label>
      <label>Capability<input value={draft.microsoftCapability} onChange={(event) => set('microsoftCapability', event.target.value)} disabled={!canEdit} placeholder="Document processing and workflow orchestration" /></label>
      <label>Why is this a fit?<textarea value={unmarkedRationale(draft)} required={!!selectedOption} minLength={selectedOption ? 8 : undefined}
        maxLength={selectedOption ? 2950 : 3000} onChange={(event) => set('solutionRationale', markSolutionChoice(selectedOption, event.target.value))}
        rows={2} disabled={!canEdit} /></label>
      {selectedOption && canEdit && <button type="button" className="text-button" onClick={() => set('solutionRationale', unmarkedRationale(draft))}>Clear option choice and keep current details</button>}
      <label>Architecture summary<textarea value={draft.solutionArchitecture ?? ''} onChange={(event) => set('solutionArchitecture', event.target.value)} rows={2} disabled={!canEdit} placeholder="How the components fit together, e.g. AI Builder extracts fields; Power Automate routes exceptions." /></label>
      <div className="production-form-grid">
        <label>Prerequisites<textarea value={(draft.solutionPrerequisites ?? []).join('\n')} onChange={(event) => set('solutionPrerequisites', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={2} disabled={!canEdit} placeholder="One per line: data, access or process readiness needed." /></label>
        <label>Controls<textarea value={(draft.solutionControls ?? []).join('\n')} onChange={(event) => set('solutionControls', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={2} disabled={!canEdit} placeholder="One per line: governance, security or human-review controls." /></label>
      </div>
      <div className="production-form-grid">
        <label>Licensing considerations<textarea value={draft.licensingConsiderations ?? ''} onChange={(event) => set('licensingConsiderations', event.target.value)} rows={2} disabled={!canEdit} /></label>
        <label>Implementation considerations<textarea value={draft.implementationConsiderations ?? ''} onChange={(event) => set('implementationConsiderations', event.target.value)} rows={2} disabled={!canEdit} /></label>
      </div>
      <label>Pilot plan<textarea value={draft.pilotPlan ?? ''} onChange={(event) => set('pilotPlan', event.target.value)} rows={2} disabled={!canEdit} placeholder="What a bounded pilot would test, and for how long." /></label>
      <label data-editor-field="leadershipRationale">Leadership rationale<textarea value={draft.leadershipRationale ?? ''} onChange={(event) => set('leadershipRationale', event.target.value)} rows={2} disabled={!canEdit} placeholder="Why leadership should care, independent of the technical detail." /></label>
      <div className="production-form-grid">
        <label>Solution confidence<select value={draft.solutionConfidence} onChange={(event) => set('solutionConfidence', event.target.value as ProductionOpportunity['solutionConfidence'])} disabled={!canEdit}><option value="unvalidated">Unvalidated</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      </div>
        </details>
        <details className="editor-section">
          <summary>Priority scores</summary>
          <PriorityInputs draft={draft} setDraft={setDraft} canEdit={canEdit && !saving}/>
        </details>
      </>}
    </form>
    {renderAttestation?.(recovery.dirty)}
  </>)
}

function ValueAttestationPanel({
  unsaved,
  opportunity,
  artifacts,
  canEdit,
  saving,
  onValueAttest,
  onScoreAttest,
}: {
  unsaved: boolean
  opportunity: ProductionOpportunity
  artifacts: Array<{ id: string; title: string; kind: string; status: string }>
  canEdit: boolean
  saving: boolean
  onValueAttest: (input: Record<string, unknown>) => void
  onScoreAttest: (input: Record<string, unknown>) => void
}) {
  const [valueRationale, setValueRationale] = useState('')
  const [scoreRationale, setScoreRationale] = useState(opportunity.scoreRationale ?? '')
  const [sourceArtifactId, setSourceArtifactId] = useState('')
  const activeArtifacts = artifacts.filter((artifact) => artifact.status === 'active')
  const hasCompleteValueRange = [
    opportunity.annualValueLow,
    opportunity.annualValueBase,
    opportunity.annualValueHigh,
    opportunity.investmentRequiredLow,
    opportunity.investmentRequiredBase,
    opportunity.investmentRequiredHigh,
  ].every((value) => value !== null && value !== undefined)
  const valueReady =
    !unsaved && canEdit &&
    !saving &&
    valueRationale.trim().length >= 8 &&
    Boolean(sourceArtifactId) &&
    hasCompleteValueRange &&
    hasAttestedFinancialModel({...opportunity, valueValidated:true}) &&
    (!sharedBenefitPool(opportunity.valueDriverInputs) || !!readFinancialModel(opportunity.valueDriverInputs)) &&
    Boolean(opportunity.valueFormula?.trim()) &&
    Boolean(opportunity.valueSource?.trim()) &&
    opportunity.valueAssumptions.length > 0
  const hasScore = opportunity.weightedScore != null || priorityScores.some(([key]) => opportunity[key] != null)
  const scoreReady = hasScore && !unsaved && canEdit && !saving && scoreRationale.trim().length >= 8
  return (
    <section data-editor-field="attestation" className="production-validation-sheet workflow-attestation-panel">
      <div><div><ShieldCheck size={16} /><strong>Value and scoring attestation</strong></div><small>Explicit commands · v{opportunity.version}</small></div>
      <p className="production-sheet-note">{unsaved ? 'Save or discard your draft before attesting the figures or scores.' : 'Attestation applies to saved figures. Add a source and explain your review in at least eight characters.'}</p>
      <label>Source artifact<select value={sourceArtifactId} onChange={(event) => setSourceArtifactId(event.target.value)} disabled={!canEdit}><option value="">Select active source</option>{activeArtifacts.map((artifact) => <option key={artifact.id} value={artifact.id}>{artifact.title} · {artifact.kind.replace('_', ' ')}</option>)}</select></label>
      <label>Value attestation rationale<textarea rows={2} value={valueRationale} onChange={(event) => setValueRationale(event.target.value)} disabled={!canEdit} placeholder="Reference the evidence, assumptions and source used for the value range." /></label>
      <button
        type="button"
        className="primary-button"
        disabled={!valueReady}
        onClick={() => onValueAttest({
          rationale: valueRationale.trim(),
          valueConfidence: opportunity.valueConfidence,
          annualValueLow: opportunity.annualValueLow ?? opportunity.annualValue ?? null,
          annualValueBase: opportunity.annualValueBase ?? opportunity.annualValue ?? null,
          annualValueHigh: opportunity.annualValueHigh ?? opportunity.annualValue ?? null,
          investmentRequiredLow: opportunity.investmentRequiredLow ?? opportunity.investmentRequired ?? null,
          investmentRequiredBase: opportunity.investmentRequiredBase ?? opportunity.investmentRequired ?? null,
          investmentRequiredHigh: opportunity.investmentRequiredHigh ?? opportunity.investmentRequired ?? null,
          valueFormula: opportunity.valueFormula ?? '',
          valueSource: opportunity.valueSource ?? '',
          valueAssumptions: opportunity.valueAssumptions,
          sourceArtifactIds: [sourceArtifactId],
        })}
      >
        {saving ? 'Attesting...' : 'Attest value'} <ShieldCheck size={14} />
      </button>
      <details className="editor-section"><summary>Attest the saved priority scores</summary>
      {!hasScore && <p className="production-sheet-note">Enter and save at least one priority score before attesting.</p>}
      <label>Scoring rationale<textarea rows={2} value={scoreRationale} onChange={(event) => setScoreRationale(event.target.value)} disabled={!canEdit} placeholder="Why this score and priority band are appropriate." /></label>
      <button
        type="button"
        className="secondary-button"
        disabled={!scoreReady}
        onClick={() => onScoreAttest({
          rationale: scoreRationale.trim(),
          valueScore: opportunity.valueScore,
          feasibilityScore: opportunity.feasibilityScore,
          readinessScore: opportunity.readinessScore,
          strategicAlignmentScore: opportunity.strategicAlignmentScore,
          riskScore: opportunity.riskScore,
          scoringWeights: opportunity.scoringWeights,
          weightedScore: opportunity.weightedScore,
          scoreRationale: scoreRationale.trim(),
          priorityBand: opportunity.priorityBand,
          nextStep: opportunity.nextStep,
        })}
      >
        {saving ? 'Recording...' : 'Attest scoring'} <Check size={14} />
      </button>
      </details>
      {!unsaved && !hasCompleteValueRange && <p className="production-sheet-note">Complete the benefit and investment ranges before attestation.</p>}
    </section>
  )
}

export function ProductionValueStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id, 'value')
  const { saving, error: saveError, run } = useMutation(refresh)
  const [selectedId, setSelectedId] = useState<string | null>(() => props.targetCaseId ?? caseFromLink(props.organisationId, props.assessment.id))
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const opportunities = data?.opportunities ?? []
  const selected = opportunities.find(item => item.id === selectedId) ?? opportunities[0]
  const activeCases = opportunities.filter(item=>!excludedFromInvestment(item))
  const pools = summariseBenefitPools(activeCases)
  const modelled = activeCases.map(item=>calculateOpportunityValue(item)).filter(result => result.netValue !== null)
  const {currencySummaries:grossByCurrency,warnings} = summariseInvestment(activeCases)
  const amount = (value:number|null,count:number) => !count ? 'None' : value == null ? 'Pending' : value.toLocaleString('en-GB',{ maximumFractionDigits:2 })
  const valueLabel = (item: ProductionOpportunity) => {
    const benefit = calculateOpportunityValue(item).benefit
    return benefit === null ? 'No base estimate' : `${item.currency} ${benefit.toLocaleString('en-GB')} gross annual benefit`
  }
  useEffect(() => {
    if (!props.canEdit) return
    let cancelled = false
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => {
      if (!cancelled) setMembers(result.members)
    }).catch(() => {
      if (!cancelled) setMembers([])
    })
    return () => {
      cancelled = true
    }
  }, [props.canEdit, props.organisationId])
  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Value" description="Review assumptions, ranges, ownership and priority together. Save the draft once, then attest the evidence." />
      <StageState error={error} loading={!data}>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        <div className="production-stage-metrics">
          <div><small>Opportunities</small><strong>{opportunities.length}</strong><span>Production records</span></div>
          <div><small>Modelled</small><strong>{activeCases.length?modelled.length+'/'+activeCases.length:'No active cases'}</strong><span>Active cases with a net return calculation</span></div>
          {grossByCurrency.map(row => <div key={row.currency}>
            <small>Annual benefit before adoption · {row.currency}</small>
            <strong>{amount(row.validatedAnnualValue,row.validatedCount)} attested</strong>
            <span>{amount(row.provisionalAnnualValue,row.provisionalCount)} provisional · {row.opportunityCount} active</span>
          </div>)}
        </div>
        {opportunities.filter(item => item.latestDecision === 'defer').map(item => <p key={item.id} className="production-sheet-note">
          Funding deferred · {item.title}. The saved scenario remains available for comparison and is excluded from the portfolio.
        </p>)}
        {warnings.map(issue=><p key={issue} className="production-sheet-note">{issue}</p>)}
        {data?.chartPlan && opportunities.length > 0 && <ChartLab stage="value" data={data} saved={data.chartPlan}
          path={pathFor(props.organisationId,props.assessment.id)} canEdit={!!props.canEdit} refresh={refresh}
          selectedId={selected?.id} onSelect={setSelectedId}/>}
        {opportunities.length>0 && <details className="live-charts">
          <summary>Explore payback, adoption and cash flow for saved cases</summary>
          <InvestmentOutlook items={opportunities} disputes={findFinancialDisputes(opportunities,data?.validations ?? [],data?.artifacts ?? [])}/>
        </details>}
        {!!pools.length && <section className="production-data-sheet">
          <header><strong>Shared benefits</strong><small>Review overlapping claims before attestation</small></header>
          {pools.map(group => <p key={group.label} className="production-sheet-note">
            <strong>{group.label}</strong> · {group.count} cases · {Number((group.claimed * 100).toFixed(2))}% allocated including {Number((group.attested * 100).toFixed(2))}% attested
            {!!group.missing && <strong> · {group.missing} missing shares</strong>}
            {group.overAllocated && <strong role="alert"> · Over 100%. Resolve overlapping benefits.</strong>}
            {group.currencyMismatch && <strong role="alert"> · Check currencies in this pool.</strong>}
          </p>)}
        </section>}
        {opportunities.length ? <div className="production-opportunity-workspace editor-value-workspace"><section className="production-data-sheet"><header><div><BarChart3 size={16} /><strong>Value register</strong></div><small>Assumptions remain visible</small></header><div className="production-opportunity-list">{opportunities.map((item) => <button key={item.id} className={`production-opportunity-row ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelectedId(item.id)}><span className="production-opportunity-copy"><strong>{item.title}</strong><small>{valueLabel(item)} · {item.valueConfidence}</small></span><span className="production-status">{item.latestDecision === 'defer' ? 'Deferred' : hasAttestedFinancialModel(item) ? 'Value attested' : 'Hypothesis'}</span></button>)}</div></section>{selected && <div className="editor-stack" key={selected.id}><OpportunityEditor key={selected.id} stage="value" targetField={props.targetCaseId === selected.id ? props.targetField : undefined} onNavigate={props.onNavigate} draftScope={`${props.organisationId}:${props.assessment.id}`} opportunity={selected} validations={data?.validations.filter(row=>!row.sourceArtifactId || data.artifacts.some(a=>a.id===row.sourceArtifactId && a.status==='active'))} members={members} canEdit={props.canEdit ?? false} saving={saving} onSave={(input) => run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ ...safeOpportunityUpdate(input), expectedVersion: selected.version }) }) })} renderAttestation={unsaved => <ValueAttestationPanel unsaved={unsaved} key={selected.version} opportunity={selected} artifacts={data?.artifacts ?? []} canEdit={props.canEdit ?? false} saving={saving} onValueAttest={(input) => void run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}/value-attestations`, { method: 'POST', body: JSON.stringify({ expectedVersion: selected.version, ...input }) }) })} onScoreAttest={(input) => void run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}/scoring-attestations`, { method: 'POST', body: JSON.stringify({ expectedVersion: selected.version, ...input }) }) })} />} /></div>}</div> : <div className="production-stage-empty"><h2>Promote an opportunity before modelling value</h2><p>Use the Opportunities stage to turn a selected discovery use case into a production record.</p><button className="primary-button" onClick={() => props.onNavigate('portfolio')}>Open opportunities <ArrowRight size={15} /></button></div>}
      </StageState>
    </div>
  )
}

export function ProductionRoadmapStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id, 'roadmap')
  const { saving, error: saveError, run } = useMutation(refresh)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<RoadmapInitiativeRecord | null>(null)
  const [composing, setComposing] = useState(false)
  const [validatingRoadmap, setValidatingRoadmap] = useState(false)
  const [roadmapFindings, setRoadmapFindings] = useState<RoadmapValidationFinding[]>([])
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const initiatives = useMemo(() => data?.initiatives ?? [], [data?.initiatives])
  const opportunities = useMemo(() => data?.opportunities ?? [], [data?.opportunities])
  const grouped = useMemo(() => ['quick_win', 'near_term', 'strategic', 'monitor'].map((stage) => ({ stage, items: initiatives.filter((item) => item.stage === stage) })), [initiatives])
  const target = opportunities.find(item => item.id === props.targetCaseId)
  const handledTarget = useRef<string | null>(null)
  useEffect(() => {
    if (!props.canEdit || !target || props.targetField !== 'roadmap' || handledTarget.current === target.id) return
    const frame = requestAnimationFrame(() => {
      handledTarget.current = target.id
      const existing = initiatives.find(item => item.opportunityId === target.id && item.status !== 'cancelled')
      setEditing(existing ?? null)
      setCreating(!existing && (excludedFromInvestment(target) || selectedSolutionId(target)==='none'))
    })
    return () => cancelAnimationFrame(frame)
  }, [target, props.targetField, props.canEdit, initiatives])
  const approvedWithoutRoadmap = opportunities.filter(
    (opportunity) =>
      (opportunity.status === 'approved' || opportunity.status === 'prioritised') &&
      !initiatives.some((initiative) => initiative.opportunityId === opportunity.id),
  )
  useEffect(() => {
    if (!props.canEdit) return
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => setMembers(result.members))
  }, [props.canEdit, props.organisationId])
  const validateRoadmap = () => {
    setValidatingRoadmap(true)
    void apiRequest<{ findings: RoadmapValidationFinding[] }>(
      `${pathFor(props.organisationId, props.assessment.id)}/delivery/validate-roadmap`,
      {
        method: 'POST',
        body: JSON.stringify({
          initiativeIds: initiatives.map((initiative) => initiative.id),
        }),
      },
    ).then((result) => {
      setRoadmapFindings(result.findings ?? [])
    }).catch((validationError) => {
      setRoadmapFindings([{
        severity: 'blocking',
        code: 'roadmap_validation_unavailable',
        message: validationError instanceof Error ? validationError.message : 'Roadmap validation endpoint is unavailable.',
      }])
    }).finally(() => setValidatingRoadmap(false))
  }
  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Roadmap" description="Sequence validated opportunities into owned initiatives with timing, measures, dependencies and governance conditions." />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro"><div><strong>A roadmap is a set of decisions, not a shortlist sorted by position</strong><p>Each initiative should have an owner, period, success measure and known dependency. Keep unvalidated work in draft until the team agrees what happens next.</p></div>{props.canEdit && <div className="heading-actions"><button className="secondary-button" disabled={saving || composing || !approvedWithoutRoadmap.length} onClick={() => {
          setComposing(true)
          void run(async () => {
            await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/accelerators/roadmap-bundle`, {
              method: 'POST',
              body: JSON.stringify({
                idempotencyKey: `roadmap-bundle:${Date.now()}`,
                opportunityIds: approvedWithoutRoadmap.map((opportunity) => opportunity.id),
              }),
            })
            props.onNotify?.('Reviewed roadmap, pilot and governance proposals were drafted in the Decision Room queue.')
          }).finally(() => setComposing(false))
        }}><Sparkles size={14} /> {composing ? 'Drafting...' : `Draft ${approvedWithoutRoadmap.length || ''} delivery companions`}</button><button className="primary-button" onClick={() => setCreating((value) => !value)}><Plus size={15} /> Add initiative</button></div>}</section>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        {data?.chartPlan && (opportunities.length > 0 || initiatives.length > 0) && <ChartLab stage="roadmap"
          data={{...data, initiatives: initiatives.map(row => ({ ...row, ownerName: members.find(m=>m.id===row.ownerUserId)?.displayName }))}} saved={data.chartPlan}
          path={pathFor(props.organisationId,props.assessment.id)} canEdit={!!props.canEdit} refresh={refresh}
          onSelect={id => props.onNavigate('value', id)}/>}
        <ProgrammeBuilder targetId={props.targetField==='roadmap' ? target?.id : undefined} sources={data?.artifacts.filter(a=>a.status==='active') ?? []} path={pathFor(props.organisationId,props.assessment.id)} initiatives={initiatives} opportunities={opportunities}
          ownerNames={Object.fromEntries(members.map(m=>[m.id,m.displayName]))} editable={!!props.canEdit} onChanged={refresh}/>
        <div className="workflow-delivery-grid">
          <RoadmapValidationPanel findings={roadmapFindings} validating={validatingRoadmap} onValidate={validateRoadmap} />
          <DeliveryPreviewPanel opportunities={opportunities} initiatives={initiatives} />
        </div>
        {(creating || editing) && <RoadmapForm
          key={editing?.id ?? 'new'}
          initial={editing ?? undefined}
          target={props.targetField === 'roadmap' ? target : undefined}
          opportunities={opportunities}
          initiatives={initiatives}
          members={members}
          saving={saving}
          onCancel={() => { setCreating(false); setEditing(null) }}
          onSave={(input) => run(async () => {
            const endpoint = editing
              ? `${pathFor(props.organisationId, props.assessment.id)}/roadmap/${editing.id}`
              : `${pathFor(props.organisationId, props.assessment.id)}/roadmap`
            await apiRequest(endpoint, {
              method: editing ? 'PATCH' : 'POST',
              body: JSON.stringify(editing ? { ...input, expectedVersion: editing.version } : input),
            })
            setCreating(false)
            setEditing(null)
          })}
        />}
        {initiatives.length ? <div className="production-roadmap production-roadmap-persisted">{grouped.map(({ stage, items }) => <section className="production-roadmap-column" key={stage}><header><strong>{stage === 'quick_win' ? 'Quick wins' : stage === 'near_term' ? 'Near-term' : stage === 'strategic' ? 'Strategic' : 'Monitor'}</strong><small>{items.length} initiative{items.length === 1 ? '' : 's'}</small></header>{items.length ? items.map((item) => <article key={item.id}><span className="roadmap-marker" /><div><strong>{item.title}</strong><p>{item.period || 'Timing to confirm'} · {item.status.replaceAll('_', ' ')}</p><small>{item.expectedValue !== null ? `${item.currency} ${Math.round(item.expectedValue).toLocaleString()} expected value` : 'Value not modelled'}</small></div>{props.canEdit && <button className="text-button" onClick={() => { setEditing(item); setCreating(false) }}>Edit</button>}</article>) : <div className="production-roadmap-empty">No initiatives here.</div>}</section>)}</div> : <div className="production-stage-empty"><h2>No roadmap initiatives yet</h2><p>Sequence a production opportunity once its owner, evidence and next decision are clear.</p>{props.canEdit && <button className="primary-button" onClick={() => setCreating(true)}><Plus size={15} /> Create first initiative</button>}</div>}
      </StageState>
    </div>
  )
}

function RoadmapForm({
  initial,
  target,
  opportunities,
  initiatives,
  members,
  saving,
  onCancel,
  onSave,
}: {
  initial?: RoadmapInitiativeRecord
  target?: ProductionOpportunity
  opportunities: ProductionOpportunity[]
  initiatives: RoadmapInitiativeRecord[]
  members: RoadmapMember[]
  saving: boolean
  onCancel: () => void
  onSave: (input: Record<string, unknown>) => void
}) {
  const titleField = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!target) return
    titleField.current?.focus({ preventScroll: true })
    titleField.current?.scrollIntoView({ block: 'center' })
  }, [target])
  const [title, setTitle] = useState(initial?.title ?? (target ? 'Pilot ' + target.title : ''))
  const [description, setDescription] = useState(initial?.description ?? '')
  const [stage, setStage] = useState<RoadmapInitiativeRecord['stage']>(initial?.stage ?? 'quick_win')
  const [period, setPeriod] = useState(initial?.period ?? '')
  const [startDate, setStartDate] = useState(initial?.startDate ?? '')
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? '')
  const [status, setStatus] = useState<RoadmapInitiativeRecord['status']>(initial?.status ?? 'draft')
  const [opportunityId, setOpportunityId] = useState(initial?.opportunityId ?? target?.id ?? '')
  const [ownerUserId, setOwnerUserId] = useState(initial ? initial.ownerUserId ?? '' : target?.ownerUserId ?? '')
  const [expectedValue, setExpectedValue] = useState(initial?.expectedValue?.toString() ?? '')
  const [successMeasures, setSuccessMeasures] = useState(initial?.successMeasures.join('\n') ?? '')
  const [risks, setRisks] = useState(initial?.risks.join('\n') ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [dependencyIds, setDependencyIds] = useState<string[]>(initial?.dependencyIds ?? [])
  return <form className="production-validation-sheet" onSubmit={(event) => { event.preventDefault(); if (title.trim().length < 2) return; onSave({ title, description, stage, period, startDate: startDate || null, targetDate: targetDate || null, opportunityId: opportunityId || null, ownerUserId: ownerUserId || null, expectedValue: expectedValue ? Number(expectedValue) : null, successMeasures: successMeasures.split('\n').map((item) => item.trim()).filter(Boolean), risks: risks.split('\n').map((item) => item.trim()).filter(Boolean), notes, status, dependencyIds }) }}>
    <div><div><Route size={16} /><strong>{initial ? 'Edit roadmap initiative' : 'Create roadmap initiative'}</strong></div><small>Give the next decision a visible owner, period, measures and dependencies.</small></div>
    <label>Initiative title<input ref={titleField} value={title} onChange={(event) => setTitle(event.target.value)} required minLength={2} placeholder="e.g. Pilot service request triage" /></label>
    <label>Linked opportunity<select value={opportunityId} onChange={(event) => setOpportunityId(event.target.value)}><option value="">No linked opportunity</option>{opportunities.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <div className="production-form-grid"><label>Stage<select value={stage} onChange={(event) => setStage(event.target.value as RoadmapInitiativeRecord['stage'])}><option value="quick_win">Quick win</option><option value="near_term">Near-term</option><option value="strategic">Strategic</option><option value="monitor">Monitor</option></select></label><label>Status<select value={status} onChange={(event) => setStatus(event.target.value as RoadmapInitiativeRecord['status'])}><option value="draft">Draft</option><option value="validate">Validate</option><option value="ready">Ready</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="complete">Complete</option><option value="cancelled">Cancelled</option></select></label></div>
    <div className="production-form-grid"><label>Period<input value={period} onChange={(event) => setPeriod(event.target.value)} placeholder="e.g. Q4 2026" /></label><label>Owner<select value={ownerUserId} onChange={(event) => setOwnerUserId(event.target.value)}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName} · {member.email}</option>)}</select></label></div>
    <div className="production-form-grid"><label>Start date<input type="date" value={startDate ?? ''} onChange={(event) => setStartDate(event.target.value)} /></label><label>Target date<input type="date" value={targetDate ?? ''} onChange={(event) => setTargetDate(event.target.value)} /></label></div>
    <label>What will happen?<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} /></label>
    <div className="production-form-grid"><label>Expected value<input type="number" min="0" value={expectedValue} onChange={(event) => setExpectedValue(event.target.value)} /></label><label>Success measures<textarea value={successMeasures} onChange={(event) => setSuccessMeasures(event.target.value)} rows={2} placeholder="One measure per line" /></label></div>
    <label>Risks<textarea value={risks} onChange={(event) => setRisks(event.target.value)} rows={2} placeholder="One risk per line" /></label>
    <label>Dependencies<select multiple value={dependencyIds} onChange={(event) => setDependencyIds(Array.from(event.target.selectedOptions, (option) => option.value))}>{initiatives.filter((item) => item.id !== initial?.id).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <label>Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Governance, handoffs or decision notes" /></label>
    <div className="production-editor-footer"><span>Save as draft until governance conditions are agreed.</span><span><button className="text-button" type="button" onClick={onCancel}>Cancel</button> <button className="primary-button" type="submit" disabled={saving || title.trim().length < 2}>{saving ? 'Saving...' : 'Save initiative'} <Save size={14} /></button></span></div>
  </form>
}
