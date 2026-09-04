import { Pool } from 'pg'
import { hashPassword } from '../server/lib/security'

interface Options {
  mode: 'six-case' | 'load' | 'legacy-six-case'
  runId: string
}

function parseArgs(argv: string[]): Options {
  const options: Options = { mode: 'six-case', runId: `wp9-${Date.now().toString(36)}` }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--mode') {
      const mode = argv[index + 1]
      if (mode !== 'six-case' && mode !== 'load' && mode !== 'legacy-six-case') {
        throw new Error('Mode must be six-case, legacy-six-case or load')
      }
      options.mode = mode
      index += 1
      continue
    }
    if (value === '--run-id') {
      options.runId = argv[index + 1]
      index += 1
      continue
    }
    throw new Error(`Unknown argument: ${value}`)
  }
  return options
}

function guardDatabase() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('DATABASE_URL is required')
  const database = new URL(databaseUrl).pathname.slice(1)
  if (!/^latitude_[a-z0-9_]+_test$/.test(database)) {
    throw new Error('Refusing to seed a database that is not named latitude_*_test')
  }
}

const functions = ['Finance', 'Operations', 'Customer Service']
const currencies = ['GBP', 'USD']

function isLegacyMode(options: Options) {
  return options.mode === 'legacy-six-case'
}

async function seed(options: Options) {
  guardDatabase()
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: false })
  try {
    const user = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, 'WP9 Acceptance Consultant')
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [`wp9-${options.runId}@example.invalid`, await hashPassword('synthetic-password-only')],
    )
    const userId = user.rows[0].id
    const slug = `wp9-${options.runId}`.toLowerCase().replaceAll(/[^a-z0-9-]/g, '-').slice(0, 60)
    const organisation = await pool.query<{ id: string }>(
      `INSERT INTO organisations (name, slug, industry, created_by)
       VALUES ($1, $2, 'Synthetic services', $3)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [`WP9 Synthetic ${options.runId}`, slug, userId],
    )
    const organisationId = organisation.rows[0].id
    await pool.query(
      `INSERT INTO memberships (organisation_id, user_id, role)
       VALUES ($1, $2, 'owner')
       ON CONFLICT (organisation_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [organisationId, userId],
    )
    const assessment = await pool.query<{ id: string }>(
      `INSERT INTO assessments (organisation_id, name, depth, status, created_by, assigned_to)
       VALUES ($1, 'WP9 Synthetic Assessment', 'standard', 'active', $2, $2)
       RETURNING id`,
      [organisationId, userId],
    )
    const assessmentId = assessment.rows[0].id
    if (!isLegacyMode(options)) {
      await pool.query(
        `INSERT INTO organisation_workflow_telemetry_settings
          (organisation_id, enabled, local_workflow_pilot_enabled, updated_by)
         VALUES ($1, true, true, $2)
         ON CONFLICT (organisation_id) DO UPDATE SET
           enabled = true,
           local_workflow_pilot_enabled = true,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
        [organisationId, userId],
      )
      await pool.query(
        `INSERT INTO workflow_telemetry_consents (organisation_id, user_id, granted)
         VALUES ($1, $2, true)
         ON CONFLICT (organisation_id, user_id) DO UPDATE SET granted = true, updated_at = now()`,
        [organisationId, userId],
      )
    }

    const processIds: string[] = []
    for (const [functionIndex, functionName] of functions.entries()) {
      const functionRow = await pool.query<{ id: string }>(
        `INSERT INTO knowledge_items (organisation_id, kind, name, description, sort_order, created_by, updated_by)
         VALUES ($1, 'function', $2, 'Synthetic function for repeatable acceptance testing.', $3, $4, $4)
         RETURNING id`,
        [organisationId, functionName, functionIndex * 10, userId],
      )
      const processRow = await pool.query<{ id: string }>(
        `INSERT INTO knowledge_items (organisation_id, parent_id, kind, name, description, sort_order, created_by, updated_by)
         VALUES ($1, $2, 'process', $3, 'Synthetic process route.', $4, $5, $5)
         RETURNING id`,
        [organisationId, functionRow.rows[0].id, `${functionName} workflow`, functionIndex, userId],
      )
      processIds.push(processRow.rows[0].id)
    }

    const caseCount = options.mode === 'load' ? 100 : 6
    const activityCount = options.mode === 'load' ? 1000 : 12
    const validationCount = options.mode === 'load' ? 2000 : 18
    const proposalCount = options.mode === 'load' ? 200 : 20
    const opportunityIds: string[] = []
    const discoveryIds: string[] = []

    for (let index = 0; index < caseCount; index += 1) {
      const functionName = functions[index % functions.length]
      const discovery = await pool.query<{ id: string }>(
        `INSERT INTO assessment_discovery_items
          (organisation_id, assessment_id, template_id, kind, function_id, role_id,
           name, description, pattern, opportunity_type, status, created_by, updated_by)
         VALUES ($1, $2, $3, 'use_case', $4, $5, $6, $7, $8, $9, 'selected', $10, $10)
         RETURNING id`,
        [
          organisationId,
          assessmentId,
          `wp9-case-${index}`,
          functionName.toLowerCase().replaceAll(' ', '-'),
          `role-${index % 3}`,
          `Synthetic use case ${index + 1}`,
          index === 4 ? 'Incomplete financial driver case for acceptance gating.' : 'Repeatable synthetic workflow case.',
          index === 2 ? 'Conflicting source validation path.' : 'Evidence-linked automation candidate.',
          index % 2 === 0 ? 'AI + Automation' : 'Automation',
          userId,
        ],
      )
      discoveryIds.push(discovery.rows[0].id)
      const opportunity = await pool.query<{ id: string }>(
        `INSERT INTO assessment_opportunities
          (organisation_id, assessment_id, discovery_item_id, process_knowledge_id,
           owner_user_id, title, description, desired_outcome, opportunity_type,
           status, currency, annual_value, investment_required, annual_hours_saved,
           value_confidence, value_validated, value_score, feasibility_score,
           readiness_score, strategic_alignment_score, risk_score, weighted_score,
           priority_band, next_step, created_by, updated_by)
         VALUES
          ($1, $2, $3, $4, $5, $6, 'Synthetic opportunity for acceptance evaluation.',
           'Reduce repetitive effort with reviewed controls.', $7, $8, $9, $10, $11,
           $12, $13, $14, 3, 3, 3, 3, 3, 60, $15, 'Review evidence and decide pilot.', $5, $5)
         RETURNING id`,
        [
          organisationId,
          assessmentId,
          discovery.rows[0].id,
          processIds[index % processIds.length],
          userId,
          `Synthetic opportunity ${index + 1}`,
          index % 2 === 0 ? 'AI + Automation' : 'Automation',
          index === 5 ? 'rejected' : 'validated',
          currencies[index % currencies.length],
          index === 4 ? null : 10_000 + index * 250,
          index === 4 ? null : 2_000 + index * 50,
          120 + index,
          index === 4 ? 'unvalidated' : 'medium',
          index !== 4,
          index === 5 ? 'do_not_pursue' : 'now',
        ],
      )
      opportunityIds.push(opportunity.rows[0].id)
    }

    const artifact = await pool.query<{ id: string }>(
      `INSERT INTO source_artifacts
        (organisation_id, assessment_id, kind, title, content_hash, metadata, status, created_by, updated_by)
       VALUES ($1, $2, 'interview', 'Synthetic workshop source', $3, $4::jsonb, 'active', $5, $5)
       RETURNING id`,
      [
        organisationId,
        assessmentId,
        `wp9-${options.runId}`,
        JSON.stringify(isLegacyMode(options)
          ? {
              legacyTrustState: 'trusted',
              sourceGrade: 'confirmed',
              upgradeExpectation: 'preserve_without_auto_upgrade',
            }
          : { syntheticFixture: true }),
        userId,
      ],
    )

    for (let index = 0; index < activityCount; index += 1) {
      await pool.query(
        `INSERT INTO knowledge_items (organisation_id, parent_id, kind, name, description, sort_order, created_by, updated_by)
         VALUES ($1, $2, 'activity', $3, 'Synthetic activity.', $4, $5, $5)`,
        [organisationId, processIds[index % processIds.length], `Synthetic activity ${index + 1}`, index, userId],
      )
    }

    for (let index = 0; index < validationCount; index += 1) {
      await pool.query(
        `INSERT INTO assessment_validation_records
          (organisation_id, assessment_id, discovery_item_id, opportunity_id, subject_type,
           question, response, outcome, evidence_type, source_reference, confidence,
           provenance, status, source_artifact_id, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, 'Synthetic validation question',
           $6, $7, 'workshop', 'Synthetic source reference', $8, 'consultant',
           $9, $10, $11, $11)`,
        [
          organisationId,
          assessmentId,
          discoveryIds[index % discoveryIds.length],
          opportunityIds[index % opportunityIds.length],
          index % 3 === 0 ? 'decision' : index % 3 === 1 ? 'process' : 'opportunity',
          index % 17 === 0 ? 'Conflicting synthetic source response.' : 'Confirmed synthetic response.',
          index % 17 === 0 ? 'partial' : 'confirmed',
          index % 17 === 0 ? 'low' : 'medium',
          index % 17 === 0 ? 'open' : 'validated',
          artifact.rows[0].id,
          userId,
        ],
      )
    }

    for (let index = 0; index < proposalCount; index += 1) {
      await pool.query(
        `INSERT INTO generated_proposals
          (organisation_id, assessment_id, target_type, target_id, operation,
           proposed_changes, rationale, model, status, created_by)
         VALUES ($1, $2, 'opportunity', $3, 'update', $4::jsonb,
           'Synthetic reviewed proposal rationale.', 'deterministic-fixture', $5, $6)`,
        [
          organisationId,
          assessmentId,
          opportunityIds[index % opportunityIds.length],
          JSON.stringify({ nextStep: 'Review synthetic proposal before apply' }),
          index % 5 === 0 ? 'rejected' : 'pending',
          userId,
        ],
      )
    }

    if (isLegacyMode(options)) {
      await pool.query(
        `INSERT INTO numeric_claim_validations
          (organisation_id, assessment_id, proposal_id, field_path, claimed_value,
           unit, validation_status, notes, validated_by, created_by)
         VALUES ($1, $2, NULL, 'annualValueBase', 12500, 'GBP',
           'confirmed', 'Synthetic legacy trusted numeric claim; preserve on upgrade.', $3, $3)`,
        [organisationId, assessmentId, userId],
      )
      await pool.query(
        `INSERT INTO report_snapshots
          (organisation_id, assessment_id, title, status, sections,
           source_version, model, generated_by)
         VALUES ($1, $2, 'Synthetic legacy trusted snapshot', 'final', $3::jsonb,
           1, 'legacy-deterministic-fixture', $4)`,
        [
          organisationId,
          assessmentId,
          JSON.stringify([
            {
              id: 'legacy-source-grade',
              heading: 'Legacy source grade',
              content: 'Synthetic confirmed source-grade record for preservation tests.',
              trustState: 'trusted',
              sourceGrade: 'confirmed',
            },
          ]),
          userId,
        ],
      )
    }

    const metrics = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM assessment_discovery_items WHERE assessment_id = $1) AS discovery_cases,
         (SELECT count(DISTINCT function_id)::int FROM assessment_discovery_items WHERE assessment_id = $1) AS functions,
         (SELECT count(*)::int FROM assessment_opportunities WHERE assessment_id = $1) AS opportunities,
         (SELECT count(DISTINCT currency)::int FROM assessment_opportunities WHERE assessment_id = $1) AS currencies,
         (SELECT count(*)::int FROM assessment_validation_records WHERE assessment_id = $1) AS validations,
         (SELECT count(*)::int FROM generated_proposals WHERE assessment_id = $1) AS proposals,
         (SELECT count(*)::int FROM numeric_claim_validations WHERE assessment_id = $1 AND validation_status = 'confirmed') AS confirmed_numeric_claims,
         (SELECT count(*)::int FROM report_snapshots WHERE assessment_id = $1 AND status = 'final') AS final_report_snapshots`,
      [assessmentId],
    )
    process.stdout.write(JSON.stringify({
      mode: options.mode,
      organisationId,
      assessmentId,
      metrics: metrics.rows[0],
      fixtureNotes: {
        conflictingSource: true,
        incompleteCase: true,
        paidProviders: false,
        syntheticOnly: true,
        legacyPreservationFixture: isLegacyMode(options),
      },
    }, null, 2))
    process.stdout.write('\n')
  } finally {
    await pool.end()
  }
}

void seed(parseArgs(process.argv.slice(2))).catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
