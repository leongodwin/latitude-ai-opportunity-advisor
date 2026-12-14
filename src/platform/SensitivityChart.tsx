import { useState } from 'react'
import type { ChartProps } from '../../server/lib/chart-contract'
import { tornadoModel } from '../../server/lib/sensitivity-chart'
import './investment-charts.css'
import './sensitivity-chart.css'

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const change = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const labels = { Base: 'Expected', Downside: 'Conservative', Upside: 'Optimistic' }

export function SensitivityChart({ input, selectedId, scenario = 'Base' }: ChartProps) {
  const [driver, select] = useState('')
  const state = tornadoModel(input, selectedId ?? '', scenario)
  if (!state.rows?.length) return <section className="lat-charts">
    <h3>Investment sensitivity</h3>
    <p>{state.issue ?? 'Select a case with a complete model.'}</p>
  </section>
  const { currency, rows, note, records, net, gross, investment, model, item } = state
  const max = Math.max(...rows.flatMap(row => [Math.abs(row.low), Math.abs(row.high)])) || 1
  const pick = rows.find(row => row.label === driver) ?? rows[0]
  return <section className="lat-charts sensitivity-chart">
    <h3>Investment sensitivity</h3>
    <h4>{item.title} · {labels[scenario]} year one net {currency} {number.format(net)}</h4>
    <p>{note} These are illustrative tests. Recurring cost includes any licence fees in the model.</p>
    <div className="lat-table-scroll">
      <table>
        <caption>Change in year one net ({currency}) from the selected scenario. Select a driver to see the calculation.</caption>
        <thead><tr><th>Driver</th><th>Lower input</th><th className="stress-axis">Decrease ← 0 → Increase</th><th>Higher input</th></tr></thead>
        <tbody>{rows.map(row => {
          const loss = 100 * Math.max(-row.low,-row.high,0) / max
          const gain = 100 * Math.max(row.low,row.high,0) / max
          return <tr className={row === pick ? 'is-selected' : ''} key={row.label}>
            <th scope="row"><button type="button" onClick={() => select(row.label)} aria-pressed={row === pick}>{row.label}</button>
              <small>{row.current}</small>
            </th>
            <td>{change.format(row.low)}<small>at {row.lowText}</small></td>
            <td aria-hidden="true"><div className="stress-axis">
              <span><i style={{width: loss+'%'}}/></span><span><i style={{width: gain+'%'}}/></span>
            </div></td>
            <td>{change.format(row.high)}<small>at {row.highText}</small></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <aside className="lat-chart-detail" aria-live="polite">
      <h4>{pick.label} · year one net ({currency})</h4>
      <p>At {pick.lowText} the result is <strong>{number.format(net + pick.low)}</strong>. At {pick.highText} it is <strong>{number.format(net + pick.high)}</strong>.</p>
      <p>{labels[scenario]} calculation · {number.format(gross)} gross × {number.format(model.adoptionRate! * 100)}% adoption × {number.format(model.benefitAllocation! * 100)}% share × {Math.max(0,12-model.monthsBeforeBenefits!)}/12 months − {number.format(model.annualRecurringCost!)} recurring − {number.format(investment)} investment.</p>
      <p>{state.scaled ? 'Operational changes recalculate cashable benefits and preserve the scenario’s proportional adjustment. Exceptions reduce eligible work.' : 'Labour, volume and exception impacts require a linked operating model. This chart tests the gross benefit directly.'}</p>
      <details>
        <summary>Value source and {records.length} linked records</summary>
        <p>{item.valueSource || 'Value source to confirm'}</p>
        {records.map((r,i) => <p key={r.id ?? i}><strong>{r.sourceReference || r.subjectType}</strong> · {r.outcome} · {r.response}</p>)}
      </details>
    </aside>
  </section>
}
