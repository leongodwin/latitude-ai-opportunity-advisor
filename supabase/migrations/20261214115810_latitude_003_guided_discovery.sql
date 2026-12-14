/*
# Latitude guided discovery items

1. New Tables
- `assessment_discovery_items`: assessment selections from the guided discovery library.
2. Security
- Private schema; no client grants.
*/
SET search_path TO latitude, extensions;

CREATE TABLE assessment_discovery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  template_id text NOT NULL CHECK (char_length(template_id) BETWEEN 2 AND 160),
  kind text NOT NULL CHECK (kind IN ('role', 'use_case')),
  function_id text NOT NULL CHECK (char_length(function_id) BETWEEN 2 AND 120),
  role_id text NOT NULL CHECK (char_length(role_id) BETWEEN 2 AND 120),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  pattern text NOT NULL DEFAULT '' CHECK (char_length(pattern) <= 500),
  opportunity_type text CHECK (opportunity_type IN ('AI', 'Automation', 'AI + Automation')),
  status text NOT NULL DEFAULT 'selected' CHECK (status IN ('selected', 'dismissed')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, template_id)
);

CREATE INDEX assessment_discovery_items_assessment_idx
  ON assessment_discovery_items(assessment_id, status, updated_at DESC);

COMMENT ON TABLE assessment_discovery_items IS
  'Organisation assessment selections from the prebuilt guided opportunity discovery library.';
