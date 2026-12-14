import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { asyncHandler } from '../lib/http.ts'
import { authenticate } from '../middleware/auth.ts'
import { requireOrganisationRole } from '../services/authorisation.ts'
import { cancelReportJob, createReportJob, listReportJobs, retryReportJob } from '../services/report-jobs.ts'
import { requireAssessment } from '../services/tenancy.ts'
import { freshReport, refreshWorkingPack } from '../services/working-pack.ts'
import { exportFileName, type ExportPack } from '../lib/export-pack.ts'
import { buildPackExport, exportSchema } from '../services/pack-export.ts'
import type { AuthenticatedRequest } from '../types.ts'

const router = Router()
const uuidSchema = z.string().uuid()
const generateSchema = z.object({
  assessmentId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  focus: z
    .string()
    .trim()
    .max(1000)
    .default('Create an executive assessment summary with priorities, risks, and material next questions.'),
  idempotencyKey: z.string().trim().min(8).max(240),
})
const updateSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    status: z.enum(['draft', 'final']).optional(),
    sections: z
      .object({ executiveSummary: z.string().trim().min(1).max(12000) })
      .strict()
      .optional(),
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    (value) => value.title !== undefined || value.status !== undefined || value.sections !== undefined,
    { message: 'At least one report field must be updated' },
  )
const reportLimiter = rateLimit({
  windowMs: 60_000,
  limit: 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})

router.use(authenticate)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/reports/refresh',
  asyncHandler(async (request, response) => {
    const auth = (request as AuthenticatedRequest).auth
    response.json(
      await refreshWorkingPack(
        uuidSchema.parse(request.params.organisationId),
        uuidSchema.parse(request.params.assessmentId),
        auth.user.id,
      ),
    )
  }),
)

router.post(
  '/organisations/:organisationId/reports/:reportId/export',
  rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }),
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const reportId = uuidSchema.parse(request.params.reportId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
      'participant',
      'viewer',
    ])
    const input = exportSchema.parse(request.body)
    const { format } = input
    const record = (
      await pool.query(
        `SELECT report.*,organisation.name AS client, ${freshReport} AS fresh
      FROM report_snapshots report JOIN organisations organisation ON organisation.id=report.organisation_id
      JOIN assessments assessment ON assessment.id=report.assessment_id AND assessment.organisation_id=$2
      WHERE report.id=$1 AND report.organisation_id=$2`,
        [reportId, organisationId],
      )
    ).rows[0]
    if (!record) throw new AppError(404, 'report_not_found', 'Report not found')
    if (record.version !== input.expectedVersion)
      throw new AppError(409, 'version_conflict', 'Refresh this report before exporting.')
    const context = record.sections.reportContext
    if (
      !context?.valueRanges ||
      !context.evidenceAppendix ||
      !context.roadmapSummary ||
      !context.solutionDetail ||
      !record.sections.decisionPack
    ) {
      throw new AppError(
        409,
        'report_missing_context',
        'Generate a current report to export this older snapshot.',
      )
    }
    const pack: ExportPack = {
      title: record.title,
      client: input.client ?? context.baseline.name ?? record.client,
      accent: input.accent.slice(1),
      id: record.id,
      sections: record.sections,
      context,
      status: [
        record.status.toUpperCase(),
        !record.fresh && 'STALE',
        record.sections.reviewNarrative && 'REVIEW TEXT',
      ]
        .filter(Boolean)
        .join(' · '),
      version: record.version,
      date: record.updated_at.toISOString().slice(0, 10),
    }
    const buffer = await buildPackExport(pack, input)
    await pool.query(
      `INSERT INTO audit_events(organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
      VALUES ($1,$2,'report.exported','report',$3,$4::jsonb)`,
      [
        organisationId,
        auth.user.id,
        reportId,
        JSON.stringify({
          format, version: record.version, status: pack.status,
          ...(input.format === 'zip' && { formats: input.formats }),
        }),
      ],
    )
    response
      .set('Cache-Control', 'private, no-store')
      .attachment(exportFileName(format, pack))
      .send(buffer)
  }),
)

router.get(
  '/organisations/:organisationId/reports',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
      'participant',
      'viewer',
    ])
    const reports = await pool.query(
      `SELECT
         report.id, report.assessment_id AS "assessmentId",
         assessment.name AS "assessmentName", report.title, report.status,
         report.sections, report.source_version AS "sourceVersion",
         report.profile_version AS "profileVersion",
         report.source_updated_at AS "sourceUpdatedAt",
         report.model, report.version, report.created_at AS "createdAt",
         report.updated_at AS "updatedAt",
         organisation.profile_version AS "currentProfileVersion",
         GREATEST(assessment.updated_at, organisation.updated_at) AS "currentSourceUpdatedAt",
         ${freshReport} AS "isFresh",
         COALESCE(author.display_name, 'Former member') AS "generatedBy"
       FROM report_snapshots report
       JOIN assessments assessment ON assessment.id = report.assessment_id
       JOIN organisations organisation ON organisation.id = report.organisation_id
       LEFT JOIN users author ON author.id = report.generated_by
       WHERE report.organisation_id = $1
         AND ($2::uuid IS NULL OR report.assessment_id=$2)
       ORDER BY report.updated_at DESC, report.id
       LIMIT 100`,
      [organisationId, uuidSchema.optional().parse(request.query.assessmentId) ?? null],
    )
    response.json({ reports: reports.rows })
  }),
)

router.post(
  '/organisations/:organisationId/reports',
  reportLimiter,
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const input = generateSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, ['owner', 'admin', 'consultant'])
    await requireAssessment(organisationId, input.assessmentId)
    const job = await createReportJob({
      organisationId,
      assessmentId: input.assessmentId,
      title: input.title,
      focus: input.focus,
      idempotencyKey: input.idempotencyKey,
      requestedBy: auth.user.id,
    })
    response.status(202).json({ job })
  }),
)

router.get(
  '/organisations/:organisationId/assessments/:assessmentId/report-jobs',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner',
      'admin',
      'consultant',
      'participant',
      'viewer',
    ])
    await requireAssessment(organisationId, assessmentId)
    response.json({ jobs: await listReportJobs(organisationId, assessmentId) })
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/report-jobs/:runId/cancel',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const runId = uuidSchema.parse(request.params.runId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, ['owner', 'admin', 'consultant'])
    await requireAssessment(organisationId, assessmentId)
    const job = await cancelReportJob(runId, organisationId, assessmentId)
    if (!job) {
      throw new AppError(404, 'report_job_not_found', 'Report job not found')
    }
    await pool.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'report.job_cancelled', 'accelerator_run', $3, $4::jsonb)`,
      [organisationId, auth.user.id, job.id, JSON.stringify({ assessmentId })],
    )
    response.json({ job })
  }),
)

router.post(
  '/organisations/:organisationId/assessments/:assessmentId/report-jobs/:runId/retry',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const assessmentId = uuidSchema.parse(request.params.assessmentId)
    const runId = uuidSchema.parse(request.params.runId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, ['owner', 'admin', 'consultant'])
    await requireAssessment(organisationId, assessmentId)
    const job = await retryReportJob(runId, organisationId, assessmentId, auth.user.id)
    if (!job) {
      throw new AppError(404, 'report_job_not_found', 'Report job not found')
    }
    await pool.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'report.job_retried', 'accelerator_run', $3, $4::jsonb)`,
      [organisationId, auth.user.id, job.id, JSON.stringify({ assessmentId })],
    )
    response.json({ job })
  }),
)

router.patch(
  '/organisations/:organisationId/reports/:reportId',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const reportId = uuidSchema.parse(request.params.reportId)
    const input = updateSchema.parse(request.body)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, ['owner', 'admin', 'consultant'])
    const updated = await pool.query(
      `UPDATE report_snapshots report
       SET title = COALESCE($1, report.title),
           status = COALESCE($2, report.status),
           sections = CASE WHEN $3::text IS NOT NULL THEN report.sections || $3::jsonb
             || '{"narrativeEdited":true,"reviewNarrative":false}'::jsonb ELSE report.sections END,
           version = report.version + 1, updated_at = clock_timestamp()
       FROM assessments assessment JOIN organisations organisation ON organisation.id=assessment.organisation_id
       WHERE report.id = $4 AND report.organisation_id = $5 AND report.version = $6
         AND report.assessment_id=assessment.id AND report.status='draft'
         AND ($2::text IS DISTINCT FROM 'final' OR (${freshReport}
           AND (report.sections->>'reviewNarrative' IS DISTINCT FROM 'true' OR $3::text IS NOT NULL)))
       RETURNING
         report.id, report.assessment_id AS "assessmentId", report.title, report.status, report.sections,
         report.source_version AS "sourceVersion", report.profile_version AS "profileVersion",
         report.source_updated_at AS "sourceUpdatedAt", report.model, report.version,
         report.created_at AS "createdAt", report.updated_at AS "updatedAt"`,
      [
        input.title ?? null,
        input.status ?? null,
        input.sections ? JSON.stringify(input.sections) : null,
        reportId,
        organisationId,
        input.expectedVersion,
      ],
    )
    if (!updated.rowCount) {
      const current = (
        await pool.query(
          `SELECT report.status, report.sections->>'reviewNarrative' AS review,
        ${freshReport} AS fresh FROM report_snapshots report
        JOIN assessments assessment ON report.assessment_id=assessment.id
        JOIN organisations organisation ON organisation.id=report.organisation_id
        WHERE report.id=$1 AND report.organisation_id=$2`,
          [reportId, organisationId],
        )
      ).rows[0]
      if (!current) throw new AppError(404, 'report_not_found', 'Report not found')
      if (current.status === 'final') throw new AppError(409, 'report_final', 'Final reports are locked.')
      if (!current.fresh)
        throw new AppError(409, 'report_stale', 'Refresh the evidence before marking this report final.')
      if (current.review === 'true' && input.status === 'final')
        throw new AppError(
          409,
          'review_narrative',
          'Review and save the retained narrative before finalising.',
        )
      throw new AppError(
        409,
        'version_conflict',
        'This report changed elsewhere. Refresh before saving again.',
      )
    }
    response.json({ report: updated.rows[0] })
  }),
)

export const reportRouter = router
