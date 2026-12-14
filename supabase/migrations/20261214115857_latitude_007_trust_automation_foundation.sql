/*
# Latitude trust & automation foundation

1. New Tables
- `source_artifacts`: attributable source documents/interviews.
- `generated_proposals`: review-only AI-proposed changes.
- `proposal_field_provenance`: per-field provenance for proposals.
- `numeric_claim_validations`: numeric claim review state.
- `assessment_scoring_configs`: per-assessment scoring weights.
- `assessment_staleness_dependencies`: dependency graph for staleness.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

CREATE TABLE IF NOT EXISTS source_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('document','interview','system','data_extract','other')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  uri text NOT NULL DEFAULT '' CHECK (char_length(uri) <= 2000),
  content_hash text NOT NULL DEFAULT '' CHECK (char_length(content_hash) <= 128),
  captured_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS source_artifacts_assessment_idx ON source_artifacts(assessment_id, status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS source_artifacts_hash_idx
  ON source_artifacts(assessment_id, content_hash) WHERE content_hash <> '';

CREATE TABLE IF NOT EXISTS generated_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('assessment','opportunity','validation','roadmap','organisation')),
  target_id uuid,
  operation text NOT NULL CHECK (operation IN ('create','update','delete')),
  proposed_changes jsonb NOT NULL CHECK (jsonb_typeof(proposed_changes) = 'object'),
  rationale text NOT NULL DEFAULT '' CHECK (char_length(rationale) <= 4000),
  model text NOT NULL DEFAULT '' CHECK (char_length(model) <= 160),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','superseded')),
  version integer NOT NULL DEFAULT 1,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  superseded_by uuid REFERENCES generated_proposals(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS generated_proposals_assessment_idx ON generated_proposals(assessment_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS proposal_field_provenance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES generated_proposals(id) ON DELETE CASCADE,
  field_path text NOT NULL CHECK (char_length(field_path) BETWEEN 1 AND 240),
  source_artifact_id uuid REFERENCES source_artifacts(id) ON DELETE SET NULL,
  source_quote text NOT NULL DEFAULT '' CHECK (char_length(source_quote) <= 4000),
  confidence text NOT NULL DEFAULT 'unverified' CHECK (confidence IN ('unverified','low','medium','high')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, field_path)
);
CREATE INDEX IF NOT EXISTS proposal_provenance_artifact_idx ON proposal_field_provenance(source_artifact_id);

CREATE TABLE IF NOT EXISTS numeric_claim_validations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  proposal_id uuid REFERENCES generated_proposals(id) ON DELETE SET NULL,
  field_path text NOT NULL CHECK (char_length(field_path) BETWEEN 1 AND 240),
  claimed_value numeric(20,4) NOT NULL,
  unit text NOT NULL DEFAULT '' CHECK (char_length(unit) <= 40),
  lower_bound numeric(20,4),
  upper_bound numeric(20,4),
  validation_status text NOT NULL DEFAULT 'pending' CHECK (validation_status IN ('pending','confirmed','rejected')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  version integer NOT NULL DEFAULT 1,
  validated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (lower_bound IS NULL OR upper_bound IS NULL OR lower_bound <= upper_bound)
);
CREATE INDEX IF NOT EXISTS numeric_claim_validations_assessment_idx ON numeric_claim_validations(assessment_id, validation_status, updated_at DESC);

CREATE TABLE IF NOT EXISTS assessment_scoring_configs (
  assessment_id uuid PRIMARY KEY REFERENCES assessments(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  weights jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(weights) = 'object'),
  scale numeric(8,2) NOT NULL DEFAULT 100 CHECK (scale > 0 AND scale <= 10000),
  version integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assessment_staleness_dependencies (
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  dependent_type text NOT NULL CHECK (dependent_type IN ('source_artifact','proposal','opportunity','validation','roadmap')),
  dependent_id uuid NOT NULL,
  depends_on_type text NOT NULL CHECK (depends_on_type IN ('source_artifact','proposal','opportunity','validation','roadmap')),
  depends_on_id uuid NOT NULL,
  stale_since timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dependent_type, dependent_id, depends_on_type, depends_on_id)
);
CREATE INDEX IF NOT EXISTS assessment_staleness_dependencies_assessment_idx ON assessment_staleness_dependencies(assessment_id, stale_since);
