/*
# Latitude accelerator runs

1. New Tables
- `accelerator_runs`: durable accelerator invocations with idempotency and telemetry.
- `accelerator_proposals`: reviewable proposal items.
- `accelerator_proposal_fields`: field-level provenance.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

CREATE TABLE IF NOT EXISTS accelerator_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (char_length(kind) BETWEEN 2 AND 80),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancel_requested', 'cancelled')),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 240),
  input_hash text NOT NULL CHECK (char_length(input_hash) BETWEEN 16 AND 128),
  input_payload jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(input_payload) = 'object'),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  proposal_count integer NOT NULL DEFAULT 0 CHECK (proposal_count >= 0),
  accepted_count integer NOT NULL DEFAULT 0 CHECK (accepted_count >= 0),
  rejected_count integer NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
  applied_count integer NOT NULL DEFAULT 0 CHECK (applied_count >= 0),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  last_error text NOT NULL DEFAULT '' CHECK (char_length(last_error) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, assessment_id, kind, idempotency_key)
);

CREATE INDEX IF NOT EXISTS accelerator_runs_assessment_idx
  ON accelerator_runs(assessment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS accelerator_runs_status_idx
  ON accelerator_runs(organisation_id, assessment_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS accelerator_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES accelerator_runs(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (char_length(kind) BETWEEN 2 AND 80),
  item_key text NOT NULL CHECK (char_length(item_key) BETWEEN 2 AND 240),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 240),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  target_type text NOT NULL CHECK (char_length(target_type) BETWEEN 2 AND 80),
  target_id uuid,
  target_version integer CHECK (target_version IS NULL OR target_version > 0),
  operation text NOT NULL CHECK (operation IN ('create', 'update', 'archive')),
  proposed_changes jsonb NOT NULL CHECK (jsonb_typeof(proposed_changes) = 'object'),
  conflicts jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(conflicts) = 'array'),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'accepted', 'rejected', 'superseded')),
  application_status text NOT NULL DEFAULT 'not_applied'
    CHECK (application_status IN ('not_applied', 'applied', 'failed', 'skipped')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  applied_by uuid REFERENCES users(id) ON DELETE SET NULL,
  applied_at timestamptz,
  error_message text NOT NULL DEFAULT '' CHECK (char_length(error_message) <= 4000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, item_key)
);

CREATE INDEX IF NOT EXISTS accelerator_proposals_assessment_idx
  ON accelerator_proposals(assessment_id, review_status, application_status, created_at DESC);

CREATE INDEX IF NOT EXISTS accelerator_proposals_target_idx
  ON accelerator_proposals(assessment_id, target_type, target_id, created_at DESC);

CREATE TABLE IF NOT EXISTS accelerator_proposal_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES accelerator_proposals(id) ON DELETE CASCADE,
  field_path text NOT NULL CHECK (char_length(field_path) BETWEEN 1 AND 240),
  proposed_value jsonb NOT NULL,
  confidence text NOT NULL DEFAULT 'unverified'
    CHECK (confidence IN ('unverified', 'low', 'medium', 'high')),
  source_artifact_id uuid REFERENCES source_artifacts(id) ON DELETE SET NULL,
  source_validation_id uuid REFERENCES assessment_validation_records(id) ON DELETE SET NULL,
  source_quote text NOT NULL DEFAULT '' CHECK (char_length(source_quote) <= 4000),
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(provenance) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, field_path)
);

CREATE INDEX IF NOT EXISTS accelerator_proposal_fields_artifact_idx
  ON accelerator_proposal_fields(source_artifact_id);

CREATE INDEX IF NOT EXISTS accelerator_proposal_fields_validation_idx
  ON accelerator_proposal_fields(source_validation_id);

COMMENT ON TABLE accelerator_runs IS
  'Tenant- and assessment-scoped accelerator invocations with durable idempotency, progress and effort telemetry.';

COMMENT ON TABLE accelerator_proposals IS
  'Reviewable accelerator proposal items grouped under a persisted run and applied only after explicit human action.';

COMMENT ON TABLE accelerator_proposal_fields IS
  'Field-level provenance for accelerator proposal items, including confidence and source links.';
