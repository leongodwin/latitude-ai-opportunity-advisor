import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Check,
  CircleAlert,
  ClipboardList,
  Layers3,
  Plus,
  Route,
  Save,
  Sparkles,
  Target,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import type { ViewId } from '../types'
import type {
  DiscoveryItem,
  KnowledgeItem,
  ProductionOpportunity,
  ProductionPriorityBand,
  RoadmapInitiativeRecord,
  ValidationRecord,
  SharedAssessment,
} from './types'

interface ProductionStageProps {
  organisationId: string
  assessment: SharedAssessment
  onNavigate: (view: ViewId) => void
  canEdit?: boolean
  canContribute?: boolean
}

interface StageData {
  discovery: DiscoveryItem[]
  knowledge: KnowledgeItem[]
  opportunities: ProductionOpportunity[]
  validations: ValidationRecord[]
  initiatives: RoadmapInitiativeRecord[]
}

interface RoadmapMember {
  id: string
  displayName: string
  email: string
}

const processLibrary: Record<string, Array<{ name: string; description: string }>> = {
  finance: [
    { name: 'Accounts payable', description: 'Receive, validate and approve supplier invoices.' },
    { name: 'Expense processing', description: 'Capture, review and reimburse employee expenses.' },
    { name: 'Management reporting', description: 'Assemble performance information for leadership decisions.' },
  ],
  sales: [
    { name: 'Lead qualification', description: 'Assess incoming demand and route viable opportunities.' },
    { name: 'Bid and proposal management', description: 'Find evidence and prepare responses for prospective work.' },
    { name: 'Pipeline review', description: 'Review commercial opportunities, risks and next actions.' },
  ],
  operations: [
    { name: 'Service delivery planning', description: 'Plan capacity, work allocation and delivery commitments.' },
    { name: 'Quality assurance', description: 'Check delivered work against standards and resolve exceptions.' },
    { name: 'Incident management', description: 'Record, triage and resolve operational incidents.' },
  ],
  'customer service': [
    { name: 'Case intake and routing', description: 'Classify incoming requests and route them to the right team.' },
    { name: 'Customer enquiry resolution', description: 'Investigate questions, provide answers and close cases.' },
    { name: 'Service feedback review', description: 'Analyse feedback and turn recurring issues into improvements.' },
  ],
  'people & culture': [
    { name: 'Recruitment and onboarding', description: 'Move candidates through selection and prepare new starters.' },
    { name: 'Absence and leave management', description: 'Capture leave requests, approvals and workforce coverage.' },
    { name: 'Performance review cycle', description: 'Coordinate goals, conversations and development actions.' },
  ],
  it: [
    { name: 'Service request management', description: 'Receive, prioritise and fulfil internal technology requests.' },
    { name: 'Access management', description: 'Approve, provision and review access to systems and data.' },
    { name: 'Change management', description: 'Assess, schedule and communicate technology changes.' },
  ],
  marketing: [
    { name: 'Campaign planning and execution', description: 'Plan campaigns, coordinate content and track performance.' },
    { name: 'Content production', description: 'Create, review and publish approved marketing content.' },
    { name: 'Market insight review', description: 'Collect and synthesise market, customer and competitor insight.' },
  ],
  'legal & compliance': [
    { name: 'Contract review', description: 'Review agreements, identify risks and route approvals.' },
    { name: 'Policy management', description: 'Draft, approve, publish and review organisational policies.' },
    { name: 'Regulatory monitoring', description: 'Track obligations, changes and required actions.' },
  ],
}

const pathFor = (organisationId: string, assessmentId: string) =>
  `/api/organisations/${organisationId}/assessments/${assessmentId}`

function useStageData(organisationId: string, assessmentId: string) {
  const [data, setData] = useState<StageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    const path = pathFor(organisationId, assessmentId)
    void Promise.all([
      apiRequest<{ items: DiscoveryItem[] }>(`${path}/discovery`),
      apiRequest<{ items: KnowledgeItem[] }>(
        `/api/organisations/${organisationId}/knowledge`,
      ),
      apiRequest<{ opportunities: ProductionOpportunity[] }>(
        `${path}/opportunities`,
      ),
      apiRequest<{ validations: ValidationRecord[] }>(`${path}/validations`),
      apiRequest<{ initiatives: RoadmapInitiativeRecord[] }>(
        `${path}/roadmap`,
      ),
    ])
      .then(([discovery, knowledge, opportunities, validations, roadmap]) => {
        if (!cancelled) {
          setData({
            discovery: discovery.items,
            knowledge: knowledge.items,
            opportunities: opportunities.opportunities,
            validations: validations.validations,
            initiatives: roadmap.initiatives,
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
  }, [assessmentId, organisationId, refreshKey])

  return { data, error, refresh }
}

function StageHeader({
  assessment,
  title,
  description,
  onNavigate,
}: ProductionStageProps & { title: string; description: string }) {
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
          <span className="data-label">Shared production record</span>
          <button className="secondary-button" onClick={() => onNavigate('assessment')}>
            <ClipboardList size={15} /> Open assessment
          </button>
        </div>
      </div>
      <StageNavigation active={title} onNavigate={onNavigate} />
    </>
  )
}

function StageNavigation({
  active,
  onNavigate,
}: {
  active: string
  onNavigate: (view: ViewId) => void
}) {
  const stages: Array<{ id: ViewId; label: string; icon: typeof Layers3 }> = [
    { id: 'process', label: 'Process', icon: Layers3 },
    { id: 'portfolio', label: 'Opportunities', icon: Sparkles },
    { id: 'value', label: 'Value', icon: BarChart3 },
    { id: 'roadmap', label: 'Roadmap', icon: Route },
  ]
  return (
    <nav className="production-stage-tabs" aria-label="Assessment stages">
      {stages.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          className={active === label ? 'active' : ''}
          onClick={() => onNavigate(id)}
          aria-current={active === label ? 'page' : undefined}
        >
          <Icon size={15} />
          {label}
        </button>
      ))}
    </nav>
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
    } catch (mutationError) {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : 'The production record could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }
  return { saving, error, run }
}

export function ProductionProcessStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(
    props.organisationId,
    props.assessment.id,
  )
  const [selectedProcessId, setSelectedProcessId] = useState<string | null>(null)
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [activityName, setActivityName] = useState('')
  const [activityDescription, setActivityDescription] = useState('')
  const { saving, error: saveError, run } = useMutation(refresh)
  const processes = data?.knowledge.filter((item) => item.kind === 'process') ?? []
  const functions = data?.knowledge.filter((item) => item.kind === 'function') ?? []
  const parentNames = useMemo(
    () => new Map((data?.knowledge ?? []).map((item) => [item.id, item.name])),
    [data?.knowledge],
  )
  const validations = data?.validations ?? []
  const selectedProcess =
    processes.find((item) => item.id === selectedProcessId) ?? processes[0]
  const activities = selectedProcess
    ? data?.knowledge.filter(
        (item) => item.kind === 'activity' && item.parentId === selectedProcess.id,
      ) ?? []
    : []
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
  const suggestedProcesses =
    processLibrary[selectedFunction?.name.toLowerCase() ?? ''] ?? [
      { name: 'Core service process', description: 'Describe the repeatable work that produces an important outcome.' },
      { name: 'Exception and escalation handling', description: 'Record how exceptions are identified, resolved and escalated.' },
      { name: 'Performance and reporting', description: 'Track performance information and decide what needs attention.' },
    ]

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
          <div><small>Validated</small><strong>{validations.filter((item) => item.outcome === 'confirmed').length}</strong><span>Confirmed records</span></div>
          <div><small>Needs review</small><strong>{validations.filter((item) => item.outcome === 'review' || item.outcome === 'partial').length}</strong><span>Open evidence</span></div>
        </div>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        {libraryOpen && (
          <section className="production-process-library">
            <header>
              <div><Layers3 size={16} /><strong>Starter process library</strong></div>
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
            </header>
            <p>
              These are editable starting points, not facts about the organisation.
              Add one to the shared knowledge base, then validate it with the people who do the work.
            </p>
            <div className="production-library-grid">
              {suggestedProcesses.map((suggestion) => {
                const existing = processes.find(
                  (item) =>
                    item.parentId === selectedFunction?.id &&
                    item.name.toLowerCase() === suggestion.name.toLowerCase(),
                )
                return (
                  <article key={suggestion.name}>
                    <div><strong>{suggestion.name}</strong><small>{suggestion.description}</small></div>
                    {existing ? (
                      <span className="production-status">Added</span>
                    ) : (
                      props.canEdit && selectedFunction && (
                        <button
                          className="text-button"
                          disabled={saving}
                          onClick={() => void run(async () => {
                            await apiRequest(`/api/organisations/${props.organisationId}/knowledge`, {
                              method: 'POST',
                              body: JSON.stringify({
                                parentId: selectedFunction.id,
                                kind: 'process',
                                name: suggestion.name,
                                description: suggestion.description,
                              }),
                            })
                          })}
                        >
                          Add process
                        </button>
                      )
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        )}
        <section className="production-data-sheet">
          <header><div><Layers3 size={16} /><strong>Process validation register</strong></div><small>Assessment evidence · shared</small></header>
          {processes.length ? (
            <div className="production-process-register">
              {processes.map((process) => {
                const records = validations.filter((item) => item.knowledgeItemId === process.id)
                const latest = records[0]
                return (
                  <button
                    key={process.id}
                    className={`production-process-row ${selectedProcess?.id === process.id ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedProcessId(process.id)
                      setSelectedFunctionId(process.parentId)
                    }}
                  >
                    <span><strong>{process.name}</strong><small>{parentNames.get(process.parentId ?? '') ?? 'Function not assigned'}</small></span>
                    <span>{latest?.outcome ?? 'Not validated'}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="production-stage-empty"><h2>No processes have been added yet</h2><p>Add functions, roles and processes to the shared knowledge base, then return here.</p></div>
          )}
        </section>
        {selectedProcess && (
          <>
            <section className="production-data-sheet production-activity-sheet">
              <header><div><Target size={16} /><strong>Activities in this process</strong></div><small>{activities.length} recorded</small></header>
              {activities.length ? (
                <div className="production-activity-list">
                  {activities.map((activity) => <article key={activity.id}><strong>{activity.name}</strong><small>{activity.description || 'No activity description recorded'}</small></article>)}
                </div>
              ) : <p className="production-sheet-note">No activities have been added yet. Start with the repeatable tasks people perform inside this process.</p>}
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
            </section>
            <ProcessValidationForm
              key={`${selectedProcess.id}-${existingValidation?.id ?? 'new'}-${existingValidation?.version ?? 0}`}
              process={selectedProcess}
              existing={existingValidation}
              canEdit={props.canContribute ?? props.canEdit ?? false}
              saving={saving}
              onSave={(input) => void run(async () => {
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
  onSave,
}: {
  process: KnowledgeItem
  existing?: ValidationRecord
  canEdit: boolean
  saving: boolean
  onSave: (input: Record<string, unknown>) => void
}) {
  const [response, setResponse] = useState(existing?.response ?? '')
  const [outcome, setOutcome] = useState(existing?.outcome ?? 'review')
  const [evidenceType, setEvidenceType] = useState(existing?.evidenceType ?? 'interview')
  const [sourceReference, setSourceReference] = useState(existing?.sourceReference ?? '')
  return (
    <form
      className="production-validation-sheet"
      onSubmit={(event) => {
        event.preventDefault()
        if (response.trim().length < 2) return
        onSave({ response, outcome, evidenceType, sourceReference, confidence: 'medium', provenance: 'organisation' })
      }}
    >
      <div><div><Target size={16} /><strong>Validate {process.name}</strong></div><small>{existing ? 'Update the latest validation record' : 'Create the first validation record'}</small></div>
      <label>What did the team confirm?<textarea value={response} onChange={(event) => setResponse(event.target.value)} rows={3} disabled={!canEdit} placeholder="Describe the current workflow, exception or constraint." /></label>
      <div className="production-form-grid">
        <label>Outcome<select value={outcome} onChange={(event) => setOutcome(event.target.value as ValidationRecord['outcome'])} disabled={!canEdit}><option value="confirmed">Confirmed</option><option value="partial">Partial</option><option value="review">Needs review</option><option value="rejected">Rejected</option><option value="not_applicable">Not applicable</option></select></label>
        <label>Evidence type<select value={evidenceType} onChange={(event) => setEvidenceType(event.target.value as ValidationRecord['evidenceType'])} disabled={!canEdit}><option value="interview">Interview</option><option value="document">Document</option><option value="system_observation">System observation</option><option value="data_extract">Data extract</option><option value="workshop">Workshop</option><option value="assumption">Assumption</option></select></label>
      </div>
      <label>Source reference<input value={sourceReference} onChange={(event) => setSourceReference(event.target.value)} disabled={!canEdit} placeholder="Document name, meeting, system or link" /></label>
      {canEdit && <button className="primary-button" type="submit" disabled={saving || response.trim().length < 2}>{saving ? 'Saving validation...' : 'Save validation'} <Save size={14} /></button>}
    </form>
  )
}

export function ProductionOpportunitiesStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id)
  const { saving, error: saveError, run } = useMutation(refresh)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedOpportunities = data?.opportunities ?? []
  const selectedDiscovery = data?.discovery.filter((item) => item.kind === 'use_case' && item.status === 'selected') ?? []
  const opportunitiesByDiscovery = useMemo(
    () => new Set(selectedOpportunities.map((item) => item.discoveryItemId)),
    [selectedOpportunities],
  )
  const selected = selectedOpportunities.find((item) => item.id === selectedId) ?? selectedOpportunities[0]
  const canPromote = props.canEdit ?? false

  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Opportunities" description="Promote shortlisted discovery into owned opportunities with Microsoft fit, evidence, value and priority." />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro">
          <div><strong>{selectedOpportunities.length ? `${selectedOpportunities.length} production opportunities` : 'Your shortlist is ready to promote'}</strong><p>Discovery is the starting point. Promote a selected use case when it is ready for an owner, Microsoft solution hypothesis and validation plan.</p></div>
          <button className="secondary-button" onClick={() => props.onNavigate('assessment')}>Adjust shortlist <ArrowRight size={15} /></button>
        </section>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        {selectedDiscovery.length > 0 && (
          <section className="production-data-sheet">
            <header><div><Sparkles size={16} /><strong>Shortlist hand-off</strong></div><small>{selectedDiscovery.length} selected use cases</small></header>
            <div className="production-promotion-list">
              {selectedDiscovery.map((item) => (
                <article key={item.id}>
                  <div><strong>{item.name}</strong><p>{item.description}</p><small>{item.opportunityType ?? 'Approach to confirm'} · {item.notes ? 'Context added' : 'Needs context'}</small></div>
                  {opportunitiesByDiscovery.has(item.id) ? <span className="production-status"><Check size={13} /> Promoted</span> : canPromote ? <button className="secondary-button" disabled={saving} onClick={() => void run(async () => {
                    const result = await apiRequest<{ opportunity: ProductionOpportunity }>(`${pathFor(props.organisationId, props.assessment.id)}/opportunities`, { method: 'POST', body: JSON.stringify({ discoveryItemId: item.id }) })
                    setSelectedId(result.opportunity.id)
                  })}><Plus size={14} /> Promote</button> : <span className="production-status">Awaiting consultant</span>}
                </article>
              ))}
            </div>
          </section>
        )}
        {selectedOpportunities.length ? (
          <div className="production-opportunity-workspace">
            <section className="production-data-sheet">
              <header><div><Target size={16} /><strong>Opportunity portfolio</strong></div><small>Persistent assessment records</small></header>
              <div className="production-opportunity-list">
                {selectedOpportunities.map((item) => (
                  <button key={item.id} className={`production-opportunity-row ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelectedId(item.id)}>
                    <span className="production-opportunity-type">{item.opportunityType ?? 'Unclassified'}</span>
                    <span className="production-opportunity-copy"><strong>{item.title}</strong><small>{item.microsoftSolutionArea || 'Microsoft solution not mapped'} · {item.priorityBand.replaceAll('_', ' ')}</small></span>
                    <span className="production-status">{item.status}</span>
                  </button>
                ))}
              </div>
            </section>
            {selected && <OpportunityEditor key={`${selected.id}-${selected.version}`} opportunity={selected} canEdit={canPromote} saving={saving} onSave={(input) => void run(async () => {
              await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ ...input, expectedVersion: selected.version }) })
            })} />}
          </div>
        ) : (
          <div className="production-stage-empty"><h2>No production opportunities yet</h2><p>Choose a use case in guided discovery, then promote it here to begin structured validation.</p><button className="primary-button" onClick={() => props.onNavigate('assessment')}>Open guided discovery <ArrowRight size={15} /></button></div>
        )}
      </StageState>
    </div>
  )
}

function OpportunityEditor({
  opportunity,
  canEdit,
  saving,
  onSave,
}: {
  opportunity: ProductionOpportunity
  canEdit: boolean
  saving: boolean
  onSave: (input: Record<string, unknown>) => void
}) {
  const [draft, setDraft] = useState(opportunity)
  const set = <K extends keyof ProductionOpportunity>(key: K, value: ProductionOpportunity[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const payback = draft.annualValue && draft.investmentRequired
    ? Math.round((draft.investmentRequired / draft.annualValue) * 12 * 10) / 10
    : null
  return (
    <form className="production-opportunity-editor" onSubmit={(event) => {
      event.preventDefault()
      onSave({
        title: draft.title,
        description: draft.description,
        desiredOutcome: draft.desiredOutcome,
        opportunityType: draft.opportunityType,
        status: draft.status,
        microsoftSolutionArea: draft.microsoftSolutionArea,
        microsoftProducts: draft.microsoftProducts,
        microsoftCapability: draft.microsoftCapability,
        solutionRationale: draft.solutionRationale,
        solutionConfidence: draft.solutionConfidence,
        annualValue: draft.annualValue,
        investmentRequired: draft.investmentRequired,
        annualHoursSaved: draft.annualHoursSaved,
        paybackMonths: payback,
        valueConfidence: draft.valueConfidence,
        valueAssumptions: draft.valueAssumptions,
        valueValidated: draft.valueValidated,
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
    }}>
      <header><div><Target size={16} /><strong>{draft.title}</strong></div><small>Opportunity inspector · v{draft.version}</small></header>
      <label>Opportunity description<textarea value={draft.description} onChange={(event) => set('description', event.target.value)} rows={3} disabled={!canEdit} /></label>
      <label>Desired outcome<textarea value={draft.desiredOutcome} onChange={(event) => set('desiredOutcome', event.target.value)} rows={2} disabled={!canEdit} placeholder="What measurable change should this create?" /></label>
      <div className="production-form-grid">
        <label>Status<select value={draft.status} onChange={(event) => set('status', event.target.value as ProductionOpportunity['status'])} disabled={!canEdit}><option value="candidate">Candidate</option><option value="review">Review</option><option value="validated">Validated</option><option value="modelled">Modelled</option><option value="prioritised">Prioritised</option><option value="approved">Approved</option><option value="rejected">Do not pursue</option></select></label>
        <label>Priority band<select value={draft.priorityBand} onChange={(event) => set('priorityBand', event.target.value as ProductionPriorityBand)} disabled={!canEdit}><option value="unscored">Unscored</option><option value="now">Now</option><option value="next">Next</option><option value="later">Later</option><option value="do_not_pursue">Do not pursue</option></select></label>
      </div>
      <div className="production-subsection-heading"><strong>Microsoft solution fit</strong><small>Map the recommendation to products the organisation can validate.</small></div>
      <label>Solution area<input value={draft.microsoftSolutionArea} onChange={(event) => set('microsoftSolutionArea', event.target.value)} disabled={!canEdit} placeholder="e.g. Power Platform, Dynamics 365, Fabric" /></label>
      <label>Recommended Microsoft products<input value={draft.microsoftProducts.join(', ')} onChange={(event) => set('microsoftProducts', event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} disabled={!canEdit} placeholder="Power Automate, AI Builder" /></label>
      <label>Capability<input value={draft.microsoftCapability} onChange={(event) => set('microsoftCapability', event.target.value)} disabled={!canEdit} placeholder="Document processing and workflow orchestration" /></label>
      <label>Why is this a fit?<textarea value={draft.solutionRationale} onChange={(event) => set('solutionRationale', event.target.value)} rows={2} disabled={!canEdit} /></label>
      <div className="production-form-grid">
        <label>Solution confidence<select value={draft.solutionConfidence} onChange={(event) => set('solutionConfidence', event.target.value as ProductionOpportunity['solutionConfidence'])} disabled={!canEdit}><option value="unvalidated">Unvalidated</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
        <label>Value confidence<select value={draft.valueConfidence} onChange={(event) => set('valueConfidence', event.target.value as ProductionOpportunity['valueConfidence'])} disabled={!canEdit}><option value="unvalidated">Unvalidated</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      </div>
      <div className="production-subsection-heading"><strong>Value and priority model</strong><small>All numbers are assumptions until evidence and an owner validate them.</small></div>
      <div className="production-form-grid production-number-grid">
        <label>Annual value<input type="number" min="0" value={draft.annualValue ?? ''} onChange={(event) => set('annualValue', event.target.value ? Number(event.target.value) : null)} disabled={!canEdit} /></label>
        <label>Investment required<input type="number" min="0" value={draft.investmentRequired ?? ''} onChange={(event) => set('investmentRequired', event.target.value ? Number(event.target.value) : null)} disabled={!canEdit} /></label>
        <label>Hours saved / year<input type="number" min="0" value={draft.annualHoursSaved ?? ''} onChange={(event) => set('annualHoursSaved', event.target.value ? Number(event.target.value) : null)} disabled={!canEdit} /></label>
        <label>Payback months<input value={payback ?? 'Not enough data'} readOnly /></label>
      </div>
      <label>Value assumptions<textarea value={draft.valueAssumptions.join('\n')} onChange={(event) => set('valueAssumptions', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={3} disabled={!canEdit} placeholder="One assumption per line: volumes, labour rate, adoption or benchmark." /></label>
      <div className="production-form-grid production-score-grid">
        {([
          ['valueScore', 'Value'],
          ['feasibilityScore', 'Feasibility'],
          ['readinessScore', 'Readiness'],
          ['strategicAlignmentScore', 'Strategic fit'],
          ['riskScore', 'Risk'],
        ] as const).map(([key, label]) => <label key={key}>{label} score<input type="number" min="1" max="5" value={draft[key] ?? ''} onChange={(event) => set(key, event.target.value ? Number(event.target.value) : null)} disabled={!canEdit} /></label>)}
      </div>
      <label>Next validation step<textarea value={draft.nextStep} onChange={(event) => set('nextStep', event.target.value)} rows={2} disabled={!canEdit} placeholder="Name the next fact, owner or decision needed." /></label>
      <div className="production-editor-footer"><span>{payback !== null ? `Calculated payback: ${payback} months` : 'Payback waits for value and investment inputs'}</span>{canEdit && <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save opportunity'} <Save size={14} /></button>}</div>
    </form>
  )
}

export function ProductionValueStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id)
  const { saving, error: saveError, run } = useMutation(refresh)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const opportunities = data?.opportunities ?? []
  const selected = opportunities.find((item) => item.id === selectedId) ?? opportunities[0]
  const modelled = opportunities.filter((item) => item.annualValue !== null && item.investmentRequired !== null)
  const totalValue = modelled.reduce((sum, item) => sum + (item.annualValue ?? 0), 0)
  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Value" description="Build conservative, transparent business cases from assumptions the organisation can validate." />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro"><div><strong>Value is a model, not a promise</strong><p>Record annual benefit, investment, hours saved, payback, confidence and assumptions. A value estimate is not ready for approval until its evidence and owner are clear.</p></div><button className="secondary-button" onClick={() => props.onNavigate('process')}>Review process evidence <ArrowRight size={15} /></button></section>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        <div className="production-stage-metrics"><div><small>Opportunities</small><strong>{opportunities.length}</strong><span>Production records</span></div><div><small>Modelled</small><strong>{modelled.length}</strong><span>Value and investment entered</span></div><div><small>Annual value</small><strong>{totalValue ? `${opportunities[0]?.currency ?? 'GBP'} ${Math.round(totalValue).toLocaleString()}` : 'Not set'}</strong><span>Unvalidated total</span></div></div>
        {opportunities.length ? <div className="production-opportunity-workspace"><section className="production-data-sheet"><header><div><BarChart3 size={16} /><strong>Value register</strong></div><small>Assumptions remain visible</small></header><div className="production-opportunity-list">{opportunities.map((item) => <button key={item.id} className={`production-opportunity-row ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelectedId(item.id)}><span className="production-opportunity-copy"><strong>{item.title}</strong><small>{item.annualValue !== null ? `${item.currency} ${Math.round(item.annualValue).toLocaleString()} annual value` : 'No value estimate'} · {item.valueConfidence}</small></span><span className="production-status">{item.valueValidated ? 'Validated' : 'Hypothesis'}</span></button>)}</div></section>{selected && <OpportunityEditor opportunity={selected} canEdit={props.canEdit ?? false} saving={saving} onSave={(input) => void run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ ...input, expectedVersion: selected.version }) }) })} />}</div> : <div className="production-stage-empty"><h2>Promote an opportunity before modelling value</h2><p>Use the Opportunities stage to turn a selected discovery use case into a production record.</p><button className="primary-button" onClick={() => props.onNavigate('portfolio')}>Open opportunities <ArrowRight size={15} /></button></div>}
      </StageState>
    </div>
  )
}

export function ProductionRoadmapStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id)
  const { saving, error: saveError, run } = useMutation(refresh)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<RoadmapInitiativeRecord | null>(null)
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const initiatives = data?.initiatives ?? []
  const opportunities = data?.opportunities ?? []
  const grouped = useMemo(() => ['quick_win', 'near_term', 'strategic', 'monitor'].map((stage) => ({ stage, items: initiatives.filter((item) => item.stage === stage) })), [initiatives])
  useEffect(() => {
    if (!props.canEdit) return
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => setMembers(result.members))
  }, [props.canEdit, props.organisationId])
  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Roadmap" description="Sequence validated opportunities into owned initiatives with timing, measures, dependencies and governance conditions." />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro"><div><strong>A roadmap is a set of decisions, not a shortlist sorted by position</strong><p>Each initiative should have an owner, period, success measure and known dependency. Keep unvalidated work in draft until the team agrees what happens next.</p></div>{props.canEdit && <button className="primary-button" onClick={() => setCreating((value) => !value)}><Plus size={15} /> Add initiative</button>}</section>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        {(creating || editing) && <RoadmapForm
          key={editing?.id ?? 'new'}
          initial={editing ?? undefined}
          opportunities={opportunities}
          initiatives={initiatives}
          members={members}
          saving={saving}
          onCancel={() => { setCreating(false); setEditing(null) }}
          onSave={(input) => void run(async () => {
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
  opportunities,
  initiatives,
  members,
  saving,
  onCancel,
  onSave,
}: {
  initial?: RoadmapInitiativeRecord
  opportunities: ProductionOpportunity[]
  initiatives: RoadmapInitiativeRecord[]
  members: RoadmapMember[]
  saving: boolean
  onCancel: () => void
  onSave: (input: Record<string, unknown>) => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [stage, setStage] = useState<RoadmapInitiativeRecord['stage']>(initial?.stage ?? 'quick_win')
  const [period, setPeriod] = useState(initial?.period ?? '')
  const [startDate, setStartDate] = useState(initial?.startDate ?? '')
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? '')
  const [status, setStatus] = useState<RoadmapInitiativeRecord['status']>(initial?.status ?? 'draft')
  const [opportunityId, setOpportunityId] = useState(initial?.opportunityId ?? '')
  const [ownerUserId, setOwnerUserId] = useState(initial?.ownerUserId ?? '')
  const [expectedValue, setExpectedValue] = useState(initial?.expectedValue?.toString() ?? '')
  const [successMeasures, setSuccessMeasures] = useState(initial?.successMeasures.join('\n') ?? '')
  const [risks, setRisks] = useState(initial?.risks.join('\n') ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [dependencyIds, setDependencyIds] = useState<string[]>(initial?.dependencyIds ?? [])
  return <form className="production-validation-sheet" onSubmit={(event) => { event.preventDefault(); if (title.trim().length < 2) return; onSave({ title, description, stage, period, startDate: startDate || null, targetDate: targetDate || null, opportunityId: opportunityId || null, ownerUserId: ownerUserId || null, expectedValue: expectedValue ? Number(expectedValue) : null, successMeasures: successMeasures.split('\n').map((item) => item.trim()).filter(Boolean), risks: risks.split('\n').map((item) => item.trim()).filter(Boolean), notes, status, dependencyIds }) }}>
    <div><div><Route size={16} /><strong>{initial ? 'Edit roadmap initiative' : 'Create roadmap initiative'}</strong></div><small>Give the next decision a visible owner, period, measures and dependencies.</small></div>
    <label>Initiative title<input value={title} onChange={(event) => setTitle(event.target.value)} required minLength={2} placeholder="e.g. Pilot service request triage" /></label>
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
