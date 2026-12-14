import { dependencyNetwork } from './dependency-chart.ts'
import type { ChartInput, ChartExhibit, ChartProps } from './chart-contract.ts'
import { scenarioCase, caseIssue } from './chart-scenario.ts'
import { calculateOpportunityValue, cashDifference } from './opportunity-value.ts'
import { findFinancialDisputes } from './financial-disputes.ts'
import { day } from './programme.ts'
import { excludedFromInvestment, investmentCurrency } from './investment-charts.ts'

const month = (date: string) => Number(date.slice(0,4))*12 + Number(date.slice(5,7))-1
export const quarterLabel = (m: number) => Math.floor(m/12)+' Q'+(Math.floor(m%12/3)+1)
export const currentQuarter = (today = new Date()) => quarterLabel(today.getUTCFullYear()*12+today.getUTCMonth())
const inQuarter = (m: number, q:number) => m >= q && m < q+3

/** A single investment and realisation stream per case, even for a multi-stage delivery. */
export function realisationModel(input: ChartInput, scenario: ChartProps['scenario']='Base') {
  const disputes = new Set(findFinancialDisputes(input.opportunities, input.validations).map(item=>item.opportunityId))
  const active = input.opportunities.filter(item => !excludedFromInvestment(item))
  const initiatives = input.initiatives?.filter(item=>item.status!=='cancelled') ?? []
  const blocked = new Set(dependencyNetwork(input).rows
    .filter(node=>node.blocked || node.cycle || node.overlap || node.waiting || node.missing || node.remaining)
    .map(node=>node.item.id))
  const excluded: {id:string; reason:string; title:string}[] = []
  const included = active.flatMap(item => {
    const work = initiatives.filter(row=>row.opportunityId === item.id)
    const dates = work.flatMap(row => day(row.startDate) == null ? [] : [month(row.startDate!)])
    const calc = calculateOpportunityValue({ ...scenarioCase(item,scenario), valueConfidence: undefined })
    const model = calc.financialModel
    const issue = caseIssue(item, input.opportunities)
      ?? (disputes.has(item.id) ? 'Disputed financial inputs'
        : !dates.length ? 'No dated workstream'
        : work.some(row=>row.status==='blocked') ? 'Blocked workstream'
        : work.some(row=>blocked.has(row.id)) ? 'Resolve the workstream dependencies'
        : work.some(row=>day(row.startDate)!=null && day(row.targetDate)!=null && day(row.startDate)! > day(row.targetDate)!) ? 'Check dates'
        : calc.netValue == null ? 'Incomplete model or scenario' : null)
    if (issue || !model) {
      excluded.push({id:item.id, title:item.title, reason:issue ?? 'Incomplete model'})
      return []
    }
    const start = Math.min(...dates)
    return [{ id:item.id, title:item.title, currency:investmentCurrency(item.currency), start, work,
      investment:calc.investmentRange.base!, monthlyCost:model.annualRecurringCost!/12,
      monthlyBenefit:calc.benefit! * model.adoptionRate! * model.benefitAllocation!/12,
      benefitStart:start+model.monthsBeforeBenefits! }]
  })
  const groups = Array.from(new Set(included.map(item=>item.currency))).sort().map(currency => {
    const cases = included.filter(item=>item.currency===currency)
    const start = Math.floor(Math.min(...cases.map(item=>item.start))/3)*3
    const later = cases.filter(item=>item.start >= start+36)
    const within = cases.filter(item=>item.start < start+36)
    let balance = 0
    const quarters = Array.from({length:12},(_,index)=>{
      const q = start + index*3
      const label = quarterLabel(q)
      const key = currency+':'+label
      const recorded = input.plan.realised?.[key]
      const source = input.sources?.find(row=>row.id===recorded?.sourceId)
      const rows = within.map(item => ({
        id:item.id, title:item.title,
        investment:inQuarter(item.start,q) ? item.investment : 0,
        recurring:item.monthlyCost*Math.max(0,Math.min(3,q+3-item.start)),
        forecast:item.monthlyBenefit*Math.max(0,Math.min(3,q+3-item.benefitStart)),
        milestones:item.work.flatMap(row=>day(row.targetDate)!=null && inQuarter(month(row.targetDate!),q) ? [row.title+' · '+row.targetDate!.slice(0,10)] : []),
      }))
      const total = (key:'investment'|'recurring'|'forecast') => rows.reduce((sum,row)=>sum+row[key],0)
      const investment=total('investment'), recurring=total('recurring'), forecast=total('forecast')
      balance = cashDifference(balance+forecast,investment+recurring)
      return { key, label, investment, recurring, forecast, balance, rows,
        observed:source && recorded?.benefit != null && recorded.benefit>=0 && label<=currentQuarter() ? recorded?.benefit ?? null : null, source,
        milestones:rows.flatMap(row=>row.milestones) }
    })
    const missing = excluded.length+later.length
    const note = `${within.length} scheduled ${currency} case(s). ${missing} active case(s) omitted across the assessment or beyond this horizon. First start month includes upfront spend and running costs. Forecast net excludes reported actuals.`
    return {currency,note,quarters,later}
  })
  return {groups,excluded}
}

export function realisationCharts(input:ChartInput): ChartExhibit[] {
  return realisationModel(input).groups.map(({currency,quarters,note})=>({
    kind:'realisation',currency,title:'Benefits realisation',note,
    columns:['Quarter','Investment','Recurring','Forecast benefit','Cumulative net','Reported benefit','Milestones and sources'],
    rows:quarters.map(q=>[q.label,q.investment,q.recurring,q.forecast,q.balance,q.observed,
      [...q.milestones,...(q.source ? ['Actuals from '+q.source.title] : [])].join(' · ')]),
  }))
}
