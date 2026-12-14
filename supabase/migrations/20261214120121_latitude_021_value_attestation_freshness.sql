SET search_path TO latitude, extensions;
-- Value approval belongs to the reviewed inputs, across every mutation entry point.
CREATE OR REPLACE FUNCTION invalidate_changed_value_attestation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.value_validated
     AND current_setting('latitude.value_attestation', true) IS DISTINCT FROM 'true'
     AND ROW(NEW.annual_value, NEW.annual_value_low, NEW.annual_value_base, NEW.annual_value_high,
             NEW.investment_required, NEW.investment_required_low, NEW.investment_required_base,
             NEW.investment_required_high, NEW.annual_hours_saved, NEW.currency,
             NEW.value_driver_inputs, NEW.value_formula, NEW.value_source, NEW.value_assumptions)
         IS DISTINCT FROM
         ROW(OLD.annual_value, OLD.annual_value_low, OLD.annual_value_base, OLD.annual_value_high,
             OLD.investment_required, OLD.investment_required_low, OLD.investment_required_base,
             OLD.investment_required_high, OLD.annual_hours_saved, OLD.currency,
             OLD.value_driver_inputs, OLD.value_formula, OLD.value_source, OLD.value_assumptions)
  THEN
    NEW.value_validated := false;
    IF NEW.status IN ('approved', 'validated') THEN
      NEW.status := 'review';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER opportunity_value_attestation_freshness
BEFORE UPDATE ON assessment_opportunities
FOR EACH ROW EXECUTE FUNCTION invalidate_changed_value_attestation();
