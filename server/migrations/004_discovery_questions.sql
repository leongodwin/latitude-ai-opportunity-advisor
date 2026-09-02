ALTER TABLE assessment_discovery_items
  ADD COLUMN suggested_question text NOT NULL DEFAULT ''
  CHECK (char_length(suggested_question) <= 500);
