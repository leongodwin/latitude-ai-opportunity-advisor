import { pool, type Queryable } from '../db.ts'
import { AppError } from '../lib/errors.ts'

export async function requireAssessment(
  organisationId: string,
  assessmentId: string,
  db: Queryable = pool,
) {
  const result = await db.query<{
    id: string
    name: string
    depth: string
    status: string
    progress: number
    version: number
    updatedAt: string
  }>(
    `SELECT id, name, depth, status, progress, version,
            updated_at AS "updatedAt"
     FROM assessments
     WHERE id = $1 AND organisation_id = $2`,
    [assessmentId, organisationId],
  )
  if (!result.rowCount) {
    throw new AppError(404, 'assessment_not_found', 'Assessment not found')
  }
  return result.rows[0]
}
