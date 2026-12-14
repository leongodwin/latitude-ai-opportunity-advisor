import { selectedSolutionId } from './solution-options.ts'
export interface ProgrammeCase {
  solutionRationale?: string
  id: string
  title: string
  ownerUserId: string | null
  desiredOutcome: string
  solutionPrerequisites: string[]
  solutionControls: string[]
  microsoftProducts: string[]
  priorityBand: string
  status: string
  pilotPlan: string
  processKnowledgeId: string | null
  currency: string
  valueValidated: boolean
  annualValueBase: number | null
  version: number
}
export type PlannedWork = {
  opportunityId: string
  title: string
  ownerUserId: string | null
  description: string
  stage: string
  startDate: string
  targetDate: string
  sequence: number
  dependencies: string[]
  reason: string[]
  measures: string[]
  prerequisites: string[]
  controls: string[]
  milestones: { date: string; label: string }[]
  roles: string[]
  training: string
  review: string
  scope: string
}
export function dayOffset(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Draft schedule only. Reserve the same owner or operating process sequentially.
 * Existing explicit dependencies remain untouched. Dates are calendar days. */
export function deliveryPlan(cases: ProgrammeCase[], start: string, days: number, parallel: number) {
  const priority = ['now', 'next', 'later', 'unscored']
  const selected = cases
    .filter(
      (c) =>
        !['rejected', 'archived'].includes(c.status) &&
        c.priorityBand !== 'do_not_pursue' &&
        selectedSolutionId(c) !== 'none',
    )
    .sort(
      (a, b) =>
        priority.indexOf(a.priorityBand) - priority.indexOf(b.priorityBand) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    )
  const reservations = new Map<string, PlannedWork>()
  const lanes = Array.from({ length: parallel }, () => ({ start, previous: '' }))
  const plan: PlannedWork[] = []
  for (const c of selected) {
    lanes.sort((a, b) => a.start.localeCompare(b.start))
    const lane = lanes[0]
    let first = lane.start
    const resources = [
      c.ownerUserId ? 'Owner:' + c.ownerUserId : '',
      c.processKnowledgeId ? 'Process:' + c.processKnowledgeId : '',
    ].filter(Boolean)
    const deps = new Set<string>()
    const reason: string[] = []
    if (lane.previous) {
      deps.add(lane.previous)
      reason.push('Parallel workstream limit')
    }
    for (const key of resources) {
      const prior = reservations.get(key)
      if (!prior) continue
      deps.add(prior.opportunityId)
      reason.push(key.startsWith('Owner') ? 'Same accountable owner' : 'Same operating process')
      if (prior.targetDate >= first) first = dayOffset(prior.targetDate, 1)
    }
    const targetDate = dayOffset(first, days - 1)
    const scope = (
      c.pilotPlan ||
      'Trial ' +
        c.title +
        ' with a bounded sample and manual fallback. Agree inclusion criteria before launch.'
    ).slice(0, 2500)
    const work: PlannedWork = {
      opportunityId: c.id,
      title: ('Pilot · ' + c.title).slice(0, 180),
      ownerUserId: c.ownerUserId,
      description: c.desiredOutcome || 'Confirm the business outcome with the process owner.',
      stage: c.priorityBand === 'now' ? 'quick_win' : c.priorityBand === 'later' ? 'strategic' : 'near_term',
      startDate: first,
      targetDate,
      sequence: plan.length + 1,
      dependencies: [...deps],
      reason,
      measures: [
        /request|ticket|support/i.test(c.title)
          ? 'Time to resolution in hours'
          : /report|proposal|document/i.test(c.title)
            ? 'Review time per document in minutes'
            : 'Processing minutes per transaction',
        'Exceptions as a percentage of reviewed items',
        'Accepted outputs as a percentage of reviewed items',
      ],
      prerequisites: [
        ...c.solutionPrerequisites,
        ...c.microsoftProducts.map((x) => 'Confirm access and licensing for ' + x),
        ...(!c.ownerUserId ? ['Assign an accountable owner'] : []),
        ...(!c.valueValidated ? ['Validate financial assumptions before funding'] : []),
      ],
      controls: c.solutionControls.length
        ? c.solutionControls
        : ['Agree human approval, logging and a route for exceptions before live use.'],
      milestones: [
        { date: first, label: 'Confirm sample, baseline and access' },
        { date: dayOffset(first, Math.floor(days / 3)), label: 'Train reviewers and start supervised pilot' },
        { date: targetDate, label: 'Review measured outcomes and decide whether to proceed' },
      ],
      roles: [
        'Process owner',
        'Pilot reviewers',
        ...(c.microsoftProducts.length ? ['Platform administrator'] : []),
        'Finance reviewer',
      ],
      training:
        'Rehearse ' + c.title + ' with the pilot group, including an exception and a manual fallback.',
      review: dayOffset(targetDate, 30),
      scope,
    }
    plan.push(work)
    for (const key of resources) reservations.set(key, work)
    lane.start = dayOffset(targetDate, 1)
    lane.previous = c.id
  }
  return plan
}
