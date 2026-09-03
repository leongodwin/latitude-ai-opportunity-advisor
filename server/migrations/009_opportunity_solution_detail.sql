-- Enrich Microsoft solution mapping with architecture, prerequisites, controls,
-- licensing/implementation considerations, pilot plan and leadership rationale.
ALTER TABLE assessment_opportunities
  ADD COLUMN IF NOT EXISTS solution_architecture text NOT NULL DEFAULT ''
    CHECK (char_length(solution_architecture) <= 3000),
  ADD COLUMN IF NOT EXISTS solution_prerequisites text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS solution_controls text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS licensing_considerations text NOT NULL DEFAULT ''
    CHECK (char_length(licensing_considerations) <= 2000),
  ADD COLUMN IF NOT EXISTS implementation_considerations text NOT NULL DEFAULT ''
    CHECK (char_length(implementation_considerations) <= 2000),
  ADD COLUMN IF NOT EXISTS pilot_plan text NOT NULL DEFAULT ''
    CHECK (char_length(pilot_plan) <= 2000),
  ADD COLUMN IF NOT EXISTS leadership_rationale text NOT NULL DEFAULT ''
    CHECK (char_length(leadership_rationale) <= 2000);

COMMENT ON COLUMN assessment_opportunities.solution_architecture IS
  'Plain-language description of how the Microsoft solution components fit together.';
COMMENT ON COLUMN assessment_opportunities.solution_prerequisites IS
  'Data, access or process prerequisites the organisation must confirm before implementation.';
COMMENT ON COLUMN assessment_opportunities.solution_controls IS
  'Governance, security or human-review controls required to operate the solution safely.';
COMMENT ON COLUMN assessment_opportunities.leadership_rationale IS
  'Plain-language reason leadership should care, independent of the technical detail.';
