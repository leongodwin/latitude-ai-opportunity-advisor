import { Router, type Request } from 'express'
import { z } from 'zod'
import { pool, withTransaction, type Queryable } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { intentFor, messageModes, type AssistantReply, type AssistantTurn } from '../lib/assistant.ts'
import { authenticate } from '../middleware/auth.ts'
import type { AuthenticatedRequest } from '../types.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import { requireAssessment } from '../services/tenancy.ts'
import { loadReportEvidence } from '../services/report-jobs.ts'
import { openRouterStatus } from '../services/openrouter.ts'
import { answerFromEvidence } from '../services/assistant-dialogue.ts'
import { previewCapture, applyCapture } from '../services/assistant-capture.ts'
import { previewFinance, applyFinance } from '../services/assistant-finance.ts'

export const assistantRouter = Router()
const base = '/organisations/:organisationId/assessments/:assessmentId/assistant'
const uuid = z.string().uuid()
const message = z.strictObject({
  text: z.string().trim().min(1).max(6000),
  requestId: uuid,
  caseId: uuid.optional(),
  mode: z.enum(messageModes).default('auto'),
  ai: z.boolean().default(false),
})
const action = z.strictObject({
  action: z.enum(['apply', 'dismiss']),
  selection: z.array(z.number().int().nonnegative()).max(100).default([]),
})
const missing = () => new AppError(404, 'assistant_missing', 'This case or suggestion is no longer available.')
const conflict = () => new AppError(409, 'assistant_changed', 'This suggestion has changed. Reopen the assistant and request a fresh preview.')
async function scope(req: Request, db: Queryable = pool) {
  const org = uuid.parse(req.params.organisationId)
  const assessment = uuid.parse(req.params.assessmentId)
  const user = (req as AuthenticatedRequest).auth.user.id
  await requireOrganisationRole(org, user, ['owner', 'admin', 'consultant'], db)
  const data = await requireAssessment(org, assessment, db)
  if (data.status === 'archived') throw new AppError(409, 'archived', 'The assistant is unavailable on archived assessments.')
  return [org, assessment, user] as const
}
type Scope = Awaited<ReturnType<typeof scope>>
const fields = 'id, case_id AS "caseId", question, reply, outcome, created_at AS "createdAt"'
const readTurns = `SELECT ${fields} FROM assessment_assistant_turns
  WHERE organisation_id=$1 AND assessment_id=$2 AND user_id=$3`

async function history(ids: Scope, db: Queryable = pool) {
  return (await db.query<AssistantTurn>(readTurns + ' ORDER BY created_at DESC, id DESC LIMIT 40', ids)).rows.reverse()
}

async function replay(ids: Scope, input: z.infer<typeof message>) {
  const turn = (await pool.query<AssistantTurn>(readTurns + ' AND request_id=$4', [...ids, input.requestId])).rows[0]
  if (turn && (turn.question !== input.text || turn.caseId !== (input.caseId ?? null))) throw conflict()
  return turn
}

assistantRouter.get(base, authenticate, asyncHandler(async (req, res) => {
  const ids = await scope(req)
  const [org, assessment] = ids
  const cases = (await pool.query<{id: string; title: string}>(
    "SELECT id, title FROM assessment_opportunities WHERE organisation_id=$1 AND assessment_id=$2 AND status NOT IN ('archived','rejected') ORDER BY title, id",
    [org, assessment],
  )).rows
  const aiAvailable = openRouterStatus().configured && Boolean((await pool.query(
    "SELECT 1 FROM integration_connections WHERE organisation_id=$1 AND provider='openrouter' AND status='active'", [org],
  )).rowCount)
  res.set('Cache-Control', 'private, no-store').json({ turns: await history(ids), cases, aiAvailable })
}))

async function compose(ids: Scope, input: z.infer<typeof message>): Promise<AssistantReply> {
  const [org, assessment] = ids
  const { text, caseId, mode, ai } = input
  const intent = intentFor(text, mode, !!caseId)
  if (intent === 'capture') {
    const preview = await previewCapture(org, assessment, text, caseId)
    const last = caseId ? (await history(ids)).at(-1) : undefined
    const prompt = last?.reply.intent === 'interview' && last.caseId === caseId ? last.reply.text
      : caseId && last?.outcome?.caseIds.includes(caseId) ? last.outcome.nextQuestion : undefined
    const interviewQuestion = prompt?.split('\n').find(line => line.includes('?'))?.slice(0, 1000)
    return { intent, text: preview.summary, interviewQuestion, citations: [], followUps: [], proposal: { kind: intent, ...preview } }
  }
  if (intent === 'finance') {
    if (!caseId) return { intent, text: 'Select an opportunity above and resend the figures to preview the model changes.', citations: [], followUps: [] }
    const preview = await previewFinance(org, assessment, caseId, text)
    return { intent, text: preview.summary, citations: [], followUps: [], proposal: { kind: intent, ...preview } }
  }
  const { reportContext } = await withTransaction(db => loadReportEvidence(org, assessment, db))
  return answerFromEvidence(reportContext, intent, text, caseId, await history(ids), ai, org)
}

assistantRouter.post(base, authenticate, asyncHandler(async (req, res) => {
  const input = message.parse(req.body)
  const ids = await scope(req)
  const existing = await replay(ids, input)
  if (existing) { res.json(existing); return }
  const [org, assessment] = ids
  let caseTitle: string | undefined
  if (input.caseId) {
    const target = await pool.query<{title: string}>(
      'SELECT title FROM assessment_opportunities WHERE organisation_id=$1 AND assessment_id=$2 AND id=$3',
      [org, assessment, input.caseId],
    )
    if (!target.rowCount) throw missing()
    caseTitle = target.rows[0].title
  }
  const reply = { ...await compose(ids, input), caseTitle }
  const saved = await pool.query<AssistantTurn>(
    `INSERT INTO assessment_assistant_turns(organisation_id,assessment_id,user_id,request_id,case_id,question,reply)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (organisation_id,assessment_id,user_id,request_id) DO NOTHING RETURNING ${fields}`,
    [...ids, input.requestId, input.caseId ?? null, input.text, reply],
  )
  res.json(saved.rows[0] ?? await replay(ids, input))
}))

assistantRouter.post(base + '/:turnId/resolve', authenticate, asyncHandler(async (req, res) => {
  const { action: choice, selection } = action.parse(req.body)
  const turnId = uuid.parse(req.params.turnId)
  const result = await withTransaction(async db => {
    const ids = await scope(req, db)
    const [org, assessment, user] = ids
    // A single commit covers both the evidence and the receipt, including network retries.
    const turn = (await db.query<AssistantTurn>(readTurns + ' AND id=$4 FOR UPDATE', [...ids, turnId])).rows[0]
    if (!turn) throw missing()
    if (turn.outcome) {
      if ((choice === 'apply') !== (turn.outcome.status === 'applied')) throw conflict()
      return turn
    }
    const proposal = turn.reply.proposal
    if (!proposal?.canApply) throw conflict()
    let outcome: NonNullable<AssistantTurn['outcome']> = { status: 'dismissed', summary: 'Dismissed without changing the assessment.', caseIds: [] }
    if (choice === 'apply') {
      if (!turn.caseId && turn.reply.caseTitle !== undefined) throw missing()
      if (proposal.kind === 'finance') {
        if (!turn.caseId || selection.length) throw conflict()
        const saved = await applyFinance(org, assessment, user, turn.caseId, turn.question, proposal.version, db)
        outcome = { status: 'applied', summary: `Updated ${saved.title} to v${saved.version}. Review the linked evidence in Value.`, sourceId: saved.sourceId, caseIds: [turn.caseId] }
      } else {
        if (!selection.length || new Set(selection).size !== selection.length || selection.some(i => !proposal.items[i])) {
          throw new AppError(400, 'assistant_selection', 'Select at least one valid draft to apply.')
        }
        const saved = await applyCapture(org, assessment, user, turn.question, turn.caseId ?? undefined, proposal.version, selection, db, turn.reply.interviewQuestion)
        outcome = { status: 'applied', ...saved }
      }
      if (outcome.caseIds.length === 1) {
        const { reportContext } = await loadReportEvidence(org, assessment, db)
        outcome.nextQuestion = (await answerFromEvidence(reportContext, 'interview', '', outcome.caseIds[0], await history(ids, db), false, org)).text
      }
    }
    return (await db.query<AssistantTurn>(
      `UPDATE assessment_assistant_turns SET outcome=$2 WHERE id=$1 RETURNING ${fields}`, [turn.id, outcome],
    )).rows[0]
  })
  res.json(result)
}))
