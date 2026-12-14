import { useState } from 'react'
import type { ChartProps } from '../../server/lib/chart-contract'
import { adoptionCurve, asPercent } from '../../server/lib/adoption-chart'

const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 2 })
const money = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })

export function AdoptionChart({ input, selectedId, scenario }: ChartProps) {
  const [preview, setPreview] = useState<number | null>(null)
  const row = input.opportunities.find(item => item.id === selectedId)
  if (!row) return null
  const curve = adoptionCurve(input, row, scenario)
  if (curve.issue !== null) return <section><h3>Adoption break-even</h3><p>{curve.issue}</p></section>
  const { plan, threshold, cost, full, net, model, months } = curve
  const rate = preview ?? plan ?? threshold ?? 0
  const low = Math.min(0,-cost)
  const high = Math.max(0,net(1))
  const x = (r: number) => 98 + r*560
  const y = (v: number) => 38 + 184 * (high-v) / (high-low || 1)
  const amount = (n:number) => row.currency + ' ' + money.format(n)
  const references = input.validations.filter(item => item.opportunityId === selectedId && item.sourceArtifactActive !== false && item.status !== 'superseded' && item.subjectType !== 'decision')
  return <section className="adoption-curve">
    <h3>Adoption break-even</h3>
    <p>{curve.note}</p>
    <svg viewBox="0 0 694 265" role="img" aria-label={`Year one net by adoption, from ${amount(-cost)} to ${amount(net(1))}. ${curve.note}`}>
      <text x="12" y="16" fontWeight="600">Year one net · {row.currency}</text>
      {Array.from(new Set([low,0,high])).map(v => <g key={v}>
        <line x1="98" y1={y(v)} x2="658" y2={y(v)} stroke={v ? '#cedde3' : '#6c8290'} strokeDasharray={v ? '4 3' : undefined}/>
        {(!v || Math.abs(y(v)-y(0))>18) && <text x="87" textAnchor="end" y={y(v)+5}>{compact.format(v)}</text>}
      </g>)}
      {[0,.2,.4,.6,.8,1].map(r => <text key={r} x={x(r)} y="246" textAnchor="middle">{asPercent(r)}</text>)}
      {threshold != null && <path d={`M${x(threshold)} ${y(0)} L658 ${y(net(1))} V${y(0)}Z`} fill="#dcf3ed"/>}
      <path d={`M98 ${y(-cost)} L658 ${y(net(1))}`} stroke="#0a5969" strokeWidth="3.5"/>
      {threshold != null && <g stroke="#954b12" strokeWidth="2">
        <line x1={x(threshold)} x2={x(threshold)} y1="35" y2="222" strokeDasharray="6 5"/>
        <rect x={x(threshold)-5} y={y(0)-5} width="10" height="10" fill="white"/>
      </g>}
      {plan != null && <circle cx={x(plan)} cy={y(net(plan))} r="6" fill="#5063a4" stroke="white" strokeWidth="2"/>}
      {preview != null && <circle cx={x(rate)} cy={y(net(rate))} r="9" stroke="#0c7169" fill="none" strokeWidth="2"/>}
    </svg>
    <div className="curve-key"><span>□ Break-even</span><span>● Planned adoption</span><span>━ Net benefit</span></div>
    <label>Explore adoption <strong>{asPercent(rate)} · {amount(net(rate))}</strong>
      <input type="range" min="0" max="100" step=".1" value={rate*100} aria-label="Explore adoption" onChange={e=>setPreview(e.target.valueAsNumber/100)}/>
    </label>
    {preview != null && <button type="button" className="text-button" onClick={()=>setPreview(null)}>Reset preview</button>}
    <details><summary>Calculation and evidence</summary>
      <p>{amount(curve.benefit)} × {asPercent(model.benefitAllocation!)} allocation × {months}/12 months = {amount(full)} at full adoption.</p>
      <p>{amount(full)} × {asPercent(rate)} less {amount(curve.investment)} upfront and {amount(model.annualRecurringCost!)} recurring = {amount(net(rate))}.</p>
      <p>{[...new Set([row.valueSource,...references.map(item => item.sourceReference)].filter(Boolean))].join(' · ') || 'Source to confirm'}</p>
    </details>
  </section>
}
