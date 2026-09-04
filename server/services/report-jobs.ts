import { pool, withTransaction } from '../db'
import { AppError } from '../lib/errors'
import {
  createOrLoadAcceleratorRun,
  insertAcceleratorProposals,
  listAcceleratorRuns,
  refreshAcceleratorRunTelemetry,
  type AcceleratorProposalInput,
  type AcceleratorRunRecord,
  updateAcceleratorRunState,
} from './accelerators'
import { requestAdvisor, type ModelAttempt } from './openrouter'
import { buildReportContext } from './report-context'

const reportJobKind = 'executive_report'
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

async function loadReportEvidence(organisationId: string, assessmentId: string) {
  const [assessment, organisation, knowledge, comments, members, opportunities, validations, roadmap, numericClaims, staleDependencies, sourceArtifacts] = await Promise.all([
    pool.query<{
      id: string
      name: string
      version: number
      updatedAt: string
    }>(
      `SELECT id, name, version, updated_at AS "updatedAt"
       FROM assessments
       WHERE id = $1 AND organisation_id = $2`,
      [assessmentId, organisationId],
    ),
    pool.query(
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
    pool.query(
      `SELECT kind, count(*)::int AS count
       FROM knowledge_items
       WHERE organisation_id = $1 AND status = 'active'
       GROUP BY kind`,
      [organisationId],
    ),
    pool.query(
      `SELECT body, status
       FROM assessment_comments
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY created_at DESC
       LIMIT 40`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT count(*)::int AS count
       FROM assessment_participants
       WHERE assessment_id = $1`,
      [assessmentId],
    ),
    pool.query(
      `SELECT id, discovery_item_id AS "discoveryItemId",
                process_knowledge_id AS "processKnowledgeId",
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
       ORDER BY weighted_score DESC NULLS LAST, updated_at DESC
       LIMIT 80`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT subject_type AS "subjectType", opportunity_id AS "opportunityId",
                discovery_item_id AS "discoveryItemId",
                knowledge_item_id AS "knowledgeItemId",
                question, response, outcome,
                evidence_type AS "evidenceType",
                source_reference AS "sourceReference",
                source_artifact_id AS "sourceArtifactId",
                (source_artifact_id IS NULL OR EXISTS (
                  SELECT 1 FROM source_artifacts artifact
                  WHERE artifact.id = validation.source_artifact_id
                    AND artifact.status = 'active'
                )) AS "sourceArtifactActive", confidence, provenance,
                observed_on AS "observedOn", status
       FROM assessment_validation_records validation
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY updated_at DESC
       LIMIT 5000`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT id, opportunity_id AS "opportunityId", title, description, stage, period, sequence, start_date AS "startDate",
              target_date AS "targetDate", status, expected_value AS "expectedValue",
              owner_user_id AS "ownerUserId",
              currency, success_measures AS "successMeasures",
              risks, notes,
              ARRAY(SELECT depends_on_id FROM roadmap_initiative_dependencies dependency
                    WHERE dependency.initiative_id = roadmap_initiatives.id
                    ORDER BY depends_on_id) AS "dependencyIds"
       FROM roadmap_initiatives
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY sequence, target_date NULLS LAST, updated_at DESC
       LIMIT 80`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT field_path AS "fieldPath", claimed_value::float8 AS "claimedValue",
              unit, lower_bound::float8 AS "lowerBound",
              upper_bound::float8 AS "upperBound", validation_status AS "validationStatus"
       FROM numeric_claim_validations
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY field_path, updated_at DESC`,
      [organisationId, assessmentId],
    ),
    pool.query(
      `SELECT dependent_type AS "dependentType", dependent_id AS "dependentId",
              depends_on_type AS "dependsOnType", depends_on_id AS "dependsOnId",
              stale_since AS "staleSince"
       FROM assessment_staleness_dependencies
       WHERE assessment_id = $1 AND stale_since IS NOT NULL
       ORDER BY stale_since, dependent_id`,
      [assessmentId],
    ),
    pool.query(
      `SELECT id, kind, title, uri, status, version, captured_at AS "capturedAt"
       FROM source_artifacts
       WHERE organisation_id = $1 AND assessment_id = $2
       ORDER BY updated_at DESC
       LIMIT 5000`,
      [organisationId, assessmentId],
    ),
  ])

  if (!assessment.rowCount) {
    throw new AppError(404, 'assessment_not_found', 'Assessment not found')
  }

  const reportContext = buildReportContext({
    organisationProfile: organisation.rows[0] ?? null,
    opportunities: opportunities.rows,
    validations: validations.rows,
    roadmap: roadmap.rows,
    numericClaims: numericClaims.rows,
    staleDependencies: staleDependencies.rows,
    sourceArtifacts: sourceArtifacts.rows,
    collaborationNotes: comments.rows,
  })

  return {
    assessment: assessment.rows[0],
    organisation: organisation.rows[0] ?? null,
    knowledge: knowledge.rows,
    comments: comments.rows,
    members: members.rows,
    opportunities: opportunities.rows,
    validations: validations.rows,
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
  const evidence = await loadReportEvidence(run.organisationId, run.assessmentId)
  await updateAcceleratorRunState(run.id, { progress: 25 })
  const generated = await requestAdvisor(focus, {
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
  })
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
         profile_version, source_updated_at, model, generated_by)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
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
      ],
    )
    const proposals = buildReportDecisionPackProposals({
      runId: run.id,
      decisionPack: generated.result.decisionPack,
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

async function runJob(runId: string) {
  const record = await pool.query<AcceleratorRunRecord>(
    `SELECT id,
            organisation_id AS "organisationId",
            assessment_id AS "assessmentId",
            kind, status,
            idempotency_key AS "idempotencyKey",
            input_hash AS "inputHash",
            input_payload AS "inputPayload",
            metadata, progress,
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
            updated_at AS "updatedAt"
     FROM accelerator_runs
     WHERE id = $1 AND kind = $2`,
    [runId, reportJobKind],
  )
  const run = record.rows[0]
  if (!run) return
  try {
    await updateAcceleratorRunState(run.id, {
      status: 'running',
      progress: 5,
      startedAt: 'now',
      lastError: '',
    })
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
    })
  }
}

export async function startReportJob(runId: string) {
  if (activeJobs.has(runId)) return
  const task = runJob(runId).finally(() => {
    activeJobs.delete(runId)
  })
  activeJobs.set(runId, task)
  queueMicrotask(() => void task)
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

<<<<<<< HEAD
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
=======
export async function cancelReportJob(runId: string) {
  const current = await pool.query<AcceleratorRunRecord>(
    `SELECT ${runSelect}
     FROM accelerator_runs
     WHERE id = $1 AND kind = $2`,
    [runId, reportJobKind],
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
  )
  const run = current.rows[0]
  if (!run) throw new AppError(404, 'report_job_not_found', 'Report job not found')
  if (run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled') {
    return run
  }
  return updateAcceleratorRunState(runId, {
    status: run.status === 'running' ? 'cancel_requested' : 'cancelled',
    cancelledAt: run.status === 'running' ? undefined : 'now',
<<<<<<< HEAD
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
=======
  })
}

export async function retryReportJob(runId: string, requestedBy: string) {
  const current = await pool.query<AcceleratorRunRecord>(
    `SELECT ${runSelect}
     FROM accelerator_runs
     WHERE id = $1 AND kind = $2`,
    [runId, reportJobKind],
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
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
<<<<<<< HEAD
         requested_by = $4,
         updated_at = now()
     WHERE id = $1
       AND organisation_id = $2
       AND assessment_id = $3
       AND kind = $5
=======
         requested_by = $2,
         updated_at = now()
     WHERE id = $1
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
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
<<<<<<< HEAD
    [runId, organisationId, assessmentId, requestedBy, reportJobKind],
=======
    [runId, requestedBy],
>>>>>>> d5235f8e19bb0abb6ec0fc07d535073eb28c1c2d
  )
  await startReportJob(runId)
  return retried.rows[0]
}
