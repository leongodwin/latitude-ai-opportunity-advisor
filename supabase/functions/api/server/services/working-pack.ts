import { isDeepStrictEqual } from 'node:util'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import { requireOrganisationRole } from './authorisation.ts'
import { buildDeterministicAdvisorReport } from './deterministic-report.ts'
import { loadReportEvidence } from './report-jobs.ts'
import type { ReportContext } from './report-context.ts'

// Use the same freshness test for display, refresh, sign-off and downloads.
// PostgreSQL timestamps have finer resolution than dates round-tripped through JS.
export const freshReport = `(report.source_version = assessment.version
  AND report.source_revision = assessment.report_revision
  AND report.profile_version = organisation.profile_version
  AND report.source_updated_at >= GREATEST(assessment.updated_at, organisation.updated_at) - INTERVAL '1 millisecond')`

function changedSections(before: ReportContext | undefined, current: ReportContext) {
  if (!before) return ['First assessment snapshot']
  const next: ReportContext = JSON.parse(JSON.stringify(current))
  const areas: Array<[keyof ReportContext, string]> = [
    ['baseline', 'Organisation profile'],
    ['chartExhibits', 'Investment and delivery charts'],
    ['sourceArtifacts', 'Source documents'],
    ['evidenceAppendix', 'Evidence'],
    ['solutionDetail', 'Solution options'],
    ['materialRisks', 'Risks'],
    ['governanceDecisions', 'Decisions'],
    ['roadmapSummary', 'Delivery plan'],
    ['pilots', 'Pilot measures'],
    ['collaborationNotes', 'Discussion'],
    ['staleDependencyWarnings', 'Dependencies'],
    ['decisionReadiness', 'Decision readiness'],
    ['recordedActions', 'Preparation and decisions'],
  ]
  const changes = areas
    .filter(([key]) => !isDeepStrictEqual(before[key], next[key]))
    .map(([, label]) => label)
  const original = new Map(before.valueRanges?.map((item) => [item.id, item]))
  for (const item of next.valueRanges) {
    if (!isDeepStrictEqual(item, original.get(item.id))) changes.push('Case · ' + item.title)
    original.delete(item.id)
  }
  for (const item of original.values()) changes.push('Removed · ' + item.title)
  return changes.length ? changes : ['Source revision updated']
}

export async function refreshWorkingPack(organisationId: string, assessmentId: string, userId: string) {
  return withTransaction(async (db) => {
    await requireOrganisationRole(organisationId, userId, ['owner', 'admin', 'consultant'], db)
    // Lock the scope before reading any inputs. Concurrent revisions wait for this snapshot.
    const scope = await db.query(
      `SELECT a.id FROM assessments a JOIN organisations o ON o.id=a.organisation_id
      WHERE a.id=$1 AND o.id=$2 FOR UPDATE OF a FOR SHARE OF o`,
      [assessmentId, organisationId],
    )
    if (!scope.rowCount) throw new AppError(404, 'assessment_not_found', 'Assessment not found')
    const prior = (
      await db.query(
        `SELECT report.*, ${freshReport} AS fresh
      FROM report_snapshots report JOIN assessments assessment ON assessment.id=report.assessment_id
      JOIN organisations organisation ON organisation.id=report.organisation_id
      WHERE report.assessment_id=$1 AND report.organisation_id=$2 AND report.model='working-draft'
      ORDER BY report.created_at DESC LIMIT 1 FOR UPDATE OF report`,
        [assessmentId, organisationId],
      )
    ).rows[0]
    if (prior?.fresh && prior.sections?.reportContext?.financialDisputes && typeof prior.sections.reportContext.originalProblem==='string') return { id: prior.id, version: prior.version, refreshed: false }
    const { assessment, organisation, reportContext } = await loadReportEvidence(
      organisationId,
      assessmentId,
      db,
    )
    const result = buildDeterministicAdvisorReport(reportContext, { assessmentName: assessment.name })
    const edited = Boolean(prior?.sections.narrativeEdited)
    const sections = {
      ...result,
      reportContext,
      changes: changedSections(prior?.sections.reportContext, reportContext),
      ...(edited && {
        executiveSummary: prior.sections.executiveSummary,
        narrativeEdited: true,
        reviewNarrative: true,
      }),
    }
    const saved = await db.query(
      `INSERT INTO report_snapshots AS draft
      (organisation_id,assessment_id,title,sections,source_version,profile_version,source_revision,
       source_updated_at,model,generated_by,version)
      VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,GREATEST($8::timestamptz,$9::timestamptz),'working-draft',$10,$11)
      ON CONFLICT (assessment_id) WHERE model='working-draft' AND status='draft'
      DO UPDATE SET sections=EXCLUDED.sections, source_version=EXCLUDED.source_version,
        profile_version=EXCLUDED.profile_version, source_revision=EXCLUDED.source_revision,
        source_updated_at=EXCLUDED.source_updated_at, version=draft.version+1, updated_at=clock_timestamp()
      RETURNING id,version`,
      [
        organisationId,
        assessmentId,
        (assessment.name + ' · Investment decision').slice(0, 180),
        JSON.stringify(sections),
        assessment.version,
        organisation.profileVersion,
        assessment.reportRevision,
        assessment.updatedAt,
        organisation.updatedAt,
        userId,
        (prior?.version ?? 0) + 1,
      ],
    )
    const report = saved.rows[0]
    await db.query(
      `INSERT INTO audit_events(organisation_id,actor_user_id,action,entity_type,entity_id,metadata)
      VALUES ($1,$2,'report.refreshed','report',$3,$4::jsonb)`,
      [
        organisationId,
        userId,
        report.id,
        JSON.stringify({ assessmentId, version: report.version, changes: sections.changes }),
      ],
    )
    return { ...report, refreshed: true }
  })
}

// Only follow assessments where a consultant has already opened the working pack.
// No network inference, no scheduled publication and no edits to signed reports.
export async function refreshWatchedPacks() {
  const pending = await pool.query(`SELECT report.organisation_id, report.assessment_id, report.generated_by
    FROM report_snapshots report JOIN assessments assessment ON assessment.id=report.assessment_id
    JOIN organisations organisation ON organisation.id=report.organisation_id
    JOIN memberships m ON m.organisation_id=report.organisation_id AND m.user_id=report.generated_by
    WHERE report.model='working-draft' AND m.role IN ('owner','admin','consultant')
      AND NOT ${freshReport} AND NOT EXISTS (
        SELECT 1 FROM report_snapshots newer WHERE newer.assessment_id=report.assessment_id
          AND newer.model='working-draft' AND newer.created_at>report.created_at)
    ORDER BY report.updated_at LIMIT 10`)
  for (const row of pending.rows) {
    await refreshWorkingPack(row.organisation_id, row.assessment_id, row.generated_by).catch((error) =>
      console.error('Working pack refresh failed', error),
    )
  }
}
