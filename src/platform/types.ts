export type MembershipRole =
  | 'owner'
  | 'admin'
  | 'consultant'
  | 'participant'
  | 'viewer'

export interface WorkflowCapabilities {
  canManageWorkspace: boolean
  canEditAssessment: boolean
  canContributeEvidence: boolean
  canReviewProposals: boolean
  canRecordGovernance: boolean
  canGenerateReports: boolean
  canUseWorkflowWorkbench: boolean
  analyticsEnabled: boolean
}

export interface ActiveAssessmentContext {
  organisation: {
    id: string
    name: string
    slug: string
    role: MembershipRole
  }
  assessment: SharedAssessment | null
  capabilities: WorkflowCapabilities
  scopeKey: string
}

export interface SharedAssessment {
  id: string
  organisationId?: string
  name: string
  depth: 'rapid' | 'standard' | 'deep'
  status: string
  progress: number
  progressBreakdown?: Record<string, number>
  readiness?: 'not_started' | 'building' | 'decision_ready'
  processGranularity?: 'rapid' | 'standard' | 'deep'
  launchConfig?: {
    brief?: string | null
    intendedDecision?: string | null
    targetOutcomes?: string[]
    scopeExclusions?: string[]
  } | null
  version: number
  updatedAt: string
}

export interface ReadinessGate {
  id: string
  label: string
  passed: boolean
  detail: string
  scope?: 'assessment' | 'opportunity' | 'roadmap' | string
  targetId?: string | null
  reasonCode?: string
  requiredInputs?: string[]
  permittedActions?: string[]
  dependencies?: string[]
  sourceRevision?: number | string | null
}

export interface ReadinessState {
  ready: boolean
  blockers: string[]
  gates: ReadinessGate[]
}

export interface KnowledgeItem {
  id: string
  parentId: string | null
  kind: 'function' | 'role' | 'process' | 'activity'
  name: string
  description: string
  metadata: Record<string, unknown>
  sortOrder: number
  version: number
  createdAt: string
  updatedAt: string
}

export interface DiscoveryItem {
  id: string
  templateId: string
  kind: 'function' | 'role' | 'use_case'
  functionId: string
  roleId: string
  name: string
  description: string
  pattern: string
  suggestedQuestion: string
  opportunityType: 'AI' | 'Automation' | 'AI + Automation' | null
  status: 'selected' | 'dismissed'
  notes: string
  version: number
  createdBy?: string | null
  updatedBy?: string | null
  createdAt: string
  updatedAt: string
}

export type ProductionOpportunityStatus =
  | 'candidate'
  | 'review'
  | 'validated'
  | 'modelled'
  | 'prioritised'
  | 'approved'
  | 'rejected'
  | 'archived'

export type ProductionPriorityBand =
  | 'unscored'
  | 'now'
  | 'next'
  | 'later'
  | 'do_not_pursue'

export interface ProductionOpportunity {
  functionName?: string
  latestDecision?: 'defer' | 'approve' | 'validate' | 'reject' | null
  id: string
  discoveryItemId: string
  processKnowledgeId: string | null
  ownerUserId: string | null
  title: string
  description: string
  desiredOutcome: string
  opportunityType: 'AI' | 'Automation' | 'AI + Automation' | null
  status: ProductionOpportunityStatus
  microsoftSolutionArea: string
  microsoftProducts: string[]
  microsoftCapability: string
  solutionRationale: string
  solutionConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  solutionArchitecture?: string
  solutionPrerequisites?: string[]
  solutionControls?: string[]
  licensingConsiderations?: string
  implementationConsiderations?: string
  pilotPlan?: string
  leadershipRationale?: string
  currency: string
  annualValue: number | null
  investmentRequired: number | null
  annualValueLow?: number | null
  annualValueBase?: number | null
  annualValueHigh?: number | null
  investmentRequiredLow?: number | null
  investmentRequiredBase?: number | null
  investmentRequiredHigh?: number | null
  annualHoursSaved: number | null
  paybackMonths: number | null
  valueConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  valueAssumptions: string[]
  valueDriverInputs?: Record<string, unknown>
  valueFormula?: string
  valueSource?: string
  valueSourceMetadata?: Record<string, unknown>
  valueValidated: boolean
  valueScore: number | null
  feasibilityScore: number | null
  readinessScore: number | null
  strategicAlignmentScore: number | null
  riskScore: number | null
  weightedScore: number | null
  scoringWeights: Record<string, unknown>
  scoreRationale: string
  priorityBand: ProductionPriorityBand
  nextStep: string
  provenance: Record<string, unknown>
  version: number
  createdAt: string
  updatedAt: string
}

export interface ValidationRecord {
  id: string
  knowledgeItemId: string | null
  discoveryItemId: string | null
  opportunityId: string | null
  subjectType:
    | 'process'
    | 'activity'
    | 'opportunity'
    | 'evidence'
    | 'assumption'
    | 'decision'
  question: string
  response: string
  outcome: 'confirmed' | 'partial' | 'review' | 'rejected' | 'not_applicable'
  evidenceType:
    | 'interview'
    | 'document'
    | 'system_observation'
    | 'data_extract'
    | 'workshop'
    | 'assumption'
    | 'other'
  sourceReference: string
  sourceArtifactId?: string | null
  confidence: 'unverified' | 'low' | 'medium' | 'high'
  provenance:
    | 'organisation'
    | 'consultant'
    | 'ai_assisted'
    | 'benchmark'
    | 'assumption'
  status: 'open' | 'validated' | 'superseded'
  observedOn: string | null
  version: number
  createdAt: string
  updatedAt: string
}

export interface RoadmapInitiativeRecord {
  id: string
  opportunityId: string | null
  ownerUserId: string | null
  title: string
  description: string
  stage: 'quick_win' | 'near_term' | 'strategic' | 'monitor'
  period: string
  startDate: string | null
  targetDate: string | null
  status:
    | 'draft'
    | 'validate'
    | 'ready'
    | 'in_progress'
    | 'blocked'
    | 'complete'
    | 'cancelled'
  sequence: number
  expectedValue: number | null
  currency: string
  successMeasures: string[]
  risks: string[]
  notes: string
  dependencyIds: string[]
  version: number
  createdAt: string
  updatedAt: string
}

export interface OrganisationProfile {
  profileSummary: string
  operatingModel: string
  primaryLocation: string
  annualRevenueBand: string
  technologyLandscape: string
  strategicPriorities: string[]
  businessConstraints: string[]
  microsoftContext: Record<string, unknown>
  aiMaturity: number | null
  dataMaturity: number | null
  automationMaturity: number | null
  governanceMaturity: number | null
  maturityNotes: string
  profileVersion: number
  profileUpdatedBy: string | null
}

export interface OpportunityStarterPackDraft {
  title: string
  description: string
  desiredOutcome: string
  opportunityType: 'AI' | 'Automation' | 'AI + Automation'
  microsoftSolutionArea: string
  microsoftProducts: string[]
  microsoftCapability: string
  solutionRationale: string
  solutionConfidence: 'unvalidated'
  valueAssumptions: string[]
  valueSource: string
  nextStep: string
  provenance: { source: 'starter_pack'; basis: string }
}

export interface BulkOpportunityStarterPackDraft {
  discoveryItemId: string
  name: string
  draft: OpportunityStarterPackDraft
}

export interface AssessmentCockpitBlocker {
  id: string
  category: 'gate' | 'preparation' | 'decision_ask'
  label: string
  detail: string
}

export interface AssessmentCockpit {
  progress: number
  readinessState: 'not_started' | 'building' | 'decision_ready'
  gatesPassed: number
  gatesTotal: number
  blockers: AssessmentCockpitBlocker[]
  nextActions: string[]
  preparation: {
    openTasks: number
    overdueTasks: number
    openAsks: number
    overdueAsks: number
    nextDueDate: string | null
  }
  effortRemaining: {
    openItems: number
    level: 'none' | 'light' | 'moderate' | 'substantial'
    label: string
  }
}

export type AcceleratorReviewDecision = 'pending' | 'accepted' | 'rejected' | 'edited'

export interface AcceleratorProposalField {
  id?: string
  fieldPath: string
  currentValue?: unknown
  proposedValue: unknown
  decision?: AcceleratorReviewDecision
  effectiveValue?: unknown
  confidence: 'unverified' | 'low' | 'medium' | 'high'
  sourceArtifactId?: string | null
  sourceValidationId?: string | null
  sourceQuote: string
  provenance?: Record<string, unknown>
}

export interface AcceleratorProposalDependency {
  proposalId: string
  dependsOnProposalId: string
  dependencyType: string
  satisfied: boolean
  metadata?: Record<string, unknown>
}

export interface AcceleratorProposal {
  id: string
  runId: string
  kind: string
  title: string
  summary: string
  reviewStatus: 'pending' | 'accepted' | 'rejected' | 'superseded'
  applicationStatus: 'not_applied' | 'applied' | 'failed' | 'skipped'
  version: number
  targetType?: string
  targetId?: string | null
  proposedChanges: Record<string, unknown>
  rationale?: string
  model?: string
  provenance?: AcceleratorProposalField[]
  conflicts: Array<{ reason?: string; existingResponse?: string; fieldPath?: string; currentValue?: unknown; proposedValue?: unknown }>
  fields?: AcceleratorProposalField[]
  groupId?: string
  groupKey?: string
  groupRole?: 'source' | 'evidence' | 'process' | 'roadmap' | 'pilot' | 'governance' | 'primary' | string
  applicationStrategy?: 'single' | 'atomic' | 'ordered_atomic'
  companionKey?: string
  sourceSnapshotHash?: string
  dependencies?: AcceleratorProposalDependency[]
  allowedActions?: {
    review: Array<'accepted' | 'rejected'>
    apply: boolean
    undo: boolean
    requiresProposalExpectedVersion: true
    requiresTargetExpectedVersion: boolean
  }
}

export interface AcceleratorRun {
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

export interface AcceleratorApplyResult {
  itemId: string
  proposalId: string
  outcome:
    | 'created'
    | 'updated'
    | 'applied'
    | 'already_applied'
    | 'already_matching'
    | 'update_required'
    | 'conflict'
    | 'failed'
    | 'skipped'
  code?: string
  message?: string
  currentVersion?: number
  retryable: boolean
  appliedEntity?: { entityType: string; entityId: string }
  groupKey?: string
  groupOutcome?: string
}

export interface RoadmapInitiativeDraft {
  opportunityId: string
  title: string
  description: string
  stage: 'quick_win' | 'near_term' | 'strategic' | 'monitor'
  period: string
  status: 'draft'
  expectedValue: number | null
  currency: string
  ownerUserId: string | null
  successMeasures: string[]
  risks: string[]
  notes: string
}

export interface DecisionAskDraft {
  ask: string
  source: 'gate_composer'
}


export interface ProductionWorkflow {
  opportunities: ProductionOpportunity[]
  validations: ValidationRecord[]
  roadmap: RoadmapInitiativeRecord[]
  profile: OrganisationProfile
}

export interface AdvisorResult {
  executiveSummary: string
  recommendations: Array<{
    title: string
    rationale: string
    evidence: string[]
    confidence: 'high' | 'medium' | 'low'
  }>
  risks: string[]
  materialRisks?: ReportMaterialRisk[]
  nextQuestions: string[]
  decisionPack?: {
    recommendation: 'approve' | 'validate' | 'defer'
    rationale: string
    quantifiedOutcome: {
      currency: string
      annualValueLow: number | null
      annualValueBase: number | null
      annualValueHigh: number | null
      investmentLow: number | null
      investmentBase: number | null
      investmentHigh: number | null
      paybackMonthsLow: number | null
      paybackMonthsBase: number | null
      paybackMonthsHigh: number | null
    }
    preparationTasks: Array<{ task: string; owner: string; status: string; dueDate: string }>
    solutionPathway: string
    risksControls: Array<{ risk: string; control: string }>
    nextActions: string[]
    decisionAsks: string[]
    confidence: 'high' | 'medium' | 'low'
    provenance: string[]
  }
}

export interface ReportBaseline {
  id?: string | null
  name?: string
  industry?: string
  employeeCount?: number | null
  profileVersion?: number | null
  updatedAt?: string | null
  profileSummary: string
  operatingModel: string
  primaryLocation: string
  annualRevenueBand: string
  technologyLandscape: string
  strategicPriorities: string[]
  businessConstraints: string[]
  microsoftContext: Record<string, unknown>
  aiMaturity: number | null
  dataMaturity: number | null
  automationMaturity: number | null
  governanceMaturity: number | null
  maturityNotes: string
}

export interface ReportValueRange {
  recordedStatus?: string
  latestDecision?: string | null
  governanceDecision?: import('../../server/lib/governance').GovernanceDecision | null
  id?: string | null
  description?: string
  desiredOutcome?: string
  nextStep?: string
  priorityBand?: string
  status?: string
  valueScore?: number | null
  feasibilityScore?: number | null
  calculation?: import('../../server/lib/opportunity-value').OpportunityValueCalculation
  title: string
  currency: string
  annualValue: number | null
  annualValueLow?: number | null
  annualValueBase?: number | null
  annualValueHigh?: number | null
  investmentRequired: number | null
  investmentRequiredLow?: number | null
  investmentRequiredBase?: number | null
  investmentRequiredHigh?: number | null
  paybackMonths: number | null
  valueConfidence: string
  valueValidated: boolean
  ownerUserId?: string | null
  validationCoverage?: { total: number; confirmed: number; percent: number }
  assumptions: string[]
  valueFormula?: string
  valueSource?: string
  valueDriverInputs?: Record<string, unknown>
  explicitRanges: Array<{
    fieldPath: string
    claimedValue: number
    unit: string
    lowerBound: number | null
    upperBound: number | null
    validationStatus: string
  }>
}

export interface ReportSolutionDetail {
  recordedStatus?: string
  latestDecision?: string | null
  governanceDecision?: import('../../server/lib/governance').GovernanceDecision | null
  description?:string
  desiredOutcome?:string
  activities?:string[]
  systems?:string[]
  provenance?:Record<string,unknown>
  status?:string
  opportunityType?:string|null
  id?: string | null
  title: string
  priorityBand: string
  microsoftSolutionArea: string
  microsoftProducts: string[]
  microsoftCapability: string
  solutionRationale: string
  solutionConfidence: string
  solutionArchitecture: string
  solutionPrerequisites: string[]
  solutionControls: string[]
  licensingConsiderations: string
  implementationConsiderations: string
  pilotPlan: string
  leadershipRationale: string
  implementationSteps: string[]
}

export interface ReportMaterialRisk {
  id: string
  title: string
  description: string
  impact: string
  likelihood: 'low' | 'medium' | 'high'
  severity: 'low' | 'medium' | 'high'
  mitigation: string
  ownerUserId: string | null
  evidenceReferences: string[]
  status: 'open' | 'blocked' | 'closed'
}

export interface ReportEvidenceEntry {
  id?: string | null
  version?: number | null
  quote?: { text: string; offset: number } | null
  subjectType: string
  opportunityId: string | null
  question: string
  response: string
  outcome: string
  status: string
  evidenceType: string
  sourceReference: string
  sourceArtifactId?: string | null
  sourceArtifactActive?: boolean
  confidence: string
  provenance: string
  observedOn: string | null
}

export interface ReportSourceArtifact {
  contributor?: string
  id: string
  kind: string
  title: string
  uri: string
  version: number | null
  capturedAt: string | null
}
export interface ReportCollaborationNote {
  body: string
  status: string
}

export interface ReportDecision {
  opportunityId: string | null
  question: string
  response: string
  outcome: string
  status: string
  confidence: string
}

export interface ReportRoadmapSummaryItem {
  ownerName?:string|null
  ownerUserId?:string|null
  notes?:string
  opportunityId?: string | null
  startDate?: string | null
  id: string
  title: string
  stage: string
  sequence: number
  status: string
  ownerAssigned: boolean
  targetDate: string | null
  expectedValue: number | null
  currency: string
  dependencyCount: number
  successMeasures: string[]
  risks: string[]
  dependencyIds: string[]
}

export interface CurrencyFinancialSummary {
  currency: string
  opportunityCount: number
  validatedCount: number
  provisionalCount: number
  totalAnnualValue: number | null
  totalAnnualValueLow: number | null
  totalAnnualValueBase: number | null
  totalAnnualValueHigh: number | null
  totalInvestmentRequired: number | null
  totalInvestmentRequiredLow: number | null
  totalInvestmentRequiredBase: number | null
  totalInvestmentRequiredHigh: number | null
  validatedAnnualValue: number | null
  provisionalAnnualValue: number | null
}

export interface ReportContext {
  chartExhibits?: import('../../server/lib/chart-contract').ChartExhibit[]
  recordedActions?: Array<{kind:'task'|'ask';text:string;owner:string;dueDate:string;status:string}>
  originalProblem?: string
  intendedDecision?: string
  scopeExclusions?: string[]
  financialDisputes?: import('../../server/lib/financial-disputes').FinancialDispute[]
  pilots?:import('../../server/lib/programme').ProgrammePilot[]
  governanceDecisions?: Array<{
    id: string
    opportunityId?: string | null
    decision: 'approve' | 'validate' | 'defer' | 'reject'
    rationale: string
    createdAt: string
    decidedByName?: string | null
  }>
  baseline: ReportBaseline
  decisionRoomMetrics: {
    opportunitiesTotal: number
    opportunitiesByStatus: Record<string, number>
    validatedOpportunities: number
    approvedOpportunities: number
    totalAnnualValue: number | null
    totalAnnualValueLow?: number | null
    totalAnnualValueBase?: number | null
    totalAnnualValueHigh?: number | null
    totalInvestmentRequired: number | null
    totalInvestmentRequiredLow?: number | null
    totalInvestmentRequiredBase?: number | null
    totalInvestmentRequiredHigh?: number | null
    evidenceTotal: number
    evidenceConfirmed: number
    evidenceOpen: number
    roadmapTotal: number
    roadmapReady: number
    isMixedCurrency?: boolean
    primaryCurrency?: string
    currencySummaries?: CurrencyFinancialSummary[]
  }
  currencySummaries?: CurrencyFinancialSummary[]
  financialWarnings?: string[]
  isMixedCurrency?: boolean
  valueRanges: ReportValueRange[]
  solutionDetail: ReportSolutionDetail[]
  materialRisks: ReportMaterialRisk[]
  evidenceGaps: Array<{
    subjectType: string
    opportunityId: string | null
    question: string
    response: string
    outcome: string
  }>
  evidenceAppendix: ReportEvidenceEntry[]
  sourceArtifacts: ReportSourceArtifact[]
  collaborationNotes: ReportCollaborationNote[]
  decisions: ReportDecision[]
  roadmapReadiness: {
    total: number
    ready: number
    inProgress: number
    blocked: number
    complete: number
    readinessPercent: number
    gaps: Array<{ id: string; title: string; status: string; missing: string[] }>
  }
  roadmapSummary: ReportRoadmapSummaryItem[]
  decisionReadiness?: {
    ready: boolean
    blockers: string[]
    gates: Array<{ id: string; label: string; passed: boolean; detail: string }>
  }
  staleDependencyWarnings: Array<{
    dependentType: string
    dependentId: string
    dependsOnType: string
    dependsOnId: string
    staleSince: string | null
    warning: string
  }>
}

export interface ReportModelAttempt {
  model: string
  ok: boolean
  error?: string
}

export interface SharedReportSections extends AdvisorResult {
  changes?: string[]
  narrativeEdited?: boolean
  reviewNarrative?: boolean
  reportContext?: ReportContext
  generatedWithFallback?: boolean
  modelAttempts?: ReportModelAttempt[]
}

export interface SharedReport {
  id: string
  assessmentId: string
  assessmentName?: string
  title: string
  status: 'draft' | 'final'
  sections: SharedReportSections
  sourceVersion: number
  profileVersion?: number
  sourceUpdatedAt?: string
  currentProfileVersion?: number
  currentSourceUpdatedAt?: string
  isFresh?: boolean
  model: string | null
  version: number
  generatedBy?: string
  createdAt: string
  updatedAt: string
}
