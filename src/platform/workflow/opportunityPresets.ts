export interface ValueArchetypePreset {
  id: string
  name: string
  valueFormula: string
}

export const valueArchetypes: Record<string, ValueArchetypePreset> = {
  document_processing: { id: 'document_processing', name: 'Document and invoice processing', valueFormula: 'Annual document volume × minutes saved per document ÷ 60 × loaded hourly rate' },
  service_triage: { id: 'service_triage', name: 'Customer and service request triage', valueFormula: 'Annual request volume × minutes saved per request ÷ 60 × loaded hourly rate' },
  quality_review: { id: 'quality_review', name: 'Quality and compliance review', valueFormula: 'Annual review volume × minutes saved per review ÷ 60 × loaded hourly rate' },
  work_queue: { id: 'work_queue', name: 'Work queue prioritisation', valueFormula: 'Annual work items × minutes saved per item ÷ 60 × loaded hourly rate' },
  knowledge_retrieval: { id: 'knowledge_retrieval', name: 'Knowledge retrieval and case summary', valueFormula: 'Annual searches × minutes saved per search ÷ 60 × loaded hourly rate' },
}

interface TechnicalBlueprintData {
  microsoftSolutionArea: string
  microsoftProducts: string[]
  microsoftCapability: string
  solutionRationale: string
  solutionArchitecture: string
  solutionPrerequisites: string[]
  solutionControls: string[]
  licensingConsiderations: string
  implementationConsiderations: string
  pilotPlan: string
  leadershipRationale: string
  solutionConfidence: 'unvalidated' | 'low' | 'medium' | 'high'
}

export function getTechnicalBlueprint(archetypeKey: string, opportunityTitle: string): TechnicalBlueprintData {
  const patterns: Record<string, { products: string[]; capability: string }> = {
    document_processing: { products: ['Power Automate', 'AI Builder'], capability: 'Extract document fields and route exceptions for human review' },
    service_triage: { products: ['Copilot Studio', 'Power Automate'], capability: 'Classify requests, retrieve relevant information and propose routing' },
    quality_review: { products: ['Azure AI', 'Power Automate'], capability: 'Draft review findings against agreed criteria for accountable human review' },
    work_queue: { products: ['Power Automate', 'Power Apps'], capability: 'Prioritise and route work using reviewed business rules' },
    knowledge_retrieval: { products: ['Copilot Studio', 'SharePoint'], capability: 'Retrieve permitted source material and draft referenced answers' },
  }
  const pattern = patterns[archetypeKey] ?? patterns.knowledge_retrieval
  return {
    microsoftSolutionArea: 'Microsoft AI and automation',
    microsoftProducts: pattern.products,
    microsoftCapability: pattern.capability,
    solutionRationale: `Proposed pattern for ${opportunityTitle}. Confirm suitability against the recorded process, evidence and technology constraints.`,
    solutionArchitecture: 'Proposed flow: capture permitted source data, process within the authorised access boundary, present results and exceptions for human review, and write approved changes through the existing business system. Confirm integration points and hosting before implementation.',
    solutionPrerequisites: ['Confirm source system and connector access', 'Review data sensitivity, residency and retention requirements', 'Agree a representative evaluation dataset and accountable technical owner'],
    solutionControls: ['Preserve source references and an audit trail', 'Require human review for material outputs and exceptions', 'Apply the source system access permissions', 'Measure accuracy and operational failures against agreed criteria'],
    licensingConsiderations: 'Confirm existing entitlements, connector requirements, capacity and recurring charges with the tenant administrator before budgeting.',
    implementationConsiderations: 'Proposed approach. Confirm transaction volume, unit cost, latency requirements, integration constraints and evaluation criteria from evidence. Agree deployment, monitoring and rollback with the delivery owner.',
    pilotPlan: 'Agree a bounded process and user cohort, record the measured baseline, choose a target and sampling period, and review observed results before a continue, change or stop decision.',
    leadershipRationale: 'Review the sourced value case, residual uncertainty and delivery prerequisites before committing investment.',
    solutionConfidence: 'unvalidated',
  }
}
