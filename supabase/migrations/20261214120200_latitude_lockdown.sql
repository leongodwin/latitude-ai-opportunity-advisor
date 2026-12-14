SET search_path TO latitude, extensions;
REVOKE ALL ON SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS latitude.schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
INSERT INTO latitude.schema_migrations (filename) VALUES
('001_initial.sql'),
('002_platform_capabilities.sql'),
('003_guided_discovery.sql'),
('004_discovery_questions.sql'),
('005_discovery_functions.sql'),
('006_production_workflow.sql'),
('007_trust_automation_foundation.sql'),
('008_opportunity_value_ranges.sql'),
('009_opportunity_solution_detail.sql'),
('010_assessment_progress_triggers.sql'),
('011_preparation_tasks_and_decision_asks.sql'),
('012_leadership_readiness.sql'),
('013_assessment_process_packs.sql'),
('014_accelerator_runs.sql'),
('015_pilot_and_governance_registers.sql'),
('016_workflow_domain_safeguards.sql'),
('017_delivery_domain_lifecycle.sql'),
('018_accelerator_proposal_groups_and_review.sql'),
('019_organisation_telemetry_settings.sql'),
('020_report_worker_leases.sql'),
('021_value_attestation_freshness.sql'),
('022_stakeholder_interviews.sql'),
('023_continuous_pack.sql'),
('024_pack_actions.sql'),
('025_assessment_assistant.sql')
ON CONFLICT DO NOTHING;
        REVOKE ALL ON ALL TABLES IN SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
        REVOKE ALL ON ALL FUNCTIONS IN SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA latitude FROM PUBLIC, anon, authenticated, service_role;
        DO $rls$ DECLARE obj record;
        BEGIN
          FOR obj IN SELECT tablename FROM pg_tables WHERE schemaname = 'latitude' LOOP
            EXECUTE format('ALTER TABLE latitude.%I ENABLE ROW LEVEL SECURITY', obj.tablename);
          END LOOP;
        END $rls$;
