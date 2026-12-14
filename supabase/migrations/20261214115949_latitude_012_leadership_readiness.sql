/*
# Latitude leadership readiness

1. Modified Tables
- `assessment_validation_records`: adds `source_artifact_id`.
- `report_snapshots`: adds `profile_version`, `source_updated_at` (backfilled).
2. New Tables
- `assessment_governance_decisions`: append-only leadership decisions.
3. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

ALTER TABLE assessment_validation_records
  ADD COLUMN IF NOT EXISTS source_artifact_id uuid
    REFERENCES source_artifacts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS assessment_validation_records_source_idx
  ON assessment_validation_records(source_artifact_id);

ALTER TABLE report_snapshots
  ADD COLUMN IF NOT EXISTS profile_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS source_updated_at timestamptz NOT NULL DEFAULT now();

UPDATE report_snapshots report
SET profile_version = organisation.profile_version,
    source_updated_at = GREATEST(assessment.updated_at, organisation.updated_at)
FROM assessments assessment, organisations organisation
WHERE assessment.id = report.assessment_id
  AND organisation.id = report.organisation_id;

CREATE TABLE IF NOT EXISTS assessment_governance_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES assessment_opportunities(id) ON DELETE SET NULL,
  decision text NOT NULL CHECK (decision IN ('approve', 'validate', 'defer', 'reject')),
  rationale text NOT NULL DEFAULT '' CHECK (char_length(rationale) <= 4000),
  gate_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(gate_snapshot) = 'object'),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS governance_decisions_assessment_idx
  ON assessment_governance_decisions(assessment_id, created_at DESC);
