import type { PoolClient } from 'pg'
import { pool, withTransaction, type Queryable } from '../db.ts'
import { draftFromSources, draftModel, type AssessmentDraft, type IntakeSource } from '../lib/assessment-draft.ts'
import { AppError } from '../lib/errors.ts'
import { newPassages } from '../lib/inbox-matches.ts'
import { hashAcceleratorInput } from './accelerators.ts'
import { requireOrganisationRole } from './authorisation.ts'
import { applyInboxDrafts, recordPassages, stale, templateFor } from './inbox-apply.ts'

export interface CapturePreview {
  version: number
  items: { title: string; detail: string; quote: string }[]
  summary: string
  canApply: boolean
}

interface LaunchConfig {
  intendedDecision?: string
  brief?: string
  targetOutcomes?: string[]
  scopeExclusions?: string[]
}

type Target = { id: string; version: number; title: string; duplicate: boolean }
type Source = IntakeSource & { kind: string; status: string }

function draftItem(draft: AssessmentDraft) {
  const model = draftModel(draft)
  const inputs = model.applied.map(({ key, unit, value }) => {
    const name = key.replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase())
    const amount = unit === 'fraction' ? (value * 100).toLocaleString('en-GB') + '%'
      : value.toLocaleString('en-GB') + ' ' + unit
    return name + ' ' + amount
  })
  return {
    title: draft.title,
    detail: [
      draft.area + ' · ' + draft.role + ' · ' + draft.currency,
      draft.activities.join(' → '),
      inputs.length ? 'Proposed inputs include ' + inputs.join(', ') + '.' : '',
      model.conflicts.length ? 'Conflicting inputs are left blank for review.' : '',
    ].filter(Boolean).join(' · '),
    quote: draft.quotes.map(q => q.quote).join('\n\n'),
  }
}

// The in-memory source is replaced with the actual artifact ID and version
// only after the consultant has reviewed and selected the proposed cases.
function inferDrafts(text: string, config: LaunchConfig) {
  const source = { id: 'preview', version: 1, title: 'Assessment assistant', text }
  // A chat message may mention two workflows in a single paragraph. Keep
  // follow-on measurements with the preceding workflow and never reassemble
  // quotations from fragments of the original message.
  const passages: IntakeSource[] = []
  let start = 0
  let currentTopic = ''
  for (const sentence of text.matchAll(/[^\n]+?(?:(?<=[.!?;])(?=\s)|(?=\n)|$)/g)) {
    const topic = draftFromSources([{ ...source, text: sentence[0] }], '', []).map(draft => draft.process).join('|')
    if ((currentTopic && topic && currentTopic !== topic) || sentence[0].trim().endsWith('?')) {
      passages.push({ ...source, text: text.slice(start, sentence.index) })
      start = sentence.index! + (topic ? 0 : sentence[0].length)
      currentTopic = ''
    }
    currentTopic ||= topic
  }
  passages.push({ ...source, text: text.slice(start) })
  const goal = [config.intendedDecision, config.brief, ...(config.targetOutcomes ?? [])].filter(Boolean).join(' · ')
  const exclusions = config.scopeExclusions ?? []
  const drafts = draftFromSources(passages, goal, exclusions).map(draft => ({
    ...draft, quotes: newPassages(draft.quotes),
  }))
  const excluded = !drafts.length && exclusions.length > 0 && (
    draftFromSources(passages, goal, []).length > 0 ||
    exclusions.some(value => value.trim().length > 2 && text.toLowerCase().includes(value.trim().toLowerCase()))
  )
  return { drafts, excluded }
}

async function capturePlan(
  db: Queryable, organisationId: string, assessmentId: string, text: string, caseId?: string, lock = false,
) {
  if (text.trim().length < 2 || text.length > 6000 || text.includes('\0'))
    throw new AppError(400, 'invalid_capture', 'Enter between 2 and 6,000 characters of evidence.')
  const scope = [organisationId, assessmentId]
  const [assessment] = (await db.query<{ version: number; config: LaunchConfig }>(
    `SELECT version,launch_config AS config FROM assessments
     WHERE organisation_id=$1 AND id=$2 AND status<>'archived'` + (lock ? ' FOR UPDATE' : ''), scope,
  )).rows
  if (!assessment) throw new AppError(404, 'assessment_not_found', 'Active assessment not found.')

  let target: Target | undefined
  if (caseId) {
    target = (await db.query<Target>(
      `SELECT o.id,o.version,o.title,EXISTS (
         SELECT 1 FROM assessment_validation_records v WHERE v.organisation_id=$1 AND v.assessment_id=$2
         AND v.opportunity_id=o.id AND v.subject_type<>'decision'
         AND btrim(regexp_replace(v.response,'[[:space:]]+',' ','g'))=$4
       ) AS duplicate FROM assessment_opportunities o
       WHERE o.organisation_id=$1 AND o.assessment_id=$2 AND o.id=$3 AND o.status NOT IN ('archived','rejected')`
        + (lock ? ' FOR UPDATE OF o' : ''),
      [...scope, caseId, text.trim().replace(/\s+/g, ' ')],
    )).rows[0]
    if (!target) throw new AppError(404, 'case_not_found', 'Active case not found in this assessment.')
  }

  // Identical messages may be linked across cases without creating another source.
  const hash = hashAcceleratorInput(['assistant-capture', text])
  const source = (await db.query<Source>(
    `SELECT id,version,title,kind,status,metadata->>'capturedText' AS text FROM source_artifacts
     WHERE organisation_id=$1 AND assessment_id=$2 AND content_hash=$3` + (lock ? ' FOR SHARE' : ''),
    [...scope, hash],
  )).rows[0]
  const { drafts: candidates, excluded } = target ? { drafts: [], excluded: false } : inferDrafts(text, assessment.config)
  // Include inactive discovery templates. The inbox never recreates dismissed
  // use cases or silently attaches more evidence to a previously reviewed case.
  const existing = !candidates.length ? [] : (await db.query<{ template: string; title: string }>(
    `SELECT d.template_id AS template,o.title FROM assessment_discovery_items d
     LEFT JOIN assessment_opportunities o ON o.discovery_item_id=d.id
       AND o.organisation_id=d.organisation_id AND o.assessment_id=d.assessment_id
     WHERE d.organisation_id=$1 AND d.assessment_id=$2
       AND (d.template_id=ANY($3::text[]) OR lower(btrim(o.title))=ANY($4::text[]))`,
    [...scope, candidates.map(templateFor), candidates.map(d => d.title.toLowerCase())],
  )).rows
  const drafts = candidates.filter(d => !existing.some(row =>
    row.template === templateFor(d) || row.title?.trim().toLowerCase() === d.title.toLowerCase()))
  const items = target ? [{
    title: target.title,
    detail: 'Link this answer as unverified evidence for review. Existing values and decisions stay unchanged.',
    quote: text,
  }] : drafts.map(draftItem)

  // Bind selection indexes to the precise ordered plan as well as the row
  // versions. Discovery and evidence writes need not bump assessment.version.
  const version = Number.parseInt(hashAcceleratorInput([
    scope, assessment.version, hash, source?.id, source?.version, target, drafts, items,
  ]).slice(0, 12), 16) + 1
  function plan(summary: string, canApply: boolean) {
    const preview: CapturePreview = { version, items: canApply ? items : [], summary, canApply }
    return { preview, drafts, source, target, hash }
  }
  if (source && (source.status !== 'active' || source.text !== text))
    return plan('The original source was archived or changed. Review it in the evidence inbox.', false)
  if (target?.duplicate) return plan('This answer is already linked to the selected case.', false)
  if (target) return plan('Review the answer before linking it to this case.', true)
  if (excluded) return plan('This note falls outside the assessment scope.', false)
  if (candidates.length && !drafts.length)
    return plan('These cases already exist. Select a specific case to link new evidence.', false)
  if (!drafts.length) {
    if (source) return plan('This note is already in the evidence inbox.', false)
    if (text.trim().endsWith('?')) return plan('Provide an observation or an answer to save as evidence.', false)
    items.push({ title: 'Save a source in the evidence inbox', detail: 'Keep this note for review without creating a case.', quote: text })
    return plan('I could not identify a process with confidence. You can still keep the original note.', true)
  }
  return plan('Review the proposed cases and inputs. The complete message will be saved as a source.' +
    (drafts.length < candidates.length ? ' Existing cases are omitted.' : ''), true)
}

export async function previewCapture(
  organisationId: string, assessmentId: string, text: string, caseId?: string, db: Queryable = pool,
) {
  return (await capturePlan(db, organisationId, assessmentId, text, caseId)).preview
}

export async function applyCapture(
  organisationId: string, assessmentId: string, userId: string, text: string, caseId: string | undefined,
  expectedVersion: number, selection: number[], transaction?: PoolClient, question?: string,
) {
  const apply = async (client: PoolClient) => {
    await requireOrganisationRole(organisationId, userId, ['owner', 'admin', 'consultant'], client)
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [assessmentId])
    const { preview, drafts, source, target, hash } =
      await capturePlan(client, organisationId, assessmentId, text, caseId, true)
    if (!preview.canApply || preview.version !== expectedVersion) throw stale()
    if (!selection.length || new Set(selection).size !== selection.length ||
        selection.some(i => !Number.isInteger(i) || !preview.items[i]))
      throw new AppError(400, 'invalid_selection', 'Select one or more of the proposed changes.')

    const saved = source ?? (await client.query<Source>(
      `INSERT INTO source_artifacts
       (organisation_id,assessment_id,kind,title,content_hash,excerpt,metadata,created_by,updated_by,contributor,captured_at)
       VALUES ($1,$2,'interview',$3,$4,$5,$6,$7,$7,(SELECT left(display_name,240) FROM users WHERE id=$7),now())
       RETURNING id,version,title,kind,status,metadata->>'capturedText' AS text`,
      [organisationId, assessmentId, 'Assessment assistant · ' + (target?.title ?? (drafts.length ? 'Discovery notes' : 'Interview note')),
        hash, text.slice(0, 4000), { capturedText: text, sourceType: 'qa', channel: 'assistant', reviewRequired: true }, userId],
    )).rows[0]
    if (!source) await client.query(
      `INSERT INTO audit_events (organisation_id,actor_user_id,action,entity_type,entity_id)
       VALUES ($1,$2,'assistant.captured','source_artifact',$3)`, [organisationId, userId, saved.id],
    )
    const context = { organisationId, assessmentId, userId, origin: 'assistant' as const }
    const reference = { id: saved.id, version: saved.version }
    if (drafts.length) {
      const selected = selection.map(index => ({
        ...drafts[index],
        quotes: drafts[index].quotes.map(({ quote }) => ({ ...reference, quote })),
      }))
      const { ids } = await applyInboxDrafts(client, context, selected)
      if (ids.length !== selected.length) throw stale()
      return { caseIds: ids, sourceId: saved.id, summary: ids.length === 1
        ? 'Created one draft case with evidence for review.'
        : `Created ${ids.length} draft cases with evidence for review.` }
    }
    if (target) await recordPassages(client, context, target.id, question?.trim().slice(0, 1000) || 'What evidence supports this case?',
      [{ ...reference, quote: text }], [saved], target.version)
    await client.query(
      'UPDATE assessments SET version=version+1,updated_at=now() WHERE organisation_id=$1 AND id=$2',
      [organisationId, assessmentId],
    )
    return { caseIds: target ? [target.id] : [], sourceId: saved.id, summary: target
      ? 'Linked the answer for review. Existing values and decisions are unchanged.'
      : 'Saved the note in the evidence inbox for review.' }
  }
  return transaction ? apply(transaction) : withTransaction(apply)
}
