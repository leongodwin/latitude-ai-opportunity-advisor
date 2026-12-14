/*
# Latitude production workflow tables

1. Modified Tables
- `organisations`: profile, maturity and context columns.
2. New Tables
- `assessment_opportunities`: opportunities with solution, value and priority models.
- `assessment_validation_records`: attributable evidence and validation decisions.
- `roadmap_initiatives` + `roadmap_initiative_dependencies`: persisted roadmap.
3. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS profile_summary text NOT NULL DEFAULT ''
    CHECK (char_length(profile_summary) <= 4000),
  ADD COLUMN IF NOT EXISTS operating_model text NOT NULL DEFAULT ''
    CHECK (char_length(operating_model) <= 4000),
  ADD COLUMN IF NOT EXISTS primary_location text NOT NULL DEFAULT ''
    CHECK (char_length(primary_location) <= 160),
  ADD COLUMN IF NOT EXISTS annual_revenue_band text NOT NULL DEFAULT ''
    CHECK (char_length(annual_revenue_band) <= 120),
  ADD COLUMN IF NOT EXISTS technology_landscape text NOT NULL DEFAULT ''
    CHECK (char_length(technology_landscape) <= 4000),
  ADD COLUMN IF NOT EXISTS strategic_priorities jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(strategic_priorities) = 'array'),
  ADD COLUMN IF NOT EXISTS business_constraints jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(business_constraints) = 'array'),
  ADD COLUMN IF NOT EXISTS microsoft_context jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(microsoft_context) = 'object'),
  ADD COLUMN IF NOT EXISTS ai_maturity numeric(2,1)
    CHECK (ai_maturity IS NULL OR ai_maturity BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS data_maturity numeric(2,1)
    CHECK (data_maturity IS NULL OR data_maturity BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS automation_maturity numeric(2,1)
    CHECK (automation_maturity IS NULL OR automation_maturity BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS governance_maturity numeric(2,1)
    CHECK (governance_maturity IS NULL OR governance_maturity BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS maturity_notes text NOT NULL DEFAULT ''
    CHECK (char_length(maturity_notes) <= 4000),
  ADD COLUMN IF NOT EXISTS profile_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS profile_updated_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS assessment_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  discovery_item_id uuid NOT NULL REFERENCES assessment_discovery_items(id) ON DELETE RESTRICT,
  process_knowledge_id uuid REFERENCES knowledge_items(id) ON DELETE SET NULL,
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  desired_outcome text NOT NULL DEFAULT '' CHECK (char_length(desired_outcome) <= 2000),
  opportunity_type text CHECK (opportunity_type IN ('AI', 'Automation', 'AI + Automation')),
  status text NOT NULL DEFAULT 'candidate'
    CHECK (status IN (
      'candidate', 'review', 'validated', 'modelled', 'prioritised',
      'approved', 'rejected', 'archived'
    )),
  microsoft_solution_area text NOT NULL DEFAULT ''
    CHECK (char_length(microsoft_solution_area) <= 160),
  microsoft_products text[] NOT NULL DEFAULT ARRAY[]::text[],
  microsoft_capability text NOT NULL DEFAULT ''
    CHECK (char_length(microsoft_capability) <= 500),
  solution_rationale text NOT NULL DEFAULT ''
    CHECK (char_length(solution_rationale) <= 3000),
  solution_confidence text NOT NULL DEFAULT 'unvalidated'
    CHECK (solution_confidence IN ('unvalidated', 'low', 'medium', 'high')),
  currency text NOT NULL DEFAULT 'GBP'
    CHECK (currency ~ '^[A-Z]{3}$'),
  annual_value numeric(16,2) CHECK (annual_value IS NULL OR annual_value >= 0),
  investment_required numeric(16,2)
    CHECK (investment_required IS NULL OR investment_required >= 0),
  annual_hours_saved numeric(14,2)
    CHECK (annual_hours_saved IS NULL OR annual_hours_saved >= 0),
  payback_months numeric(8,2)
    CHECK (payback_months IS NULL OR payback_months >= 0),
  value_confidence text NOT NULL DEFAULT 'unvalidated'
    CHECK (value_confidence IN ('unvalidated', 'low', 'medium', 'high')),
  value_assumptions jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(value_assumptions) = 'array'),
  value_validated boolean NOT NULL DEFAULT false,
  value_score smallint CHECK (value_score IS NULL OR value_score BETWEEN 1 AND 5),
  feasibility_score smallint
    CHECK (feasibility_score IS NULL OR feasibility_score BETWEEN 1 AND 5),
  readiness_score smallint
    CHECK (readiness_score IS NULL OR readiness_score BETWEEN 1 AND 5),
  strategic_alignment_score smallint
    CHECK (strategic_alignment_score IS NULL OR strategic_alignment_score BETWEEN 1 AND 5),
  risk_score smallint CHECK (risk_score IS NULL OR risk_score BETWEEN 1 AND 5),
  weighted_score numeric(5,2)
    CHECK (weighted_score IS NULL OR weighted_score BETWEEN 0 AND 100),
  scoring_weights jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(scoring_weights) = 'object'),
  score_rationale text NOT NULL DEFAULT ''
    CHECK (char_length(score_rationale) <= 3000),
  priority_band text NOT NULL DEFAULT 'unscored'
    CHECK (priority_band IN ('unscored', 'now', 'next', 'later', 'do_not_pursue')),
  next_step text NOT NULL DEFAULT '' CHECK (char_length(next_step) <= 1000),
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(provenance) = 'object'),
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, discovery_item_id)
);

CREATE INDEX IF NOT EXISTS assessment_opportunities_assessment_idx
  ON assessment_opportunities(assessment_id, status, weighted_score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS assessment_opportunities_discovery_idx
  ON assessment_opportunities(discovery_item_id);

CREATE TABLE IF NOT EXISTS assessment_validation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  knowledge_item_id uuid REFERENCES knowledge_items(id) ON DELETE CASCADE,
  discovery_item_id uuid REFERENCES assessment_discovery_items(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES assessment_opportunities(id) ON DELETE CASCADE,
  subject_type text NOT NULL
    CHECK (subject_type IN ('process', 'activity', 'opportunity', 'evidence', 'assumption', 'decision')),
  question text NOT NULL DEFAULT '' CHECK (char_length(question) <= 2000),
  response text NOT NULL CHECK (char_length(response) BETWEEN 2 AND 6000),
  outcome text NOT NULL DEFAULT 'review'
    CHECK (outcome IN ('confirmed', 'partial', 'review', 'rejected', 'not_applicable')),
  evidence_type text NOT NULL DEFAULT 'other'
    CHECK (evidence_type IN (
      'interview', 'document', 'system_observation', 'data_extract',
      'workshop', 'assumption', 'other'
    )),
  source_reference text NOT NULL DEFAULT ''
    CHECK (char_length(source_reference) <= 1000),
  confidence text NOT NULL DEFAULT 'unverified'
    CHECK (confidence IN ('unverified', 'low', 'medium', 'high')),
  provenance text NOT NULL DEFAULT 'organisation'
    CHECK (provenance IN ('organisation', 'consultant', 'ai_assisted', 'benchmark', 'assumption')),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'validated', 'superseded')),
  observed_on date,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(knowledge_item_id, discovery_item_id, opportunity_id) >= 1)
);

CREATE INDEX IF NOT EXISTS assessment_validation_records_assessment_idx
  ON assessment_validation_records(assessment_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS assessment_validation_records_opportunity_idx
  ON assessment_validation_records(opportunity_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS roadmap_initiatives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES assessment_opportunities(id) ON DELETE SET NULL,
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 180),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  stage text NOT NULL
    CHECK (stage IN ('quick_win', 'near_term', 'strategic', 'monitor')),
  period text NOT NULL DEFAULT '' CHECK (char_length(period) <= 120),
  start_date date,
  target_date date,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'validate', 'ready', 'in_progress', 'blocked', 'complete', 'cancelled')),
  sequence integer NOT NULL DEFAULT 0 CHECK (sequence BETWEEN -10000 AND 10000),
  expected_value numeric(16,2)
    CHECK (expected_value IS NULL OR expected_value >= 0),
  currency text NOT NULL DEFAULT 'GBP' CHECK (currency ~ '^[A-Z]{3}$'),
  success_measures jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(success_measures) = 'array'),
  risks jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(risks) = 'array'),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 3000),
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (target_date IS NULL OR start_date IS NULL OR target_date >= start_date)
);

CREATE INDEX IF NOT EXISTS roadmap_initiatives_assessment_idx
  ON roadmap_initiatives(assessment_id, status, sequence, target_date);

CREATE TABLE IF NOT EXISTS roadmap_initiative_dependencies (
  initiative_id uuid NOT NULL REFERENCES roadmap_initiatives(id) ON DELETE CASCADE,
  depends_on_id uuid NOT NULL REFERENCES roadmap_initiatives(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (initiative_id, depends_on_id),
  CHECK (initiative_id <> depends_on_id)
);

CREATE INDEX IF NOT EXISTS roadmap_dependencies_depends_on_idx
  ON roadmap_initiative_dependencies(depends_on_id);

COMMENT ON TABLE assessment_opportunities IS
  'Assessment-owned opportunities promoted from discovery, including solution, value and priority models.';
COMMENT ON TABLE assessment_validation_records IS
  'Attributable evidence and validation decisions for processes, activities and opportunities.';
COMMENT ON TABLE roadmap_initiatives IS
  'Persisted assessment roadmap sequencing with explicit dependencies and optimistic versions.';
