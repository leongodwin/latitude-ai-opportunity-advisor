/*
# Latitude platform capabilities (private `latitude` schema)

1. New Tables
- `knowledge_items`: organisation-owned editable methodology hierarchy.
- `assessment_comments`: shared assessment discussion.
- `report_snapshots`: report snapshots tied to an assessment version.
- `integration_connections`: organisation enablement state only (no credentials).
2. Data
- Backfills starter knowledge functions for existing organisations.
3. Security
- Private schema; no client grants. Lockdown applied by later migration.
*/
SET search_path TO latitude, extensions;

CREATE TABLE knowledge_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES knowledge_items(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('function', 'role', 'process', 'activity')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX knowledge_items_organisation_parent_idx
  ON knowledge_items(organisation_id, parent_id, sort_order, name);

CREATE TABLE assessment_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX assessment_comments_assessment_created_idx
  ON assessment_comments(assessment_id, created_at DESC);

CREATE TABLE report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 180),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  sections jsonb NOT NULL,
  source_version integer NOT NULL,
  model text,
  generated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX report_snapshots_assessment_created_idx
  ON report_snapshots(assessment_id, created_at DESC);

CREATE TABLE integration_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('openrouter')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'error')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_checked_at timestamptz,
  last_error text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, provider)
);

INSERT INTO knowledge_items
  (organisation_id, kind, name, description, sort_order, created_by, updated_by)
SELECT
  organisation.id,
  'function',
  starter.name,
  starter.description,
  starter.sort_order,
  organisation.created_by,
  organisation.created_by
FROM organisations organisation
CROSS JOIN (
  VALUES
    ('Finance', 'Financial control, planning, transactions and reporting.', 10),
    ('Sales', 'Pipeline development, opportunity management and commercial conversion.', 20),
    ('Operations', 'Core service delivery, capacity, quality and operational control.', 30),
    ('Customer service', 'Customer enquiries, case resolution and service experience.', 40),
    ('People & culture', 'Workforce planning, employee lifecycle and organisational development.', 50),
    ('IT', 'Technology operations, security, data and platform enablement.', 60),
    ('Marketing', 'Market insight, campaign operations and demand generation.', 70),
    ('Legal & compliance', 'Contract, policy, regulatory and assurance activities.', 80)
) AS starter(name, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM knowledge_items existing
  WHERE existing.organisation_id = organisation.id
);

COMMENT ON TABLE knowledge_items IS
  'Organisation-owned editable methodology hierarchy with optimistic versions.';
COMMENT ON TABLE assessment_comments IS
  'Shared assessment discussion with attributable resolution state.';
COMMENT ON TABLE report_snapshots IS
  'Immutable-at-source report snapshots tied to an assessment version.';
COMMENT ON TABLE integration_connections IS
  'Organisation enablement state only. Provider credentials remain in the runtime secret store.';
