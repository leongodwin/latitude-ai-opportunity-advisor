import type { ChartProps } from '../../server/lib/chart-contract'
import { confidenceColours, confidenceGroups, confidenceNote } from '../../server/lib/confidence-chart'
import { confirmedEvidence } from '../../server/lib/investment-charts'
import './investment-charts.css'
import './confidence-chart.css'

const fmt = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const display = (n: number | null) => n == null ? 'Unknown' : fmt.format(n)
const pct = (n: number | null) => n == null ? 'Unknown' : fmt.format(n * 100) + '%'

export function ConfidenceChart({ input, scenario = 'Base', selectedId, onSelect }: ChartProps) {
  const groups = confidenceGroups(input)
  return <div className="lat-charts conf-plot">
    <h3>Value vs evidence confidence</h3>
    <p>{confidenceNote}</p>
    {!groups.length && <p>No active cases to compare.</p>}
    {groups.map(({ currency, rows }) => {
      const values = rows.flatMap(r => [r.Downside, r.Base, r.Upside]).filter(v => v != null)
      const min = Math.min(0, ...values)
      const max = Math.max(0, ...values)
      const at = (n: number) => ((n - min) / (max - min || 1)) * 100
      const plotted = values.length > 0 && min !== max
      return <section key={currency}>
        <h4>{currency} · {scenario} year 1 net</h4>
        <p>Dots mark the selected scenario. Lines span the available limits. Open a row for the calculation and sources.</p>
        {plotted && <div className="conf-row" aria-hidden="true">
          <span>Evidence · Case</span>
          <div className="conf-scale"><span>{display(min)}</span><span>{display(max)}</span></div>
          <span>Net return</span>
        </div>}
        {rows.map(row => {
          const result = row[scenario]
          const colour = '#' + confidenceColours[row.confidence]
          const model = row.calculation.financialModel
          const left = row.Downside ?? row.Base
          const right = row.Upside ?? row.Base
          return <details key={row.item.id} className={selectedId === row.item.id ? 'conf-current' : ''}>
            <summary className="conf-row">
              <span><strong style={{ color: colour }}>{row.confidence}</strong>{row.item.title}</span>
              <span className="conf-track" aria-hidden="true">
                <i className="conf-zero" style={{ left: at(0) + '%' }} />
                {left != null && right != null && <i className="conf-interval" style={{
                  left: at(left) + '%', width: (at(right) - at(left)) + '%', backgroundColor: colour,
                }}/>}
                {result != null && <i className="conf-point" style={{ left: at(result) + '%', backgroundColor: colour }} />}
              </span>
              <b>{display(result)}</b>
            </summary>
            <div className="lat-chart-detail">
              <p>Downside {display(row.Downside)} · Base {display(row.Base)} · Upside {display(row.Upside)}</p>
              {row.issue ? <p>{row.issue}</p> : model && <p>
                Gross benefit × {pct(model.adoptionRate)} adoption × {pct(model.benefitAllocation)} allocation,
                adjusted for {display(model.monthsBeforeBenefits)} months of delay, less {display(model.annualRecurringCost)} recurring costs and implementation.
              </p>}
              {row.conflicts.map((record, i) => <p key={i}><strong>Disputed · {record.sourceReference}</strong> · {record.quote}</p>)}
              {row.records.map((record, i) => <p key={i}><strong>{record.sourceReference || 'Linked record'}</strong>
                {' · '}{confirmedEvidence(record) ? record.confidence ?? 'low' : 'unverified'} · {record.response}</p>)}
              {!row.records.length && <p>{row.source}</p>}
              <button type="button" className="secondary-button" onClick={() => onSelect(row.item.id)}>Review {row.item.title}</button>
            </div>
          </details>
        })}
      </section>
    })}
  </div>
}
