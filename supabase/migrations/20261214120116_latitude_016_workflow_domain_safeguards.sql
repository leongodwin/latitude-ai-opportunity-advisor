SET search_path TO latitude, extensions;
ALTER TABLE assessments
  ADD COLUMN IF NOT EXISTS process_granularity text NOT NULL DEFAULT 'standard'
    CHECK (process_granularity IN ('rapid', 'standard', 'deep')),
  ADD COLUMN IF NOT EXISTS launch_config jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(launch_config) = 'object');

UPDATE assessments
SET process_granularity = depth
WHERE process_granularity = 'standard' AND depth IN ('rapid', 'deep');

ALTER TABLE source_artifacts
  ADD COLUMN IF NOT EXISTS contributor text NOT NULL DEFAULT ''
    CHECK (char_length(contributor) <= 240),
  ADD COLUMN IF NOT EXISTS excerpt text NOT NULL DEFAULT ''
    CHECK (char_length(excerpt) <= 4000);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'source_artifacts'::regclass
      AND conname = 'source_artifacts_kind_check'
  ) THEN
    ALTER TABLE source_artifacts DROP CONSTRAINT source_artifacts_kind_check;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'source_artifacts'::regclass
      AND conname = 'source_artifacts_kind_domain_check'
  ) THEN
    ALTER TABLE source_artifacts
      ADD CONSTRAINT source_artifacts_kind_domain_check
      CHECK (kind IN ('document','interview','workshop','system','data_extract','other'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS workflow_operation_results (
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  operation_type text NOT NULL CHECK (char_length(operation_type) BETWEEN 2 AND 120),
  operation_id text NOT NULL CHECK (char_length(operation_id) BETWEEN 8 AND 120),
  input_hash text NOT NULL CHECK (char_length(input_hash) BETWEEN 16 AND 128),
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (organisation_id, assessment_id, operation_type, operation_id)
);

CREATE INDEX IF NOT EXISTS workflow_operation_results_assessment_idx
  ON workflow_operation_results(assessment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assessment_evidence_attestations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  validation_id uuid NOT NULL REFERENCES assessment_validation_records(id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('confirmed','partial','rejected','not_applicable')),
  status text NOT NULL CHECK (status IN ('open','validated','superseded')),
  rationale text NOT NULL CHECK (char_length(rationale) BETWEEN 2 AND 4000),
  source_artifact_id uuid REFERENCES source_artifacts(id) ON DELETE SET NULL,
  source_reference text NOT NULL DEFAULT '' CHECK (char_length(source_reference) <= 1000),
  attested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessment_evidence_attestations_validation_idx
  ON assessment_evidence_attestations(validation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assessment_opportunity_attestations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES assessment_opportunities(id) ON DELETE CASCADE,
  command text NOT NULL CHECK (command IN ('validate')),
  target_status text NOT NULL CHECK (target_status IN ('validated')),
  rationale text NOT NULL CHECK (char_length(rationale) BETWEEN 2 AND 4000),
  evidence_validation_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_validation_ids) = 'array'),
  attested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessment_opportunity_attestations_opportunity_idx
  ON assessment_opportunity_attestations(opportunity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assessment_value_attestations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES assessment_opportunities(id) ON DELETE CASCADE,
  rationale text NOT NULL CHECK (char_length(rationale) BETWEEN 2 AND 4000),
  source_validation_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_validation_ids) = 'array'),
  source_artifact_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_artifact_ids) = 'array'),
  benefit_kind text CHECK (benefit_kind IN (
    'cashable_savings','incremental_contribution','capacity_released','risk_reduction','other'
  )),
  allocation jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(allocation) = 'object'),
  attested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessment_value_attestations_opportunity_idx
  ON assessment_value_attestations(opportunity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assessment_scoring_attestations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES assessment_opportunities(id) ON DELETE CASCADE,
  rationale text NOT NULL CHECK (char_length(rationale) BETWEEN 2 AND 4000),
  fields jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(fields) = 'array'),
  attested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessment_scoring_attestations_opportunity_idx
  ON assessment_scoring_attestations(opportunity_id, created_at DESC);

ALTER TABLE assessment_preparation_tasks
  ADD COLUMN IF NOT EXISTS source_artifact_id uuid REFERENCES source_artifacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS outcome_notes text NOT NULL DEFAULT ''
    CHECK (char_length(outcome_notes) <= 4000);

ALTER TABLE assessment_decision_asks
  ADD COLUMN IF NOT EXISTS source_artifact_id uuid REFERENCES source_artifacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS response text NOT NULL DEFAULT ''
    CHECK (char_length(response) <= 4000);

COMMENT ON TABLE workflow_operation_results IS
  'Tenant- and assessment-scoped idempotent command outcomes for replay-safe workflow mutations.';
