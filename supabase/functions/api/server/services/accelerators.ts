import { createHash } from 'node:crypto'
import type { QueryResultRow } from 'pg'
import { pool, type Queryable } from '../db.ts'
import { AppError } from '../lib/errors.ts'

export type AcceleratorRunStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancel_requested'
  | 'cancelled'

export type AcceleratorProposalReviewStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'superseded'

export type AcceleratorProposalApplicationStatus =
  | 'not_applied'
  | 'applied'
  | 'failed'
  | 'skipped'

export type AcceleratorProposalOperation = 'create' | 'update' | 'archive'
export type AcceleratorApplicationStrategy = 'single' | 'atomic' | 'ordered_atomic'
export type AcceleratorApplicationOutcome =
  | 'created'
  | 'updated'
  | 'applied'
  | 'already_applied'
  | 'already_matching'
  | 'update_required'
  | 'conflict'
  | 'failed'
  | 'skipped'

export interface AcceleratorProposalGroupInput {
  key: string
  role?: string
  strategy?: AcceleratorApplicationStrategy
  companionKey?: string | null
  dependsOnItemKeys?: string[]
}

export interface AcceleratorProposalFieldInput {
  fieldPath: string
  proposedValue: unknown
  confidence?: 'unverified' | 'low' | 'medium' | 'high'
  sourceArtifactId?: string | null
  sourceValidationId?: string | null
  sourceQuote?: string
  provenance?: Record<string, unknown>
}

export interface AcceleratorProposalInput {
  kind: string
  itemKey: string
  title: string
  summary?: string
  targetType: string
  targetId?: string | null
  targetVersion?: number | null
  operation: AcceleratorProposalOperation
  proposedChanges: Record<string, unknown>
  conflicts?: unknown[]
  metadata?: Record<string, unknown>
  fields?: AcceleratorProposalFieldInput[]
  group?: AcceleratorProposalGroupInput
  sourceSnapshotHash?: string | null
}

export interface AcceleratorRunRecord extends QueryResultRow {
  id: string
  organisationId: string
  assessmentId: string
  kind: string
  status: AcceleratorRunStatus
  idempotencyKey: string
  inputHash: string
  inputPayload: Record<string, unknown>
  metadata: Record<string, unknown>
  progress: number
  retryCount: number
  proposalCount: number
  acceptedCount: number
  rejectedCount: number
  appliedCount: number
  failedCount: number
  durationMs: number | null
  requestedBy: string | null
  startedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  lastError: string
  workerId?: string | null
  leaseExpiresAt?: string | null
  attempt?: number
  createdAt: string
  updatedAt: string
}

export interface AcceleratorProposalRecord extends QueryResultRow {
  id: string
  runId: string
  organisationId: string
  assessmentId: string
  kind: string
  itemKey: string
  title: string
  summary: string
  targetType: string
  targetId: string | null
  targetVersion: number | null
  operation: AcceleratorProposalOperation
  proposedChanges: Record<string, unknown>
  conflicts: unknown[]
  metadata: Record<string, unknown>
  reviewStatus: AcceleratorProposalReviewStatus
  applicationStatus: AcceleratorProposalApplicationStatus
  reviewedBy: string | null
  reviewedAt: string | null
  appliedBy: string | null
  appliedAt: string | null
  errorMessage: string
  version: number
  groupId: string | null
  groupKey: string | null
  groupRole: string
  applicationStrategy: AcceleratorApplicationStrategy
  companionKey: string | null
  sourceSnapshotHash: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  fields?: AcceleratorProposalFieldRecord[]
}

export interface AcceleratorProposalFieldRecord extends QueryResultRow {
  id: string
  proposalId: string
  fieldPath: string
  proposedValue: unknown
  confidence: 'unverified' | 'low' | 'medium' | 'high'
  sourceArtifactId: string | null
  sourceValidationId: string | null
  sourceQuote: string
  provenance: Record<string, unknown>
  currentValue?: unknown
  reviewDecision: 'pending' | 'accepted' | 'rejected' | 'edited'
  effectiveValue: unknown
  reviewedBy: string | null
  reviewedAt: string | null
  createdAt: string
}

export interface AcceleratorReviewSummary {
  proposalCount: number
  acceptedCount: number
  rejectedCount: number
  appliedCount: number
  failedCount: number
}

const runSelect = `
  id,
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

export const acceleratorProposalSelect = `
  id,
  run_id AS "runId",
  organisation_id AS "organisationId",
  assessment_id AS "assessmentId",
  kind,
  item_key AS "itemKey",
  title,
  summary,
  target_type AS "targetType",
  target_id AS "targetId",
  target_version AS "targetVersion",
  operation,
  proposed_changes AS "proposedChanges",
  conflicts,
  metadata,
  review_status AS "reviewStatus",
  application_status AS "applicationStatus",
  reviewed_by AS "reviewedBy",
  reviewed_at AS "reviewedAt",
  applied_by AS "appliedBy",
  applied_at AS "appliedAt",
  error_message AS "errorMessage",
  version,
  group_id AS "groupId",
  group_key AS "groupKey",
  group_role AS "groupRole",
  application_strategy AS "applicationStrategy",
  companion_key AS "companionKey",
  source_snapshot_hash AS "sourceSnapshotHash",
  created_by AS "createdBy",
  created_at AS "createdAt",
  updated_at AS "updatedAt"`

const proposalFieldSelect = `
  id,
  proposal_id AS "proposalId",
  field_path AS "fieldPath",
  proposed_value AS "proposedValue",
  confidence,
  source_artifact_id AS "sourceArtifactId",
  source_validation_id AS "sourceValidationId",
  source_quote AS "sourceQuote",
  provenance,
  review_decision AS "reviewDecision",
  effective_value AS "effectiveValue",
  reviewed_by AS "reviewedBy",
  reviewed_at AS "reviewedAt",
  created_at AS "createdAt"`

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, stableValue(child)]),
  )
}

export function stableJsonStringify(value: unknown) {
  return JSON.stringify(stableValue(value))
}

export function hashAcceleratorInput(value: unknown) {
  return createHash('sha256')
    .update(stableJsonStringify(value))
    .digest('hex')
}

export function validateIdempotencyReuse(existingHash: string, nextHash: string) {
  if (existingHash !== nextHash) {
    throw new AppError(
      409,
      'idempotency_key_conflict',
      'This idempotency key has already been used for a different accelerator request.',
    )
  }
}

export function normalizeProposalGroup(proposal: AcceleratorProposalInput): Required<AcceleratorProposalGroupInput> {
  const metadata = proposal.metadata ?? {}
  const metadataStrategy = metadata.applicationStrategy
  const strategy = metadataStrategy === 'single' || metadataStrategy === 'atomic' || metadataStrategy === 'ordered_atomic'
    ? metadataStrategy
    : undefined
  const key = proposal.group?.key
    || (typeof metadata.groupKey === 'string' ? metadata.groupKey : '')
    || proposal.itemKey
  const role = proposal.group?.role
    || (typeof metadata.groupRole === 'string' ? metadata.groupRole : '')
    || 'primary'
  return {
    key,
    role,
    strategy: proposal.group?.strategy ?? strategy ?? (key === proposal.itemKey ? 'single' : 'ordered_atomic'),
    companionKey: proposal.group?.companionKey
      ?? (typeof metadata.companionKey === 'string' ? metadata.companionKey : null),
    dependsOnItemKeys: proposal.group?.dependsOnItemKeys
      ?? (Array.isArray(metadata.dependsOnItemKeys)
        ? metadata.dependsOnItemKeys.filter((item): item is string => typeof item === 'string')
        : []),
  }
}

export function allowedProposalActions(
  proposal: Pick<AcceleratorProposalRecord, 'reviewStatus' | 'applicationStatus' | 'operation' | 'targetVersion'>,
) {
  const canReview = proposal.applicationStatus !== 'applied' && proposal.applicationStatus !== 'skipped'
  const canApply = proposal.reviewStatus === 'accepted'
    && proposal.applicationStatus !== 'applied'
    && proposal.applicationStatus !== 'skipped'
  return {
    review: canReview ? ['accepted', 'rejected'] : [],
    apply: canApply,
    undo: proposal.applicationStatus === 'applied' && proposal.operation === 'update',
    requiresProposalExpectedVersion: true,
    requiresTargetExpectedVersion: proposal.operation === 'update' && proposal.targetVersion !== null,
  }
}

export function assertSafeAcceleratorChanges(
  targetType: string,
  proposedChanges: Record<string, unknown>,
) {
  if (targetType === 'opportunity') {
    if (proposedChanges.valueValidated === true) {
      throw new AppError(
        400,
        'unsafe_proposal',
        'Accelerator proposals cannot set valueValidated to true.',
      )
    }
    const status = proposedChanges.status
    if (status === 'validated' || status === 'approved') {
      throw new AppError(
        400,
        'unsafe_proposal',
        'Accelerator proposals cannot directly set an opportunity to validated or approved.',
      )
    }
  }

  if (targetType === 'validation') {
    if (proposedChanges.status === 'validated' || proposedChanges.outcome === 'confirmed') {
      throw new AppError(
        400,
        'unsafe_proposal',
        'Accelerator proposals cannot directly confirm or validate evidence records.',
      )
    }
  }
}

export function summariseAcceleratorProposals(
  proposals: Array<Pick<AcceleratorProposalRecord, 'reviewStatus' | 'applicationStatus'>>,
): AcceleratorReviewSummary {
  return proposals.reduce<AcceleratorReviewSummary>((summary, proposal) => {
    summary.proposalCount += 1
    if (proposal.reviewStatus === 'accepted') summary.acceptedCount += 1
    if (proposal.reviewStatus === 'rejected') summary.rejectedCount += 1
    if (proposal.applicationStatus === 'applied') summary.appliedCount += 1
    if (proposal.applicationStatus === 'failed') summary.failedCount += 1
    return summary
  }, {
    proposalCount: 0,
    acceptedCount: 0,
    rejectedCount: 0,
    appliedCount: 0,
    failedCount: 0,
  })
}

export async function createOrLoadAcceleratorRun(
  input: {
    organisationId: string
    assessmentId: string
    kind: string
    idempotencyKey: string
    inputPayload: Record<string, unknown>
    metadata?: Record<string, unknown>
    requestedBy: string
  },
  db: Queryable = pool,
) {
  const inputHash = hashAcceleratorInput(input.inputPayload)
  const inserted = await db.query<AcceleratorRunRecord>(
    `INSERT INTO accelerator_runs
      (organisation_id, assessment_id, kind, idempotency_key, input_hash,
       input_payload, metadata, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
     ON CONFLICT (organisation_id, assessment_id, kind, idempotency_key) DO NOTHING
     RETURNING ${runSelect}`,
    [
      input.organisationId,
      input.assessmentId,
      input.kind,
      input.idempotencyKey,
      inputHash,
      stableJsonStringify(input.inputPayload),
      stableJsonStringify(input.metadata ?? {}),
      input.requestedBy,
    ],
  )
  if (inserted.rowCount) {
    return { run: inserted.rows[0], reused: false as const }
  }

  const existing = await db.query<AcceleratorRunRecord>(
    `SELECT ${runSelect}
     FROM accelerator_runs
     WHERE organisation_id = $1 AND assessment_id = $2
       AND kind = $3 AND idempotency_key = $4`,
    [
      input.organisationId,
      input.assessmentId,
      input.kind,
      input.idempotencyKey,
    ],
  )
  if (!existing.rowCount) {
    throw new AppError(500, 'accelerator_run_missing', 'Accelerator run could not be created.')
  }
  validateIdempotencyReuse(existing.rows[0].inputHash, inputHash)
  return { run: existing.rows[0], reused: true as const }
}

export async function insertAcceleratorProposals(
  db: Queryable,
  args: {
    runId: string
    organisationId: string
    assessmentId: string
    createdBy: string
    proposals: AcceleratorProposalInput[]
  },
) {
  const created: AcceleratorProposalRecord[] = []
  const byItemKey = new Map<string, AcceleratorProposalRecord>()
  for (const proposal of args.proposals) {
    assertSafeAcceleratorChanges(proposal.targetType, proposal.proposedChanges)
    const group = normalizeProposalGroup(proposal)
    const groupRow = await db.query<{ id: string }>(
      `INSERT INTO accelerator_proposal_groups
       (run_id, organisation_id, assessment_id, group_key, title, strategy, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (run_id, group_key) DO UPDATE
        SET title = EXCLUDED.title,
            strategy = EXCLUDED.strategy,
            metadata = accelerator_proposal_groups.metadata || EXCLUDED.metadata,
            updated_at = now()
       RETURNING id`,
      [
       args.runId,
       args.organisationId,
       args.assessmentId,
       group.key,
       typeof proposal.metadata?.groupTitle === 'string' ? proposal.metadata.groupTitle : proposal.title,
       group.strategy,
       stableJsonStringify({
         source: 'accelerator',
         ...(proposal.metadata?.groupMetadata && typeof proposal.metadata.groupMetadata === 'object'
           ? proposal.metadata.groupMetadata as Record<string, unknown>
           : {}),
       }),
      ],
    )
    const inserted = await db.query<AcceleratorProposalRecord>(
      `INSERT INTO accelerator_proposals
       (run_id, organisation_id, assessment_id, kind, item_key, title, summary,
        target_type, target_id, target_version, operation, proposed_changes,
        conflicts, metadata, group_id, group_key, group_role, application_strategy,
        companion_key, source_snapshot_hash, created_by)
       VALUES
       ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb,
        $15, $16, $17, $18, $19, $20, $21)
       ON CONFLICT (run_id, item_key) DO UPDATE
         SET summary = EXCLUDED.summary,
             proposed_changes = EXCLUDED.proposed_changes,
             conflicts = EXCLUDED.conflicts,
             metadata = EXCLUDED.metadata,
             target_version = EXCLUDED.target_version,
             group_id = EXCLUDED.group_id,
             group_key = EXCLUDED.group_key,
             group_role = EXCLUDED.group_role,
             application_strategy = EXCLUDED.application_strategy,
             companion_key = EXCLUDED.companion_key,
             source_snapshot_hash = EXCLUDED.source_snapshot_hash,
             version = accelerator_proposals.version + 1,
             updated_at = now()
         WHERE accelerator_proposals.review_status = 'pending'
           AND accelerator_proposals.application_status <> 'applied'
       RETURNING ${acceleratorProposalSelect}`,
      [
       args.runId,
        args.organisationId,
        args.assessmentId,
        proposal.kind,
        proposal.itemKey,
        proposal.title,
        proposal.summary ?? '',
        proposal.targetType,
        proposal.targetId ?? null,
        proposal.targetVersion ?? null,
        proposal.operation,
        stableJsonStringify(proposal.proposedChanges),
        JSON.stringify(proposal.conflicts ?? []),
        stableJsonStringify(proposal.metadata ?? {}),
        groupRow.rows[0].id,
        group.key,
        group.role,
        group.strategy,
        group.companionKey,
        proposal.sourceSnapshotHash ?? null,
        args.createdBy,
      ],
    )
    let row = inserted.rows[0]
    if (!row) {
      const existing = await db.query<AcceleratorProposalRecord>(
        `SELECT ${acceleratorProposalSelect}
         FROM accelerator_proposals
         WHERE run_id = $1 AND item_key = $2`,
        [args.runId, proposal.itemKey],
      )
      row = existing.rows[0]
    }
    if (row.reviewStatus === 'pending' && row.applicationStatus !== 'applied') {
      await db.query(
        'DELETE FROM accelerator_proposal_fields WHERE proposal_id = $1',
        [row.id],
      )
      for (const field of proposal.fields ?? []) {
        await db.query(
          `INSERT INTO accelerator_proposal_fields
            (proposal_id, field_path, proposed_value, confidence, source_artifact_id,
             source_validation_id, source_quote, provenance, effective_value)
           VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8::jsonb, $3::jsonb)`,
          [
            row.id,
            field.fieldPath,
            JSON.stringify(field.proposedValue ?? null),
            field.confidence ?? 'unverified',
            field.sourceArtifactId ?? null,
            field.sourceValidationId ?? null,
            field.sourceQuote ?? '',
            stableJsonStringify(field.provenance ?? {}),
          ],
        )
      }
    }
    byItemKey.set(proposal.itemKey, row)
    created.push(row)
  }
  for (const proposal of args.proposals) {
    const child = byItemKey.get(proposal.itemKey)
    if (!child) continue
    const group = normalizeProposalGroup(proposal)
    for (const parentItemKey of group.dependsOnItemKeys) {
      const parent = byItemKey.get(parentItemKey)
      if (!parent) continue
      await db.query(
        `INSERT INTO accelerator_proposal_dependencies
          (proposal_id, depends_on_proposal_id, dependency_type, metadata)
         VALUES ($1, $2, 'companion', $3::jsonb)
         ON CONFLICT (proposal_id, depends_on_proposal_id) DO UPDATE
           SET dependency_type = EXCLUDED.dependency_type,
               metadata = EXCLUDED.metadata`,
        [child.id, parent.id, stableJsonStringify({ parentItemKey })],
      )
    }
  }
  return created
}

export async function listAcceleratorRuns(
  organisationId: string,
  assessmentId: string,
  db: Queryable = pool,
) {
  const runs = await db.query<AcceleratorRunRecord>(
    `SELECT ${runSelect}
     FROM accelerator_runs
     WHERE organisation_id = $1 AND assessment_id = $2
     ORDER BY created_at DESC`,
    [organisationId, assessmentId],
  )
  return runs.rows
}

export async function listAcceleratorProposals(
  organisationId: string,
  assessmentId: string,
  db: Queryable = pool,
) {
  const proposals = await db.query<AcceleratorProposalRecord>(
    `SELECT ${acceleratorProposalSelect}
     FROM accelerator_proposals
     WHERE organisation_id = $1 AND assessment_id = $2
     ORDER BY created_at DESC`,
    [organisationId, assessmentId],
  )
  const fields = await db.query<AcceleratorProposalFieldRecord>(
    `SELECT ${proposalFieldSelect}
     FROM accelerator_proposal_fields
     WHERE proposal_id = ANY($1::uuid[])
     ORDER BY field_path`,
    [proposals.rows.map((row) => row.id)],
  )
  const byProposalId = new Map<string, AcceleratorProposalFieldRecord[]>()
  for (const field of fields.rows) {
    const current = byProposalId.get(field.proposalId) ?? []
    current.push(field)
    byProposalId.set(field.proposalId, current)
  }
  return proposals.rows.map((proposal) => ({
    ...proposal,
    fields: byProposalId.get(proposal.id) ?? [],
  }))
}

export async function listAcceleratorProposalsPage(
  args: {
    organisationId: string
    assessmentId: string
    runId?: string
    reviewStatus?: AcceleratorProposalReviewStatus
    applicationStatus?: AcceleratorProposalApplicationStatus
    targetType?: string
    limit: number
    offset: number
  },
  db: Queryable = pool,
) {
  const where = ['organisation_id = $1', 'assessment_id = $2']
  const values: unknown[] = [args.organisationId, args.assessmentId]
  const add = (sql: string, value: unknown) => {
    values.push(value)
    where.push(sql.replace('?', `$${values.length}`))
  }
  if (args.runId) add('run_id = ?', args.runId)
  if (args.reviewStatus) add('review_status = ?', args.reviewStatus)
  if (args.applicationStatus) add('application_status = ?', args.applicationStatus)
  if (args.targetType) add('target_type = ?', args.targetType)

  const [items, count] = await Promise.all([
    db.query<AcceleratorProposalRecord>(
      `SELECT ${acceleratorProposalSelect}
       FROM accelerator_proposals
       WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC, id
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, args.limit, args.offset],
    ),
    db.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM accelerator_proposals
       WHERE ${where.join(' AND ')}`,
      values,
    ),
  ])
  const fields = items.rows.length
    ? await db.query<AcceleratorProposalFieldRecord>(
      `SELECT ${proposalFieldSelect}
       FROM accelerator_proposal_fields
       WHERE proposal_id = ANY($1::uuid[])
       ORDER BY field_path`,
      [items.rows.map((row) => row.id)],
    )
    : { rows: [] as AcceleratorProposalFieldRecord[] }
  const dependencies = items.rows.length
    ? await db.query(
      `SELECT proposal_id AS "proposalId",
              depends_on_proposal_id AS "dependsOnProposalId",
              dependency_type AS "dependencyType",
              metadata
       FROM accelerator_proposal_dependencies
       WHERE proposal_id = ANY($1::uuid[]) OR depends_on_proposal_id = ANY($1::uuid[])
       ORDER BY dependency_type, created_at`,
      [items.rows.map((row) => row.id)],
    )
    : { rows: [] as QueryResultRow[] }
  const byProposalId = new Map<string, AcceleratorProposalFieldRecord[]>()
  for (const field of fields.rows) {
    const current = byProposalId.get(field.proposalId) ?? []
    current.push(field)
    byProposalId.set(field.proposalId, current)
  }
  const dependenciesByProposalId = new Map<string, QueryResultRow[]>()
  for (const dependency of dependencies.rows) {
    for (const key of ['proposalId', 'dependsOnProposalId']) {
      const proposalId = dependency[key]
      if (typeof proposalId !== 'string') continue
      const current = dependenciesByProposalId.get(proposalId) ?? []
      current.push(dependency)
      dependenciesByProposalId.set(proposalId, current)
    }
  }
  return {
    items: items.rows.map((proposal) => ({
      ...proposal,
      fields: byProposalId.get(proposal.id) ?? [],
      dependencies: dependenciesByProposalId.get(proposal.id) ?? [],
      allowedActions: allowedProposalActions(proposal),
    })),
    total: Number(count.rows[0]?.count ?? 0),
  }
}

export async function updateAcceleratorRunState(
  runId: string,
  patch: Partial<{
    status: AcceleratorRunStatus
    progress: number
    metadata: Record<string, unknown>
    lastError: string
    incrementRetryCount: boolean
    startedAt: 'now'
    completedAt: 'now'
    cancelledAt: 'now'
    workerId: string | null
    leaseExpiresAt: string | null
  }>,
  db: Queryable = pool,
  scope?: { organisationId: string; assessmentId: string },
) {
  const assignments: string[] = []
  const values: unknown[] = []
  if (patch.status !== undefined) {
    values.push(patch.status)
    assignments.push(`status = $${values.length}`)
    if (['completed', 'failed', 'cancelled'].includes(patch.status) && patch.workerId === undefined) {
      assignments.push('worker_id = NULL')
      assignments.push('lease_expires_at = NULL')
    }
  }
  if (patch.progress !== undefined) {
    values.push(patch.progress)
    assignments.push(`progress = $${values.length}`)
  }
  if (patch.metadata !== undefined) {
    values.push(stableJsonStringify(patch.metadata))
    assignments.push(`metadata = $${values.length}::jsonb`)
  }
  if (patch.lastError !== undefined) {
    values.push(patch.lastError)
    assignments.push(`last_error = $${values.length}`)
  }
  if (patch.incrementRetryCount) {
    assignments.push('retry_count = retry_count + 1')
  }
  if (patch.workerId !== undefined) {
    values.push(patch.workerId)
    assignments.push(`worker_id = $${values.length}`)
  }
  if (patch.leaseExpiresAt !== undefined) {
    values.push(patch.leaseExpiresAt)
    assignments.push(`lease_expires_at = $${values.length}`)
  }
  if (patch.startedAt === 'now') assignments.push('started_at = COALESCE(started_at, now())')
  if (patch.completedAt === 'now') assignments.push('completed_at = now()')
  if (patch.cancelledAt === 'now') assignments.push('cancelled_at = now()')
  if (patch.completedAt === 'now' || patch.cancelledAt === 'now') {
    assignments.push(`duration_ms = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - created_at)) * 1000))::int`)
  }
  if (!assignments.length) return null
  values.push(runId)
  const runIdIndex = values.length
  if (scope) {
    values.push(scope.organisationId, scope.assessmentId)
  }
  const result = await db.query<AcceleratorRunRecord>(
    `UPDATE accelerator_runs
     SET ${assignments.join(', ')}, updated_at = now()
     WHERE id = $${runIdIndex}
       ${scope ? `AND organisation_id = $${runIdIndex + 1} AND assessment_id = $${runIdIndex + 2}` : ''}
     RETURNING ${runSelect}`,
    values,
  )
  return result.rows[0] ?? null
}

export async function refreshAcceleratorRunTelemetry(
  runId: string,
  db: Queryable = pool,
) {
  const proposals = await db.query<AcceleratorProposalRecord>(
    `SELECT review_status AS "reviewStatus", application_status AS "applicationStatus"
     FROM accelerator_proposals
     WHERE run_id = $1`,
    [runId],
  )
  const summary = summariseAcceleratorProposals(proposals.rows)
  await db.query(
    `UPDATE accelerator_runs
     SET proposal_count = $1,
         accepted_count = $2,
         rejected_count = $3,
         applied_count = $4,
         failed_count = $5,
         updated_at = now()
     WHERE id = $6`,
    [
      summary.proposalCount,
      summary.acceptedCount,
      summary.rejectedCount,
      summary.appliedCount,
      summary.failedCount,
      runId,
    ],
  )
  return summary
}

export async function processBatchItems<TItem, TResult>(
  items: TItem[],
  handler: (item: TItem, index: number) => Promise<TResult>,
) {
  const results: TResult[] = []
  const failed: Array<{ index: number; reason: string }> = []
  for (const [index, item] of items.entries()) {
    try {
      results.push(await handler(item, index))
    } catch (error) {
      failed.push({
        index,
        reason: error instanceof AppError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'This item could not be processed.',
      })
    }
  }
  return { results, failed }
}

export async function processNamedBatchItems<
  TItem extends { itemId: string },
  TResult extends { itemId: string; outcome: AcceleratorApplicationOutcome },
>(
  items: TItem[],
  handler: (item: TItem, index: number) => Promise<TResult>,
) {
  const results: Array<TResult | {
    itemId: string
    outcome: 'conflict' | 'failed'
    code: string
    message: string
    retryable: boolean
  }> = []
  for (const [index, item] of items.entries()) {
    try {
      results.push(await handler(item, index))
    } catch (error) {
      const status = error instanceof AppError ? error.status : 500
      results.push({
        itemId: item.itemId,
        outcome: status === 409 ? 'conflict' : 'failed',
        code: error instanceof AppError ? error.code : 'application_failed',
        message: error instanceof Error ? error.message : 'This item could not be processed.',
        retryable: status === 409 || status >= 500,
      })
    }
  }
  return {
    results,
    failed: results.filter((result) => result.outcome === 'conflict' || result.outcome === 'failed'),
  }
}
