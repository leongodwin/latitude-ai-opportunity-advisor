ALTER TABLE assessment_discovery_items
  DROP CONSTRAINT assessment_discovery_items_kind_check;

ALTER TABLE assessment_discovery_items
  ADD CONSTRAINT assessment_discovery_items_kind_check
  CHECK (kind IN ('function', 'role', 'use_case'));
