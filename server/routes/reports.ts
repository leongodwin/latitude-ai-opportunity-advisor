import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool } from '../db'
import { AppError } from '../lib/errors'
import { asyncHandler } from '../lib/http'
import { authenticate } from '../middleware/auth'
import { requireOrganisationRole } from '../services/authorisation'
import {
  cancelReportJob,
  createReportJob,
  listReportJobs,
  retryReportJob,
} from '../services/report-jobs'
import { requireAssessment } from '../services/tenancy'
import type { AuthenticatedRequest } from '../types'

const router = Router()
const uuidSchema = z.string().uuid()
const generateSchema = z.object({
  assessmentId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  focus: z.string().trim().max(1000).default(
    'Create an executive assessment summary with priorities, risks, and material next questions.',
  ),
  idempotencyKey: z.string().trim().min(8).max(240),
})
const updateSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  status: z.enum(['draft', 'final']).optional(),
  sections: z.record(z.string(), z.unknown()).optional(),
  expectedVersion: z.number().int().positive(),
}).refine(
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

router.get(
  '/organisations/:organisationId/reports',
  asyncHandler(async (request, response) => {
    const organisationId = uuidSchema.parse(request.params.organisationId)
    const auth = (request as AuthenticatedRequest).auth
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant', 'participant', 'viewer',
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
         (report.source_version = assessment.version
           AND report.profile_version = organisation.profile_version
           AND report.source_updated_at >= GREATEST(assessment.updated_at, organisation.updated_at) - INTERVAL '1 millisecond') AS "isFresh",
         COALESCE(author.display_name, 'Former member') AS "generatedBy"
       FROM report_snapshots report
       JOIN assessments assessment ON assessment.id = report.assessment_id
       JOIN organisations organisation ON organisation.id = report.organisation_id
       LEFT JOIN users author ON author.id = report.generated_by
       WHERE report.organisation_id = $1
       ORDER BY report.created_at DESC
       LIMIT 100`,
      [organisationId],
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
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant',
    ])
    await requireAssessment(
      organisationId,
      input.assessmentId,
    )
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
      'owner', 'admin', 'consultant', 'participant', 'viewer',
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
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant',
    ])
    await requireAssessment(organisationId, assessmentId)
<<<<<<< HEAD
    const job = await cancelReportJob(runId, organisationId, assessmentId)
    if (!job) {
=======
    const job = await cancelReportJob(runId)
    if (!job || job.organisationId !== organisationId || job.assessmentId !== assessmentId) {
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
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
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant',
    ])
    await requireAssessment(organisationId, assessmentId)
<<<<<<< HEAD
    const job = await retryReportJob(
      runId,
      organisationId,
      assessmentId,
      auth.user.id,
    )
    if (!job) {
=======
    const job = await retryReportJob(runId, auth.user.id)
    if (!job || job.organisationId !== organisationId || job.assessmentId !== assessmentId) {
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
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
    await requireOrganisationRole(organisationId, auth.user.id, [
      'owner', 'admin', 'consultant',
    ])
    const freshness = await pool.query<{
      source_version: number
      profile_version: number
      source_updated_at: Date
      assessment_version: number
      assessment_updated_at: Date
      organisation_updated_at: Date
      current_profile_version: number
    }>(
      `SELECT report.source_version, report.profile_version, report.source_updated_at,
              assessment.version AS assessment_version, assessment.updated_at AS assessment_updated_at,
              organisation.updated_at AS organisation_updated_at,
              organisation.profile_version AS current_profile_version
       FROM report_snapshots report
       JOIN assessments assessment ON assessment.id = report.assessment_id
       JOIN organisations organisation ON organisation.id = report.organisation_id
       WHERE report.id = $1 AND report.organisation_id = $2`,
      [reportId, organisationId],
    )
    if (!freshness.rowCount) {
      throw new AppError(404, 'report_not_found', 'Report not found')
    }
    if (
      input.status === 'final'
      && (
        freshness.rows[0].source_version !== freshness.rows[0].assessment_version
        || freshness.rows[0].profile_version !== freshness.rows[0].current_profile_version
        ||         freshness.rows[0].source_updated_at.getTime() < (
          Math.max(
            freshness.rows[0].assessment_updated_at.getTime(),
            freshness.rows[0].organisation_updated_at.getTime(),
          ) - 1
        )
      )
    ) {
      throw new AppError(
        409,
        'report_stale',
        'Generate a new report before marking this snapshot final; the assessment or organisation profile has changed.',
      )
    }
    const updated = await pool.query(
      `UPDATE report_snapshots
       SET title = COALESCE($1, title),
           status = COALESCE($2, status),
           sections = CASE WHEN $3::text IS NOT NULL THEN $3::jsonb ELSE sections END,
           version = version + 1, updated_at = now()
       WHERE id = $4 AND organisation_id = $5 AND version = $6
       RETURNING
         id, assessment_id AS "assessmentId", title, status, sections,
         source_version AS "sourceVersion", profile_version AS "profileVersion",
         source_updated_at AS "sourceUpdatedAt", model, version,
         created_at AS "createdAt", updated_at AS "updatedAt"`,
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
