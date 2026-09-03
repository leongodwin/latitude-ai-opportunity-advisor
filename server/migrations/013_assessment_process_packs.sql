-- Assessment-scoped projections of the reusable organisation knowledge model.
-- The knowledge item remains reusable, while every production assessment keeps
-- an explicit, auditable selection of the process route it is using.
CREATE TABLE IF NOT EXISTS assessment_knowledge_items (
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  knowledge_item_id uuid NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (assessment_id, knowledge_item_id)
);

CREATE INDEX IF NOT EXISTS assessment_knowledge_items_scope_idx
  ON assessment_knowledge_items(organisation_id, assessment_id, knowledge_item_id);

-- Prevent concurrent starter-pack applications from creating duplicate routes.
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_process_name_scope_idx
  ON knowledge_items(organisation_id, parent_id, lower(name))
  WHERE kind = 'process' AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS knowledge_activity_name_scope_idx
  ON knowledge_items(organisation_id, parent_id, lower(name))
  WHERE kind = 'activity' AND status = 'active';

COMMENT ON TABLE assessment_knowledge_items IS
  'Assessment-owned selection of organisation knowledge items used in production routes.';
