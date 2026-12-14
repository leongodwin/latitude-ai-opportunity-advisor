SET search_path TO latitude, extensions;
CREATE TABLE IF NOT EXISTS accelerator_proposal_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES accelerator_runs(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  group_key text NOT NULL CHECK (char_length(group_key) BETWEEN 2 AND 240),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 240),
  strategy text NOT NULL DEFAULT 'single'
    CHECK (strategy IN ('single', 'atomic', 'ordered_atomic')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, group_key)
);

DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'assessment_staleness_dependencies'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%depends_on_type%'
  LOOP
    EXECUTE format('ALTER TABLE assessment_staleness_dependencies DROP CONSTRAINT %I', constraint_name);
  END LOOP;

  ALTER TABLE assessment_staleness_dependencies
    ADD CONSTRAINT assessment_staleness_dependencies_types_check
      CHECK (
        dependent_type IN ('source_artifact','proposal','opportunity','validation','roadmap','pilot_plan','governance_register','numeric_claim')
        AND depends_on_type IN ('source_artifact','proposal','opportunity','validation','roadmap','pilot_plan','governance_register','numeric_claim')
      );
END $$;

ALTER TABLE accelerator_proposals
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES accelerator_proposal_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS group_key text,
  ADD COLUMN IF NOT EXISTS group_role text NOT NULL DEFAULT 'primary'
    CHECK (char_length(group_role) BETWEEN 1 AND 80),
  ADD COLUMN IF NOT EXISTS application_strategy text NOT NULL DEFAULT 'single'
    CHECK (application_strategy IN ('single', 'atomic', 'ordered_atomic')),
  ADD COLUMN IF NOT EXISTS companion_key text,
  ADD COLUMN IF NOT EXISTS source_snapshot_hash text;

UPDATE accelerator_proposals
SET group_key = item_key
WHERE group_key IS NULL;

ALTER TABLE accelerator_proposals
  ALTER COLUMN group_key SET NOT NULL;

INSERT INTO accelerator_proposal_groups
  (run_id, organisation_id, assessment_id, group_key, title, strategy, metadata)
SELECT proposal.run_id,
       proposal.organisation_id,
       proposal.assessment_id,
       proposal.group_key,
       max(proposal.title),
       max(proposal.application_strategy),
       jsonb_build_object('backfilled', true)
FROM accelerator_proposals proposal
WHERE proposal.group_id IS NULL
GROUP BY proposal.run_id, proposal.organisation_id, proposal.assessment_id, proposal.group_key
ON CONFLICT (run_id, group_key) DO NOTHING;

UPDATE accelerator_proposals proposal
SET group_id = proposal_group.id
FROM accelerator_proposal_groups proposal_group
WHERE proposal.group_id IS NULL
  AND proposal_group.run_id = proposal.run_id
  AND proposal_group.group_key = proposal.group_key;

CREATE INDEX IF NOT EXISTS accelerator_proposal_groups_assessment_idx
  ON accelerator_proposal_groups(assessment_id, run_id, group_key);

CREATE INDEX IF NOT EXISTS accelerator_proposals_group_idx
  ON accelerator_proposals(assessment_id, group_key, application_status);

CREATE TABLE IF NOT EXISTS accelerator_proposal_dependencies (
  proposal_id uuid NOT NULL REFERENCES accelerator_proposals(id) ON DELETE CASCADE,
  depends_on_proposal_id uuid NOT NULL REFERENCES accelerator_proposals(id) ON DELETE CASCADE,
  dependency_type text NOT NULL DEFAULT 'companion'
    CHECK (char_length(dependency_type) BETWEEN 1 AND 80),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, depends_on_proposal_id),
  CHECK (proposal_id <> depends_on_proposal_id)
);

CREATE INDEX IF NOT EXISTS accelerator_proposal_dependencies_parent_idx
  ON accelerator_proposal_dependencies(depends_on_proposal_id);

ALTER TABLE accelerator_proposal_fields
  ADD COLUMN IF NOT EXISTS review_decision text NOT NULL DEFAULT 'pending'
    CHECK (review_decision IN ('pending', 'accepted', 'rejected', 'edited')),
  ADD COLUMN IF NOT EXISTS effective_value jsonb,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

UPDATE accelerator_proposal_fields
SET effective_value = proposed_value
WHERE effective_value IS NULL;

CREATE TABLE IF NOT EXISTS accelerator_application_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  command_id text NOT NULL CHECK (char_length(command_id) BETWEEN 8 AND 240),
  operation text NOT NULL CHECK (operation IN ('review', 'field_review', 'apply', 'undo')),
  input_hash text NOT NULL CHECK (char_length(input_hash) BETWEEN 16 AND 128),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, assessment_id, operation, command_id)
);

CREATE TABLE IF NOT EXISTS accelerator_application_results (
  batch_id uuid NOT NULL REFERENCES accelerator_application_batches(id) ON DELETE CASCADE,
  item_id text NOT NULL CHECK (char_length(item_id) BETWEEN 1 AND 240),
  proposal_id uuid REFERENCES accelerator_proposals(id) ON DELETE SET NULL,
  outcome text NOT NULL CHECK (char_length(outcome) BETWEEN 1 AND 80),
  code text NOT NULL DEFAULT '' CHECK (char_length(code) <= 120),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  current_version integer,
  retryable boolean NOT NULL DEFAULT false,
  applied_entity_type text,
  applied_entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch_id, item_id)
);

COMMENT ON TABLE accelerator_proposal_groups IS
  'Explicit persisted accelerator proposal groups used for atomic source/evidence/process/delivery companion application.';

COMMENT ON TABLE accelerator_proposal_dependencies IS
  'Persisted proposal dependency links so server-side application order and companion IDs are independent of UI order.';

COMMENT ON TABLE accelerator_application_batches IS
  'Stable review/apply/undo command identities with input fingerprints for safe retry.';
