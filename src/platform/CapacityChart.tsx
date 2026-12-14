import { useState } from 'react'
import type { ChartProps } from '../../server/lib/chart-contract'
import { capacityColour, capacityData, type CapacityPlan } from '../../server/lib/capacity-chart'
import './investment-charts.css'
import './capacity-chart.css'

const format = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const value = (n: number | null) => n == null ? '—' : format.format(n)
function Days({ name, amount, change, max = 1000000 }: {
  name: string, amount?: number | null, change: (n?: number) => void, max?: number,
}) {
  return <input aria-label={name} type="number" min="0" max={max} step="any" value={amount ?? ''} placeholder="—"
    onChange={event => {
      const { value, valueAsNumber } = event.target
      if (!value) change()
      else if (valueAsNumber >= 0 && valueAsNumber <= max) change(valueAsNumber)
    }}/>
}

export function CapacityChart({ input, canEdit, onChange, onSelect }: ChartProps) {
  const [selected, select] = useState('')
  const { work, rows, months, roles, note, gaps } = capacityData(input)
  const capacity = input.plan.capacity ?? {}
  const update = (patch: CapacityPlan) => onChange({ capacity: { ...capacity, ...patch } })
  const cells = new Map(rows.map(row => [row.month + row.key, row]))
  const picked = cells.get(selected) ?? rows.find(r => r.status === 'Over capacity') ?? rows[0]
  if (!work.length) return <p>Add a workstream to the roadmap to plan delivery capacity.</p>

  return <section className="lat-charts capacity-chart">
    <h3>Delivery capacity</h3>
    <p>{note}</p>
    {gaps.length > 0 && <p>Check the start and target dates for {gaps.map(row => row.initiative.title).join(', ')}. Use workstreams of up to ten years.</p>}
    {canEdit && <details>
      <summary>Assign teams, specialist shares and effort</summary>
      <p>Effort is shared with Value. Use the same role name to pool capacity. Specialist shares default to 0%.</p>
      {work.map(({ initiative: i, total, assignment, specialist, periods }) => {
        const id = i.opportunityId
        const patch = (changes: typeof assignment) =>
          update({ assignments: { ...capacity.assignments, [i.id]: { ...assignment, ...changes } } })
        return <fieldset key={i.id}>
          <legend>{i.title}</legend>
          <div className="cap-fields">
            <label>{id ? 'Case' : 'Workstream'} person-days
              <Days name={'Total person-days for ' + i.title} amount={total} change={days => {
                if (!id) return patch({ standaloneDays: days })
                const effort = { ...input.plan.effort }
                if (days == null) delete effort[id]
                else effort[id] = days
                onChange({ effort })
              }}/>
            </label>
            <label>Team or role<input aria-label={'Team for ' + i.title} value={assignment.role ?? ''}
              maxLength={64} placeholder="Delivery team" onChange={e => patch({ role: e.target.value })}/></label>
            <label>Specialist role<input aria-label={'Specialist for ' + i.title} value={assignment.specialist ?? ''}
              maxLength={64} placeholder="Optional" onChange={e => patch({ specialist: e.target.value })}/></label>
            {specialist && periods.map(({ month }) => <label key={month}>{month} specialist %
              <Days name={i.title + ' ' + month + ' specialist %'} amount={assignment.split?.[month] ?? 0} max={100} change={n => {
                const split = { ...assignment.split }
                if (n == null) delete split[month]
                else split[month] = n
                patch({ split })
              }}/>
            </label>)}
          </div>
        </fieldset>
      })}
    </details>}
    {picked && <>
      <p>Each cell shows required / available days. Enter availability by role and month. A dash means unknown.</p>
      <div className="lat-table-scroll">
        <table aria-label="Required and available person-days by month">
          <thead><tr><th>Team or role</th>{months.map(month => <th key={month}>{month}</th>)}</tr></thead>
          <tbody>{roles.map(({ key, label }) => <tr key={key}>
            <th scope="row">{label}</th>
            {months.map(month => {
              const cell = cells.get(month + key)
              if (!cell) return <td key={month}>·</td>
              return <td key={month}>
                <button type="button" aria-pressed={picked === cell} style={{ background: '#' + capacityColour(cell.status) }}
                  aria-label={label + ' ' + month + ' ' + cell.status} onClick={() => select(month + key)}>
                  {value(cell.required)} / {value(cell.available)}
                  <small>{cell.status}</small>
                </button>
                {canEdit && <Days name={label + ' ' + month + ' available days'} amount={cell.available} change={n => {
                  const byMonth = { ...capacity.availability?.[key] }
                  if (n == null) delete byMonth[month]
                  else byMonth[month] = n
                  update({ availability: { ...capacity.availability, [key]: byMonth } })
                }}/>}
              </td>
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <aside className="lat-chart-detail" aria-live="polite">
        <h4>{picked.label} · {picked.month} · {picked.status}</h4>
        <p>{picked.required == null && 'At least '}{value(picked.known)} days required
          {picked.utilisation != null && ` · ${value(picked.utilisation * 100)}% utilised`}
          {picked.available != null && picked.known > picked.available && ` · ${value(picked.known - picked.available)} days short`}</p>
        {picked.work.map(({ initiative, demand, share }) => <div key={initiative.id}>
          {initiative.opportunityId ? <button type="button" className="cap-link"
            onClick={() => onSelect(initiative.opportunityId!)}>{initiative.title}</button> : initiative.title}
          {' · '}{value(demand)} days · {value(share * 100)}% of this month's work
        </div>)}
      </aside>
    </>}
  </section>
}
