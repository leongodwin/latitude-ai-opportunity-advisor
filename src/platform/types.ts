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
  kind: 'role' | 'use_case'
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
