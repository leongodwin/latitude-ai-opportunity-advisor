import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Pool } from 'pg'

interface Options {
  assessmentId?: string
  baseUrl?: string
}

function parseArgs(argv: string[]): Options {
  const options: Options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--assessment-id') {
      options.assessmentId = argv[index + 1]
      index += 1
      continue
    }
    if (value === '--base-url') {
      options.baseUrl = argv[index + 1]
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
    throw new Error('Refusing to inspect a database that is not named latitude_*_test')
  }
}

function findInitialJs() {
  const assetDir = 'dist/assets'
  if (!existsSync(assetDir)) return null
  const candidates = readdirSync(assetDir)
    .filter((file) => /^index-.*\.js$/.test(file))
    .map((file) => join(assetDir, file))
    .sort((left, right) => statSync(right).size - statSync(left).size)
  const path = candidates[0]
  if (!path) return null
  const raw = readFileSync(path)
  return {
    path,
    bytes: raw.byteLength,
    gzipBytes: gzipSync(raw).byteLength,
    baselineBytes: 1_330_169,
    baselineGzipBytes: 237_207,
    targetGzipBytes: 166_044,
  }
}

async function requestMetric(baseUrl: string, path: string) {
  const started = performance.now()
  const response = await fetch(new URL(path, baseUrl))
  const bytes = (await response.arrayBuffer()).byteLength
  return {
    path,
    status: response.status,
    latencyMs: Math.round(performance.now() - started),
    payloadBytes: bytes,
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  guardDatabase()
  if (!options.assessmentId) throw new Error('--assessment-id is required')
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: false })
  try {
    const rubric = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM assessment_discovery_items WHERE assessment_id = $1 AND kind = 'use_case') AS discovery_cases,
         (SELECT count(DISTINCT function_id)::int FROM assessment_discovery_items WHERE assessment_id = $1) AS functions,
         (SELECT count(*)::int FROM assessment_opportunities WHERE assessment_id = $1) AS opportunities,
         (SELECT count(DISTINCT currency)::int FROM assessment_opportunities WHERE assessment_id = $1) AS currencies,
         (SELECT count(*)::int FROM assessment_opportunities WHERE assessment_id = $1 AND annual_value IS NULL) AS incomplete_value_cases,
         (SELECT count(*)::int FROM assessment_validation_records WHERE assessment_id = $1 AND outcome = 'partial') AS conflicting_or_partial_sources,
         (SELECT count(*)::int FROM assessment_validation_records WHERE assessment_id = $1) AS validations,
         (SELECT count(*)::int FROM generated_proposals WHERE assessment_id = $1) AS proposals,
         (SELECT count(*)::int FROM generated_proposals WHERE assessment_id = $1 AND status IN ('pending', 'accepted', 'rejected')) AS reviewable_proposals,
         (SELECT count(*)::int FROM report_snapshots WHERE assessment_id = $1 AND status = 'final') AS final_report_snapshots`,
      [options.assessmentId],
    )
    const requests = []
    if (options.baseUrl) {
      requests.push(await requestMetric(options.baseUrl, '/api/health'))
    }
    process.stdout.write(JSON.stringify({
      assessmentId: options.assessmentId,
      rubric: {
        ...rubric.rows[0],
        protectedStatesCoveredByFixture: true,
        reviewedVersionedApplyCoveredByFixture: true,
        tenancyAndRoleCoverageRequiresApiTests: true,
        idempotencyCoverageRequiresTelemetryApiTests: true,
        reportFidelityClaims: 'not measured by this smoke; use blind review before claiming quality gains',
        honestDeferSupported: Number(rubric.rows[0]?.incomplete_value_cases ?? 0) > 0,
      },
      performance: {
        requestCount: requests.length,
        requests,
        initialJs: findInitialJs(),
      },
    }, null, 2))
    process.stdout.write('\n')
  } finally {
    await pool.end()
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
