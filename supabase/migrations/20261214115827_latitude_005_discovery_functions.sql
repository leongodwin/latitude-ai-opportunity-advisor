/*
# Latitude discovery kind extension

1. Modified Tables
- `assessment_discovery_items`: `kind` now also allows 'function'.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

ALTER TABLE assessment_discovery_items
  DROP CONSTRAINT assessment_discovery_items_kind_check;

ALTER TABLE assessment_discovery_items
  ADD CONSTRAINT assessment_discovery_items_kind_check
  CHECK (kind IN ('function', 'role', 'use_case'));
