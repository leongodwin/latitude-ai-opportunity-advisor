import { useId, useState } from 'react'
import type { ChartProps } from '../../server/lib/chart-contract'
import { dependencyNetwork, dependencyColours as colours } from '../../server/lib/dependency-chart'
import './investment-charts.css'
import './dependency-chart.css'

type Node = ReturnType<typeof dependencyNetwork>['rows'][number]
function colour(node: Node) {
  if (['cycle','missing','overlap','blocked','waiting'].includes(node.status)) return colours.blocked
  return node.slack == null ? colours.unknown : node.slack === 0 ? colours.critical : colours.parallel
}

export function DependencyChart({ input }: ChartProps) {
  const [focused, focus] = useState('')
  const arrowId = useId()
  const { rows, note } = dependencyNetwork(input)
  if (!rows.length) return <p>Save a workstream to inspect the delivery sequence.</p>
  const current = rows.find(row => row.item.id === focused) ?? rows.find(row => row.gaps.length) ?? rows[0]
  const links = rows.flatMap(row => row.predecessors.map(n => ({ from:rows[n-1], to:row })))
  const lanes: number[] = []
  const edges = links.map(link => {
    const low = Math.min(link.from.number,link.to.number)
    const index = lanes.findIndex(end => end <= low)
    const lane = index < 0 ? lanes.length : index
    lanes[lane] = Math.max(link.from.number,link.to.number)
    return { ...link, lane }
  })
  const left = 30 + Math.min(8,lanes.length)*14
  const y = (row: Node) => 78*(row.number-1) + 39
  const jump = (n:number) => <button type="button" key={n} onClick={() => focus(rows[n-1].item.id)}>
    {n}. {rows[n-1].item.title}
  </button>
  return <section className="lat-charts dependency-chart">
    <h3>Dependencies and critical path</h3>
    <p>{note} {links.length === 0 ? 'No active links recorded. Workstreams are shown independently.' : 'Arrows follow saved dependencies.'}</p>
    <div className="lat-legend">
      <span><i style={{background:colours.critical}}/>Critical</span>
      <span><i style={{background:colours.parallel}}/>Parallel</span>
      <span><i style={{background:colours.blocked}}/>Blocked or conflicting</span>
      <span><i style={{background:colours.unknown}}/>Unknown</span>
    </div>
    <div className="network-scroll">
      <div className="network" style={{paddingLeft:left}}>
        <svg aria-hidden="true" width={left} height={rows.length*78}>
          <defs><marker id={arrowId} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path fill="#39586b" d="M0,0 L6,3 L0,6 Z"/></marker></defs>
          {edges.map(({from,to,lane}) => {
            const active = current === from || current === to
            const via = 23 + 14*(lane%8)
            return <path key={from.item.id+'/'+to.item.id} d={`M${left} ${y(from)+9} h-${via} V${y(to)-9} h${via-3}`}
              fill="none" strokeWidth={active ? 2.8 : 1.7} stroke={colour(to)}
              strokeDasharray={to.cycle ? '4 3' : undefined} opacity={active ? 1 : 0.65} markerEnd={`url(#${arrowId})`}/>
          })}
        </svg>
        {rows.map(row => <button type="button" key={row.item.id} aria-pressed={current === row}
          onClick={() => focus(row.item.id)} style={{borderLeftColor:colour(row)}}>
          <span className="network-id" style={{background:colour(row)}}>{row.number}</span>
          <span><strong title={row.item.title}>{row.item.title}</strong>
            <small>{row.missing ? 'Missing predecessor' : row.predecessors.length ? 'After '+row.predecessors.join(', ') : row.successors.length ? 'Foundation' : 'Independent'} · {row.status.replaceAll('_',' ')}</small>
          </span>
          <span>{row.target ?? 'Target missing'}<small>{row.duration == null ? 'Duration unknown' : row.duration + ' calendar days'}</small></span>
          <span>{row.path}<small>{row.slack == null ? 'Slack unknown' : row.slack+' days slack'}</small></span>
        </button>)}
      </div>
    </div>
    <aside className="lat-chart-detail" aria-live="polite">
      <h4>{current.number}. {current.item.title}</h4>
      <p>{current.start ?? 'Start unknown'} → {current.target ?? 'Target unknown'} · {current.item.ownerName || (current.item.ownerUserId ? 'Owner assigned' : 'Owner missing')} · {current.item.status.replaceAll('_',' ')}</p>
      {current.gaps.length > 0 && <p className="dependency-gaps">{current.gaps.join(' · ')}</p>}
      {current.opportunity && <p>Linked opportunity · {current.opportunity.title} · {current.opportunity.latestDecision || 'No decision recorded'}</p>}
      {current.predecessors.length > 0 && <div>Requires {current.predecessors.map(jump)}</div>}
      {current.successors.length > 0 && <div>Enables {current.successors.map(jump)}</div>}
    </aside>
  </section>
}
