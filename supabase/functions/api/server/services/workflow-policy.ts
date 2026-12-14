import { createHash } from 'node:crypto'
import type { Queryable } from '../db.ts'
import { AppError } from '../lib/errors.ts'
import type { MembershipRole } from '../types.ts'

export const protectedOpportunityStatuses = ['validated', 'approved'] as const
export type ProtectedOpportunityStatus = typeof protectedOpportunityStatuses[number]

const protectedOpportunityStatusSet = new Set<string>(protectedOpportunityStatuses)
const untrustedEvidenceProvenance = new Set(['ai_assisted', 'benchmark', 'assumption'])
const untrustedEvidenceTypes = new Set(['assumption'])

export interface TransitionActor {
  userId: string
  role: MembershipRole
  source: 'human' | 'generated' | 'legacy' | 'system'
}

export function stableInputHash(input: unknown) {
  return createHash('sha256').update(canonicalJson(input)).digest('hex')
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalJson(entryValue)}`).join(',')}}`
}

export function assertGenericOpportunityMutationAllowed(input: {
  status?: string
  valueValidated?: boolean
}, actor: TransitionActor) {
  if (input.status && protectedOpportunityStatusSet.has(input.status)) {
    throw new AppError(
      403,
      'protected_status_requires_command',
      `Opportunity status '${input.status}' requires an explicit governance command.`,
    )
  }
  if (input.valueValidated === true) {
    throw new AppError(
      403,
      'value_attestation_required',
      'Validated value cases require the explicit value attestation command.',
    )
  }
  if (actor.source !== 'human' && input.valueValidated !== undefined) {
    throw new AppError(
      403,
      'generated_value_validation_forbidden',
      'Generated or legacy paths cannot change value validation state.',
    )
  }
}

export function assertProposalChangesAllowed(
  targetType: string,
  proposedChanges: Record<string, unknown>,
) {
  if (targetType === 'opportunity') {
    assertGenericOpportunityMutationAllowed({
      status: typeof proposedChanges.status === 'string' ? proposedChanges.status : undefined,
      valueValidated: typeof proposedChanges.valueValidated === 'boolean'
        ? proposedChanges.valueValidated
        : undefined,
    }, { userId: 'proposal', role: 'consultant', source: 'generated' })
  }
  if (
    targetType === 'validation' &&
    (proposedChanges.status === 'validated' || proposedChanges.outcome === 'confirmed')
  ) {
    throw new AppError(
      403,
      'generated_evidence_attestation_forbidden',
      'Generated proposal paths cannot confirm or validate evidence.',
    )
  }
}

export function assertHumanEvidenceAttestation(input: {
  outcome?: string
  status?: string
  confidence?: string
  provenance?: string
  evidenceType?: string
  sourceReference?: string | null
  sourceArtifactId?: string | null
  rationale?: string
}, actor: TransitionActor) {
  const wantsConfirmed = input.outcome === 'confirmed' || input.status === 'validated'
  if (!wantsConfirmed) return
  if (actor.source !== 'human') {
    throw new AppError(
      403,
      'human_attestation_required',
      'Confirmed or validated evidence requires an explicit human attestation.',
    )
  }
  if (!['owner', 'admin', 'consultant'].includes(actor.role)) {
    throw new AppError(
      403,
      'insufficient_attestation_role',
      'Only owners, admins and consultants can confirm or validate evidence.',
    )
  }
  if (!input.rationale?.trim()) {
    throw new AppError(
      400,
      'attestation_rationale_required',
      'Confirmed or validated evidence requires a rationale.',
    )
  }
  if (!input.sourceArtifactId) {
    throw new AppError(
      400,
      'trusted_source_required',
      'Confirmed or validated evidence requires an active registered source artifact.',
    )
  }
  if (input.provenance && untrustedEvidenceProvenance.has(input.provenance)) {
    throw new AppError(
      403,
      'untrusted_evidence_source',
      'AI, benchmark and assumption provenance cannot be confirmed or validated directly.',
    )
  }
  if (input.evidenceType && untrustedEvidenceTypes.has(input.evidenceType)) {
    throw new AppError(
      403,
      'assumption_not_confirmed_evidence',
      'Assumptions can be reviewed, but they cannot be confirmed as evidence.',
    )
  }
}

export function assertReviewedEvidenceDefaults(input: {
  outcome?: string
  status?: string
  provenance?: string
  evidenceType?: string
}) {
  const wantsConfirmed = input.outcome === 'confirmed' || input.status === 'validated'
  if (!wantsConfirmed) return
  throw new AppError(
    403,
    'attestation_endpoint_required',
    'Create and generic update paths cannot confirm or validate evidence. Use the attestation command.',
  )
}

export interface IdempotencyResult<T> {
  status: 'created' | 'replayed'
  result?: T
}

export async function beginIdempotentOperation<T>(
  db: Queryable,
  input: {
    organisationId: string
    assessmentId: string
    operationId: string
    operationType: string
    inputHash: string
  },
): Promise<IdempotencyResult<T>> {
  const existing = await db.query<{ input_hash: string; response_payload: T | null }>(
    `SELECT input_hash, response_payload
     FROM workflow_operation_results
     WHERE organisation_id = $1 AND assessment_id = $2
       AND operation_type = $3 AND operation_id = $4
     FOR UPDATE`,
    [input.organisationId, input.assessmentId, input.operationType, input.operationId],
  )
  if (existing.rowCount) {
    const row = existing.rows[0]
    if (row.input_hash !== input.inputHash) {
      throw new AppError(
        409,
        'idempotency_conflict',
        'This operation ID was already used with different input.',
      )
    }
    return { status: 'replayed', result: row.response_payload ?? undefined }
  }
  await db.query(
    `INSERT INTO workflow_operation_results
      (organisation_id, assessment_id, operation_type, operation_id, input_hash)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.organisationId, input.assessmentId, input.operationType, input.operationId, input.inputHash],
  )
  return { status: 'created' }
}

export async function completeIdempotentOperation(
  db: Queryable,
  input: {
    organisationId: string
    assessmentId: string
    operationId: string
    operationType: string
    responsePayload: unknown
  },
) {
  await db.query(
    `UPDATE workflow_operation_results
     SET response_payload = $1::jsonb, completed_at = now()
     WHERE organisation_id = $2 AND assessment_id = $3
       AND operation_type = $4 AND operation_id = $5`,
    [
      JSON.stringify(input.responsePayload),
      input.organisationId,
      input.assessmentId,
      input.operationType,
      input.operationId,
    ],
  )
}

export interface OpportunityLinkCandidate {
  id: string
  title: string
  matchType: 'discovery' | 'process' | 'parent_process'
}

export function buildAmbiguousOpportunityError(candidates: OpportunityLinkCandidate[]) {
  void candidates
  return new AppError(
    409,
    'ambiguous_opportunity_reference',
    'Evidence matches multiple opportunities. Select the target opportunity explicitly.',
  )
}

export function assertTrustedSharedSource(input: {
  subjects: Array<{
    response?: string
    sourceReference?: string | null
    sourceArtifactId?: string | null
    observedOn?: string | null
  }>
  shared: {
    response?: string
    sourceReference?: string | null
    sourceArtifactId?: string | null
    observedOn?: string | null
  }
}) {
  if (input.subjects.length <= 1) return
  const missingPerItem = input.subjects.some((subject) =>
    subject.response === undefined &&
    subject.sourceReference === undefined &&
    subject.sourceArtifactId === undefined &&
    subject.observedOn === undefined)
  if (
    missingPerItem &&
    !input.shared.sourceArtifactId
  ) {
    throw new AppError(
      400,
      'shared_source_required',
      'Bulk evidence with shared responses across multiple targets requires an explicit shared source artifact.',
    )
  }
}
