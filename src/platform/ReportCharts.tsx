import type { ReactNode } from 'react'
import { exhibitPages, exportExhibits, exhibitWidth, exhibitHeight, printed } from '../../server/services/pack-exhibits'
import type { ReportContext } from './types'
import './report-charts.css'

type Page = ReturnType<typeof exhibitPages>[number]

/** Render the exact frozen page layout used in the PDF, with an unabridged data table. */
function Snapshot({page}: {page: Page}) {
  const marks: ReactNode[] = []
  page.draw({
    box(x,y,w,h,c) { marks.push(<rect key={marks.length} x={x} y={y} width={w} height={h} fill={'#'+c}/>) },
    line(x,y,x2,y2,c,weight) {
      marks.push(<line key={marks.length} x1={x} y1={y} x2={x2} y2={y2} stroke={'#'+c} strokeWidth={weight}/>)
    },
    dot(x,y,r,c,hollow) {
      marks.push(<circle key={marks.length} cx={x} cy={y} r={r} fill={hollow?'white':'#'+c} stroke={'#'+c}/>)
    },
    label(text,x,y,w,size,c='10283B',bold,centre) {
      marks.push(<svg key={marks.length} x={x} y={y} width={w} height={size*1.5} overflow="hidden">
        <title>{text}</title>
        <text x={centre?w/2:0} y={size} textAnchor={centre?'middle':'start'} fontSize={size}
          fontWeight={bold?650:400} fill={'#'+c}>{text}</text>
      </svg>)
    },
  })
  return <div className="report-figure">
    <h3>{page.title}</h3>
    <div className="lat-svg-scroll">
      <svg className="report-plot" viewBox={`0 0 ${exhibitWidth} ${exhibitHeight}`} role="img" aria-label={page.title+'. '+page.chart.note}>{marks}</svg>
    </div>
    <p>{page.chart.note}</p>
    <details>
      <summary>Review chart data</summary>
      <div className="lat-table-scroll"><table aria-label={page.title}>
        <thead><tr>{page.chart.columns.map(header=><th key={header}>{header}</th>)}</tr></thead>
        <tbody>{page.rows.map((row,i)=><tr key={i}>{row.map((value,j)=>
          <td key={j}>{page.chart.kind==='adoption' && j===0 && typeof value==='number' ? printed(value*100)+'%' : printed(value)}</td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </div>
}

export function ReportCharts({context}: {context: ReportContext}) {
  const pages = exhibitPages(exportExhibits(context))
  const groups = [...new Set(pages.map(page => page.chart.kind))]
  if (!groups.length) return null
  return <details className="pack-chapter" id="pack-charts">
    <summary><strong>Investment and delivery charts</strong><span>{groups.length} chart {groups.length===1?'type':'types'}</span></summary>
    <section className="report-section lat-charts snapshot-charts">
      <p>Figures captured with this report version. Charts appear when their inputs are available. Edit assumptions in Value or Roadmap, then refresh the draft.</p>
      {groups.map(kind=>{
        const matching = pages.filter(page=>page.chart.kind===kind)
        return <details key={kind}>
          <summary>{matching[0].chart.title.split(' · ')[0]}{matching.length>1 && ` (${matching.length} views)`}</summary>
          {matching.map((page,i)=><Snapshot key={i} page={page}/>)}
        </details>
      })}
    </section>
  </details>
}
