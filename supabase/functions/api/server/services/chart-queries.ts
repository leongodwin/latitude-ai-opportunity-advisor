// Both live case lists and immutable pack snapshots resolve the same discovery function.
export const businessFunction = (alias: 'opportunity' | 'assessment_opportunities') => `(
  SELECT f.name FROM assessment_discovery_items item
  JOIN assessment_discovery_items f ON f.assessment_id=item.assessment_id
    AND f.organisation_id=item.organisation_id AND f.kind='function' AND f.template_id=item.function_id
  WHERE item.id=${alias}.discovery_item_id AND item.assessment_id=${alias}.assessment_id
    AND item.organisation_id=${alias}.organisation_id
  LIMIT 1) AS "functionName"`
