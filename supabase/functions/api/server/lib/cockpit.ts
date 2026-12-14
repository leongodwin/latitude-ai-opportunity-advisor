import type { ReadinessGate } from './readiness.ts'

export interface CockpitPreparationInput {
  status: string
  dueDate: string | null
}

export interface AssessmentCockpitInput {
  progress: {
    progress: number
    readiness: 'not_started' | 'building' | 'decision_ready'
  }
  readiness: {
    ready: boolean
    gates: ReadinessGate[]
  }
  opportunityCount: number
  preparationTasks: CockpitPreparationInput[]
  decisionAsks: CockpitPreparationInput[]
  today?: string
}

export interface AssessmentCockpitBlocker {
  id: string
  category: 'gate' | 'preparation' | 'decision_ask'
  label: string
  detail: string
}

export interface AssessmentCockpitResult {
  progress: number
  readinessState: 'not_started' | 'building' | 'decision_ready'
  gatesPassed: number
  gatesTotal: number
  blockers: AssessmentCockpitBlocker[]
  nextActions: string[]
  preparation: {
    openTasks: number
    overdueTasks: number
    openAsks: number
    overdueAsks: number
    nextDueDate: string | null
  }
  effortRemaining: {
    openItems: number
    level: 'none' | 'light' | 'moderate' | 'substantial'
    label: string
  }
}

const openStatuses = new Set(['open', 'in_progress', 'blocked'])
const isOverdue = (dueDate: string | null, today: string) =>
  Boolean(dueDate && dueDate < today)

const effortLabels: Record<AssessmentCockpitResult['effortRemaining']['level'], string> = {
  none: 'Decision ready: no open items remain',
  light: 'Light: a small number of items remain before this is decision ready',
  moderate: 'Moderate: several items need attention before this is decision ready',
  substantial: 'Substantial: many items remain before this is decision ready',
}

/**
 * Combines the assessment's persisted progress, decision readiness gates,
 * and open preparation/decision-ask work into one leadership-facing summary.
 * Nothing here is fabricated: every blocker and next action is derived from
 * a gate that has not passed or a work item that is still open, so a
 * consultant can trust the cockpit as a faithful mirror of the shared
 * record. Kept pure so it stays easy to test alongside the other readiness
 * calculations.
 */
export function buildAssessmentCockpit(
  input: AssessmentCockpitInput,
): AssessmentCockpitResult {
  const today = input.today ?? new Date().toISOString().slice(0, 10)
  const openTasks = input.preparationTasks.filter((task) => openStatuses.has(task.status))
  const openAsks = input.decisionAsks.filter((ask) => ask.status === 'open')
  const overdueTasks = openTasks.filter((task) => isOverdue(task.dueDate, today)).length
  const overdueAsks = openAsks.filter((ask) => isOverdue(ask.dueDate, today)).length
  const nextDueDate = [...openTasks, ...openAsks]
    .map((item) => item.dueDate)
    .filter((value): value is string => Boolean(value))
    .sort()[0] ?? null

  const gateBlockers: AssessmentCockpitBlocker[] = input.readiness.gates
    .filter((gate) => !gate.passed)
    .map((gate) => ({
      id: gate.id,
      category: 'gate',
      label: gate.label,
      detail: gate.detail,
    }))

  const blockers: AssessmentCockpitBlocker[] = [...gateBlockers]
  if (overdueTasks > 0) {
    blockers.push({
      id: 'preparation_overdue',
      category: 'preparation',
      label: 'Preparation tasks overdue',
      detail: `${overdueTasks} preparation task${overdueTasks === 1 ? '' : 's'} passed its due date`,
    })
  }
  if (overdueAsks > 0) {
    blockers.push({
      id: 'decision_asks_overdue',
      category: 'decision_ask',
      label: 'Decision asks overdue',
      detail: `${overdueAsks} decision ask${overdueAsks === 1 ? '' : 's'} passed its due date`,
    })
  }

  const nextActions: string[] = gateBlockers.map((gate) => gate.detail)
  if (openTasks.length) {
    nextActions.push(
      `Close ${openTasks.length} open preparation task${openTasks.length === 1 ? '' : 's'}`
      + (nextDueDate ? ` (earliest due ${nextDueDate})` : ''),
    )
  }
  if (openAsks.length) {
    nextActions.push(
      `Resolve ${openAsks.length} open decision ask${openAsks.length === 1 ? '' : 's'}`,
    )
  }
  if (!nextActions.length) {
    nextActions.push(
      input.opportunityCount > 0
        ? 'Every gate has passed. Record a governance decision in the Decision Room.'
        : 'Promote a discovery use case into an opportunity to start building the portfolio.',
    )
  }

  const openItems = gateBlockers.length + openTasks.length + openAsks.length
  const level: AssessmentCockpitResult['effortRemaining']['level'] =
    openItems === 0 ? 'none' : openItems <= 2 ? 'light' : openItems <= 5 ? 'moderate' : 'substantial'

  return {
    progress: input.progress.progress,
    readinessState: input.progress.readiness,
    gatesPassed: input.readiness.gates.filter((gate) => gate.passed).length,
    gatesTotal: input.readiness.gates.length,
    blockers,
    nextActions,
    preparation: {
      openTasks: openTasks.length,
      overdueTasks,
      openAsks: openAsks.length,
      overdueAsks,
      nextDueDate,
    },
    effortRemaining: {
      openItems,
      level,
      label: effortLabels[level],
    },
  }
}
