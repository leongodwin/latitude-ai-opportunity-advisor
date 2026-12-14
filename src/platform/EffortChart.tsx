import type { ChartProps } from '../../server/lib/chart-contract'
import { effortColours, effortGroups, effortNote } from '../../server/lib/effort-chart'
import './investment-charts.css'
import './effort-chart.css'

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 })
const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 2 })
const format = (n: number | null) => n == null ? 'Unknown' : number.format(n)
type Group = ReturnType<typeof effortGroups>[number]

function Quadrants({ group, selectedId, onSelect }: Pick<ChartProps, 'selectedId' | 'onSelect'> & { group: Group }) {
  const { cases, axes, currency } = group
  const points = cases.filter(row => row.days != null && row.value != null)
  const largest = Math.max(0, ...points.map(row => row.investment ?? 0))
  const cells = new Map<string, typeof points>()
  for (const point of points) {
    const key = [point.days, point.value].join('/')
    cells.set(key, [...cells.get(key) ?? [], point])
  }
  return <>
    <h4>{currency === 'unknown' ? 'Currency needed' : currency} · {points.length} of {cases.length} active cases plotted</h4>
    {!points.length ? <p>Enter person-days against a case with a known annual value and currency to plot it here.</p>
      : <>
        <div className="lat-svg-scroll">
          <svg viewBox="0 0 760 392" role="group" aria-label={currency + ' annual gross value against person-days. Select a bubble or case below to inspect.'}>
            <g transform="translate(32,0)">
            <rect x="90" y="42" width="300" height="130" fill="#dff3ec"/>
            <rect x="390" y="42" width="300" height="130" fill="#e4edf9"/>
            <rect x="90" y="172" width="300" height="130" fill="#f1f5f6"/>
            <rect x="390" y="172" width="300" height="130" fill="#fcf2e0"/>
            <g className="effort-labels" textAnchor="middle">
              <text x="240" y="26">Quick wins</text>
              <text x="540" y="26">Strategic bets</text>
              <text x="240" y="359">Incremental</text>
              <text x="540" y="359">Reconsider</text>
            </g>
            {[0,1,2,3,4].map(i => <g key={i}>
              <path d={`M${90+i*150} 42v260 M90 ${302-i*65}h600`} stroke={i===2 ? '#70919f' : '#c3d7dc'} strokeDasharray={i===2 ? '6 4' : undefined}/>
              <text x={90+i*150} y="344" textAnchor="middle">{compact.format(i*axes.days/4)}</text>
              <text x="58" y={307-i*65} textAnchor="end">{compact.format(i*axes.value/4)}</text>
            </g>)}
            <text x="390" y="382" textAnchor="middle">Implementation effort · person-days</text>
            <text transform="translate(-16,172) rotate(-90)" textAnchor="middle">Annual gross · {currency}</text>
            {[...cells].sort(([,a],[,b]) => Number(a.some(p => p.id === selectedId)) - Number(b.some(p => p.id === selectedId))).map(([key, matches]) => {
              const current = matches.findIndex(row => row.id === selectedId)
              const row = matches[Math.max(0, current)]
              const choose = () => onSelect(matches[(current + 1) % matches.length].id)
              const r = Math.sqrt(100 + (largest ? (row.investment ?? 0) * 429 / largest : 0))
              const color = effortColours[row.confidence]
              const label = `${row.title}, ${format(row.days)} person-days, ${currency} ${format(row.value)} annual gross, ${format(row.investment)} investment, ${row.confidence}. ${matches.length > 1 ? 'Select to cycle through '+matches.length+' cases.' : ''}`
              return <g key={key} role="button" tabIndex={0} aria-pressed={current >= 0} aria-label={label}
                transform={`translate(${90 + 600*row.days!/axes.days} ${302 - 260*row.value!/axes.value})`}
                onClick={choose} onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose() }
                }}>
                <title>{label}</title>
                <circle r={r+3} fill="#fff" stroke={current >= 0 ? '#122b41' : color} strokeWidth={current >= 0 ? 3 : 1.5} strokeDasharray={row.attested ? undefined : '4 2'}/>
                <circle r={r} fill={row.investment == null ? 'white' : color} stroke={color}/>
                <text textAnchor="middle" y="4" className="lat-dot-label" style={{fill:row.investment == null ? color : 'white'}}>{matches.length > 1 ? '×'+matches.length : row.number}</text>
              </g>
            })}
            </g>
          </svg>
        </div>
        <div className="lat-legend">{Object.entries(effortColours).map(([label,color]) =>
          <span key={label}><i style={{ background: color }}/>{label}</span>)}
          <span>Hollow · unknown investment</span><span>Dashed · provisional value</span>
        </div>
      </>}
  </>
}

export function EffortChart({ input, selectedId, canEdit, onChange, onSelect }: ChartProps) {
  const groups = effortGroups(input)
  const setDays = (id: string, days: number | null) => {
    const effort = { ...input.plan.effort }
    if (days == null) delete effort[id]
    else effort[id] = days
    onChange({ effort })
  }
  if (!groups.length) return <p>An active opportunity is needed for the effort comparison.</p>
  return <section className="lat-charts effort-chart">
    <p>{effortNote} Effort measures total work across people, independent of elapsed pilot time.</p>
    {groups.map(group => {
      const selected = group.cases.find(row => row.id === selectedId)
      return <div className="effort-group" key={group.currency}>
        <Quadrants group={group} selectedId={selectedId} onSelect={onSelect}/>
        <div className="lat-table-scroll">
          <table aria-label={group.currency + ' effort and annual value'}>
            <thead><tr><th>Opportunity</th><th>Person-days</th><th>Annual gross</th><th>Investment</th><th>Evidence</th><th>Quadrant</th></tr></thead>
            <tbody>{group.cases.map(row => <tr key={row.id} className={selected === row ? 'is-selected' : ''}>
              <th scope="row"><button type="button" onClick={() => onSelect(row.id)}>{row.number}. {row.title}</button>
                {row.days == null && row.suggestions.length === 1 && canEdit &&
                  <small>{row.suggestions[0].source} · <button type="button" onClick={() => setDays(row.id,row.suggestions[0].days)}>Use {format(row.suggestions[0].days)} person-days</button></small>}
                {row.suggestions.length > 1 && <small>Conflicting estimates · {row.suggestions.map(s => format(s.days)).join(' / ')} days</small>}
              </th>
              <td>{canEdit ? <input aria-label={'Person-days for '+row.title} type="number" step="any" min={0} max={1000000}
                placeholder="Unknown" value={row.days ?? ''} onChange={event => {
                  const { value, valueAsNumber } = event.currentTarget
                  if (!value) setDays(row.id, null)
                  else if (valueAsNumber >= 0 && valueAsNumber <= 1_000_000) setDays(row.id, valueAsNumber)
                }}/> : format(row.days)}</td>
              <td>{format(row.value)}<small>{row.attested ? 'Attested' : row.value == null ? 'Missing' : 'Estimate'}</small></td>
              <td>{format(row.investment)}</td><td>{row.confidence}</td><td>{row.quadrant}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {selected && <aside className="lat-chart-detail" aria-live="polite">
          <h4>{selected.title}</h4>
          <p>{selected.reason || `${group.currency} ${format(selected.gross)} gross × ${format((selected.share ?? 1)*100)}% share = ${format(selected.value)} annual value`} · {format(selected.days)} person-days</p>
          <p>{[...new Set([selected.valueSource, ...selected.sources].filter(Boolean))].join(' · ') || 'Source to confirm'}</p>
        </aside>}
      </div>
    })}
  </section>
}
