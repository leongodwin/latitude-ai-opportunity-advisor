import { businessFunction } from './chart-queries.ts'
import type { ChartPlan } from '../lib/chart-contract.ts'
import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { pool, withTransaction } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import {
  createOrLoadAcceleratorRun,
  insertAcceleratorProposals,
  listAcceleratorRuns,
  refreshAcceleratorRunTelemetry,
  type AcceleratorProposalInput,
  type AcceleratorRunRecord,
  updateAcceleratorRunState,
} from './accelerators.ts'
import { openRouterStatus, requestAdvisor, type ModelAttempt } from './openrouter.ts'
import { buildDeterministicAdvisorReport } from './deterministic-report.ts'
import { buildReportContext } from './report-context.ts'

const reportJobKind = 'executive_report'
const WORKER_ID = `worker-${process.pid}-${randomUUID().slice(0, 8)}`
const activeJobs = new Map<string, Promise<void>>()
const runSelect = `id,
  organisation_id AS "organisationId",
  assessment_id AS "assessmentId",
  kind,
  status,
  idempotency_key AS "idempotencyKey",
  input_hash AS "inputHash",
  input_payload AS "inputPayload",
  metadata,
  progress,
  retry_count AS "retryCount",
  proposal_count AS "proposalCount",
  accepted_count AS "acceptedCount",
  rejected_count AS "rejectedCount",
  applied_count AS "appliedCount",
  failed_count AS "failedCount",
  duration_ms AS "durationMs",
  requested_by AS "requestedBy",
  started_at AS "startedAt",
  completed_at AS "completedAt",
  cancelled_at AS "cancelledAt",
  last_error AS "lastError",
  created_at AS "createdAt",
  updated_at AS "updatedAt"`

export async function loadReportEvidence(organisationId: string, assessmentId: string, db: PoolClient) {
  const [assessment, organisation, knowledge, comments, members, opportunities, validations, roadmap, numericClaims, staleDependencies, sourceArtifacts, governanceDecisions, pilots] = [
    await db.query<{
      id: string
      name: string
      version: number
      chartPlan: ChartPlan | null
      originalProblem: string
      intendedDecision: string
      scopeExclusions: string[]
      reportRevision: string
      updatedAt: string
    }>(
      `SELECT id, name, version, launch_config#>'{chartPlan,plan}' AS "chartPlan", launch_config->>'brief' AS "originalProblem", launch_config->>'intendedDecision' AS "intendedDecision",
        launch_config->'scopeExclusions' AS "scopeExclusions", report_revision AS "reportRevision", updated_at AS "updatedAt"
       FROM assessments
       WHERE id = $1 AND organisation_id = $2`,
      [assessmentId, organisationId],
    ),
    await db.query(
      `SELECT id, name, industry, employee_count AS "employeeCount",
              profile_version AS "profileVersion", updated_at AS "updatedAt",
              profile_summary AS "profileSummary",
              operating_model AS "operatingModel",
              primary_location AS "primaryLocation",
              annual_revenue_band AS "annualRevenueBand",
              technology_landscape AS "technologyLandscape",
              strategic_priorities AS "strategicPriorities",
              business_constraints AS "businessConstraints",
              microsoft_context AS "microsoftContext",
              ai_maturity AS "aiMaturity",
              data_maturity AS "dataMaturity",
              automation_maturity AS "automationMaturity",
              governance_maturity AS "governanceMaturity",
              maturity_notes AS "maturityNotes"
       FROM organisations
       WHERE id = $1`,
      [organisationId],
    ),
    await db.query(
      `SELECT kind, count(*)::int AS count
       FROM knowledge_items
       WHERE organisation_id = $1 AND status = 'active'
       GROUP BY kind`,
      [organisationId],
    ),
    await db.query(
      `SELECT body, status
       FROM assessment_comments
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY created_at DESC
       LIMIT 40`,
      [organisationId, assessmentId],
    ),
    await db.query(
      `SELECT count(*)::int AS count
       FROM assessment_participants
       WHERE assessment_id = $1`,
      [assessmentId],
    ),
    await db.query(
      `SELECT id, ${businessFunction('assessment_opportunities')}, updated_at AS "updatedAt", discovery_item_id AS "discoveryItemId",
                process_knowledge_id AS "processKnowledgeId",
                ARRAY(SELECT k.name FROM knowledge_items k
                  JOIN assessment_knowledge_items ak ON ak.knowledge_item_id=k.id AND ak.assessment_id=$2
                  WHERE k.organisation_id=$1 AND k.parent_id=assessment_opportunities.process_knowledge_id
                    AND k.kind='activity' AND k.status='active' ORDER BY k.sort_order,k.created_at,k.id) AS activities,
                (SELECT k.metadata->'systems' FROM knowledge_items k WHERE k.id=assessment_opportunities.process_knowledge_id
                  AND k.organisation_id=$1 AND k.status='active') AS systems,
                owner_user_id AS "ownerUserId",
                title, description, desired_outcome AS "desiredOutcome",
                opportunity_type AS "opportunityType", status,
                microsoft_solution_area AS "microsoftSolutionArea",
                microsoft_products AS "microsoftProducts",
                microsoft_capability AS "microsoftCapability",
                solution_rationale AS "solutionRationale",
                solution_confidence AS "solutionConfidence",
                solution_architecture AS "solutionArchitecture",
                solution_prerequisites AS "solutionPrerequisites",
                solution_controls AS "solutionControls",
                licensing_considerations AS "licensingConsiderations",
                implementation_considerations AS "implementationConsiderations",
                pilot_plan AS "pilotPlan",
                leadership_rationale AS "leadershipRationale",
                currency, annual_value AS "annualValue",
                annual_value_low AS "annualValueLow",
                annual_value_base AS "annualValueBase",
                annual_value_high AS "annualValueHigh",
                investment_required AS "investmentRequired",
                investment_required_low AS "investmentRequiredLow",
                investment_required_base AS "investmentRequiredBase",
                investment_required_high AS "investmentRequiredHigh",
                annual_hours_saved AS "annualHoursSaved",
                payback_months AS "paybackMonths",
                value_confidence AS "valueConfidence",
                value_assumptions AS "valueAssumptions",
                value_driver_inputs AS "valueDriverInputs",
                value_formula AS "valueFormula",
                value_source AS "valueSource",
                value_source_metadata AS "valueSourceMetadata",
                value_validated AS "valueValidated",
                value_score AS "valueScore",
                feasibility_score AS "feasibilityScore",
                readiness_score AS "readinessScore",
                strategic_alignment_score AS "strategicAlignmentScore",
                risk_score AS "riskScore",
                weighted_score AS "weightedScore",
                priority_band AS "priorityBand",
                next_step AS "nextStep",
                provenance
       FROM assessment_opportunities
       WHERE organisation_id = $1 AND assessment_id = $2
         AND status <> 'archived'
       ORDER BY weighted_score DESC NULLS LAST, updated_at DESC,id`,
      [organisationId, assessmentId],
    ),
    await db.query(
      `SELECT validation.id, validation.version, validation.updated_at AS "updatedAt", subject_type AS "subjectType", opportunity_id AS "opportunityId",
                discovery_item_id AS "discoveryItemId",
                knowledge_item_id AS "knowledgeItemId",
                question, response, outcome,
                evidence_type AS "evidenceType",
                source_reference AS "sourceReference",
                source_artifact_id AS "sourceArtifactId",
                (source_artifact_id IS NULL OR EXISTS (
                  SELECT 1 FROM source_artifacts artifact
                  WHERE artifact.id = validation.source_artifact_id
                    AND artifact.organisation_id = validation.organisation_id
                    AND artifact.assessment_id = validation.assessment_id
                    AND artifact.status = 'active'
                )) AS "sourceArtifactActive", confidence, provenance,
                (SELECT field.source_quote
                 FROM accelerator_application_results result
                 JOIN accelerator_proposals proposal ON proposal.id = result.proposal_id
                 JOIN accelerator_proposal_fields field ON field.proposal_id = proposal.id
                 WHERE result.applied_entity_type = 'validation'
                   AND result.applied_entity_id = validation.id
                   AND result.outcome = 'created'
                   AND proposal.application_status = 'applied'
                   AND proposal.organisation_id = validation.organisation_id
                   AND proposal.assessment_id = validation.assessment_id
                   AND field.field_path = 'response'
                   AND field.source_artifact_id = validation.source_artifact_id
                 ORDER BY result.created_at DESC LIMIT 1) AS "proposedQuote",
                observed_on AS "observedOn", status
       FROM assessment_validation_records validation
       WHERE organisation_id = $1 AND assessment_id = $2 AND status <> 'superseded'
       ORDER BY updated_at DESC,id`,
      [organisationId, assessmentId],
    ),
    await db.query(
      `SELECT id, opportunity_id AS "opportunityId", title, description, stage, period, sequence, start_date::text AS "startDate",
              target_date::text AS "targetDate", status, expected_value AS "expectedValue",
              (SELECT u.display_name FROM users u WHERE u.id=roadmap_initiatives.owner_user_id) AS "ownerName",
              owner_user_id AS "ownerUserId",
              currency, success_measures AS "successMeasures",
              risks, notes,
              ARRAY(SELECT depends_on_id FROM roadmap_initiative_dependencies dependency
                    WHERE dependency.initiative_id = roadmap_initiatives.id
                    ORDER BY depends_on_id) AS "dependencyIds"
       FROM roadmap_initiatives
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY sequence, target_date NULLS LAST, updated_at DESC,id`,
      [organisationId, assessmentId],
    ),
    await db.query(
      `SELECT field_path AS "fieldPath", claimed_value::float8 AS "claimedValue",
              unit, lower_bound::float8 AS "lowerBound",
              upper_bound::float8 AS "upperBound", validation_status AS "validationStatus"
       FROM numeric_claim_validations
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY field_path, updated_at DESC`,
      [organisationId, assessmentId],
    ),
    await db.query(
      `SELECT dependent_type AS "dependentType", dependent_id AS "dependentId",
              depends_on_type AS "dependsOnType", depends_on_id AS "dependsOnId",
              stale_since AS "staleSince"
       FROM assessment_staleness_dependencies
       WHERE assessment_id = $1 AND stale_since IS NOT NULL
       ORDER BY stale_since, dependent_id`,
      [assessmentId],
    ),
    await db.query(
      `SELECT id, kind, title, uri, status, version, contributor, captured_at AS "capturedAt",
              COALESCE(NULLIF(metadata->>'capturedText',''), excerpt) AS "capturedText"
       FROM source_artifacts
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY updated_at DESC,id`,
      [organisationId, assessmentId],
    ),
    await db.query(
      `SELECT d.id, d.opportunity_id AS "opportunityId", d.decision, d.rationale,
              d.created_at AS "createdAt", u.display_name AS "decidedByName"
       FROM assessment_governance_decisions d
       LEFT JOIN users u ON u.id = d.decided_by
       WHERE d.organisation_id = $1 AND d.assessment_id = $2
       ORDER BY d.created_at DESC, d.id`,
      [organisationId, assessmentId],
    ),
    await db.query(`SELECT id,title,status,version,provenance,owner_user_id AS "ownerUserId",
        (SELECT u.display_name FROM users u WHERE u.id=p.owner_user_id) AS "ownerName",
        roadmap_initiative_id AS "roadmapInitiativeId",start_date::text AS "startDate",target_date::text AS "targetDate",
        success_measures AS "successMeasures",measurement_targets AS "measurementTargets",measured_outcomes AS "measuredOutcomes"
      FROM assessment_pilot_plans p WHERE organisation_id=$1 AND assessment_id=$2 ORDER BY start_date,id`,[organisationId,assessmentId]),
  ] as const

  if (!assessment.rowCount) {
    throw new AppError(404, 'assessment_not_found', 'Assessment not found')
  }

  const actions = await db.query<{kind:'task'|'ask';text:string;owner:string;dueDate:string;status:string}>(
    `SELECT a.kind,a.text,COALESCE(NULLIF(a.owner_label,''),u.display_name,'') AS owner,
       COALESCE(a.due_date::text,'') AS "dueDate",a.status
     FROM (
       SELECT 'task' AS kind,task AS text,owner_label,owner_user_id,due_date,status,created_at,id
         FROM assessment_preparation_tasks WHERE organisation_id=$1 AND assessment_id=$2
       UNION ALL
       SELECT 'ask',ask,owner_label,owner_user_id,due_date,status,created_at,id
         FROM assessment_decision_asks WHERE organisation_id=$1 AND assessment_id=$2
     ) a LEFT JOIN users u ON u.id=a.owner_user_id
     ORDER BY CASE WHEN a.status='open' THEN 0 ELSE 1 END,a.due_date NULLS LAST,a.created_at,a.id`,
    [organisationId,assessmentId],
  )
  const reportContext = buildReportContext({
    chartPlan: assessment.rows[0].chartPlan ?? {},
    originalProblem: assessment.rows[0].originalProblem,
    intendedDecision: assessment.rows[0].intendedDecision,
    scopeExclusions: assessment.rows[0].scopeExclusions,
    recordedActions: actions.rows,
    organisationProfile: organisation.rows[0] ?? null,
    opportunities: opportunities.rows,
    validations: validations.rows,
    roadmap: roadmap.rows,
    numericClaims: numericClaims.rows,
    staleDependencies: staleDependencies.rows,
    sourceArtifacts: sourceArtifacts.rows,
    governanceDecisions: governanceDecisions.rows,
    pilots:pilots.rows,
    collaborationNotes: comments.rows,
  })

  return {
    assessment: assessment.rows[0],
    organisation: organisation.rows[0] ?? null,
    knowledge: knowledge.rows,
    comments: comments.rows,
    members: members.rows,
    opportunities: opportunities.rows,
    validations: reportContext.evidenceAppendix,
    roadmap: roadmap.rows,
    reportContext,
  }
}

function buildReportDecisionPackProposals(args: {
  runId: string
  decisionPack?: {
    preparationTasks?: Array<{ task: string; owner: string; status: string; dueDate: string }>
    decisionAsks?: string[]
  } | null
}) {
  const proposals: AcceleratorProposalInput[] = []
  for (const [index, task] of (args.decisionPack?.preparationTasks ?? []).entries()) {
    proposals.push({
      kind: 'report_preparation_task',
      itemKey: `preparation:${index}:${task.task.toLowerCase()}`,
      title: `Review preparation task: ${task.task}`,
      summary: 'Generated from the report decision pack. Review before creating a tracked preparation task.',
      targetType: 'preparation_task',
      operation: 'create',
      proposedChanges: {
        task: task.task,
        ownerLabel: task.owner,
        status: 'open',
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) ? task.dueDate : null,
        source: 'report_job',
      },
      metadata: { runId: args.runId },
    })
  }
  for (const [index, ask] of (args.decisionPack?.decisionAsks ?? []).entries()) {
    proposals.push({
      kind: 'report_decision_ask',
      itemKey: `decision-ask:${index}:${ask.toLowerCase()}`,
      title: `Review decision ask: ${ask}`,
      summary: 'Generated from the report decision pack. Review before creating a tracked leadership ask.',
      targetType: 'decision_ask',
      operation: 'create',
      proposedChanges: {
        ask,
        ownerLabel: '',
        status: 'open',
        dueDate: null,
        source: 'report_job',
      },
      metadata: { runId: args.runId },
    })
  }
  return proposals
}

async function storeCompletedReport(run: AcceleratorRunRecord) {
  const focus = String(run.inputPayload.focus ?? '')
  const title = String(run.inputPayload.title ?? '')
  const evidence = await withTransaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    return loadReportEvidence(run.organisationId, run.assessmentId, client)
  })
  await updateAcceleratorRunState(run.id, { progress: 25 })
  const enabled = openRouterStatus().configured && (await pool.query(
    "SELECT 1 FROM integration_connections WHERE organisation_id=$1 AND provider='openrouter' AND status='active'",
    [run.organisationId],
  )).rowCount
  const generated = enabled ? await requestAdvisor(focus, {
    assessment: evidence.assessment,
    organisationProfile: evidence.organisation,
    knowledgeCoverage: evidence.knowledge,
    collaborationNotes: evidence.comments,
    participantCount: evidence.members[0]?.count ?? 0,
    opportunities: evidence.opportunities,
    validationRecords: evidence.validations,
    roadmapInitiatives: evidence.roadmap,
    reportContext: evidence.reportContext,
    instruction:
      'Write only from these records. Call out missing evidence and do not estimate financial value unless it is explicitly present. Clearly distinguish validated findings from hypotheses.',
  }) : {
    result: buildDeterministicAdvisorReport(evidence.reportContext, { assessmentName: evidence.assessment.name }),
    attempts: [], model: 'recorded-evidence', fallback: false,
  }
  await updateAcceleratorRunState(run.id, {
    progress: 75,
    metadata: {
      ...run.metadata,
      modelAttempts: generated.attempts,
      model: generated.model,
      fallback: generated.fallback ?? false,
    },
  })
  const current = await pool.query<{ status: string }>(
    'SELECT status FROM accelerator_runs WHERE id = $1',
    [run.id],
  )
  if (!current.rowCount) return
  if (current.rows[0].status === 'cancel_requested') {
    await updateAcceleratorRunState(run.id, {
      status: 'cancelled',
      progress: 0,
      cancelledAt: 'now',
    })
    return
  }

  await withTransaction(async (client) => {
    const created = await client.query<{
      id: string
      version: number
    }>(
      `INSERT INTO report_snapshots
        (organisation_id, assessment_id, title, sections, source_version,
         profile_version, source_updated_at, model, generated_by, source_revision)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10)
       RETURNING id, version`,
      [
        run.organisationId,
        run.assessmentId,
        title,
        JSON.stringify({
          ...generated.result,
          reportContext: evidence.reportContext,
          generatedWithFallback: generated.fallback ?? false,
          modelAttempts: generated.attempts,
        }),
        evidence.assessment.version,
        evidence.organisation?.profileVersion ?? 1,
        evidence.organisation?.updatedAt && evidence.assessment.updatedAt
          ? new Date(evidence.organisation.updatedAt) > new Date(evidence.assessment.updatedAt)
            ? evidence.organisation.updatedAt
            : evidence.assessment.updatedAt
          : new Date().toISOString(),
        generated.model,
        run.requestedBy,
        evidence.assessment.reportRevision,
      ],
    )
    const proposals = buildReportDecisionPackProposals({
      runId: run.id,
      decisionPack: {
        preparationTasks: evidence.reportContext.recordedActions.some(item=>item.kind==='task') ? [] : generated.result.decisionPack?.preparationTasks,
        decisionAsks: evidence.reportContext.recordedActions.some(item=>item.kind==='ask') ? [] : generated.result.decisionPack?.decisionAsks,
      },
    })
    if (proposals.length) {
      await insertAcceleratorProposals(client, {
        runId: run.id,
        organisationId: run.organisationId,
        assessmentId: run.assessmentId,
        createdBy: run.requestedBy ?? '',
        proposals,
      })
      await refreshAcceleratorRunTelemetry(run.id, client)
    }
    await client.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'report.generated', 'report', $3, $4::jsonb)`,
      [
        run.organisationId,
        run.requestedBy,
        created.rows[0].id,
        JSON.stringify({
          assessmentId: run.assessmentId,
          sourceVersion: evidence.assessment.version,
          model: generated.model,
          fallback: generated.fallback ?? false,
          acceleratorRunId: run.id,
        }),
      ],
    )
    await updateAcceleratorRunState(run.id, {
      status: 'completed',
      progress: 100,
      completedAt: 'now',
      metadata: {
        ...run.metadata,
        reportId: created.rows[0].id,
        reportVersion: created.rows[0].version,
        model: generated.model,
        fallback: generated.fallback ?? false,
        modelAttempts: generated.attempts,
      },
      lastError: '',
    }, client)
  })
}

export async function reclaimExpiredReportJobs() {
  const result = await pool.query(
    `UPDATE accelerator_runs
     SET status = 'failed',
         last_error = 'Worker lease expired before job completion; reclaimed after worker interruption.',
         completed_at = now(),
         worker_id = NULL,
         lease_expires_at = NULL,
         updated_at = now()
     WHERE kind = $1
       AND status = 'running'
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at < now()`,
    [reportJobKind],
  )
  return result.rowCount ?? 0
}

async function runJob(runId: string) {
  const claimResult = await pool.query<AcceleratorRunRecord>(
    `UPDATE accelerator_runs
     SET status = 'running',
         worker_id = $1,
         lease_expires_at = now() + interval '60 seconds',
         progress = CASE WHEN progress < 5 THEN 5 ELSE progress END,
         started_at = COALESCE(started_at, now()),
         last_error = '',
         updated_at = now()
     WHERE id = $2
       AND kind = $3
       AND (
         status = 'pending'
         OR (status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at < now() OR worker_id = $1))
       )
     RETURNING ${runSelect}`,
    [WORKER_ID, runId, reportJobKind],
  )
  const run = claimResult.rows[0]
  if (!run) return

  const heartbeat = setInterval(async () => {
    try {
      await pool.query(
        `UPDATE accelerator_runs
         SET lease_expires_at = now() + interval '60 seconds',
             updated_at = now()
         WHERE id = $1 AND worker_id = $2 AND status = 'running'`,
        [runId, WORKER_ID],
      )
    } catch {
      // transient heartbeat error ignored
    }
  }, 20000)

  try {
    await storeCompletedReport(run)
  } catch (error) {
    const attempts = error && typeof error === 'object' && 'attempts' in error
      ? (error as { attempts: ModelAttempt[] }).attempts
      : []
    await updateAcceleratorRunState(run.id, {
      status: 'failed',
      progress: 100,
      completedAt: 'now',
      lastError: error instanceof Error ? error.message : 'Report generation failed.',
      metadata: {
        ...run.metadata,
        modelAttempts: attempts,
      },
      workerId: null,
      leaseExpiresAt: null,
    })
  } finally {
    clearInterval(heartbeat)
  }
}

export async function startReportJob(runId: string) {
  if (activeJobs.has(runId)) return
  const task = runJob(runId).finally(() => {
    activeJobs.delete(runId)
  })
  activeJobs.set(runId, task)
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(task)
  else await task
}

export async function createReportJob(input: {
  organisationId: string
  assessmentId: string
  title: string
  focus: string
  idempotencyKey: string
  requestedBy: string
}) {
  const { run, reused } = await createOrLoadAcceleratorRun({
    organisationId: input.organisationId,
    assessmentId: input.assessmentId,
    kind: reportJobKind,
    idempotencyKey: input.idempotencyKey,
    inputPayload: {
      assessmentId: input.assessmentId,
      title: input.title,
      focus: input.focus,
    },
    metadata: {},
    requestedBy: input.requestedBy,
  })
  if (!reused) {
    await pool.query(
      `INSERT INTO audit_events
        (organisation_id, actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'report.job_requested', 'accelerator_run', $3, $4::jsonb)`,
      [
        input.organisationId,
        input.requestedBy,
        run.id,
        JSON.stringify({
          assessmentId: input.assessmentId,
          title: input.title,
        }),
      ],
    )
  }
  if (!reused || !['completed', 'running', 'pending', 'cancel_requested'].includes(run.status)) {
    await startReportJob(run.id)
  }
  return run
}

export async function listReportJobs(organisationId: string, assessmentId: string) {
  const runs = await listAcceleratorRuns(organisationId, assessmentId)
  return runs.filter((run) => run.kind === reportJobKind)
}

export async function cancelReportJob(
  runId: string,
  organisationId: string,
  assessmentId: string,
) {
  const current = await pool.query<AcceleratorRunRecord>(
    `SELECT ${runSelect}
     FROM accelerator_runs
     WHERE id = $1 AND kind = $2
       AND organisation_id = $3 AND assessment_id = $4`,
    [runId, reportJobKind, organisationId, assessmentId],
  )
  const run = current.rows[0]
  if (!run) throw new AppError(404, 'report_job_not_found', 'Report job not found')
  if (run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled') {
    return run
  }
  return updateAcceleratorRunState(runId, {
    status: run.status === 'running' ? 'cancel_requested' : 'cancelled',
    cancelledAt: run.status === 'running' ? undefined : 'now',
  }, pool, { organisationId, assessmentId })
}

export async function retryReportJob(
  runId: string,
  organisationId: string,
  assessmentId: string,
  requestedBy: string,
) {
  const current = await pool.query<AcceleratorRunRecord>(
    `SELECT ${runSelect}
     FROM accelerator_runs
     WHERE id = $1 AND kind = $2
       AND organisation_id = $3 AND assessment_id = $4`,
    [runId, reportJobKind, organisationId, assessmentId],
  )
  const run = current.rows[0]
  if (!run) throw new AppError(404, 'report_job_not_found', 'Report job not found')
  if (run.status === 'pending' || run.status === 'running' || run.status === 'cancel_requested') {
    return run
  }
  if (!['failed', 'cancelled'].includes(run.status)) {
    throw new AppError(409, 'report_job_not_retryable', 'Only failed or cancelled report jobs can be retried.')
  }
  const retried = await pool.query<AcceleratorRunRecord>(
    `UPDATE accelerator_runs
     SET status = 'pending',
         progress = 0,
         retry_count = retry_count + 1,
         completed_at = NULL,
         cancelled_at = NULL,
         duration_ms = NULL,
         last_error = '',
         requested_by = $4,
         updated_at = now()
     WHERE id = $1
       AND organisation_id = $2
       AND assessment_id = $3
       AND kind = $5
     RETURNING id,
       organisation_id AS "organisationId",
       assessment_id AS "assessmentId",
       kind,
       status,
       idempotency_key AS "idempotencyKey",
       input_hash AS "inputHash",
       input_payload AS "inputPayload",
       metadata,
       progress,
       retry_count AS "retryCount",
       proposal_count AS "proposalCount",
       accepted_count AS "acceptedCount",
       rejected_count AS "rejectedCount",
       applied_count AS "appliedCount",
       failed_count AS "failedCount",
       duration_ms AS "durationMs",
       requested_by AS "requestedBy",
       started_at AS "startedAt",
       completed_at AS "completedAt",
       cancelled_at AS "cancelledAt",
       last_error AS "lastError",
       created_at AS "createdAt",
       updated_at AS "updatedAt"`,
    [runId, organisationId, assessmentId, requestedBy, reportJobKind],
  )
  await startReportJob(runId)
  return retried.rows[0]
}
