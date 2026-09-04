import assert from 'node:assert/strict'
import test from 'node:test'
import { AppError } from '../lib/errors'
import {
  assertGenericOpportunityMutationAllowed,
  assertHumanEvidenceAttestation,
  assertProposalChangesAllowed,
  assertTrustedSharedSource,
  stableInputHash,
} from './workflow-policy'

const actor = { userId: 'user-1', role: 'consultant' as const, source: 'human' as const }

test('generic opportunity edits cannot confer protected status or value validation', () => {
  assert.throws(
    () => assertGenericOpportunityMutationAllowed({ status: 'validated' }, actor),
    /explicit governance command/i,
  )
  assert.throws(
    () => assertGenericOpportunityMutationAllowed({ status: 'approved' }, actor),
    /explicit governance command/i,
  )
  assert.throws(
    () => assertGenericOpportunityMutationAllowed({ valueValidated: true }, actor),
    /value attestation command/i,
  )
})

test('generated proposals cannot confirm evidence or protected opportunity fields', () => {
  assert.throws(
    () => assertProposalChangesAllowed('validation', { outcome: 'confirmed' }),
    /cannot confirm or validate evidence/i,
  )
  assert.throws(
    () => assertProposalChangesAllowed('opportunity', { valueValidated: true }),
    /value attestation command/i,
  )
})

test('confirmed evidence requires active registered source artifact, not arbitrary source labels', () => {
  try {
    assertHumanEvidenceAttestation({
      outcome: 'confirmed',
      status: 'validated',
      rationale: 'Reviewed with accountable owner',
      sourceReference: 'Very detailed but still arbitrary label from a pasted template',
      provenance: 'organisation',
      evidenceType: 'interview',
    }, actor)
    assert.fail('Expected attestation to reject label-only evidence')
  } catch (error) {
    assert.ok(error instanceof AppError)
    assert.equal(error.code, 'trusted_source_required')
  }
})

test('bulk shared evidence requires an explicit shared source artifact', () => {
  assert.throws(
    () => assertTrustedSharedSource({
      shared: {
        response: 'Shared baseline response',
        sourceReference: 'Workshop',
      },
      subjects: [{}, {}],
    }),
    /shared source artifact/i,
  )
})

test('stable input hashing is canonical for idempotent commands', () => {
  assert.equal(
    stableInputHash({ b: 2, a: { z: 1, y: 2 } }),
    stableInputHash({ a: { y: 2, z: 1 }, b: 2 }),
  )
})
