export type ViewId =
  | 'dashboard'
  | 'assessment'
  | 'process'
  | 'portfolio'
  | 'decision'
  | 'value'
  | 'roadmap'
  | 'report'
  | 'admin'

export type OpportunityType = 'AI + Automation' | 'Automation' | 'AI'
export type OpportunityStatus = 'Validated' | 'Review' | 'Modelled'
export type RoadmapStage = 'Quick win' | 'Near-term' | 'Strategic' | 'Monitor'
export type Confidence = 'High' | 'Medium' | 'Low'

export interface Client {
  id: string
  name: string
  monogram: string
  industry: string
  employees: number
  depth: 'Rapid' | 'Standard' | 'Deep'
  progress: number
  potentialValue: number
  opportunities: number
  lead: string
  nextDecision: string
  status: 'On track' | 'Needs input' | 'Review ready'
}

export interface FunctionArea {
  id: string
  name: string
  roles: number
  processes: number
  opportunities: number
  annualValue: number
  completion: number
  selected: boolean
}

export interface Opportunity {
  id: string
  title: string
  function: string
  process: string
  activity: string
  type: OpportunityType
  description: string
  annualValue: number
  investment: number
  hoursSaved: number
  score: number
  readiness: number
  complexity: number
  risk: 'Low' | 'Moderate' | 'High'
  confidence: Confidence
  solution: string
  capability: string
  stage: RoadmapStage
  status: OpportunityStatus
  provenance: string
  nextStep: string
}

export interface Activity {
  id: string
  name: string
  currentState: string
  opportunity: 'Automation' | 'AI' | 'AI + Automation' | 'No opportunity'
  validation: 'Confirmed' | 'Partial' | 'Review'
}

export interface RoadmapInitiative {
  id: string
  title: string
  period: 'Now' | 'Q4 2026' | 'Q1 2027' | 'Q2 2027'
  stage: RoadmapStage
  owner: string
  dependency?: string
  value: number
  status: 'Ready' | 'Validate' | 'Dependent'
}
