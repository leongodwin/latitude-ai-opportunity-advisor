import { useState } from 'react'
import {
  disputeForecast, peakFunding, evidenceConfidence,
  excludedFromInvestment,
  financialWarnings,
  investmentCurrency,
  investmentSeries,
  positionOnMatrix,
  scenarios,
  type Sensitivity,
} from '../../server/lib/investment-charts'
import type { FinancialDispute } from '../../server/lib/financial-disputes'
import { hasAttestedFinancialModel, calculateOpportunityValue } from '../../server/lib/opportunity-value'
import type { ReportContext, ReportValueRange as SnapshotValue, ReportSolutionDetail } from './types'
import { unmarkedRationale } from '../../server/lib/solution-options'
import './investment-charts.css'

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 })
const colours = { high: '#0c7169', medium: '#30669a', low: '#925509', unverified: '#64727d' }
const palette = { Downside: '#975b0e', Base: '#0a5969', Upside: '#5063a4' }
const dash = { Downside: '6 4', Base: '', Upside: '2 4' }
const levels = [1, 2, 3, 4, 5]
const money = (value: number | null) => (value == null ? 'Unknown' : number.format(value))
type ReportValueRange = Omit<SnapshotValue, 'assumptions' | 'explicitRanges'>
const calculation = (item: ReportValueRange) =>
  calculateOpportunityValue({ ...item, valueConfidence: undefined })
const gross = (item: ReportValueRange) => calculation(item).benefit
type Series = NonNullable<ReturnType<typeof investmentSeries>>
type Categories = Pick<ReportContext,'evidenceAppendix'> & {
  onOpenCase?: (id:string)=>void
  valueRanges:ReportValueRange[]
  solutionDetail:Array<Pick<ReportSolutionDetail,'id'|'microsoftProducts'|'microsoftCapability'|'solutionRationale'> & {pilotPlan?:string}>
}

function CaseSummary({ item, context }: { item: ReportValueRange; context: Categories }) {
  const solution = context.solutionDetail.find((detail) => item.id && detail.id === item.id)
  const evidence = context.evidenceAppendix.filter((ref) => item.id && ref.opportunityId === item.id)
  const values = calculation(item)
  return (
    <aside className="lat-chart-detail" aria-live="polite">
      <h4>{item.title}</h4>
      {item.id && context.onOpenCase && <button type="button" className="secondary-button" onClick={()=>context.onOpenCase?.(item.id!)}>Review this case</button>}
      <p>
        {item.description || 'Business problem not recorded.'} {item.desiredOutcome}
      </p>
      <p>
        <strong>Value</strong> {item.currency} {money(values.benefit)} gross per year ·{' '}
        {hasAttestedFinancialModel(item) ? 'validated' : 'provisional'} · {item.valueSource || 'Source to confirm'}
      </p>
      <p>
        <strong>Solution</strong>{' '}
        {solution?.microsoftProducts.join(', ') || solution?.microsoftCapability || 'To establish'}.{' '}
        {solution && unmarkedRationale(solution)}
      </p>
      <p>
        <strong>Delivery</strong> {solution?.pilotPlan || item.nextStep || 'No plan recorded'}
      </p>
      <details>
        <summary>{evidence.length} linked records</summary>
        {evidence.map((ref, i) => (
          <p key={i}>
            <strong>{ref.sourceReference || ref.subjectType}</strong> · {ref.status} · {ref.response}
          </p>
        ))}
      </details>
    </aside>
  )
}

function CurrencyMatrix({
  items,
  context,
  currency,
}: {
  items: ReportValueRange[]
  context: Categories
  currency: string
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const rows = items.map((item, index) => ({
    item,
    index: index + 1,
    position: positionOnMatrix(item),
    amount: gross(item),
    confidence: evidenceConfidence(item, context.evidenceAppendix),
  }))
  const picked = rows.find((row) => row.item.id && row.item.id === selected)
  const active=rows.filter(row=>!excludedFromInvestment(row.item))
  const linked=active.filter(({item})=>item.id && context.evidenceAppendix.some(ref=>ref.opportunityId===item.id &&
    ref.subjectType!=='decision' && ref.status!=='superseded' && ref.sourceArtifactId && ref.sourceArtifactActive!==false))
  const supported=active.filter(row=>row.confidence!=='unverified')
  const plotted = rows.filter((row) => row.position)
  const largest = Math.max(0, ...plotted.map((row) => row.amount ?? 0))
  const x = (score: number) => 95 + (score - 1) * 135
  const y = (score: number) => 277 - (score - 1) * 59
  // Cases with the same pair of scores retain their real coordinates. A shared marker cycles through all members.
  const cells = [...new Set(plotted.map((row) => JSON.stringify(row.position)))].map((key) => {
    const matches = plotted.filter((row) => key === JSON.stringify(row.position))
    const current = matches.find((row) => row === picked) ?? matches[0]
    const next = matches[(matches.indexOf(current) + 1) % matches.length]
    return { current, next: current === picked ? next : current, matches, key }
  })
  return (
    <div className="lat-charts">
      <h3>
        {currency} · {active.length?plotted.length+' of '+active.length+' active cases plotted':'No active cases'} · {items.length-active.length} excluded
      </h3>
      {active.length>0 && <div className="lat-chart-facts">
        <span title="Active cases linked to an available source, including unreviewed statements">Source linked <b>{linked.length}/{active.length}</b></span>
        <span title="Active cases with confirmed, sourced evidence and no unresolved financial dispute">Evidence confirmed <b>{supported.length}/{active.length}</b></span>
        <span title="Active cases with an attested financial model and complete ranges">Value attested <b>{active.filter(row=>hasAttestedFinancialModel(row.item)).length}/{active.length}</b></span>
      </div>}
      {plotted.length ? (
        <>
          <div className="lat-svg-scroll">
            <svg
              viewBox="0 0 705 346"
              role="group"
              aria-label="Portfolio by business value and feasibility. Select a case for its details."
            >
              {levels.map((level) => (
                <g key={level}>
                  <line className="lat-grid" x1={x(level)} x2={x(level)} y1={15} y2={307} />
                  <line className="lat-grid" y1={y(level)} y2={y(level)} x1={63} x2={667} />
                  <text x={x(level)} y={320} textAnchor="middle">
                    {level}
                  </text>
                  <text x={45} y={y(level) + 5}>
                    {level}
                  </text>
                </g>
              ))}
              <text x={365} y={341} textAnchor="middle">
                Implementation feasibility
              </text>
              <text transform="translate(19,161) rotate(-90)" textAnchor="middle">
                Business value
              </text>
              {cells.map(({ current, next, matches, key }) => {
                const { item, amount, position, confidence, index } = current
                const radius =
                  amount && amount > 0 && largest ? Math.sqrt(121 + (555 * amount) / largest) : 11
                const choose = () => setSelected(next.item.id!)
                const label = matches.length > 1 ? '×'+matches.length : String(index)
                const description = `${item.title}, value ${position!.y}, feasibility ${position!.x}, ${currency} ${money(amount)}. ${matches.length > 1 ? 'Select repeatedly to cycle through ' + matches.length + ' cases.' : ''}`
                return (
                  <g
                    key={key}
                    role="button"
                    tabIndex={0}
                    aria-label={description}
                    aria-pressed={current === picked}
                    transform={`translate(${x(position!.x)},${y(position!.y)})`}
                    onClick={choose}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        choose()
                      }
                    }}
                  >
                    <title>{description}</title>
                    <circle
                      r={radius + 3}
                      fill="#fff"
                      stroke={current === picked ? '#0f2436' : colours[confidence]}
                      strokeWidth={current === picked ? 2.7 : 1.5}
                      strokeDasharray={hasAttestedFinancialModel(item) ? '' : '4 3'}
                    />
                    <circle r={radius} fill={colours[confidence]} />
                    <text className="lat-dot-label" textAnchor="middle" y={4}>
                      {label}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>
          {cells.filter(c=>c.matches.length>1).map(({matches,current,key})=>
            <div className="lat-overlap" key={key}><strong>Value {current.position?.y} · Feasibility {current.position?.x}</strong>
              {matches.map(({item,index})=><button type="button" key={item.id} aria-pressed={picked?.item.id===item.id}
                onClick={()=>setSelected(item.id!)}>{index}. {item.title}</button>)}
            </div>)}
          <div className="lat-legend">
            Evidence confidence{' '}
            {Object.entries(colours).map(([key, colour]) => (
              <span key={key}>
                <i style={{ background: colour }} />
                {key}
              </span>
            ))}
          </div>
          <p>
            Bubble size scales with gross annual benefit in {currency}. Zero and unknown use the smallest
            marker. Solid rings indicate validated value, dashed rings provisional value. Confidence uses the
            lowest rating across confirmed, attributable evidence. Disputed evidence is unverified. × shows the number of cases at one position. Select
            again to cycle through them.
          </p>
        </>
      ) : !active.length ? <p>No active cases. Excluded cases are retained in the register below.</p> : (
        <p>
          Recorded scores and opportunity identifiers are required to plot cases. Refresh legacy reports from
          the assessment to include scores.
        </p>
      )}
      {picked && <CaseSummary item={picked.item} context={context} />}
      <div className="lat-table-scroll">
        <table>
          <caption>Select an opportunity to inspect the business case</caption>
          <thead>
            <tr>
              <th scope="col">Case</th>
              <th scope="col">Value / 5</th>
              <th scope="col">Feasibility / 5</th>
              <th scope="col">Gross / yr</th>
              <th scope="col">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ item, index, amount, confidence, position }) => (
              <tr key={item.id || index} className={picked?.index === index ? 'is-selected' : undefined}>
                <th scope="row">
                  <button
                    type="button"
                    onClick={() => setSelected(item.id!)}
                    disabled={!item.id}
                    aria-pressed={picked?.index === index}
                  >
                    {index}. {item.title}
                  </button>
                  <small>
                    {excludedFromInvestment(item)
                      ? (item.status === 'deferred' || item.latestDecision === 'defer' ? 'Deferred · excluded' : 'Do not pursue · excluded')
                      : !position
                        ? 'Unplotted · ID or score missing'
                        : (item.priorityBand ?? 'unscored').replaceAll('_', ' ')}
                  </small>
                </th>
                <td>{item.valueScore ?? '—'}</td>
                <td>{item.feasibilityScore ?? '—'}</td>
                <td>
                  {money(amount)}
                  <small>{hasAttestedFinancialModel(item) ? 'Validated' : 'Provisional'}</small>
                </td>
                <td>{confidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function PortfolioMatrix({ context }: { context: Categories }) {
  if (!context.valueRanges.length) return <p>No opportunity scores are available in this snapshot.</p>
  return [...new Set(context.valueRanges.map((item) => item.currency))].map((currency) => (
    <CurrencyMatrix
      key={currency}
      currency={currency}
      context={context}
      items={context.valueRanges.filter((item) => item.currency === currency)}
    />
  ))
}

function Waterfall({ series, currency }: { series: Series; currency: string }) {
  const rows = series.waterfall
  const low = Math.min(0, ...rows.map((row) => row.to))
  const high = Math.max(0, ...rows.map((row) => row.to))
  const x = (value: number) => 135 + (424 * (value - low)) / (high - low || 1)
  return (
    <figure>
      <figcaption>Gross annual benefit to first year net · {currency} · base case</figcaption>
      <div className="lat-svg-scroll">
        <svg
          viewBox="0 0 705 281"
          role="img"
          aria-label={rows.map((row) => row.label + ' ' + money(row.to - row.from)).join(', ')}
        >
          <text x={x(0)} y={275} textAnchor="middle">0</text>
          <line x1={x(0)} x2={x(0)} y1="4" y2="257" stroke="#8b9da2" />
          {rows.map(({ from, to, label }, i) => {
            const total = i === rows.length - 1
            const delta = to - from
            const y = i * 37 + 9
            const fill = total ? (to < 0 ? '#96372c' : '#0a7165') : i === 0 ? '#18384f' : '#a36417'
            return (
              <g key={label}>
                <title>{`${label} · ${currency} ${money(delta)}`}</title>
                <text x="0" y={y + 16}>
                  {label}
                </text>
                <rect
                  x={x(Math.min(from, to))}
                  y={y}
                  width={Math.abs(x(to) - x(from))}
                  height={23}
                  rx={2}
                  fill={fill}
                />
                {!total && (
                  <line
                    x1={x(to)}
                    x2={x(to)}
                    y1={y + 23}
                    y2={y + 37}
                    stroke="#607785"
                    strokeDasharray="3 2"
                  />
                )}
                <text x="698" y={y + 16} textAnchor="end" fontWeight={i === 0 || total ? 700 : 500}>
                  {money(delta)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </figure>
  )
}

function CumulativeChart({ series, currency, years }: { series: Series[]; currency: string; years: number }) {
  const base=series.find(row=>row.scenario==='Base')
  const peak=base && peakFunding(base.points)
  const balances = series.flatMap((row) => row.points.map((point) => point.balance))
  const minimum = Math.min(0, ...balances)
  const maximum = Math.max(0, ...balances)
  const x = (month: number) => 90 + (month / (years * 12)) * 585
  const y = (balance: number) => 236 - ((balance - minimum) / (maximum - minimum || 1)) * 212
  return (
    <figure>
      <figcaption>Cumulative net return · {currency} · {years} years</figcaption>
      {peak && base && <div className="lat-chart-facts">
        <span>Peak funding in period <b>{currency} {money(Math.abs(peak.balance))}</b> {peak.balance<0 && ('at month '+number.format(peak.month))}</span>
        <span>First year net <b>{currency} {money(base.annual[0].net)}</b></span>
        <span>Year {years} cumulative <b>{currency} {money(base.annual[years-1].cumulative)}</b></span>
      </div>}
      <div className="lat-svg-scroll">
        <svg
          viewBox="0 0 705 278"
          role="img"
          aria-label="Cumulative net return from initial investment. Annual amounts and break-even months follow the chart."
        >
          {(maximum === minimum ? [0] : [0, 1, 2, 3, 4]).map((i) => {
            const amount = minimum + (i * (maximum - minimum)) / 4
            if(Math.abs(y(amount)-y(0))<17) return null
            return (
              <g key={i}>
                <line className="lat-grid" x1="90" x2="675" y1={y(amount)} y2={y(amount)} />
                <text x="76" y={y(amount) + 4} textAnchor="end">
                  {compact.format(amount)}
                </text>
              </g>
            )
          })}
          {Array.from({ length: years + 1 }, (_, i) => (
            <g key={i}>
              <line className="lat-grid" x1={x(i * 12)} x2={x(i * 12)} y1="24" y2="236" />
              <text x={x(i * 12)} y="262" textAnchor="middle">
                {i ? 'Yr ' + i : 'Start'}
              </text>
            </g>
          ))}
          <text x="78" y={y(0)+4} textAnchor="end" fontWeight="700">0</text>
          <line x1="90" x2="675" y1={y(0)} y2={y(0)} stroke="#556b77" strokeWidth="1.6" />
          {series.map(({ scenario, points, payback }) => (
            <g key={scenario}>
              <polyline
                points={points.map((point) => x(point.month) + ',' + y(point.balance)).join(' ')}
                fill="none"
                strokeWidth={scenario === 'Base' ? 3 : 2.6}
                stroke={palette[scenario]}
                strokeDasharray={dash[scenario]}
              />
              {payback != null && payback <= years * 12 && (
                <circle
                  cx={x(payback)}
                  cy={y(0)}
                  r={5}
                  fill={palette[scenario]}
                  stroke="white"
                  strokeWidth={1.5}
                >
                  <title>{`${scenario} break-even at ${number.format(payback)} months`}</title>
                </circle>
              )}
            </g>
          ))}
          {peak && peak.balance<0 && <g>
            <rect x={x(peak.month)-4} y={y(peak.balance)-4} width="8" height="8" stroke="white" fill={palette.Base}/>
            <title>Base funding need · {currency} {money(Math.abs(peak.balance))} in month {number.format(peak.month)}</title>
          </g>}
        </svg>
      </div>
      <div className="lat-legend">
        {series.map(({ scenario, payback }) => (
          <span key={scenario}>
            <svg width="25" height="12" aria-hidden="true">
              <line
                x1="0"
                x2="25"
                y1="6"
                y2="6"
                stroke={palette[scenario]}
                strokeWidth="3"
                strokeDasharray={dash[scenario]}
              />
            </svg>
            {scenario} ·{' '}
            {payback == null ? 'no payback' : 'break-even at ' + number.format(payback) + ' months'}
          </span>
        ))}
      </div>
      <div className="lat-table-scroll">
        <table>
          <caption>Annual results in {currency}. Running totals include the initial investment.</caption>
          <thead>
            <tr>
              <th>Year</th>
              <th>
                Benefits
                <br />
                Base
              </th>
              <th>
                Costs
                <br />
                Base
              </th>
              <th>
                Net
                <br />
                Base
              </th>
              {series.map((item) => (
                <th key={item.scenario}>
                  {item.scenario}
                  <br />
                  Cumulative
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series[0].annual.map(({ year }, i) => {
              const row = series.find((item) => item.scenario === 'Base')?.annual[i]
              return (
                <tr key={year}>
                  <th scope="row">{year}</th>
                  <td>{money(row?.benefit ?? null)}</td>
                  <td>{money(row?.cost ?? null)}</td>
                  <td>{money(row?.net ?? null)}</td>
                  {series.map((item) => (
                    <td key={item.scenario}>{money(item.annual[i].cumulative)}</td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

function FinancialView({
  cases,
  currency,
  sensitivity,
  years,
}: {
  cases: ReportValueRange[]
  currency: string
  sensitivity: Sensitivity
  years: 3 | 5
}) {
  const series = scenarios
    .map((name) => investmentSeries(cases, name, years, sensitivity))
    .filter((item) => item !== null)
  const base = series.find((item) => item.scenario === 'Base')
  const missing = scenarios.filter((name) => !series.some((item) => item.scenario === name))
  const incomplete = cases.filter((item) =>
    missing.some((name) => !investmentSeries([item], name, years, sensitivity)),
  )
  return (
    <>
      <p>
        {cases.length} {cases.length === 1 ? 'case' : 'cases'} ·{' '}
        {cases.filter(hasAttestedFinancialModel).length} attested ·{' '}
        {cases.length-cases.filter(hasAttestedFinancialModel).length} provisional
      </p>
      {missing.length > 0 && (
        <p className="lat-chart-note">
          {missing.join(', ')} unavailable. {incomplete.map(item=>{
            const model=calculation(item)
            const fields=[...model.missingInputs.map(key=>({annualRecurringCost:'annual running cost',adoptionRate:'adoption',monthsBeforeBenefits:'benefit delay',benefitAllocation:'allocation',financialModel:'financial assumptions'}[key]??key)),
              ...(model.benefitRange.base===null?['annual benefit']:[]),...(model.investmentRange.base===null?['investment']:[])]
            return item.title+' · check '+(fields.join(', ')||'low and high ranges')+'.'
          }).join(' ')}
        </p>
      )}
      {base && <Waterfall series={base} currency={currency} />}
      {series.length > 0 && <CumulativeChart series={series} currency={currency} years={years} />}
    </>
  )
}

function CurrencyProjection({ cases, currency }: { cases: ReportValueRange[]; currency: string }) {
  const [years, setYears] = useState<3 | 5>(3)
  const [caseId, setCaseId] = useState('')
  const [adoptionPoints, setAdoption] = useState(0)
  const [extraMonths, setDelay] = useState(0)
  const changed = !!(adoptionPoints || extraMonths || caseId || years !== 3)
  const selected = caseId ? cases.filter((item) => item.id === caseId) : cases
  return (
    <section className="lat-charts">
      <h3>{currency} investment outlook</h3>
      <div className="lat-sensitivity">
        <label>
          Scope
          <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
            <option value="">All included cases</option>
            {cases
              .filter((item) => item.id)
              .map((item) => (
                <option value={item.id!} key={item.id}>
                  {item.title}
                </option>
              ))}
          </select>
        </label>
        <label>
          Horizon
          <select value={years} onChange={(e) => setYears(e.target.value === '5' ? 5 : 3)}>
            <option value="3">3 years</option>
            <option value="5">5 years</option>
          </select>
        </label>
        <label>
          Adoption change · {adoptionPoints > 0 ? '+' : ''}
          {adoptionPoints} pp
          <input
            type="range"
            min="-100"
            max="100"
            step="1"
            value={adoptionPoints}
            onChange={(event) => setAdoption(Number(event.target.value))}
          />
        </label>
        <label>
          Delay change · {extraMonths > 0 ? '+' : ''}
          {extraMonths} months
          <input
            type="range"
            min="-12"
            max="24"
            value={extraMonths}
            onChange={(event) => setDelay(Number(event.target.value))}
          />
        </label>
        <button
          type="button"
          disabled={!changed}
          className="secondary-button"
          onClick={() => {
            setYears(3)
            setCaseId('')
            setAdoption(0)
            setDelay(0)
          }}
        >
          Reset
        </button>
      </div>
      <div className={changed ? 'lat-preview' : ''}>
        {changed && (
          <p className="lat-chart-note">
            Interactive preview only. Adoption is limited to 0–100% and delay to 0–120 months. Printing
            retains the original three year portfolio.
          </p>
        )}
        <div aria-live="polite">
          <FinancialView
            cases={selected}
            currency={currency}
            sensitivity={{ adoptionPoints, extraMonths }}
            years={years}
          />
        </div>
      </div>
      {changed && (
        <div className="lat-original">
          <FinancialView
            cases={cases}
            currency={currency}
            sensitivity={{ adoptionPoints: 0, extraMonths: 0 }}
            years={3}
          />
        </div>
      )}
    </section>
  )
}

function DisputedOutlook({item,dispute}:{item:ReportValueRange;dispute:FinancialDispute}) {
  const forecast=disputeForecast(item,dispute)
  if(!forecast) return <p className="lat-chart-note">{item.title} · Confirm the disputed assumptions before comparing forecasts.</p>
  const {before,after}=forecast
  const rows=[{...before,label:'Saved',colour:palette.Base},{...after,label:'Proposed',colour:'#9c4519'}]
  const values=rows.flatMap(row=>row.points.map(p=>p.balance))
  const min=Math.min(0,...values)
  const max=Math.max(0,...values)
  const x=(month:number)=>92+month*16
  const y=(value:number)=>212-185*(value-min)/(max-min||1)
  return <figure>
    <figcaption>{item.title} · {item.currency} · 3 year sensitivity</figcaption>
    <p>{dispute.sourceReference} · {excludedFromInvestment(item)?'Excluded from the funding request. ':''}Each line uses the same saved case. Only the disputed inputs change.</p>
    <div className="lat-svg-scroll">
      <svg viewBox="0 0 705 250" role="img" aria-label={'Saved and proposed cumulative cash balances in '+item.currency+'. Figures and payback are below.'}>
        {[0,12,24,36].map(month=><g key={month}><line className="lat-grid" x1={x(month)} x2={x(month)} y1="27" y2="212"/>
          <text textAnchor="middle" x={x(month)} y="237">{month?'Yr '+month/12:'Start'}</text></g>)}
        {[...new Set([min,0,max])].filter(n=>n===0||Math.abs(y(n)-y(0))>18).map(value=><g key={value}>
          <line x1="92" x2="668" y1={y(value)} y2={y(value)} stroke={value===0?'#375262':'#dee7e8'} strokeWidth={value===0?1.6:1}/>
          <text x="78" y={y(value)+4} textAnchor="end">{compact.format(value)}</text></g>)}
        {rows.map(({label,points,payback,colour})=><g key={label}>
          <polyline points={points.map(p=>x(p.month)+','+y(p.balance)).join(' ')} fill="none" stroke={colour} strokeWidth={3} strokeDasharray={label==='Saved'?'':'7 4'}/>
          {points.map(p=><circle key={p.month} cx={x(p.month)} cy={y(p.balance)} r="3.6" fill={colour}><title>{label} · Month {p.month} · {money(p.balance)}</title></circle>)}
          {payback!=null && payback<=36 && <circle cx={x(payback)} cy={y(0)} r="5" stroke="white" fill={colour}><title>{label} · {money(payback)} months to payback</title></circle>}
        </g>)}
      </svg>
    </div>
    <div className="lat-table-scroll"><table>
      <caption>Cumulative balance in {item.currency}. Dots on zero mark payback.</caption>
      <thead><tr><th>Scenario</th><th>Peak funding</th><th>Year 1</th><th>Year 2</th><th>Year 3</th><th>Payback</th></tr></thead>
      <tbody>{rows.map(({label,annual,payback,points,colour})=>{
        const peak=peakFunding(points)
        return <tr key={label}>
          <th scope="row"><span className="lat-line-swatch" style={{borderColor:colour,borderStyle:label==='Saved'?'solid':'dashed'}}/>{label}</th>
          <td>{money(Math.abs(peak.balance))}{peak.balance<0 && ' · month '+peak.month}</td>
          {annual.map(row=><td key={row.year}>{money(row.cumulative)}</td>)}
          <td>{payback==null?'No payback':money(payback)+' months'}</td>
        </tr>
      })}</tbody>
    </table></div>
  </figure>
}

export function InvestmentOutlook({ items,disputes=[] }: { items: ReportValueRange[];disputes?:FinancialDispute[] }) {
  const cases = items
    .filter((item) => !excludedFromInvestment(item))
    .map((item) => ({ ...item, currency: investmentCurrency(item.currency) }))
  return (
    <>
      <p>
        Operating costs start immediately. Benefits start after the recorded delay. Annual inputs remain
        constant. Downside pairs the lowest benefit with the highest investment and upside reverses this.
        Point estimates may produce overlapping lines.
      </p>
      {items.length > cases.length && (
        <p>
          {items.length - cases.length} deferred, rejected, archived or do not pursue cases excluded from this
          projection.
        </p>
      )}
      {disputes.map((dispute,i)=>{
        const item=items.find(row=>row.id===dispute.opportunityId)
        return item && <section key={dispute.validationId ?? i} className="lat-charts"><DisputedOutlook item={item} dispute={dispute}/></section>
      })}
      {!cases.length && <p>No active value cases available.</p>}
      {[...new Set(cases.map((item) => item.currency))].map((currency) => {
        const warnings = financialWarnings(cases, currency)
        return warnings.length ? (
          <p className="lat-chart-note" key={currency}>
            {currency || 'Unknown currency'} projection withheld. {warnings.join(' ')}
          </p>
        ) : (
          <CurrencyProjection
            key={currency}
            currency={currency}
            cases={cases.filter((item) => item.currency === currency)}
          />
        )
      })}
    </>
  )
}
