/*
# Latitude preparation tasks and decision asks

1. New Tables
- `assessment_preparation_tasks`: reviewable preparation work from a report pack.
- `assessment_decision_asks`: leadership decision requests from a report pack.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

CREATE TABLE IF NOT EXISTS assessment_preparation_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES assessment_opportunities(id) ON DELETE SET NULL,
  task text NOT NULL CHECK (char_length(task) BETWEEN 1 AND 500),
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  owner_label text NOT NULL DEFAULT '' CHECK (char_length(owner_label) <= 200),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','in_progress','blocked','complete','cancelled')),
  due_date date,
  source text NOT NULL DEFAULT 'report' CHECK (char_length(source) <= 120),
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assessment_preparation_tasks_assessment_idx
  ON assessment_preparation_tasks(assessment_id, status, due_date NULLS LAST);

CREATE TABLE IF NOT EXISTS assessment_decision_asks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  ask text NOT NULL CHECK (char_length(ask) BETWEEN 1 AND 500),
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  owner_label text NOT NULL DEFAULT '' CHECK (char_length(owner_label) <= 200),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','decided','deferred','cancelled')),
  due_date date,
  source text NOT NULL DEFAULT 'report' CHECK (char_length(source) <= 120),
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assessment_decision_asks_assessment_idx
  ON assessment_decision_asks(assessment_id, status, due_date NULLS LAST);
