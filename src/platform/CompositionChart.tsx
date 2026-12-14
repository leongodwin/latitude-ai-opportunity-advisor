import type { ChartProps } from '../../server/lib/chart-contract'
import {
  compositionGroups, compositionColours, compositionLabels, compositionNote, type CompositionPlan,
} from '../../server/lib/composition-chart'
import './investment-charts.css'
import './composition-chart.css'

const number = new Intl.NumberFormat('en-GB',{maximumFractionDigits:2})
const fmt = (n?:number | null) => n == null ? 'Unknown' : number.format(n)
const order = [0,2,3,4,1]
const fields = {
  cashablePct:'Cashable savings %', marginPct:'Additional margin %', avoidancePct:'Cost avoidance %',
  extraMargin:'Illustrative margin', extraAvoidance:'Illustrative avoidance',
}

export function CompositionChart({ input, onChange, canEdit, onSelect, selectedId, scenario }: ChartProps) {
  const groups = compositionGroups(input,scenario)
  const picked = groups.flatMap(group => group.rows).find(row => row.item.id === selectedId)
  if (!groups.length) return <p>Model an active case to compare the types of benefit.</p>
  function update(key:keyof CompositionPlan[string], value?:string | number) {
    if (!picked) return
    const composition = { ...input.plan.composition }
    const next = { ...picked.plan, [key]:value }
    if (value == null) delete next[key]
    if (!Object.keys(next).length) delete composition[picked.item.id]
    else composition[picked.item.id] = next
    onChange({composition})
  }
  return <section className="lat-charts composition-chart">
    <h3>Benefit composition</h3>
    <p>{compositionNote} Select a case to inspect or classify its value.</p>
    <div className="lat-legend">{order.map(i => <span key={i}><i style={{background:compositionColours[i]}}/>{compositionLabels[i]}</span>)}</div>
    {groups.map(({currency,rows}) => {
      const max = Math.max(1,...rows.map(row => (row.forecast ?? 0) + (row.values[1] ?? 0)))
      return <div className="lat-table-scroll" key={currency}>
        <table>
          <caption>{currency} · annual gross and separately valued capacity</caption>
          <thead><tr><th>Opportunity</th><th>Benefit mix</th><th>Forecast</th><th>Noncash</th></tr></thead>
          <tbody>{rows.map(row =>
            <tr key={row.item.id} className={picked === row ? 'is-selected' : ''}>
              <th scope="row"><button type="button" onClick={() => onSelect(row.item.id)}>{row.item.title}</button></th>
              <td>
                {row.issue || <div className="composition-bar" role="img" aria-label={order.map(i => compositionLabels[i]+' '+fmt(row.values[i])).join(', ')}>
                  {order.map(i => row.values[i] != null && row.values[i]! > 0 && <span key={i}
                    style={{width:100*row.values[i]!/max+'%',background:compositionColours[i],marginLeft:i===1 && row.forecast ? 3 : 0}}
                    title={compositionLabels[i]+' · '+fmt(row.values[i])}/>)}
                </div>}
              </td>
              <td>{fmt(row.forecast)}</td><td>{fmt(row.values[1])}</td>
            </tr>)}</tbody>
        </table>
      </div>
    })}
    {picked && <aside className="lat-chart-detail">
      <h4>{picked.item.title} · {picked.item.currency}</h4>
      <p>{picked.status}</p>
      <p>{order.filter(i => picked.values[i] != null).map(i => compositionLabels[i]+' '+fmt(picked.values[i])).join(' · ')}</p>
      <p>{picked.linked
        ? 'Capacity is the value of released hours less cashable savings, scaled with the selected gross benefit. Add only separate annual opportunities outside the labour model, before shared allocations.'
        : 'Classify the existing gross benefit. Any remainder stays unclassified. The split is illustrative and leaves the forecast unchanged.'}</p>
      {canEdit && <div className="composition-inputs">
        {(Object.keys(fields) as (keyof typeof fields)[]).filter(key => key.startsWith('extra') === picked.linked).map(key =>
          <label key={key}>{fields[key]}
            <input type="number" min={0} max={picked.linked ? 1e14 : 100} step="any" value={picked.plan[key] ?? ''}
              onChange={event => {
                if (!event.currentTarget.value) update(key)
                else if (event.currentTarget.validity.valid) update(key,event.currentTarget.valueAsNumber)
              }}/>
          </label>)}
        <label>Benefit breakdown source
          <select value={picked.plan.sourceId ?? ''} onChange={e => update('sourceId',e.target.value || undefined)}>
            <option value="">Use case source</option>
            {picked.plan.sourceId && !input.sources?.some(row => row.id === picked.plan.sourceId) && <option value={picked.plan.sourceId}>Source unavailable</option>}
            {input.sources?.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
      </div>}
      {picked.extras && <p>Additional estimates use the case share and stay fixed across scenarios.</p>}
    </aside>}
  </section>
}
