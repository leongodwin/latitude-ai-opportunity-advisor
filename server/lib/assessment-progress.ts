export interface AssessmentProgressCounts {
  selectedDiscovery: number
  opportunities: number
  completeOpportunities: number
  evidence: number
  confirmedEvidence: number
  processValidations: number
  confirmedProcessValidations: number
  value: number
  solution: number
  roadmap: number
  roadmapReady: number
  decisions: number
  confirmedDecisions: number
}

export interface AssessmentProgressCalculation {
  progress: number
  breakdown: {
    discovery: number
    evidence: number
    processValidation: number
    opportunityCompleteness: number
    value: number
    roadmap: number
    decisions: number
  }
  counts: AssessmentProgressCounts
  readiness: 'not_started' | 'building' | 'decision_ready'
}

const ratio = (complete: number, total: number) =>
  total > 0 ? Math.min(complete / total, 1) : 0

/**
 * Progress is intentionally derived from persisted records rather than user
 * supplied percentages. Keep this pure so the API and tests share one
 * definition of readiness.
 */
export function calculateAssessmentProgress(
  counts: AssessmentProgressCounts,
): AssessmentProgressCalculation {
  const opportunityTotal = Math.max(counts.opportunities, 1)
  const breakdown = {
    discovery: Math.round(ratio(counts.selectedDiscovery, Math.max(counts.selectedDiscovery, 1)) * 15),
    evidence: Math.round(ratio(counts.confirmedEvidence, opportunityTotal) * 15),
    processValidation: Math.round(
      ratio(counts.confirmedProcessValidations, Math.max(counts.processValidations, 1)) * 15,
    ),
    opportunityCompleteness: Math.round(ratio(counts.completeOpportunities, opportunityTotal) * 15),
    value: Math.round(ratio(counts.value, opportunityTotal) * 15),
    roadmap: Math.round(ratio(counts.roadmapReady, opportunityTotal) * 15),
    decisions: Math.round(ratio(counts.confirmedDecisions, opportunityTotal) * 10),
  }
  const progress = Math.min(
    100,
    Object.values(breakdown).reduce((total, points) => total + points, 0),
  )
  return {
    progress,
    breakdown,
    counts,
    readiness: progress >= 80 ? 'decision_ready' : progress >= 35 ? 'building' : 'not_started',
  }
}
