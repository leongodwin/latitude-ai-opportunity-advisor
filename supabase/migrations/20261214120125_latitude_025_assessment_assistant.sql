SET search_path TO latitude, extensions;
-- Chat is scoped to the signed-in consultant. Only approved changes become shared evidence.
CREATE TABLE assessment_assistant_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  case_id uuid REFERENCES assessment_opportunities(id) ON DELETE SET NULL,
  question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 6000),
  reply jsonb NOT NULL CHECK (jsonb_typeof(reply) = 'object'),
  outcome jsonb CHECK (jsonb_typeof(outcome) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, assessment_id, user_id, request_id)
);
CREATE INDEX assessment_assistant_history
  ON assessment_assistant_turns (organisation_id, assessment_id, user_id, created_at DESC, id DESC);
