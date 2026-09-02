export type MembershipRole =
  | 'owner'
  | 'admin'
  | 'consultant'
  | 'participant'
  | 'viewer'

export interface SharedAssessment {
  id: string
  organisationId?: string
  name: string
  depth: 'rapid' | 'standard' | 'deep'
  status: string
  progress: number
  version: number
  updatedAt: string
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
  currency: string
  annualValue: number | null
  investmentRequired: number | null
  annualHoursSaved: number | null
  paybackMonths: number | null
  valueConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
  valueAssumptions: string[]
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
  nextQuestions: string[]
}

export interface SharedReport {
  id: string
  assessmentId: string
  assessmentName?: string
  title: string
  status: 'draft' | 'final'
  sections: AdvisorResult
  sourceVersion: number
  model: string | null
  version: number
  generatedBy?: string
  createdAt: string
  updatedAt: string
}
