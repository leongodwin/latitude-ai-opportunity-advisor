import type { CompositionPlan } from './composition-chart.ts'
import type { CapacityPlan } from './capacity-chart.ts'
import type { MaturityPlan } from './maturity-charts.ts'
import type { EvidenceReference } from './investment-charts.ts'

export interface ChartPlan {
  composition?: CompositionPlan
  capacity?: CapacityPlan
  realised?: Record<string, { benefit: number | null, sourceId: string }>
  effort?: Record<string, number>
  maturity?: MaturityPlan
}
export interface ChartCase {
  id: string
  title: string
  currency: string
  functionName: string
  valueValidated: boolean
  valueConfidence: string
  valueDriverInputs?: Record<string, unknown>
  valueSource?: string
  status: string
  priorityBand?: string
  latestDecision?: string | null
  annualValue: number | null
  annualValueLow?: number | null
  annualValueBase?: number | null
  annualValueHigh?: number | null
  investmentRequired: number | null
  investmentRequiredLow?: number | null
  investmentRequiredBase?: number | null
  investmentRequiredHigh?: number | null
  annualHoursSaved?: number | null
  readinessScore?: number | null
}
export interface ChartInitiative {
  id: string
  title: string
  status: string
  startDate?: string | null
  targetDate?: string | null
  opportunityId?: string | null
  dependencyIds?: string[]
  stage?: string
  sequence?: number
  ownerUserId?: string | null
  ownerName?: string | null
}
export interface ChartInput {
  initiatives?: ChartInitiative[]
  sources?: { id: string; title: string; capturedText?: string; version?: number }[]
  plan: ChartPlan
  opportunities: ChartCase[]
  validations: EvidenceReference[]
  profile: Partial<Record<'aiMaturity' | 'dataMaturity' | 'automationMaturity' | 'governanceMaturity', number | null>> & { maturityNotes?: string }
}
export interface ChartProps {
  input: ChartInput
  onChange: (patch: Partial<ChartPlan>) => void
  onSelect: (opportunityId: string) => void
  scenario?: 'Downside' | 'Base' | 'Upside'
  selectedId?: string
  canEdit: boolean
}
export interface ChartExhibit {
  readinessSources?: { functionName: string; dimension: string; score: number; basis: string; reference: string; quote: string }[]
  kind: 'effort' | 'radar' | 'readiness' | 'tornado' | 'adoption' | 'confidence' | 'dependencies' | 'capacity' | 'realisation' | 'composition'
  title: string
  note: string
  columns: string[]
  rows: (string | number | null)[][]
  currency?: string
}
