import { mergeChartPlan } from '../lib/mergeChartPlan'
import { CompositionChart } from './CompositionChart'
import { RealisationChart } from './RealisationChart'
import { DependencyChart } from './DependencyChart'
import { CapacityChart } from './CapacityChart'
import { excludedFromInvestment, scenarios } from '../../server/lib/investment-charts'
import { ConfidenceChart } from './ConfidenceChart'
import { SensitivityChart } from './SensitivityChart'
import { AdoptionChart } from './AdoptionChart'
import { useState } from 'react'
import { Save } from 'lucide-react'
import type { ChartInput, ChartPlan, ChartProps } from '../../server/lib/chart-contract'
import { useAuth } from '../auth/authContext'
import { apiRequest, ApiError } from '../lib/api'
import { useRecoverableDraft } from '../hooks/useRecoverableDraft'
import { DraftStatus } from './workflow/DraftStatus'
import { EffortChart } from './EffortChart'
import { MaturityCharts } from './MaturityCharts'
import './chart-lab.css'

export type PlanningRecord = Pick<ChartInput,'profile'|'plan'> & { version: number }
type Props = Pick<ChartProps, 'onSelect' | 'selectedId' | 'canEdit'> & {
  path: string
  saved: PlanningRecord
  stage: 'value' | 'roadmap'
  refresh: () => void
  data: {
    opportunities: import('./types').ProductionOpportunity[]
    validations: import('./types').ValidationRecord[]
    artifacts: { id: string; title: string; status: string; version?: number; metadata?: { capturedText?: string }; excerpt?: string }[]
    initiatives: import('./types').RoadmapInitiativeRecord[]
  }
}

export function ChartLab({ path, saved, stage, data, canEdit, selectedId, onSelect, refresh }: Props) {
  const { session } = useAuth()
  const draft = useRecoverableDraft<ChartPlan>(`latitude-draft:${session.user.id}:${path}:charts`, saved.plan, saved.version, mergeChartPlan)
  const merged = draft.conflict ? mergeChartPlan(draft.baseline, draft.value, saved.plan) : null
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const active = new Set(data.artifacts.filter(item => item.status === 'active').map(item => item.id))
  const input: ChartInput = {
    plan: draft.value, profile: saved.profile, initiatives: data.initiatives,
    sources: data.artifacts.filter(item => active.has(item.id)).map(item => ({
      id: item.id, title: item.title, version: item.version,
      capturedText: typeof item.metadata?.capturedText === 'string' && item.metadata.capturedText || item.excerpt,
    })),
    opportunities: data.opportunities.map(item => ({ ...item, functionName: item.functionName ?? '' })),
    validations: data.validations.map(row => ({ ...row, sourceArtifactActive: !row.sourceArtifactId || active.has(row.sourceArtifactId) })),
  }
  const [scenario, setScenario] = useState<ChartProps['scenario']>('Base')
  const activeCases = input.opportunities.filter(item => !excludedFromInvestment(item))
  const activeId = activeCases.find(item => item.id === selectedId)?.id ?? activeCases[0]?.id
  const props: ChartProps = {
    input, canEdit: canEdit && !saving, selectedId: activeId, onSelect, scenario,
    onChange: patch => draft.setValue(old => ({ ...old, ...patch })),
  }
  async function save() {
    if (Object.values(draft.value.realised ?? {}).some(row => row.benefit == null || row.benefit < 0 || !row.sourceId)) {
      setError('Complete the reported amount and evidence under Roadmap or clear the incomplete observation.')
      return
    }
    if (Object.values(draft.value.composition ?? {}).some(row=>
      (row.cashablePct ?? 0) + (row.marginPct ?? 0) + (row.avoidancePct ?? 0) > 100 + 1e-10)) {
      setError('Review the benefit composition in Value. Shares cannot exceed 100%.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await apiRequest(path + '/chart-plan', {
        method: 'PUT', body: JSON.stringify({ expectedVersion: saved.version, plan: draft.value }),
      })
      draft.markSaved(draft.value)
      refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save chart inputs.')
      if (e instanceof ApiError && e.status === 409) refresh()
    } finally {
      setSaving(false)
    }
  }
  return <div className="chart-lab">
    <details className="live-charts">
      <summary>{stage === 'value' ? 'Compare value and implementation effort' : 'Assess AI maturity and readiness by function'}</summary>
      {stage === 'value' ? <EffortChart {...props}/> : <MaturityCharts {...props}/>}
    </details>
    {stage === 'value' && activeId && <details className="live-charts">
      <summary>Review benefit composition and released capacity</summary>
      <div className="chart-pickers"><label>Benefit scenario
        <select value={scenario} onChange={e=>setScenario(e.target.value as ChartProps['scenario'])}>
          {scenarios.map((option,i)=><option key={option} value={option}>{['Conservative','Expected','Optimistic'][i]}</option>)}
        </select>
      </label></div>
      <CompositionChart {...props}/>
    </details>}
    {stage === 'value' && activeId && <details className="live-charts investment-tests">
      <summary>Test sensitivity, adoption break-even and evidence confidence</summary>
      <div className="chart-pickers">
        <label>Opportunity to test
          <select value={activeId} onChange={e => onSelect(e.target.value)}>
            {activeCases.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label>Scenario
          <select value={scenario} onChange={e => setScenario(e.target.value as ChartProps['scenario'])}>
            {scenarios.map((option,i) => <option key={option} value={option}>{['Conservative','Expected','Optimistic'][i]}</option>)}
          </select>
        </label>
      </div>
      <p>Scenarios use the saved benefit and investment ranges. Exports show the expected case. Exploring a scenario leaves the model unchanged.</p>
      <SensitivityChart {...props}/>
      <AdoptionChart {...props} key={activeId+scenario}/>
      <ConfidenceChart {...props}/>
    </details>}
    {stage === 'roadmap' && data.initiatives.length>0 && <>
      <details className="live-charts"><summary>Explore dependencies and the critical path</summary>
        <DependencyChart {...props}/>
      </details>
      <details className="live-charts"><summary>Track benefits realisation by quarter</summary>
        <div className="chart-pickers"><label>Forecast scenario
          <select value={scenario} onChange={e=>setScenario(e.target.value as ChartProps['scenario'])}>
            {scenarios.map((option,i)=><option key={option} value={option}>{['Conservative','Expected','Optimistic'][i]}</option>)}
          </select>
        </label></div>
        <RealisationChart {...props}/>
      </details>
      <details className="live-charts"><summary>Check team capacity and specialist demand</summary>
        <CapacityChart {...props}/>
      </details>
    </>}
    {canEdit && (draft.dirty || draft.storageError || saving || error) && <div className="chart-controls">
      <DraftStatus {...draft} conflictingFields={merged?.conflicts ?? []}
        rebase={() => {
          if (!merged) return
          draft.discard()
          draft.setValue(merged.value)
          setError('')
        }} discard={() => {draft.discard(); setError('')}} />
      {error && <span role="alert">{error}</span>}
      <button className="primary-button" disabled={saving || draft.conflict || !draft.dirty} onClick={save}>
        <Save size={14}/>{saving ? 'Saving…' : 'Save chart inputs'}
      </button>
    </div>}
  </div>
}
