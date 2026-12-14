SET search_path TO latitude, extensions;
-- The current question is versioned. Each response also creates independently
-- reviewable source and validation records under the same assessment.
CREATE TABLE stakeholder_interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES assessment_opportunities(id) ON DELETE CASCADE,
  assignee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('operations', 'finance', 'technology', 'people', 'compliance')),
  question text NOT NULL CHECK (char_length(question) BETWEEN 2 AND 1000),
  history jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(history) = 'array'),
  status text NOT NULL DEFAULT 'awaiting_reply' CHECK (status IN ('awaiting_reply', 'answered')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stakeholder_interviews_scope
  ON stakeholder_interviews (organisation_id, assessment_id, assignee_id, updated_at DESC);
CREATE UNIQUE INDEX stakeholder_interviews_single_open_question
  ON stakeholder_interviews (assessment_id, opportunity_id, assignee_id, role, question)
  WHERE status = 'awaiting_reply';
