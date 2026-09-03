export type OpportunityType = 'AI' | 'Automation' | 'AI + Automation'

export interface OpportunityStarterPackInput {
  name: string
  description: string
  pattern: string
  opportunityType: OpportunityType | null
  suggestedQuestion: string
  processName?: string | null
}

export interface OpportunityStarterPackDraft {
  title: string
  description: string
  desiredOutcome: string
  opportunityType: OpportunityType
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

interface SolutionHypothesis {
  keywords: string[]
  solutionArea: string
  products: string[]
  capability: string
}

// Deterministic keyword -> Microsoft solution hypotheses. Order matters: the
// first matching hypothesis wins, so more specific patterns are listed first.
const solutionCatalog: SolutionHypothesis[] = [
  {
    keywords: ['invoice', 'receipt', 'extract', 'document', 'form', 'contract', 'pdf'],
    solutionArea: 'Power Platform + AI Builder',
    products: ['AI Builder', 'Power Automate'],
    capability: 'Document data extraction and workflow automation',
  },
  {
    keywords: ['chat', 'assistant', 'copilot', 'faq', 'enquiry', 'question', 'support'],
    solutionArea: 'Copilot Studio',
    products: ['Copilot Studio', 'Microsoft 365 Copilot'],
    capability: 'Grounded conversational assistance with human escalation',
  },
  {
    keywords: ['forecast', 'predict', 'report', 'analytics', 'dashboard', 'trend', 'insight'],
    solutionArea: 'Microsoft Fabric + Power BI',
    products: ['Microsoft Fabric', 'Power BI'],
    capability: 'Governed analytics, forecasting and reporting',
  },
  {
    keywords: ['meeting', 'summar', 'notes', 'transcript'],
    solutionArea: 'Microsoft 365 Copilot',
    products: ['Microsoft 365 Copilot', 'Teams'],
    capability: 'Meeting intelligence and follow-through capture',
  },
  {
    keywords: ['route', 'approval', 'workflow', 'notif', 'schedul', 'onboard', 'provision'],
    solutionArea: 'Power Automate',
    products: ['Power Automate'],
    capability: 'Workflow orchestration and approval routing',
  },
  {
    keywords: ['access', 'identity', 'permission', 'security', 'compliance', 'risk'],
    solutionArea: 'Microsoft Entra + Purview',
    products: ['Microsoft Entra', 'Microsoft Purview'],
    capability: 'Identity, access and information governance controls',
  },
]

const fallbackByType: Record<OpportunityType, SolutionHypothesis> = {
  AI: {
    keywords: [],
    solutionArea: 'Azure AI Foundry',
    products: ['Azure AI Foundry'],
    capability: 'Custom AI-assisted analysis with human review',
  },
  Automation: {
    keywords: [],
    solutionArea: 'Power Automate',
    products: ['Power Automate'],
    capability: 'Workflow orchestration and task automation',
  },
  'AI + Automation': {
    keywords: [],
    solutionArea: 'Power Platform + AI Builder',
    products: ['Power Automate', 'AI Builder'],
    capability: 'Combined document intelligence and workflow automation',
  },
}

function matchHypothesis(
  text: string,
  opportunityType: OpportunityType,
): SolutionHypothesis {
  const normalized = text.toLowerCase()
  const match = solutionCatalog.find((hypothesis) =>
    hypothesis.keywords.some((keyword) => normalized.includes(keyword)))
  return match ?? fallbackByType[opportunityType]
}

/**
 * Builds a deterministic, evidence-grounded opportunity draft from a
 * selected discovery item. Nothing here is persisted or fabricated as fact:
 * it is a reviewable starting point pre-filled from the discovery item's own
 * recorded description, pattern and suggested validation question, plus a
 * conservative keyword-matched Microsoft solution hypothesis.
 */
export function buildOpportunityStarterPack(
  input: OpportunityStarterPackInput,
): OpportunityStarterPackDraft {
  const opportunityType = input.opportunityType ?? 'AI + Automation'
  const hypothesis = matchHypothesis(
    `${input.name} ${input.description} ${input.pattern}`,
    opportunityType,
  )
  const processContext = input.processName ? ` within ${input.processName}` : ''

  return {
    title: input.name,
    description: input.description
      || `Explore ${opportunityType.toLowerCase()} support for "${input.name}"${processContext}.`,
    desiredOutcome: input.pattern
      ? `Achieve: ${input.pattern}`
      : `Reduce manual effort and improve consistency for "${input.name}"${processContext}.`,
    opportunityType,
    microsoftSolutionArea: hypothesis.solutionArea,
    microsoftProducts: hypothesis.products,
    microsoftCapability: hypothesis.capability,
    solutionRationale: `Draft hypothesis from discovery pattern keywords; confirm with the process owner before committing. ${
      hypothesis.capability} is a plausible fit for "${input.name}".`,
    solutionConfidence: 'unvalidated',
    valueAssumptions: [
      'Volume, frequency and current handling time are not yet confirmed.',
      'Estimated value assumes typical adoption for this pattern; validate with the process owner.',
    ],
    valueSource: 'assumption',
    nextStep: input.suggestedQuestion
      || 'Confirm the current volume, handling time and owner for this activity.',
    provenance: {
      source: 'starter_pack',
      basis: 'Deterministic pattern-matched draft; requires human review before use.',
    },
  }
}
