import type { ChartInput, ChartExhibit } from './chart-contract.ts'
import { findFinancialDisputes } from './financial-disputes.ts'
import { confirmedEvidence, evidenceConfidence, excludedFromInvestment, investmentCurrency } from './investment-charts.ts'
import { calculateOpportunityValue } from './opportunity-value.ts'
import { caseIssue, scenarioCase } from './chart-scenario.ts'

export const confidenceColours = {
  disputed: 'A42E51', unverified: '64727D', low: '925509', medium: '30669A', high: '0C7169',
}
const confidenceOrder = Object.keys(confidenceColours)
export const confidenceNote = 'Year 1 net after adoption, allocation, delay and costs. Ranges use recorded limits. Confidence follows the weakest confirmed source. Disputed values show the saved model.'

export function confidenceGroups(input: ChartInput) {
  const cases = input.opportunities.filter(item => !excludedFromInvestment(item))
    .map(item => ({ ...item, currency: investmentCurrency(item.currency) }))
  const disputes = findFinancialDisputes(cases, input.validations)

  return [...new Set(cases.map(item => item.currency))].sort().map(currency => {
    const rows = cases.filter(item => item.currency === currency).map(item => {
      const records = input.validations.filter(record => record.opportunityId === item.id && record.status !== 'superseded'
        && record.sourceArtifactActive !== false && record.subjectType !== 'decision' && !['rejected', 'not_applicable'].includes(record.outcome))
      const conflicts = disputes.filter(record => record.opportunityId === item.id)
      const confidence = conflicts.length ? 'disputed' as const : evidenceConfidence(item, records)
      const confirmed = records.filter(confirmedEvidence)
      const sources = conflicts.length ? conflicts : confirmed.length ? confirmed : records
      const references = [...new Set(sources.map(row => row.sourceReference).filter(Boolean))].join(' · ')
      const calculation = calculateOpportunityValue({ ...item, valueConfidence: undefined })
      const issue = caseIssue(item, cases) ?? (calculation.netValue == null ? 'Incomplete financial model' : '')
      const net = (scenario: 'Downside' | 'Upside') => issue ? null :
        calculateOpportunityValue({ ...scenarioCase(item, scenario), valueConfidence: undefined }).netValue
      const source = references || item.valueSource?.trim() || 'No active source'
      return {
        item, confidence, issue, records, conflicts, calculation, source,
        Base: issue ? null : calculation.netValue, Downside: net('Downside'), Upside: net('Upside'),
      }
    }).sort((a, b) => confidenceOrder.indexOf(a.confidence) - confidenceOrder.indexOf(b.confidence)
      || (b.Base ?? -Infinity) - (a.Base ?? -Infinity))
    return { currency, rows }
  })
}

export function confidenceCharts(input: ChartInput): ChartExhibit[] {
  return confidenceGroups(input).map(({ currency, rows }) => ({
    kind: 'confidence', title: 'Value vs evidence confidence', note: confidenceNote, currency,
    columns: ['Case', 'Confidence', 'Year 1 net', 'Downside', 'Upside', 'Source or gap'],
    rows: rows.map(row => [row.item.title, row.confidence, row.Base, row.Downside, row.Upside,
      row.issue ? row.issue + ' · ' + row.source : row.source]),
  }))
}
