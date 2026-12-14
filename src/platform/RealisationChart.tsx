import { useState } from 'react'
import type { ChartProps } from '../../server/lib/chart-contract'
import { currentQuarter, realisationModel } from '../../server/lib/realisation-chart'

const compact = new Intl.NumberFormat('en-GB', { notation:'compact', maximumFractionDigits:1 })
const currencyAmount = new Intl.NumberFormat('en-GB', { maximumFractionDigits:2 })
const show = (n: number | null) => n == null ? 'Unknown' : currencyAmount.format(n)
type Group = ReturnType<typeof realisationModel>['groups'][number]

function Forecast({group, input, canEdit, onChange, onSelect}: ChartProps & {group:Group}) {
  const {quarters, currency} = group
  const [selected,setSelected] = useState(0)
  const selectedQuarter = quarters[selected]
  const {key,label,observed,source} = selectedQuarter
  const record = input.plan.realised?.[key]
  const update = (benefit:number|null, sourceId:string) => {
    const realised = {...input.plan.realised}
    if (benefit == null && !sourceId) delete realised[key]
    else realised[key] = { benefit, sourceId }
    onChange({realised})
  }
  const values = quarters.flatMap(q => [q.forecast, q.balance, -q.investment-q.recurring,q.observed ?? 0])
  const hi = Math.max(0,...values), lo = Math.min(0,...values)
  const y = (n:number) => 32 + 212*(hi-n)/(hi-lo || 1)
  const x = (i:number) => 106 + i*60
  return <section className="realisation">
    <h3>Benefits realisation · {currency}</h3>
    <p>{group.note}</p>
    {group.later.length>0 && <p>Beyond this horizon · {group.later.map(row=>row.title).join(', ')}</p>}
    <div className="lat-table-scroll">
      <svg viewBox="0 0 830 305" role="img" aria-label={currency+' forecast and reported benefit. Select a quarter below for figures and milestones.'}>
        <rect x={x(selected)-29} y="18" width="58" height="278" fill="#f0f5f6"/>
        {Array.from(new Set([hi,0,lo])).map(n=><g key={n}>
          <line x1="75" x2="800" y1={y(n)} y2={y(n)} stroke={n?'#ccdadf':'#627987'}/>
          {(!n || Math.abs(y(n)-y(0))>15) && <text textAnchor="end" x="69" y={y(n)+4}>{compact.format(n)}</text>}
        </g>)}
        {quarters.map((q,i)=><g key={q.key}>
          <rect x={x(i)-17} y={y(q.forecast)} width="25" height={y(0)-y(q.forecast)} fill="#247f78"/>
          <rect x={x(i)-17} y={y(0)} width="25" height={y(-q.investment)-y(0)} fill="#ab584d"/>
          <rect x={x(i)-17} y={y(-q.investment)} width="25" height={y(-q.investment-q.recurring)-y(-q.investment)} fill="#d99c51"/>
          {q.observed!=null && <circle cx={x(i)+15} cy={y(q.observed)} r="5" fill="#26313d"/>}
          <text textAnchor="middle" x={x(i)} y="267">{q.label.slice(-2)}</text>
          <text textAnchor="middle" x={x(i)} y="285">{q.label.slice(0,4)}</text>
        </g>)}
        <polyline points={quarters.map((q,i)=>x(i)+','+y(q.balance)).join(' ')} stroke="#4a54a2" fill="none" strokeWidth="3"/>
        {quarters.map((q,i)=><circle key={q.key} cx={x(i)} cy={y(q.balance)} r="4" stroke="white" fill="#4a54a2"/>)}
      </svg>
    </div>
    <div className="forecast-legend">{['Investment','Recurring cost','Forecast benefit','Cumulative net','Reported benefit'].map((name,i)=>
      <strong key={name} style={{color:['#934336','#925509','#14645d','#4a54a2','#26313d'][i]}}>{['■','■','■','━','●'][i]} {name}</strong>)}</div>
    <div className="lat-table-scroll">
      <table aria-label={'Quarterly benefits in '+currency}>
        <thead><tr><th>Quarter</th><th>Investment</th><th>Running cost</th><th>Benefit</th><th>Cumulative net</th><th>Reported</th></tr></thead>
        <tbody>{quarters.map((q,i)=><tr key={q.key} className={i===selected?'forecast-focus':''}>
          <th><button type="button" aria-pressed={i===selected} onClick={()=>setSelected(i)}>{q.label}</button></th>
          {[q.investment,q.recurring,q.forecast,q.balance,q.observed].map((v,j)=><td key={j}>{show(v)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <aside className="lat-chart-detail">
      <h4>{label} · {currency}</h4>
      <p>{selectedQuarter.milestones.join(' · ') || 'No target milestones in this quarter.'}</p>
      {selectedQuarter.rows.map(row=><div key={row.id}>
        <button className="text-button" onClick={()=>onSelect(row.id)}>{row.title}</button>
        {' · '+show(row.forecast)+' forecast benefit · '+show(row.investment+row.recurring)+' spend'}
      </div>)}
      {label <= currentQuarter() && canEdit ? <div className="chart-pickers">
        <label>Reported benefit for {label} ({currency})
          <input type="number" min="0" step="any" value={record?.benefit ?? ''}
            placeholder="Unknown" onChange={e=>update(e.target.value ? e.target.valueAsNumber : null,record?.sourceId ?? '')}/>
        </label>
        <label>Evidence for {label} ({currency})
          <select value={source?.id ?? ''} onChange={e=>update(Number.isFinite(record?.benefit) ? record!.benefit : null,e.target.value)}>
            <option value="">Choose evidence</option>
            {input.sources?.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}
          </select>
        </label>
      </div> : <p>{label>currentQuarter() ? 'Future quarter. Only forecast values are available.' : 'Reported benefit · '+show(observed)+' · '+(source?.title ?? 'No source')}</p>}
      {record && (!source || !Number.isFinite(record.benefit)) && <p role="alert">Enter a benefit and select supporting evidence, or clear both fields.</p>}
      {record && canEdit && <button className="text-button" onClick={()=>update(null,'')}>Clear reported benefit</button>}
    </aside>
  </section>
}

export function RealisationChart(props:ChartProps) {
  const {groups,excluded} = realisationModel(props.input, props.scenario)
  return <div className="lat-charts">
    {groups.map(group=><Forecast {...props} group={group} key={group.currency}/>)}
    {!groups.length && <p>Add a dated workstream linked to a complete financial model to see the forecast.</p>}
    {excluded.length>0 && <details><summary>Outside this forecast · {excluded.length}</summary>
      {excluded.map(item=><p key={item.id}><button className="text-button" onClick={()=>props.onSelect(item.id)}>{item.title}</button> · {item.reason}</p>)}
    </details>}
  </div>
}
