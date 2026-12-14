export const solutionIds = ['process', 'automation', 'ai_assisted', 'agent', 'existing', 'none'] as const
export type SolutionId = (typeof solutionIds)[number]
export interface SolutionOption {
  id: SolutionId
  label: string
  approach: string
  products: string[]
  benefit: string
  risk: string
  licensing: string
  prerequisite: string
  complexity: 'Low' | 'Moderate' | 'High' | 'None'
  cost: string
  fit: string
  controls: string[]
  flow: string[]
}
export interface SolutionCase {
  title: string
  description?: string | null
  desiredOutcome?: string | null
  solutionRationale?: string | null
  status?: string | null
  priorityBand?: string | null
  opportunityType?: string | null
  microsoftProducts?: string[]
  provenance?: Record<string, unknown>
}
export interface SolutionProfile {
  technologyLandscape?: string | null
  businessConstraints?: string[] | null
  microsoftContext?: Record<string, unknown> | null
}

const optionMarker = /^\[Option: ([a-z_]+)\]\s*/

export function selectedSolutionId(input: Pick<SolutionCase, 'solutionRationale'>): SolutionId | null {
  const id = input.solutionRationale?.match(optionMarker)?.[1]
  return solutionIds.find((candidate) => candidate === id) ?? null
}

export function unmarkedRationale(input: Pick<SolutionCase, 'solutionRationale'>) {
  const text = input.solutionRationale ?? ''
  return selectedSolutionId(input) ? text.replace(optionMarker, '') : text
}

export function markSolutionChoice(id: SolutionId | null, rationale: string) {
  return id ? '[Option: ' + id + ']\n' + rationale : rationale
}

export function proposedSolutionFields(option: SolutionOption, metric: string) {
  return {
    microsoftSolutionArea: option.label,
    microsoftCapability: option.approach,
    microsoftProducts: option.products,
    solutionArchitecture: option.flow.join(' → '),
    solutionPrerequisites: [option.prerequisite],
    solutionControls: option.controls,
    licensingConsiderations: option.licensing,
    implementationConsiderations: option.risk + ' ' + option.prerequisite,
    pilotPlan:
      option.id === 'none'
        ? 'No pilot proposed. Record a trigger to reopen the case.'
        : 'Compare ' +
          metric +
          ' before and during a bounded trial. Agree a success threshold and a stop condition with the owner before starting.',
  }
}
export type SolutionFields = ReturnType<typeof proposedSolutionFields>
export type SolutionField = keyof SolutionFields

export function draftSolutionChoice(
  existing: Partial<SolutionFields>,
  option: SolutionOption,
  metric: string,
  rationale: string,
  replace: SolutionField[] = [],
) {
  const fields = proposedSolutionFields(option, metric)
  const changes: Partial<SolutionFields> = {}
  for (const key of Object.keys(fields) as SolutionField[]) {
    const current = existing[key]
    const empty = !current || (Array.isArray(current) ? !current.length : !current.trim())
    if (empty || replace.includes(key)) Object.assign(changes, { [key]: fields[key] })
  }
  return {
    ...changes,
    solutionRationale: markSolutionChoice(option.id, rationale.trim()),
    solutionConfidence: 'unvalidated' as const,
  }
}

function technologyContext(input: SolutionCase, profile?: SolutionProfile | null) {
  const shared = input.provenance?.sharedFacts as
    | Partial<Record<'technology' | 'constraint', { value?: string; reference?: string }>>
    | undefined
  const technology = shared?.technology
  const entries = Object.entries(profile?.microsoftContext ?? {}).flatMap(([key, value]) => {
    if (value === true) return [key]
    if (typeof value === 'string' && value.trim()) return [key + ' ' + value]
    if (Array.isArray(value)) return value.filter((item) => typeof item === 'string')
    return []
  })
  return {
    technology: [profile?.technologyLandscape, ...entries, technology?.value].filter(Boolean).join(' · '),
    reference: technology?.reference ?? '',
    constraints: [
      ...new Set(
        [...(profile?.businessConstraints ?? []), shared?.constraint?.value].filter(
          (value): value is string => !!value,
        ),
      ),
    ],
    constraintReference: shared?.constraint?.reference ?? '',
  }
}

/** Relative effort and benefits are review hypotheses. Never invent prices,
 * licensing entitlement or a numerical score in the absence of evidence. */
export function compareSolutionOptions(input: SolutionCase, profile?: SolutionProfile | null) {
  const context = technologyContext(input, profile)
  const task = [input.title, input.description, input.desiredOutcome].filter(Boolean).join(' ')
  const constraints = context.constraints.join(' ')
  const restrictedAI =
    /\b(?:no|ban(?:ned)?|avoid|prohibit(?:ed)?|without|cannot use)\s+(?:generative |external |public |cloud )?(?:AI|LLMs?|agents?|machine learning)\b|\b(?:AI|agents?)\s+(?:is |are )?(?:prohibited|banned|restricted|not allowed)\b/i.test(
      constraints,
    )
  const restrictedSpend =
    /\b(?:no|avoid|without|zero)\s+(?:new |extra |additional )?(?:software|spend|licen[cs]es?|budget|tools?|subscriptions?)\b/i.test(
      constraints,
    )
  const restrictedCloud = /\b(?:on.premises only|no cloud|offline only|cloud prohibited|air.gapped)\b/i.test(
    constraints,
  )
  const restricted = restrictedAI || restrictedCloud || restrictedSpend
  const settings = [
    {
      pattern: /\b(invoice|invoices|accounts payable|purchase orders?|payment|receipt|expense|ledger)\b/i,
      item: 'invoice',
      source: 'Invoice intake',
      destination: 'Finance system',
      metric: 'touch time and rework per invoice',
      apps: /Business Central|Dynamics 365 Finance|SAP|Oracle|Sage|Xero/i,
      document: true,
    },
    {
      pattern: /\b(customer|enquiry|support|ticket|tickets|helpdesk|service desk)\b/i,
      item: 'service request',
      source: 'Service request',
      destination: 'Service desk',
      metric: 'time to correct assignment and reopen rate',
      apps: /Dynamics 365 Customer Service|Salesforce|ServiceNow|Zendesk/i,
      document: false,
    },
    {
      pattern: /\b(hr|employee|recruitment|onboarding|payroll)\b/i,
      item: 'employee request',
      source: 'Employee request',
      destination: 'HR system',
      metric: 'handling time and correction rate',
      apps: /Workday|SuccessFactors|Dynamics 365 Human Resources/i,
      document: false,
    },
    {
      pattern: /\b(sales|leads?|opportunities|quote|account)\b/i,
      item: 'sales record',
      source: 'Sales request',
      destination: 'CRM',
      metric: 'response time and record completeness',
      apps: /Dynamics 365 Sales|Salesforce|HubSpot/i,
      document: false,
    },
    {
      pattern: /\b(contract|document|documents|records?|policy|policies|knowledge|search)\b/i,
      item: 'document',
      source: 'Approved document',
      destination: 'Document library',
      metric: 'review time and correction rate',
      apps: /SharePoint|OneDrive|Box|Dropbox/i,
      document: true,
    },
    {
      pattern: /./,
      item: 'work item',
      source: 'Incoming work',
      destination: 'System of record',
      metric: 'cycle time and exception rate',
      apps: /Dynamics 365|Business Central|SAP|Oracle|SharePoint|Salesforce|ServiceNow/i,
      document: false,
    },
  ]
  const scenario = settings.find((row) => row.pattern.test(task)) ?? settings[settings.length - 1]
  const { item, source, destination, metric } = scenario
  const existing = context.technology.match(scenario.apps)?.[0]
  const current = existing ?? destination
  const conversational =
    /\b(conversation|follow.up|agent|chat|self.service|question|questions|assistant)\b/i.test(task)
  const interpretation =
    scenario.document ||
    /\b(email|emails|unstructured|classif\w*|extract\w*|summari\w*|interpret\w*)\b/i.test(task) ||
    input.opportunityType?.includes('AI')
  const repeatable =
    /\b(rule|rules|structured|repetitive|repeatable|routing|workflow|transfer|copy|sync)\b/i.test(task) ||
    input.opportunityType === 'Automation'
  const rejected =
    input.status === 'rejected' || input.status === 'archived' || input.priorityBand === 'do_not_pursue'
  const existingFit = existing
    ? existing + ' is mentioned in the technology baseline. Check the available modules.'
    : 'Identify the current application and check its supported features.'
  const techFit = (candidate: string) =>
    context.technology.toLowerCase().includes(candidate.toLowerCase())
      ? 'The baseline mentions ' + candidate + '. Verify feature access and capacity.'
      : candidate + ' is proposed. Access and licensing are unknown.'
  const aiGate = restricted ? 'Resolve the recorded AI, hosting or budget constraint first.' : ''
  const options: SolutionOption[] = [
    {
      id: 'process',
      label: 'Process improvement',
      products: [],
      approach:
        'Remove duplicate checks and standardise the ' + item + ' handover before introducing software.',
      benefit: 'Test whether clearer handovers improve ' + metric + '.',
      risk: 'Teams may revert to informal workarounds.',
      licensing: 'Use the current tools. Check training and process redesign effort.',
      prerequisite: 'Map unnecessary steps with the process owner.',
      complexity: 'Low',
      cost: 'Staff time and training',
      fit: 'Can be trialled by the process owner with current tools.',
      controls: ['Owner reviews exceptions and checks a sample against the baseline.'],
      flow: [source, 'Standard checklist', 'Owner check', current],
    },
    {
      id: 'automation',
      label: 'Rules based automation',
      products: ['Power Automate'],
      approach: 'Apply explicit routing and validation rules to each eligible ' + item + '.',
      benefit: 'Reduce repeated entry and queue delays for routine work.',
      risk: 'Unrecognised exceptions could be routed incorrectly.',
      licensing: 'Confirm connector entitlements, run volumes, service identity and support costs.',
      prerequisite: 'Agree stable rules and test access to ' + current + '.',
      complexity: 'Moderate',
      cost: 'Integration and flow operation',
      fit:
        restrictedCloud || restrictedSpend
          ? 'Confirm hosting and spending limits before any build.'
          : techFit('Power Automate'),
      controls: ['Route exceptions to an owner.', 'Log every approved change and reconcile failures.'],
      flow: [source, 'Validate rules', 'Review exceptions', current],
    },
    {
      id: 'ai_assisted',
      label: 'AI assisted workflow',
      products: ['Power Automate', 'AI Builder'],
      approach:
        'Propose ' +
        (scenario.document ? 'fields from each ' : 'a classification for each ') +
        item +
        ' for operator review.',
      benefit: 'Test whether machine suggestions improve ' + metric + ' against manual processing.',
      risk: 'Unreliable suggestions could increase correction time.',
      licensing: 'Estimate processing volume and verify model capacity, integration and review costs.',
      prerequisite: 'Collect representative examples and agree an acceptable error rate.',
      complexity: 'High',
      cost: 'Model usage and human checks',
      fit: aiGate || techFit('AI Builder'),
      controls: [
        'Review proposed fields before committing changes.',
        'Track errors against a labelled sample.',
      ],
      flow: [source, 'Extract or classify', 'Human review', current],
    },
    {
      id: 'agent',
      label: 'Guided agent',
      products: ['Copilot Studio'],
      approach:
        'Answer bounded questions about the ' +
        item +
        ', collect missing details and prepare an action for approval.',
      benefit: 'Reduce follow-up exchanges and incomplete submissions.',
      risk: 'An inaccurate answer or excessive permissions could affect the client.',
      licensing: 'Check usage capacity, knowledge access, monitoring and integration costs.',
      prerequisite: 'Define permitted topics, approved knowledge, user access and handover rules.',
      complexity: 'High',
      cost: 'Agent usage and oversight',
      fit: aiGate || techFit('Copilot Studio'),
      controls: [
        'Require approval before external actions.',
        'Restrict knowledge to the current user’s permissions.',
      ],
      flow: [source, 'Ask and retrieve', 'Approve proposed action', current],
    },
    {
      id: 'existing',
      label: 'Existing application',
      products: existing ? [existing] : [],
      approach: 'Check whether native configuration in ' + current + ' supports the ' + item + ' workflow.',
      benefit: 'Potentially reduce maintenance by keeping work within the current application.',
      risk: 'Custom exceptions or required controls may exceed native features.',
      licensing: 'Verify enabled modules, add-on charges and configuration effort with the administrator.',
      prerequisite: 'Demonstrate the required workflow in a test environment.',
      complexity: 'Moderate',
      cost: 'Configuration and possible add-ons',
      fit: existingFit,
      controls: ['Test permissions and rollback before release.'],
      flow: [source, 'Native workflow', 'Review exceptions', current],
    },
    {
      id: 'none',
      label: 'No intervention',
      products: [],
      approach: 'Keep the current ' + item + ' process and revisit only if the evidence changes.',
      benefit: 'Avoid new delivery commitments and preserve capacity for other priorities.',
      risk: 'Current delays and operating costs could continue.',
      licensing: 'No new product proposed. Existing operating costs continue.',
      prerequisite: 'Record the reason and a trigger for reconsideration.',
      complexity: 'None',
      cost: 'Current operations',
      fit: rejected
        ? 'Consistent with the recorded decision to stop or defer.'
        : 'Valid if the case cannot justify further investment.',
      controls: ['Owner monitors the baseline and agrees when to reassess.'],
      flow: [source, 'Current handling', current],
    },
  ]
  const recommend = (id: SolutionId, reason: string) => ({ recommendedId: id, reason })
  const suggestion = rejected
    ? recommend('none', 'The case is currently excluded from investment.')
    : existing
      ? recommend('existing', 'Test the relevant capability in ' + existing + ' before adding a new product.')
      : restrictedCloud || restrictedSpend
        ? recommend(
            'process',
            'Start with the existing process while resolving hosting or spending constraints.',
          )
        : !restrictedAI && conversational
          ? recommend(
              'agent',
              'The case involves questions or follow-up, so test a bounded conversation with human approval.',
            )
          : repeatable
            ? recommend(
                'automation',
                'The case points to repeatable steps. Test the rules and exceptions before considering a model.',
              )
            : !restrictedAI && interpretation
              ? recommend('ai_assisted', 'Test whether assisted interpretation improves ' + metric + '.')
              : recommend(
                  'process',
                  'Confirm an avoidable bottleneck and a baseline before introducing technology.',
                )
  return { options, ...suggestion, selectedId: selectedSolutionId(input), context, metric }
}
