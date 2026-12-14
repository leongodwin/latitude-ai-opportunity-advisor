SET search_path TO latitude, extensions;
ALTER TABLE assessment_pilot_plans
  ADD COLUMN IF NOT EXISTS measurement_targets jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(measurement_targets) = 'array'),
  ADD COLUMN IF NOT EXISTS measured_outcomes jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(measured_outcomes) = 'array'),
  ADD COLUMN IF NOT EXISTS origin_key text NOT NULL DEFAULT ''
    CHECK (char_length(origin_key) <= 240);

CREATE UNIQUE INDEX IF NOT EXISTS assessment_pilot_plans_origin_idx
  ON assessment_pilot_plans(assessment_id, origin_key)
  WHERE origin_key <> '' AND status <> 'cancelled';

ALTER TABLE assessment_governance_register_items
  ADD COLUMN IF NOT EXISTS evidence_validation_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_validation_ids) = 'array'),
  ADD COLUMN IF NOT EXISTS source_artifact_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_artifact_ids) = 'array'),
  ADD COLUMN IF NOT EXISTS origin_key text NOT NULL DEFAULT ''
    CHECK (char_length(origin_key) <= 240);

CREATE UNIQUE INDEX IF NOT EXISTS assessment_governance_register_origin_idx
  ON assessment_governance_register_items(assessment_id, origin_key)
  WHERE origin_key <> '' AND status <> 'retired';

CREATE TABLE IF NOT EXISTS assessment_pilot_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  pilot_plan_id uuid NOT NULL REFERENCES assessment_pilot_plans(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('continue','change','stop','approve','defer','reject')),
  rationale text NOT NULL CHECK (char_length(rationale) BETWEEN 2 AND 4000),
  evidence_validation_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_validation_ids) = 'array'),
  evidence_artifact_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_artifact_ids) = 'array'),
  observed_on date,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessment_pilot_decisions_plan_idx
  ON assessment_pilot_decisions(pilot_plan_id, created_at DESC);

-- Keep the persisted progress column useful for list views and integrations.
-- This mirrors server/lib/assessment-progress.ts and counts distinct subjects.
CREATE OR REPLACE FUNCTION recalculate_assessment_progress(target_assessment uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  selected_discovery integer;
  opportunity_count integer;
  complete_opportunities integer;
  confirmed_evidence integer;
  process_validations integer;
  confirmed_process_validations integer;
  value_count integer;
  roadmap_ready integer;
  confirmed_decisions integer;
  calculated integer;
BEGIN
  WITH opportunities AS (
    SELECT id, discovery_item_id, process_knowledge_id
    FROM assessment_opportunities
    WHERE assessment_id = target_assessment AND status <> 'archived'
  ),
  validations AS (
    SELECT v.*,
      (
        SELECT o.id
        FROM opportunities o
        WHERE o.id = v.opportunity_id
           OR (v.opportunity_id IS NULL AND o.discovery_item_id = v.discovery_item_id)
           OR (v.opportunity_id IS NULL AND o.process_knowledge_id = v.knowledge_item_id)
        ORDER BY o.id
        LIMIT 1
      ) AS linked_opportunity_id
    FROM assessment_validation_records v
    WHERE v.assessment_id = target_assessment AND v.status <> 'superseded'
  ),
  trusted_confirmed AS (
    SELECT *
    FROM validations v
    WHERE v.status = 'validated'
      AND v.outcome = 'confirmed'
      AND v.source_artifact_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM source_artifacts artifact
        WHERE artifact.id = v.source_artifact_id
          AND artifact.assessment_id = target_assessment
          AND artifact.status = 'active'
      )
  ),
  roadmap AS (
    SELECT DISTINCT r.opportunity_id
    FROM roadmap_initiatives r
    WHERE r.assessment_id = target_assessment AND r.opportunity_id IS NOT NULL
      AND r.status <> 'cancelled' AND r.owner_user_id IS NOT NULL
      AND r.target_date IS NOT NULL AND jsonb_array_length(r.success_measures) > 0
  )
  SELECT
    (SELECT count(*)::int FROM assessment_discovery_items
     WHERE assessment_id = target_assessment AND kind = 'use_case' AND status = 'selected'),
    (SELECT count(*)::int FROM opportunities),
    (SELECT count(*)::int FROM assessment_opportunities
     WHERE assessment_id = target_assessment AND status <> 'archived'
       AND title <> '' AND description <> '' AND desired_outcome <> ''
       AND owner_user_id IS NOT NULL AND next_step <> ''),
    (SELECT count(DISTINCT linked_opportunity_id)::int FROM trusted_confirmed
     WHERE linked_opportunity_id IS NOT NULL),
    (SELECT count(DISTINCT subject_type || ':' || knowledge_item_id::text)::int FROM validations
     WHERE subject_type IN ('process', 'activity') AND knowledge_item_id IS NOT NULL),
    (SELECT count(DISTINCT subject_type || ':' || knowledge_item_id::text)::int FROM trusted_confirmed
     WHERE subject_type IN ('process', 'activity') AND knowledge_item_id IS NOT NULL),
    (SELECT count(*)::int FROM assessment_opportunities
     WHERE assessment_id = target_assessment AND status <> 'archived'
       AND (annual_value IS NOT NULL OR annual_value_low IS NOT NULL
         OR annual_value_base IS NOT NULL OR annual_value_high IS NOT NULL)),
    (SELECT count(*)::int FROM roadmap
     WHERE opportunity_id IN (SELECT id FROM opportunities)),
    (SELECT count(DISTINCT linked_opportunity_id)::int FROM trusted_confirmed
     WHERE linked_opportunity_id IS NOT NULL AND subject_type = 'decision')
  INTO selected_discovery, opportunity_count, complete_opportunities,
       confirmed_evidence, process_validations, confirmed_process_validations,
       value_count, roadmap_ready, confirmed_decisions;

  calculated := LEAST(100,
    CASE WHEN selected_discovery > 0 THEN 15 ELSE 0 END
    + round(15 * LEAST(confirmed_evidence::numeric / GREATEST(opportunity_count, 1), 1))
    + round(15 * CASE WHEN process_validations > 0
                      THEN LEAST(confirmed_process_validations::numeric / process_validations, 1)
                      ELSE 0 END)
    + round(15 * LEAST(complete_opportunities::numeric / GREATEST(opportunity_count, 1), 1))
    + round(15 * LEAST(value_count::numeric / GREATEST(opportunity_count, 1), 1))
    + round(15 * LEAST(roadmap_ready::numeric / GREATEST(opportunity_count, 1), 1))
    + round(10 * LEAST(confirmed_decisions::numeric / GREATEST(opportunity_count, 1), 1))
  );

  UPDATE assessments
  SET progress = calculated, updated_at = now()
  WHERE id = target_assessment;
END;
$$;

DROP TRIGGER IF EXISTS assessment_pilot_progress_trigger ON assessment_pilot_plans;
CREATE TRIGGER assessment_pilot_progress_trigger
AFTER INSERT OR UPDATE OR DELETE ON assessment_pilot_plans
FOR EACH ROW EXECUTE FUNCTION assessment_progress_trigger();
