/*
# Latitude pilot & governance registers

1. New Tables
- `assessment_pilot_plans`: reviewable pilot plans.
- `assessment_governance_register_items`: governance register entries.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

CREATE TABLE IF NOT EXISTS assessment_pilot_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES assessment_opportunities(id) ON DELETE SET NULL,
  roadmap_initiative_id uuid REFERENCES roadmap_initiatives(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 240),
  objective text NOT NULL DEFAULT '' CHECK (char_length(objective) <= 3000),
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'review', 'ready', 'in_progress', 'complete', 'cancelled')),
  start_date date,
  target_date date,
  success_measures jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(success_measures) = 'array'),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 3000),
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(provenance) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (target_date IS NULL OR start_date IS NULL OR target_date >= start_date)
);

CREATE INDEX IF NOT EXISTS assessment_pilot_plans_assessment_idx
  ON assessment_pilot_plans(assessment_id, status, target_date NULLS LAST);

CREATE TABLE IF NOT EXISTS assessment_governance_register_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES assessment_opportunities(id) ON DELETE SET NULL,
  pilot_plan_id uuid REFERENCES assessment_pilot_plans(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 240),
  control_text text NOT NULL DEFAULT '' CHECK (char_length(control_text) <= 3000),
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  review_cadence text NOT NULL DEFAULT '' CHECK (char_length(review_cadence) <= 160),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'review', 'active', 'retired')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 3000),
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(provenance) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assessment_governance_register_items_assessment_idx
  ON assessment_governance_register_items(assessment_id, status, updated_at DESC);

COMMENT ON TABLE assessment_pilot_plans IS
  'Reviewable, assessment-scoped pilot plans created only from accepted accelerator proposals.';

COMMENT ON TABLE assessment_governance_register_items IS
  'Assessment governance controls/register entries promoted from accepted accelerator proposals.';
