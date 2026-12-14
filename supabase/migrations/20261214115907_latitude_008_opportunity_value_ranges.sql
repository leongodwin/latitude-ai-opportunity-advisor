/*
# Latitude opportunity value ranges

1. Modified Tables
- `assessment_opportunities`: low/base/high ranges for value and investment,
  plus value driver inputs, formula and source metadata.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

ALTER TABLE assessment_opportunities
  ADD COLUMN IF NOT EXISTS annual_value_low numeric(16,2)
    CHECK (annual_value_low IS NULL OR annual_value_low >= 0),
  ADD COLUMN IF NOT EXISTS annual_value_base numeric(16,2)
    CHECK (annual_value_base IS NULL OR annual_value_base >= 0),
  ADD COLUMN IF NOT EXISTS annual_value_high numeric(16,2)
    CHECK (annual_value_high IS NULL OR annual_value_high >= 0),
  ADD COLUMN IF NOT EXISTS investment_required_low numeric(16,2)
    CHECK (investment_required_low IS NULL OR investment_required_low >= 0),
  ADD COLUMN IF NOT EXISTS investment_required_base numeric(16,2)
    CHECK (investment_required_base IS NULL OR investment_required_base >= 0),
  ADD COLUMN IF NOT EXISTS investment_required_high numeric(16,2)
    CHECK (investment_required_high IS NULL OR investment_required_high >= 0),
  ADD COLUMN IF NOT EXISTS value_driver_inputs jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(value_driver_inputs) = 'object'),
  ADD COLUMN IF NOT EXISTS value_formula text NOT NULL DEFAULT ''
    CHECK (char_length(value_formula) <= 2000),
  ADD COLUMN IF NOT EXISTS value_source text NOT NULL DEFAULT ''
    CHECK (char_length(value_source) <= 1000),
  ADD COLUMN IF NOT EXISTS value_source_metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(value_source_metadata) = 'object');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'assessment_opportunities'::regclass
      AND conname = 'assessment_opportunities_value_ranges_order'
  ) THEN
    ALTER TABLE assessment_opportunities
      ADD CONSTRAINT assessment_opportunities_value_ranges_order
      CHECK (
        (annual_value_low IS NULL OR annual_value_base IS NULL OR annual_value_low <= annual_value_base)
        AND (annual_value_base IS NULL OR annual_value_high IS NULL OR annual_value_base <= annual_value_high)
        AND (investment_required_low IS NULL OR investment_required_base IS NULL OR investment_required_low <= investment_required_base)
        AND (investment_required_base IS NULL OR investment_required_high IS NULL OR investment_required_base <= investment_required_high)
      );
  END IF;
END $$;
