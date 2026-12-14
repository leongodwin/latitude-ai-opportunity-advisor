import { useState } from 'react'
import type { ChartProps } from '../../server/lib/chart-contract'
import {
  dimensions, radarColours, radarData, readinessColours, readinessData, type MaturityPlan,
} from '../../server/lib/maturity-charts'
import './maturity-charts.css'

const series = [['baseline', 'Baseline'], ['target', 'Target'], ['pilot', 'Pilot minimum']] as const
const marks = [1, 2, 3, 4, 5]
const ratings = Array.from({ length: 9 }, (_, i) => 1 + i / 2)
function point(index: number, value: number) {
  const radius = value * 22
  return [[190, 144 - radius], [190 + radius, 144], [190, 144 + radius], [190 - radius, 144]][index]
}
function Radar({ data }: { data: ReturnType<typeof radarData> }) {
  return <figure>
    <svg viewBox="-16 0 412 292" role="img" aria-label="Maturity ratings on a scale of one to five. Values in the adjacent table.">
      <path d="M190 34V254M80 144H300" stroke="#b3c6cc" />
      {marks.map(mark => <g key={mark}>
        <polygon points={data.map((_, i) => point(i, mark)).join(' ')} stroke="#ccdbdf" fill="none" />
        <text x={199} y={148 - mark * 22} fill="#59707d" fontSize="12">{mark}</text>
      </g>)}
      {data.map(({ label }, i) => {
        const [x, y] = point(i, i % 2 ? 5.4 : 6)
        return <text key={label} x={x} y={y + 5} fontSize="13" fontWeight="600" fill="#1b3647"
          textAnchor={i === 1 ? 'start' : i === 3 ? 'end' : 'middle'}>{label}</text>
      })}
      {series.map(([key, title], i) => {
        const colour = '#' + radarColours[i]
        const points = data.map((axis, j) => axis[key] == null ? null : point(j, axis[key]))
        return <g key={key} stroke={colour} fill={colour}>
          {points.every(Boolean) && <polygon points={points.join(' ')} stroke="none" fillOpacity=".07" />}
          {points.map((pt, j) => {
            if (!pt) return null
            const next = points[(j + 1) % points.length]
            return <g key={j}>
              {next && <line x1={pt[0]} y1={pt[1]} x2={next[0]} y2={next[1]} strokeWidth={2.4}
                strokeDasharray={['', '6 4', '2 4'][i]} />}
              <circle cx={pt[0]} cy={pt[1]} r={6 - i * 1.6} stroke="white">
                <title>{data[j].label} · {title} {data[j][key]}</title>
              </circle>
            </g>
          })}
        </g>
      })}
    </svg>
    <figcaption>{series.map(([key, title], i) => <span key={key}>
      <i style={{ borderColor: '#' + radarColours[i], borderStyle: ['solid', 'dashed', 'dotted'][i] }} />{title}
    </span>)}</figcaption>
  </figure>
}

export function MaturityCharts({ input, onChange, onSelect, canEdit, selectedId }: ChartProps) {
  const [selected, select] = useState<{ row: string, index: number }>()
  const radar = radarData(input)
  const levels = readinessData(input)
  const plan = input.plan.maturity ?? {}
  const patch = (change: Partial<MaturityPlan>) => onChange({ maturity: { ...plan, ...change } })
  const pending = levels.flatMap(row => row.cells.flatMap(item =>
    item.score == null && item.candidates.length ? [{ row, item }] : []))
  const stale = levels.flatMap(row => row.cells).filter(item => item.stale).length
  const reviewed = levels.flatMap(row => row.cells).filter(item => item.reviewed).length
  const under = radar.filter(row => row.gap != null && row.gap > 0)
  const unknown = radar.filter(row => row.gap == null).length
  const pick = levels.find(row => row.key === selected?.row)
    ?? levels.find(row => row.cases.some(item => item.id === selectedId)) ?? levels[0]
  const cell = pick?.cells[selected?.index ?? 0]
  const update = (change: Partial<NonNullable<MaturityPlan['readiness']>[string]>) =>
    patch({ readiness: { ...plan.readiness, [pick.key]: { ...plan.readiness?.[pick.key], ...change } } })

  return <div className="mat-charts">
    <section aria-label="AI maturity baseline">
      <h3>AI maturity baseline</h3>
      <p>Compare today's capabilities with the target and the minimum needed for a pilot. Rate from 1 (early) to 5 (established).</p>
      <div className="mat-grid">
        <Radar data={radar} />
        <div>
          <div className="mat-scroll"><table>
            <thead><tr><th>Capability</th>{series.map(([key, title]) => <th key={key}>{title}</th>)}</tr></thead>
            <tbody>{radar.map(row => <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {series.map(([key, title]) => {
                const profile = input.profile[row.key]
                return <td key={key}>{canEdit ? <select aria-label={row.label + ' ' + title} value={plan[key]?.[row.key] ?? ''}
                  onChange={event => patch({ [key]: { ...plan[key], [row.key]: Number(event.target.value) || undefined } })}>
                  <option value="">{key === 'baseline' && profile != null ? profile + ' •' : '—'}</option>
                  {ratings.map(score => <option key={score}>{score}</option>)}
                </select> : row[key] == null ? '—' : row[key] + (key === 'baseline' && !row.override ? ' •' : '')}</td>
              })}
            </tr>)}</tbody>
          </table></div>
          <p>• Client profile. Changes apply only to this assessment. A dash means unknown.</p>
          <p className="mat-insight" aria-live="polite">
            {under.length ? 'Below pilot minimum · ' + under.map(row => row.label + ' by ' + row.gap).join(', ')
              : unknown === 4 ? 'Add a baseline and a pilot minimum to identify gaps.' : 'All assessed capabilities meet the pilot minimum.'}
            {unknown > 0 && unknown < 4 && ` · ${unknown} still to compare`}
          </p>
          {input.profile.maturityNotes && <details><summary>Client profile notes</summary><p>{input.profile.maturityNotes}</p></details>}
          {canEdit ? <label>Basis for ratings and targets
            <input maxLength={240} value={plan.source ?? ''} placeholder="Source or planning assumption"
              onChange={event => patch({ source: event.target.value })} />
          </label> : <p>{plan.source}</p>}
        </div>
      </div>
    </section>

    <section aria-label="AI readiness by function">
      <h3>AI readiness by function</h3>
      {!pick ? <p>Link active opportunities to business functions to see their readiness.</p> : <>
        <p>Select a cell to inspect its sources and related cases. A dash means unknown, * a planning estimate and ! a conflict.</p>
        <div className="mat-review">
          <div role="status">
            <strong>{pending.length} to review · {reviewed} accepted from evidence</strong>
            {stale > 0 && <p>{stale} previous selections no longer match current evidence. Review the affected cells marked ↻.</p>}
          </div>
          {pending.length ? <>
            <p>Use quoted scores and inferred ratings as planning estimates. Review disagreements individually. Confirm evidence separately.</p>
            <details>
              <summary>Review suggested ratings and source passages</summary>
              <div className="mat-queue">{pending.map(({ row, item }) =>
                <div key={row.key + item.dimension}>
                  <strong>{row.name} · {item.label}{item.disagreement || item.conflict ? ' · Conflicting ratings' : ''}</strong>
                  {item.candidates.map(option => <div key={option.token}>
                    <span><b>{option.score}/5 · {option.basis}</b> “{option.quote}”<small>{option.reference}</small></span>
                    {canEdit && <button type="button" className="secondary-button"
                      aria-label={`Use ${row.name} ${item.label} ${option.score}/5 from ${option.reference}`}
                      onClick={() => patch({ readiness: { ...plan.readiness,
                        [row.key]: { ...plan.readiness?.[row.key], [item.dimension]: option.token } } })}>
                      Use estimate</button>}
                  </div>)}
                </div>)}</div>
            </details>
            {canEdit && <div className="mat-actions">{(['explicit', 'inferred'] as const).map(basis => {
              const batch = pending.filter(({ item }) => item.proposal?.basis === basis)
              return batch.length > 0 && <button type="button" key={basis} className="secondary-button"
                onClick={() => {
                  const readiness = { ...plan.readiness }
                  for (const { row, item } of batch) {
                    readiness[row.key] = { ...readiness[row.key], [item.dimension]: item.proposal?.token }
                  }
                  patch({ readiness })
                }}>Use {batch.length} {basis} {batch.length === 1 ? 'rating' : 'ratings'}</button>
            })}</div>}
          </> : <p>{reviewed ? 'Select an estimate to inspect its source or change your choice.' :
            'Register interview responses or a transcript with the function and ratings, such as “Finance data quality 3/5, skills 2/5”.'}</p>}
        </div>
        <div className="mat-scroll"><table className="mat-map">
          <thead><tr><th>Function</th>{dimensions.map(([key, title]) => <th key={key}>{title}</th>)}</tr></thead>
          <tbody>{levels.map(row => <tr key={row.key}>
            <th scope="row">{row.name}</th>
            {row.cells.map((item, index) => <td key={item.dimension}>
              <button type="button" style={{ backgroundColor: item.score ? '#' + readinessColours[item.score - 1] : '#eff3f5' }}
                aria-pressed={row === pick && item === cell}
                aria-label={`${row.name} ${item.label} ${item.score ?? 'unknown'}${item.manual ? ' estimate' : ''}${item.conflict || item.disagreement ? ' conflict' : ''}${item.stale ? ' source changed' : ''}`}
                onClick={() => select({ row: row.key, index })}>
                {item.score ?? '—'}{item.manual && '*'}{(item.conflict || item.disagreement) && '!'}{item.stale && '↻'}
              </button>
            </td>)}
          </tr>)}</tbody>
        </table></div>
        <div className="mat-detail">
          <strong>{pick.name} · {cell.label}</strong>
          {cell.conflict && <b>Conflicting ratings require review</b>}
          <p>{cell.ratings.length ? cell.ratings.map(r => `${r.reference} · ${r.score}/5`).join(' · ')
            : 'No confirmed source gives an explicit rating for this capability.'}</p>
          {cell.disagreement && <b>Source passages disagree. Check each rating before using it.</b>}
          {cell.stale && <b>Previous source changed or unavailable. Review this estimate.</b>}
          {cell.candidates.map(option => <p key={option.token}>
            <strong>{option === cell.reviewed && 'Accepted · '}{option.score}/5 · {option.basis}</strong> “{option.quote}” · {option.reference}
          </p>)}
          {canEdit ? <div className="mat-edit">
            <label>Planning estimate
              <select aria-label={pick.name + ' ' + cell.label + ' estimate'} value={cell.reviewed?.token ?? cell.manual ?? (cell.stale ? 'stale' : '')}
                onChange={event => update({ [cell.dimension]: Number(event.target.value) || event.target.value || undefined })}>
                <option value="">Use confirmed evidence only</option>
                {cell.stale && <option disabled value="stale">Review previous choice</option>}
                {cell.candidates.map(item => <option key={item.token} value={item.token}>{item.score} · {item.basis} · {item.reference}</option>)}
                {marks.map(score => <option key={score} value={score}>{score} · Manual</option>)}
              </select>
            </label>
            <label>Source for {pick.name} manual estimates
              <input maxLength={240} value={pick.source ?? ''} placeholder="Workshop, interview or other evidence"
                onChange={event => update({ source: event.target.value })} />
            </label>
          </div> : <p>{pick.source}</p>}
          <div className="mat-links">{pick.cases.map(item =>
            <button type="button" key={item.id} onClick={() => onSelect(item.id)}>{item.title} →</button>)}</div>
        </div>
      </>}
    </section>
  </div>
}
