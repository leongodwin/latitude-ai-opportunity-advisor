SET search_path TO latitude, extensions;
-- Recorded decision requests and tasks belong to the same source revision as evidence.
CREATE TRIGGER report_input_changed AFTER INSERT OR UPDATE OR DELETE ON assessment_preparation_tasks
  FOR EACH ROW EXECUTE FUNCTION report_input_change();
CREATE TRIGGER report_input_changed AFTER INSERT OR UPDATE OR DELETE ON assessment_decision_asks
  FOR EACH ROW EXECUTE FUNCTION report_input_change();
