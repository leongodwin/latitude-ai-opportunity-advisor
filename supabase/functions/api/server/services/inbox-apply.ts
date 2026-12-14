import type { PoolClient } from 'pg'
import type { Queryable } from '../db.ts'
import { draftModel, type AssessmentDraft, type DraftQuote, type IntakeSource } from '../lib/assessment-draft.ts'
import { AppError } from '../lib/errors.ts'
import { inboxMatch, newPassages, type InboxCase, type InboxMatch } from '../lib/inbox-matches.ts'
import { operationalFormula } from '../lib/opportunity-value.ts'
import { hashAcceleratorInput } from './accelerators.ts'
import { applyProcessPackBlueprintItem } from './launch-blueprints.ts'

interface Context {
  organisationId: string
  assessmentId: string
  userId: string
  origin?: 'assistant' | 'inbox'
}
type InboxSource = IntakeSource & { kind: string }

export const stale = () =>
  new AppError(
    409,
    'stale_source',
    'A source or case has changed. Refresh the assessment and review the new version.',
  )
export const sourceSQL = `SELECT id,version,title,kind,COALESCE(metadata->>'capturedText',excerpt) AS text
  FROM source_artifacts WHERE organisation_id=$1 AND assessment_id=$2 AND status='active'`

export const templateFor = (item: AssessmentDraft) => 'inbox-' +
  hashAcceleratorInput([item.area, item.process, item.title].map((x) => x.trim().toLowerCase())).slice(0, 28)

export async function matchingCases(client: Queryable, organisationId: string, assessmentId: string,
  templates: string[], lock = false) {
  if (!templates.length) return []
  return (await client.query<InboxCase>(
    `SELECT o.id, o.version, o.title, o.currency, d.template_id AS template,
      o.annual_value_base::float8 AS "annualValueBase", o.investment_required_base::float8 AS "investmentRequiredBase",
      o.investment_required::float8 AS "investmentRequired", o.value_driver_inputs AS "valueDriverInputs",
      ARRAY(SELECT v.response FROM assessment_validation_records v
        WHERE v.opportunity_id=o.id AND v.assessment_id=o.assessment_id AND v.organisation_id=o.organisation_id
        AND v.subject_type<>'decision' AND v.response IS NOT NULL) AS responses
    FROM assessment_opportunities o JOIN assessment_discovery_items d ON d.id=o.discovery_item_id
      AND d.assessment_id=o.assessment_id AND d.organisation_id=o.organisation_id
    WHERE o.organisation_id=$1 AND o.assessment_id=$2 AND d.template_id=ANY($3::text[])
      AND o.status NOT IN ('archived','rejected')` + (lock ? ' FOR UPDATE OF o' : ''),
    [organisationId, assessmentId, templates],
  )).rows
}

export async function recordPassages(
  client: PoolClient, context: Context, id: string, question: string, quotes: DraftQuote[],
  sources: InboxSource[], targetVersion?: number,
) {
  const { organisationId, assessmentId, userId, origin = 'inbox' } = context
  for (const q of quotes) {
    const source = sources.find(s => s.id === q.id && s.version === q.version)
    if (!source || !source.text.includes(q.quote)) throw stale()
    await client.query(
      `INSERT INTO assessment_validation_records
    (organisation_id,assessment_id,opportunity_id,subject_type,question,response,evidence_type,source_reference,source_artifact_id,provenance,created_by,updated_by)
    VALUES ($1,$2,$3,'opportunity',$4,$5,$6,$7,$8,$10,$9,$9)`,
      [
        organisationId,
        assessmentId,
        id,
        question,
        q.quote,
        ['document', 'interview', 'workshop', 'data_extract'].includes(source.kind)
          ? source.kind
          : 'other',
        source.title,
        source.id,
        userId,
        origin === 'assistant' ? 'consultant' : 'organisation',
      ],
    )
  }
  await client.query(
    `INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
  VALUES ($1,$2,$5,'opportunity',$3,$4)`,
    [organisationId, userId, id, {
      origin,
      sourceIds: quotes.map((q) => q.id),
      sources: quotes.map(({ id, version }) => ({ id, version })),
      caseVersion: targetVersion,
    }, origin + (targetVersion ? '.evidence_linked' : '.draft_applied')],
  )
}

// Inbox review and assistant review share one write path. Both callers supply a
// transaction, so a failed quote, source or case check rolls back the whole batch.
export async function applyInboxDrafts(
  client: PoolClient, context: Context,
  drafts: (AssessmentDraft & { linkTo?: { id: string; version: number } })[],
) {
  const { organisationId, assessmentId, userId, origin = 'inbox' } = context
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [assessmentId])
  const sources = (
    await client.query<InboxSource>(sourceSQL + ' AND id=ANY($3::uuid[]) FOR SHARE', [
      organisationId,
      assessmentId,
      drafts.flatMap((d) => d.quotes.map((q) => q.id)),
    ])
  ).rows
  const ids: string[] = []
  const linkedIds: string[] = []
  const appliedIndexes: number[] = []
  const matches: Record<number, InboxMatch> = {}
  let addedQuotes = 0
  for (const [index, item] of drafts.entries()) {
    for (const q of item.quotes) {
      if (!sources.some((s) => s.id === q.id && s.version === q.version && s.text.includes(q.quote)))
        throw stale()
    }
    const template = templateFor(item)
    const [target] = await matchingCases(client, organisationId, assessmentId, [template], true)
    if (item.linkTo && (!target || item.linkTo.id !== target.id || item.linkTo.version !== target.version))
      throw stale()
    const quotes = newPassages(item.quotes, target?.responses)
    if (target && (!item.linkTo || !quotes.length)) {
      matches[index] = inboxMatch(item, target)
      continue
    }
    let id: string
    if (target) {
      id = target.id
      linkedIds.push(id)
    } else {
      const existing = await client.query(
        `SELECT id FROM assessment_discovery_items WHERE assessment_id=$1 AND template_id=$2 AND organisation_id=$3`,
        [assessmentId, template, organisationId],
      )
      if (existing.rowCount) continue
      const processId = await applyProcessPackBlueprintItem(client, {
        ...context,
        proposal: {
          proposedChanges: {
            functionName: item.area,
            functionDescription: 'Proposed from supplied evidence',
            processName: item.process,
            processDescription: item.problem,
            activities: item.activities.map((name) => ({
              name,
              description: 'Proposed step for process owner review',
            })),
            systems: [],
            controls: [],
            evidencePrompts: [],
          },
        },
      })
      const area = 'area-' + hashAcceleratorInput(item.area).slice(0, 24)
      const role = 'role-' + hashAcceleratorInput([item.area, item.role]).slice(0, 24)
      for (const [kind, key, label] of [
        ['function', area, item.area],
        ['role', role, item.role],
        ['use_case', template, item.title],
      ]) {
        await client.query(
          `INSERT INTO assessment_discovery_items (organisation_id,assessment_id,template_id,kind,function_id,role_id,name,
        description,pattern,suggested_question,created_by,updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
        ON CONFLICT(assessment_id,template_id) DO NOTHING`,
          [
            organisationId,
            assessmentId,
            key,
            kind,
            area,
            kind === 'function' ? area : role,
            label,
            kind === 'use_case' ? item.problem : 'Proposed from supplied evidence',
            item.process,
            item.question,
            userId,
          ],
        )
      }
      const model = draftModel(item)
      const linked =
        model.inputs.operationalDrivers.annualVolume !== null ||
        model.inputs.operationalDrivers.minutesPerItem !== null
      const created = await client.query(
        `INSERT INTO assessment_opportunities
      (organisation_id,assessment_id,discovery_item_id,process_knowledge_id,title,description,desired_outcome,currency,
      value_driver_inputs,investment_required_base,annual_hours_saved,annual_value_base,value_source,next_step,provenance,created_by,updated_by,annual_value,value_formula)
      SELECT $1,$2,id,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15,$11,$17 FROM assessment_discovery_items
      WHERE organisation_id=$1 AND assessment_id=$2 AND template_id=$16 RETURNING id`,
        [
          organisationId,
          assessmentId,
          processId,
          item.title,
          item.problem,
          item.outcome,
          item.currency,
          { ...model.inputs, useOperationalValue: linked },
          model.investment,
          model.calculated.releasedHours,
          model.calculated.grossCashableBenefit,
          sources
            .filter((s) => item.quotes.some((q) => q.id === s.id))
            .map((s) => s.title)
            .join(' · ')
            .slice(0, 1000),
          item.question,
          { origin, activitySequence: item.activities, quotes: item.quotes, conflicts: model.conflicts, reviewRequired: true },
          userId,
          template,
          linked ? operationalFormula : '',
        ],
      )
      id = created.rows[0].id
      ids.push(id)
    }
    appliedIndexes.push(index)
    addedQuotes += quotes.length
    await recordPassages(client, context, id, item.question, quotes, sources, target?.version)
  }
  if (appliedIndexes.length)
    await client.query('UPDATE assessments SET updated_at=now(), version=version+1 WHERE id=$1 AND organisation_id=$2', [
      assessmentId, organisationId,
    ])
  return { ids, linkedIds, addedQuotes, appliedIndexes, matches, skipped: drafts.length - appliedIndexes.length }
}
