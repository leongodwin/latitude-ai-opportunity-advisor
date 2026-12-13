// Use the same scoped source and decision rules for the cockpit, API and governance write.
export const latestDecisionSql = `(SELECT g.decision FROM assessment_governance_decisions g
    WHERE g.organisation_id=opportunity.organisation_id AND g.assessment_id=opportunity.assessment_id
      AND g.opportunity_id=opportunity.id ORDER BY g.created_at DESC, g.id ASC LIMIT 1)`

export const readinessOpportunitiesSql = `SELECT id, title, version, CASE WHEN ${latestDecisionSql}='defer' THEN 'deferred'
        WHEN ${latestDecisionSql}='reject' THEN 'rejected'
        ELSE status END AS status, currency, annual_value::float8 AS "annualValue", investment_required::float8 AS "investmentRequired", priority_band AS "priorityBand", owner_user_id AS "ownerUserId", value_validated AS "valueValidated", value_driver_inputs AS "valueDriverInputs",
      annual_value_low::float8 AS "annualValueLow", annual_value_base::float8 AS "annualValueBase",
      annual_value_high::float8 AS "annualValueHigh", investment_required_low::float8 AS "investmentRequiredLow",
      investment_required_base::float8 AS "investmentRequiredBase", investment_required_high::float8 AS "investmentRequiredHigh",
      value_formula AS "valueFormula", value_source AS "valueSource", value_assumptions AS "valueAssumptions",
      microsoft_solution_area AS "microsoftSolutionArea", microsoft_products AS "microsoftProducts",
      microsoft_capability AS "microsoftCapability", solution_rationale AS "solutionRationale",
      solution_architecture AS "solutionArchitecture", solution_prerequisites AS "solutionPrerequisites",
      solution_controls AS "solutionControls", licensing_considerations AS "licensingConsiderations",
      implementation_considerations AS "implementationConsiderations", pilot_plan AS "pilotPlan",
      leadership_rationale AS "leadershipRationale"
      FROM assessment_opportunities opportunity WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'archived'`

export const readinessValidationsSql = `SELECT id, subject_type AS "subjectType", response, confidence, opportunity_id AS "opportunityId", status, outcome,
      source_artifact_id AS "sourceArtifactId", source_reference AS "sourceReference",
      (source_artifact_id IS NULL OR EXISTS (
        SELECT 1 FROM source_artifacts artifact
        WHERE artifact.id = validation.source_artifact_id AND artifact.status = 'active'
      )) AS "sourceArtifactActive"
      FROM assessment_validation_records validation WHERE organisation_id=$1 AND assessment_id=$2 AND status <> 'superseded'`
