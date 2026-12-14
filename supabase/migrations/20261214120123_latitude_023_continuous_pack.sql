SET search_path TO latitude, extensions;
-- A revision is independent of the version used for collaborative form edits.
-- Record changes made in the same millisecond or in a related table as well.
ALTER TABLE assessments ADD COLUMN report_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE report_snapshots ADD COLUMN source_revision bigint NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX one_working_pack_per_assessment
  ON report_snapshots (assessment_id) WHERE model='working-draft' AND status='draft';

CREATE FUNCTION increment_report_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.report_revision := OLD.report_revision + 1;
  RETURN NEW;
END;
$$;
CREATE TRIGGER assessment_report_revision BEFORE UPDATE ON assessments
 FOR EACH ROW EXECUTE FUNCTION increment_report_revision();

-- Discovery, opportunities, validation, roadmap and pilots already update
-- assessments via progress triggers. These additional sources do not.
CREATE FUNCTION report_input_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'knowledge_items' THEN
    UPDATE assessments SET report_revision=report_revision+1
    WHERE id IN (SELECT assessment_id FROM assessment_knowledge_items
                 WHERE knowledge_item_id=COALESCE(NEW.id, OLD.id));
  ELSIF TG_TABLE_NAME = 'roadmap_initiative_dependencies' THEN
    UPDATE assessments SET report_revision=report_revision+1
    WHERE id IN (SELECT assessment_id FROM roadmap_initiatives
                 WHERE id=COALESCE(NEW.initiative_id, OLD.initiative_id));
  ELSE
    UPDATE assessments SET report_revision=report_revision+1
    WHERE id=COALESCE(NEW.assessment_id, OLD.assessment_id);
  END IF;
  RETURN NULL;
END;
$$;
DO $$
DECLARE source_table text;
BEGIN
  FOREACH source_table IN ARRAY ARRAY['assessment_knowledge_items', 'assessment_comments',
    'numeric_claim_validations','source_artifacts','assessment_staleness_dependencies',
    'assessment_governance_decisions', 'roadmap_initiative_dependencies', 'knowledge_items']
  LOOP
    EXECUTE format('CREATE TRIGGER report_input_changed AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION report_input_change()',source_table);
  END LOOP;
END;
$$;
