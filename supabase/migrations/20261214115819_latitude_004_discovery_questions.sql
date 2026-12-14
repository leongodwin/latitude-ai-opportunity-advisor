/*
# Latitude discovery suggested questions

1. Modified Tables
- `assessment_discovery_items`: adds `suggested_question`.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

ALTER TABLE assessment_discovery_items
  ADD COLUMN suggested_question text NOT NULL DEFAULT ''
  CHECK (char_length(suggested_question) <= 500);
