import type { PoolClient } from 'pg'
import { pool, withTransaction, type Queryable } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { evidenceReference } from '../lib/evidence-trail.ts'
import { formatDisputeValue } from '../lib/financial-disputes.ts'
import { excludedFromInvestment, investmentCurrency } from '../lib/investment-charts.ts'
import {
  calculateOperationalValue, calculateOpportunityValue, extractOperationalDrivers,
  operationalFormula, operationalValueMatches, readFinancialModel, readOperationalDrivers,
  type DriverKey, type FinancialModel, type OperationalDrivers, type OpportunityValueInputs,
  type OperationalFinding,
} from '../lib/opportunity-value.ts'
import { requireOrganisationRole } from './authorisation.ts'
import { latestDecisionSql } from './readiness-queries.ts'
import { stableInputHash } from './workflow-policy.ts'

export interface FinancialPreview {
  title: string
  version: number
  currency: string
  changes: { label: string; before: string; after: string; quote: string }[]
  warnings: string[]
  canApply: boolean
  summary: string
}

interface Case extends OpportunityValueInputs {
  title: string
  version: number
  currency: string
  status: string
  latestDecision?: string | null
  portfolioDecision?: string | null
  assessmentStatus?: string
  priorityBand?: string
  paybackMonths?: number | null
  annualHoursSaved?: number | null
  valueFormula?: string
  valueSource?: string
  valueSourceMetadata?: Record<string, unknown>
  valueValidated?: boolean
}

const labels: Record<DriverKey, string> = {
  annualVolume: 'Annual volume', minutesPerItem: 'Time per item', hourlyRate: 'Loaded hourly rate',
  automationRate: 'Automation rate', exceptionRate: 'Exception rate', cashableShare: 'Cashable share',
  adoptionRate: 'Adoption rate', benefitAllocation: 'Benefit allocation', monthsBeforeBenefits: 'Benefit delay',
  annualRecurringCost: 'Annual recurring cost', investmentRequiredBase: 'Initial investment',
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

// Keep positions unchanged so the evidence quote always comes from the original message.
// Reject a partial parse, e.g. "adoption 60% or 80%", a second currency or an invalid rate.
function parseDrivers(text: string, currency: string) {
  const normal = text.replace(/\b(?:to|should be|is now|will be|will now be)\b(?=\s*(?:[£€$]|\d|GBP|USD|CAD|AUD|EUR))/gi,
    word => 'is'.padEnd(word.length))
  const coverage: (DriverKey | undefined)[] = Array(text.length)
  const positions = new Map<string, number>()
  const values = new Map<DriverKey, OperationalFinding>()
  for (const finding of extractOperationalDrivers(normal, currency)) {
    const prior = values.get(finding.key)
    if (prior && prior.value !== finding.value) return { error: 'Conflicting figures for ' + labels[finding.key].toLowerCase() + '. Give one figure.' }
    const offset = normal.indexOf(finding.quote, positions.get(finding.quote) ?? 0)
    const end = offset + finding.quote.length
    if (offset < 0 || coverage.slice(offset, end).some(key => key && key !== finding.key))
      return { error: 'Give each driver its own figure, separated by a comma.' }
    positions.set(finding.quote, end)
    const suffix = text.slice(end)
    if (/^\s*(?:[–—-]\s*\d|thousand\b|million\b|billion\b)/i.test(suffix)
      || (/^\d|^[£€$]/.test(finding.quote) && /(?:[−–—-]\s*|\w)$/.test(text.slice(0, offset)))
      || (/\d$/.test(finding.quote) && /^(?:[a-z%]|\s*(?:per |\/|a month|a year|weekly|monthly|daily))/i.test(suffix))) {
      // A second match may cover the suffix, e.g. "hourly rate GBP 35 per hour".
      if (!/^(\s*(?:per\s*|\/\s*|an\s+)(?:hour|hr|h)\b)/i.test(suffix) || finding.key !== 'hourlyRate')
        return { error: 'Use one full amount per driver and check the units and time period.' }
    }
    coverage.fill(finding.key, offset, end)
    values.set(finding.key, { ...finding, quote: text.slice(offset, end) })
  }
  const unused = text.split('').map((char, i) => coverage[i] ? ' ' : char).join('')
  if (/\b(?:not|never|ignore|incorrect|wrong|disregard|except|instead|previously|formerly|don['’]t|withdrawn|superseded|no longer)\b/i.test(text))
    return { error: 'Give just the proposed figures, without negated or withdrawn estimates.' }
  if (/\d|[£€$%]|\b(?:GBP|USD|CAD|EUR|AUD)\b/i.test(unused) || !values.size)
    return { error: 'I could not match every figure. Use explicit units in ' + currency + ', for example “adoption 70%, annual recurring cost ' + currency + ' 1,200”.' }
  return { values }
}

// Preview and apply share the same pure calculation. Never accept numbers from a model or UI patch.
export function planFinance(current: Case, text: string) {
  const { title, currency, version } = current
  const preview: FinancialPreview = { title, currency, version, changes: [], warnings: [], canApply: false, summary: '' }
  const inputs: Record<string, unknown> = { ...current.valueDriverInputs }
  const next = { ...current, valueDriverInputs: inputs }
  const applied: OperationalFinding[] = []
  const result = { preview, next, applied }
  function stop(message: string) {
    preview.warnings.push(message)
    preview.summary = 'No financial changes proposed.'
    return result
  }

  if (excludedFromInvestment(current) || current.status === 'approved' || current.latestDecision === 'approve'
    || ['approve', 'reject', 'defer'].includes(current.portfolioDecision ?? '')
    || ['complete', 'archived'].includes(current.assessmentStatus ?? ''))
    return stop('Choose an active opportunity outside an approved, deferred or excluded decision.')
  if (investmentCurrency(currency) === 'unknown') return stop('Set the case currency before proposing changes.')
  if (text.length > 6000) return stop('Keep the source message within 6,000 characters.')
  const parsed = parseDrivers(text, currency)
  if (!parsed.values) return stop(parsed.error)

  const operational = readOperationalDrivers(inputs)
  const financial = readFinancialModel(inputs) ?? {
    annualRecurringCost: null, adoptionRate: null, benefitAllocation: null, monthsBeforeBenefits: null,
  }
  const before = calculateOpportunityValue(current)
  const format = formatDisputeValue
  let labourChanged = false
  for (const finding of parsed.values.values()) {
    const { key, value, quote, unit } = finding
    const saved = key === 'investmentRequiredBase' ? before.investmentRange.base
      : key in operational ? operational[key as keyof OperationalDrivers] : financial[key as keyof FinancialModel]
    if (saved === value) continue
    if ((unit === currency || unit === currency + '/year' || unit === currency + '/hour') &&
      (value >= 1e14 || Number(value.toFixed(2)) !== value))
      return stop('Enter amounts below 100 trillion with at most two decimal places.')
    if (key === 'investmentRequiredBase') next.investmentRequired = next.investmentRequiredBase = value
    else if (key in operational) {
      operational[key as keyof OperationalDrivers] = value
      labourChanged = true
    } else financial[key as keyof FinancialModel] = value
    applied.push(finding)
    preview.changes.push({ label: labels[key], before: format(saved, unit), after: format(value, unit), quote })
  }
  if (!applied.length) return stop('Those figures already match the saved assumptions.')
  inputs.financialModel = { ...record(inputs.financialModel), ...financial }
  if (labourChanged) {
    inputs.operationalDrivers = { ...record(inputs.operationalDrivers), ...operational }
    const { grossCashableBenefit: gross, releasedHours } = calculateOperationalValue(operational)
    const empty = inputs.useOperationalValue !== false && before.benefit == null && current.annualValue == null
      && current.annualHoursSaved == null && !current.valueFormula
    if (inputs.useOperationalValue === true || (empty && gross !== null)) {
      if ((gross ?? 0) >= 1e14 || (releasedHours ?? 0) >= 1e12)
        return stop('Calculated benefit or hours exceed the supported case range. Check the units.')
      inputs.useOperationalValue = true
      next.annualValue = next.annualValueBase = gross
      next.annualHoursSaved = releasedHours
      next.valueFormula = operationalFormula
      preview.warnings.push('The operating inputs calculate ' + format(releasedHours, 'hours/year') +
        ' released and a gross annual cash benefit of ' + format(gross, currency) + '.')
    } else if (!empty) preview.warnings.push('The manual benefit estimate stays unchanged. Link the drivers in Value to calculate it.')
    else preview.warnings.push('The operating inputs are incomplete. No annual benefit has been assumed.')
  }
  // Do not silently move or erase existing range endpoints.
  if (!operationalValueMatches(next)) return stop('The saved benefit and operating inputs disagree. Review the linked calculation in Value first.')
  const after = calculateOpportunityValue(next)
  for (const { low, base, high } of [after.benefitRange, after.investmentRange]) {
    if (base != null && ((low != null && base < low) || (high != null && base > high)))
      return stop('The new base falls outside the saved range. Review the low and high estimates in Value first.')
  }
  if ((after.paybackMonths ?? 0) >= 1e6) return stop('Calculated payback exceeds the supported case range. Check costs and benefits.')
  next.paybackMonths = after.paybackMonths
  if (current.valueValidated || current.status === 'validated')
    preview.warnings.push('Applying this change reopens the financial model for validation.')
  const missing = [
    ...(after.benefit == null ? ['annual benefit'] : []),
    ...(after.investmentRange.base == null ? ['initial investment'] : []),
    ...after.missingInputs.map(key => labels[key as DriverKey].toLowerCase()),
  ]
  if (missing.length) preview.warnings.push('The forecast still needs ' + missing.join(', ') + '.')
  if (current.valueDriverInputs?.benefitPool && applied.some(item => item.key === 'benefitAllocation'))
    preview.warnings.push('Review the total allocation across the shared benefit pool before validation.')
  preview.summary = 'First year net ' + format(before.netValue, currency) + ' → ' + format(after.netValue, currency)
    + '. Payback ' + format(before.paybackMonths, 'months') + ' → ' + format(after.paybackMonths, 'months') + '.'
  preview.canApply = true
  return result
}

async function readCase(db: Queryable, org: string, assessment: string, caseId: string, lock = false) {
  const row = (await db.query<Case>(
    `SELECT opportunity.title, opportunity.version, opportunity.status, opportunity.currency,
        a.status AS "assessmentStatus", opportunity.priority_band AS "priorityBand",
        ${latestDecisionSql} AS "latestDecision",
        (SELECT g.decision FROM assessment_governance_decisions g WHERE g.organisation_id=$1
         AND g.assessment_id=$2 AND g.opportunity_id IS NULL ORDER BY g.created_at DESC,g.id LIMIT 1) AS "portfolioDecision",
        annual_value::float8 AS "annualValue", annual_value_low::float8 AS "annualValueLow",
        annual_value_base::float8 AS "annualValueBase", annual_value_high::float8 AS "annualValueHigh",
        investment_required::float8 AS "investmentRequired", investment_required_low::float8 AS "investmentRequiredLow",
        investment_required_base::float8 AS "investmentRequiredBase", investment_required_high::float8 AS "investmentRequiredHigh",
        annual_hours_saved::float8 AS "annualHoursSaved", value_driver_inputs AS "valueDriverInputs",
        value_formula AS "valueFormula", value_validated AS "valueValidated",
        value_source AS "valueSource", value_source_metadata AS "valueSourceMetadata"
     FROM assessment_opportunities opportunity JOIN assessments a
       ON a.id=opportunity.assessment_id AND a.organisation_id=opportunity.organisation_id
     WHERE opportunity.organisation_id=$1 AND opportunity.assessment_id=$2 AND opportunity.id=$3` +
      (lock ? ' FOR UPDATE OF opportunity' : ''), [org, assessment, caseId])).rows[0]
  if (!row) throw new AppError(404, 'opportunity_not_found', 'Opportunity not found.')
  return row
}

export async function previewFinance(org: string, assessment: string, caseId: string, text: string): Promise<FinancialPreview> {
  return planFinance(await readCase(pool, org, assessment, caseId), text).preview
}

export async function applyFinance(
  org: string, assessment: string, userId: string, caseId: string, text: string,
  expectedVersion: number, client?: PoolClient,
): Promise<{ title: string; version: number; sourceId: string }> {
  if (!client) return withTransaction(db => applyFinance(org, assessment, userId, caseId, text, expectedVersion, db))
  await requireOrganisationRole(org, userId, ['owner', 'admin', 'consultant'], client)
  // Match the governance lock order and re-read the decision after any concurrent approval.
  await client.query('SELECT id FROM assessments WHERE organisation_id=$1 AND id=$2 FOR UPDATE', [org, assessment])
  const current = await readCase(client, org, assessment, caseId, true)
  const stale = () => new AppError(409, 'version_conflict', 'The opportunity changed. Review a fresh proposal.')
  if (current.version !== expectedVersion) throw stale()
  const { preview, next, applied } = planFinance(current, text)
  if (!preview.canApply) throw new AppError(409, 'finance_review_required', preview.warnings.join(' '))

  const title = 'Assessment assistant · ' + current.title + ' · v' + (expectedVersion + 1)
  const sourceId: string = (await client.query(
    `INSERT INTO source_artifacts
       (organisation_id, assessment_id, kind, title, contributor, content_hash, captured_at, excerpt, metadata, created_by, updated_by)
     VALUES ($1,$2,'interview',$3,(SELECT left(display_name,240) FROM users WHERE id=$4),$5,now(),$6,$7,$4,$4)
     RETURNING id`,
    [org, assessment, title, userId, stableInputHash(['assistant-finance', caseId, expectedVersion, text]),
      text.slice(0, 4000), { capturedText: text, sourceType: 'qa', channel: 'assistant', reviewRequired: true, opportunityId: caseId }],
  )).rows[0].id
  const validationId: string = (await client.query(
    `INSERT INTO assessment_validation_records
      (organisation_id, assessment_id, opportunity_id, subject_type, question, response, evidence_type,
       source_reference, source_artifact_id, created_by, updated_by, provenance)
     VALUES ($1,$2,$3,'opportunity','Can the financial assumptions be confirmed?',$4,'assumption',$5,$6,$7,$7,'consultant')
     RETURNING id`,
    [org, assessment, caseId, text, title, sourceId, userId],
  )).rows[0].id
  const link = { validationId, sourceArtifactId: sourceId, reference: title }
  const driverSources = { ...record(next.valueDriverInputs.driverSources) }
  for (const finding of applied) driverSources[finding.key] = { ...finding, ...link }
  const previous = current.valueSourceMetadata?.revisions
  const revision = {
    ...link, previousVersion: expectedVersion, previousSource: current.valueSource,
    reviewedBy: userId, reviewedAt: new Date().toISOString(), changes: preview.changes,
  }
  const metadata = { ...current.valueSourceMetadata, revisions: [...(Array.isArray(previous) ? previous : []), revision] }
  const updated = await client.query(
    `UPDATE assessment_opportunities SET value_driver_inputs=$5, annual_value=$6, annual_value_base=$7,
       annual_hours_saved=$8, value_formula=$9, investment_required=$10, investment_required_base=$11,
       payback_months=$12, value_source=$13, value_source_metadata=$14,
       value_validated=false, value_confidence='unvalidated',
       status=CASE WHEN status='validated' THEN 'review' ELSE status END,
       updated_by=$15, updated_at=now(), version=version+1
     WHERE organisation_id=$1 AND assessment_id=$2 AND id=$3 AND version=$4
       AND status NOT IN ('approved','archived','rejected') AND priority_band<>'do_not_pursue'
     RETURNING title, version`,
    [org, assessment, caseId, expectedVersion, { ...next.valueDriverInputs, driverSources },
      next.annualValue, next.annualValueBase, next.annualHoursSaved, next.valueFormula,
      next.investmentRequired, next.investmentRequiredBase, next.paybackMonths,
      evidenceReference(validationId, 1) + ' · ' + title, metadata, userId],
  )
  if (!updated.rowCount) throw stale()
  await client.query(
    `UPDATE assessment_staleness_dependencies SET stale_since=now()
     WHERE assessment_id=$1 AND depends_on_type='opportunity' AND depends_on_id=$2 AND stale_since IS NULL`,
    [assessment, caseId],
  )
  await client.query(
    `INSERT INTO audit_events(organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
     VALUES ($1,$2,'assistant.finance_applied','assessment_opportunity',$3,$4)`,
    [org, userId, caseId, { assessmentId: assessment, validationId, sourceArtifactId: sourceId,
      fromVersion: expectedVersion, fields: applied.map(item => item.key) }],
  )
  return { title: updated.rows[0].title, version: updated.rows[0].version, sourceId }
}
