import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compareTrustSnapshots,
  requireLocalTestDatabase,
  requirePopulatedUpgradeFixture,
  type TrustSnapshot,
} from '../../execution/verify-workflow-upgrade'

function fixture(): TrustSnapshot {
  const tables = [
    'assessment_opportunities', 'assessment_validation_records', 'source_artifacts',
    'numeric_claim_validations', 'generated_proposals', 'accelerator_proposals',
    'accelerator_proposal_fields', 'report_snapshots', 'assessment_governance_decisions',
  ]
  return {
    format: 1,
    database: 'latitude_upgrade_test',
    tables: Object.fromEntries(tables.map(table => [
      table,
      [{ id: 'c44fb8e6-9b84-4ba0-abf4-0f83d53dd34a', digest: 'a'.repeat(64) }],
    ])),
  }
}

test('upgrade audit refuses implicit, non-test and remote databases without leaking the URL', () => {
  assert.throws(() => requireLocalTestDatabase(undefined), /explicitly/)
  for (const url of [
    'postgres://synthetic:never-print@localhost/latitude',
    'postgres://synthetic:never-print@remote.example/latitude_upgrade_test',
    'https://localhost/latitude_upgrade_test',
    'not a URL',
  ]) {
    assert.throws(() => requireLocalTestDatabase(url), error => (
      error instanceof Error && !error.message.includes('never-print')
    ))
  }
  assert.equal(
    requireLocalTestDatabase('postgres://synthetic@127.0.0.1/latitude_upgrade_test'),
    'latitude_upgrade_test',
  )
})

test('upgrade comparison allows new structural rows but detects changed and removed history', () => {
  const before = fixture()
  const after = structuredClone(before)
  after.tables.report_snapshots.push({
    id: '3035a6e2-b93f-4267-aac4-8fcda1f4b8a2', digest: 'b'.repeat(64),
  })
  assert.deepEqual(compareTrustSnapshots(before, after), [])
  after.tables.assessment_validation_records[0].digest = 'c'.repeat(64)
  after.tables.report_snapshots.shift()
  assert.deepEqual(compareTrustSnapshots(before, after), [
    {
      table: 'assessment_validation_records',
      id: 'c44fb8e6-9b84-4ba0-abf4-0f83d53dd34a',
      reason: 'changed',
    },
    {
      table: 'report_snapshots',
      id: 'c44fb8e6-9b84-4ba0-abf4-0f83d53dd34a',
      reason: 'missing',
    },
  ])
})

test('upgrade comparison rejects wrong scopes, missing contracts, duplicates and empty fixtures', () => {
  const before = fixture()
  const after = fixture()
  after.database = 'latitude_other_test'
  assert.throws(() => compareTrustSnapshots(before, after), /different test databases/)
  after.database = before.database
  delete after.tables.report_snapshots
  assert.throws(() => compareTrustSnapshots(before, after), /missing/)
  after.tables.report_snapshots = [...before.tables.report_snapshots, ...before.tables.report_snapshots]
  assert.throws(() => compareTrustSnapshots(before, after), /duplicate/)
  before.tables.assessment_validation_records = []
  assert.throws(() => requirePopulatedUpgradeFixture(before), /Seed legacy/)
})
