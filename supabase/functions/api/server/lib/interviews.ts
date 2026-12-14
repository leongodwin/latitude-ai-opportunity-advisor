import {
  extractOperationalDrivers,
  proposeOperationalDrivers,
  readFinancialModel,
  readOperationalDrivers,
  type DriverKey,
  type DriverSource,
  type OpportunityValueInputs,
  type OperationalFinding,
} from './opportunity-value.ts'

export const interviewRoles = ['operations', 'finance', 'technology', 'people', 'compliance'] as const
export type InterviewRole = (typeof interviewRoles)[number]
export interface InterviewCase extends OpportunityValueInputs {
  title: string
  currency: string
  desiredOutcome?: string
  solutionControls?: string[]
  microsoftProducts?: string[]
}
export const driverLabels: Record<DriverKey, string> = {
  annualVolume: 'transaction volume',
  minutesPerItem: 'processing time',
  hourlyRate: 'loaded hourly cost',
  automationRate: 'automation potential',
  exceptionRate: 'exception rate',
  cashableShare: 'cashable share',
  annualRecurringCost: 'annual recurring costs',
  adoptionRate: 'adoption',
  benefitAllocation: 'benefit allocation',
  monthsBeforeBenefits: 'time to first benefit',
  investmentRequiredBase: 'initial investment',
}
type Topic = DriverKey | 'systems' | 'controls' | 'capacity' | 'privacy' | 'pilot' | 'objective' | 'risk'
const agenda: Record<InterviewRole, Topic[]> = {
  operations: ['annualVolume', 'minutesPerItem', 'exceptionRate', 'automationRate', 'objective', 'pilot'],
  finance: [
    'cashableShare',
    'hourlyRate',
    'investmentRequiredBase',
    'annualRecurringCost',
    'benefitAllocation',
    'monthsBeforeBenefits',
  ],
  technology: [
    'systems',
    'controls',
    'investmentRequiredBase',
    'annualRecurringCost',
    'monthsBeforeBenefits',
    'pilot',
  ],
  people: ['capacity', 'adoptionRate', 'monthsBeforeBenefits', 'hourlyRate', 'pilot'],
  compliance: ['privacy', 'controls', 'risk', 'pilot'],
}

export function interviewAdvice(
  item: InterviewCase,
  role: InterviewRole,
  sources: DriverSource[],
  previousQuestions: string[] = [],
  answer = '',
) {
  const nextSource: DriverSource = {
    id: '',
    response: answer,
    sourceReference: '',
    outcome: 'review',
    status: 'open',
  }
  const derived = proposeOperationalDrivers(item, answer ? [...sources, nextSource] : sources)
  const drivers = extractOperationalDrivers(answer, item.currency)
  const conflicts = derived.conflicts
  const values = {
    ...readOperationalDrivers(derived.inputs),
    ...readFinancialModel(derived.inputs),
    investmentRequiredBase: item.investmentRequiredBase ?? item.investmentRequired ?? derived.investment,
    objective: item.desiredOutcome || null,
    systems: item.microsoftProducts?.length || null,
    controls: item.solutionControls?.length || null,
    capacity: null,
    privacy: null,
    risk: null,
    pilot: null,
  }
  const prompts: Record<Topic, string> = {
    annualVolume:
      'How many transactions do you process each month or year? Please include the unit and period.',
    minutesPerItem: 'How many minutes does each transaction take today? Which steps take the most time?',
    exceptionRate: 'What percentage of transactions are exceptions that require manual review?',
    automationRate:
      'What percentage of the remaining eligible work could be automated, and what supports that estimate?',
    hourlyRate:
      'What is the fully loaded hourly cost of the work in ' +
      item.currency +
      '? Please include the currency and unit.',
    cashableShare:
      'What percentage of released capacity could reduce actual spending? How would that reduction be realised?',
    investmentRequiredBase:
      'What is the estimated initial investment in ' + item.currency + ', and what does it include?',
    annualRecurringCost:
      'What are the annual recurring costs in ' + item.currency + ' for licensing, support and operation?',
    benefitAllocation:
      'What percentage of the benefit belongs to this case after allowing for overlap with other projects?',
    monthsBeforeBenefits:
      'How many months after investment would benefits start? Which dependency sets that date?',
    adoptionRate:
      'What adoption rate is realistic for the affected staff, and what training would they need?',
    objective: 'Which measurable change would make the project worthwhile?',
    systems: 'Which systems hold the data, and what approved interfaces are available?',
    controls: 'Where must a person review the output, and how is that decision recorded?',
    privacy: 'Which sensitive data would be used and what restrictions apply?',
    risk: 'Which failure would cause the greatest harm, and who manages that risk?',
    capacity: 'How would teams use any time released? Which responsibilities would change?',
    pilot: 'Which baseline and measurable pilot outcome would justify proceeding?',
  }
  const asked = new Set(previousQuestions.map((question) => question.trim().toLowerCase()))
  const questions: string[] = []
  const add = (question: string) => {
    if (!asked.has(question.toLowerCase()) && !questions.includes(question)) questions.push(question)
  }
  const currentKeys = new Set(drivers.map((driver) => driver.key))
  for (const key of conflicts) {
    if (currentKeys.has(key) || agenda[role].includes(key)) {
      add(
        'The figures for ' +
          driverLabels[key] +
          ' differ. Which reporting period, population and source should we use?',
      )
    }
  }
  if (/\b(unsure|not sure|do not know|don['’]t know|unknown|no idea)\b/i.test(answer)) {
    add('Who could confirm the missing information, or which existing record should we check?')
  }
  for (const key of agenda[role]) {
    if (values[key] == null && !conflicts.some((conflict) => conflict === key)) add(prompts[key])
  }
  // When the intake already supplied every figure, ask Finance to verify the
  // assumptions together. Never turn missing inputs into a zero-value forecast.
  if (role === 'finance' && !questions.length && !conflicts.length
    && values.cashableShare != null && values.hourlyRate != null && values.investmentRequiredBase != null
    && values.annualRecurringCost != null && values.benefitAllocation != null && values.monthsBeforeBenefits != null) {
    const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 })
    const money = (amount: number) => item.currency + ' ' + number.format(amount)
    const assumptions = [
      number.format(values.cashableShare * 100) + '% cashable share',
      money(values.hourlyRate) + ' per hour',
      money(values.investmentRequiredBase) + ' initial investment',
      money(values.annualRecurringCost) + ' annual recurring cost',
      number.format(values.benefitAllocation * 100) + '% benefit allocation',
      ...(values.adoptionRate == null ? [] : [number.format(values.adoptionRate * 100) + '% adoption']),
      number.format(values.monthsBeforeBenefits) + (values.monthsBeforeBenefits === 1 ? ' month' : ' months') + ' before benefits start',
    ]
    add('Can Finance confirm or correct the assumptions of ' + assumptions.join(', ') +
      ' and identify the source and date for each figure?')
  }
  return { questions: questions.slice(0, 5), drivers, conflicts }
}

export type InterviewChannel = 'browser' | 'email' | 'teams'
export interface InterviewExchange {
  question: string
  answer: string
  channel: InterviewChannel
  recordedBy: string
  recordedAt: string
  contributor: string
  drivers: OperationalFinding[]
  conflicts: DriverKey[]
  followUp: string | null
  sourceArtifactId: string
  validationId: string
}
export interface Interview {
  id: string
  opportunityId: string
  title: string
  assigneeId: string
  assignee: string
  role: InterviewRole
  question: string
  history: InterviewExchange[]
  status: 'awaiting_reply' | 'answered'
  version: number
}
