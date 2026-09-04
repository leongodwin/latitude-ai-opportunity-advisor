import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Client } from 'pg'
import { z } from 'zod'

const protectedColumns = {
  assessment_opportunities: [
    'organisation_id', 'assessment_id', 'discovery_item_id', 'process_knowledge_id',
    'owner_user_id', 'title', 'description', 'desired_outcome', 'status',
    'value_validated', 'annual_value', 'investment_required', 'value_confidence',
    'value_assumptions', 'solution_confidence', 'version',
  ],
  assessment_validation_records: [
    'organisation_id', 'assessment_id', 'knowledge_item_id', 'discovery_item_id',
    'opportunity_id', 'response', 'outcome', 'evidence_type', 'source_reference',
    'source_artifact_id', 'confidence', 'provenance', 'status', 'observed_on',
    'created_by', 'version',
  ],
  source_artifacts: [
    'organisation_id', 'assessment_id', 'kind', 'title', 'uri', 'content_hash',
    'captured_at', 'metadata', 'status', 'created_by', 'version',
  ],
  numeric_claim_validations: [
    'organisation_id', 'assessment_id', 'proposal_id', 'field_path',
    'claimed_value', 'unit', 'lower_bound', 'upper_bound', 'validation_status',
    'notes', 'validated_by', 'version',
  ],
  generated_proposals: [
    'organisation_id', 'assessment_id', 'target_type', 'target_id', 'operation',
    'proposed_changes', 'rationale', 'status', 'reviewed_by', 'reviewed_at', 'version',
  ],
  accelerator_proposals: [
    'organisation_id', 'assessment_id', 'run_id', 'kind', 'item_key', 'target_type',
    'target_id', 'target_version', 'operation', 'proposed_changes', 'review_status',
    'application_status', 'reviewed_by', 'reviewed_at', 'applied_by', 'applied_at',
    'version',
  ],
  accelerator_proposal_fields: [
    'proposal_id', 'field_path', 'proposed_value', 'confidence',
    'source_artifact_id', 'source_validation_id', 'source_quote', 'provenance',
  ],
  report_snapshots: [
    'organisation_id', 'assessment_id', 'title', 'status', 'sections',
    'source_version', 'model', 'generated_by', 'version', 'created_at',
  ],
  assessment_governance_decisions: [
    'organisation_id', 'assessment_id', 'opportunity_id', 'decision', 'rationale',
    'gate_snapshot', 'decided_by', 'created_at',
  ],
} satisfies Record<string, string[]>

const rowSchema = z.object({
  id: z.string().uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
}).strict()

const snapshotSchema = z.object({
  format: z.literal(1),
  database: z.string(),
  tables: z.record(z.string(), z.array(rowSchema)),
}).strict()

export type TrustSnapshot = z.infer<typeof snapshotSchema>

export function requireLocalTestDatabase(connectionString: string | undefined) {
  if (!connectionString) throw new Error('Set LATITUDE_TEST_DATABASE_URL explicitly; DATABASE_URL is not used.')
  let url: URL
  try {
    url = new URL(connectionString)
  } catch {
    throw new Error('The explicit test database URL is invalid.')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !/^\/latitude_[a-z0-9_]+_test$/.test(url.pathname)) {
    throw new Error('Upgrade auditing requires a local latitude_*_test database.')
  }
  return url.pathname.slice(1)
}

export async function captureTrustSnapshot(db: Client, database: string): Promise<TrustSnapshot> {
  const snapshot: TrustSnapshot = { format: 1, database, tables: {} }
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  try {
    for (const [table, columns] of Object.entries(protectedColumns)) {
      const values = columns.map(column => `"${column}"`).join(', ')
      const rows = await db.query<{ id: string; payload: string }>(
        `SELECT id::text, jsonb_build_array(${values})::text AS payload
         FROM "${table}" ORDER BY id`,
      )
      snapshot.tables[table] = rows.rows.map(row => ({
        id: row.id,
        digest: createHash('sha256').update(row.payload).digest('hex'),
      }))
    }
    await db.query('COMMIT')
    return snapshot
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  }
}

export function compareTrustSnapshots(before: TrustSnapshot, after: TrustSnapshot) {
  if (before.database !== after.database) {
    throw new Error('The upgrade snapshots belong to different test databases.')
  }
  const failures: { table: string; id: string; reason: 'missing' | 'changed' }[] = []
  for (const table of Object.keys(protectedColumns)) {
    const previous = before.tables[table]
    const current = after.tables[table]
    if (!previous || !current) throw new Error(`Snapshot is missing the ${table} contract.`)
    if (new Set(previous.map(row => row.id)).size !== previous.length
      || new Set(current.map(row => row.id)).size !== current.length) {
      throw new Error(`Snapshot contains duplicate ${table} identifiers.`)
    }
    const currentById = new Map(current.map(row => [row.id, row.digest]))
    for (const row of previous) {
      const digest = currentById.get(row.id)
      if (digest === undefined) failures.push({ table, id: row.id, reason: 'missing' })
      else if (digest !== row.digest) failures.push({ table, id: row.id, reason: 'changed' })
    }
  }
  return failures
}

export function requirePopulatedUpgradeFixture(snapshot: TrustSnapshot) {
  for (const table of [
    'assessment_opportunities', 'assessment_validation_records',
    'accelerator_proposals', 'report_snapshots',
  ]) {
    if (!snapshot.tables[table]?.length) {
      throw new Error(`Seed legacy ${table} records before auditing the upgrade.`)
    }
  }
}

async function main() {
  const [mode, filename, ...extra] = process.argv.slice(2)
  if (!['capture', 'verify'].includes(mode) || !filename || extra.length) {
    throw new Error('Usage: tsx execution/verify-workflow-upgrade.ts capture|verify .tmp/snapshot.json')
  }
  const connectionString = process.env.LATITUDE_TEST_DATABASE_URL
  const database = requireLocalTestDatabase(connectionString)
  const db = new Client({ connectionString })
  await db.connect()
  try {
    const snapshot = await captureTrustSnapshot(db, database)
    requirePopulatedUpgradeFixture(snapshot)
    if (mode === 'capture') {
      await mkdir(dirname(resolve(filename)), { recursive: true })
      await writeFile(filename, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx' })
      console.log(JSON.stringify({
        database,
        captured: Object.fromEntries(Object.entries(snapshot.tables).map(([table, rows]) => [table, rows.length])),
      }))
    } else {
      const before = snapshotSchema.parse(JSON.parse(await readFile(filename, 'utf8')))
      requirePopulatedUpgradeFixture(before)
      const failures = compareTrustSnapshots(before, snapshot)
      if (failures.length) {
        console.error(JSON.stringify({ database, failures }))
        process.exitCode = 1
      } else {
        console.log(JSON.stringify({ database, preserved: true }))
      }
    }
  } finally {
    await db.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Upgrade audit failed.')
    process.exitCode = 1
  })
}
