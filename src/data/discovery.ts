export type DiscoveryType = 'AI' | 'Automation' | 'AI + Automation'

export interface DiscoveryUseCase {
  id: string
  title: string
  description: string
  pattern: string
  type: DiscoveryType
  suggestedQuestion: string
}

export interface DiscoveryRole {
  id: string
  name: string
  description: string
  useCases: DiscoveryUseCase[]
}

export interface DiscoveryFunction {
  id: string
  name: string
  description: string
  roles: DiscoveryRole[]
}

export const discoveryFunctions: DiscoveryFunction[] = [
  {
    id: 'finance',
    name: 'Finance',
    description: 'Money in, money out, reporting and financial control.',
    roles: [
      {
        id: 'finance-ap-manager',
        name: 'Accounts payable manager',
        description: 'Keeps supplier invoices accurate, approved and paid on time.',
        useCases: [
          {
            id: 'finance-invoice-handling',
            title: 'Intelligent invoice handling',
            description: 'Extract invoice details, check them against purchase orders and route exceptions to the right approver.',
            pattern: 'Read documents, check rules, route exceptions',
            type: 'AI + Automation',
            suggestedQuestion: 'How many invoices need manual checking each month?',
          },
          {
            id: 'finance-payment-query-triage',
            title: 'Payment query triage',
            description: 'Classify supplier payment queries and draft a response using approved finance information.',
            pattern: 'Classify messages, find the right answer, draft a reply',
            type: 'AI',
            suggestedQuestion: 'Which payment queries take the most time to answer?',
          },
          {
            id: 'finance-duplicate-invoice-detection',
            title: 'Duplicate invoice detection',
            description: 'Compare new invoices with previous records and flag likely duplicates for a finance colleague to review.',
            pattern: 'Compare records, flag an exception, keep the decision with a person',
            type: 'AI + Automation',
            suggestedQuestion: 'How are duplicate invoices currently identified before payment?',
          },
        ],
      },
      {
        id: 'finance-financial-controller',
        name: 'Financial controller',
        description: 'Prepares reliable reporting and investigates unusual movements.',
        useCases: [
          {
            id: 'finance-month-end-pack',
            title: 'Month-end reporting pack',
            description: 'Bring together source figures, explain movements and draft a review-ready reporting pack.',
            pattern: 'Combine data, spot changes, explain the result',
            type: 'AI + Automation',
            suggestedQuestion: 'How long does month-end reporting take from close to review?',
          },
          {
            id: 'finance-cash-signal',
            title: 'Cash flow signal model',
            description: 'Surface changes in receivables, commitments and pipeline that may affect cash planning.',
            pattern: 'Combine signals, highlight risk, support a decision',
            type: 'AI',
            suggestedQuestion: 'Which cash drivers are currently difficult to see early?',
          },
          {
            id: 'finance-variance-commentary',
            title: 'Variance commentary assistant',
            description: 'Explain material movements against plan using approved figures and prepare a draft commentary for review.',
            pattern: 'Compare figures, explain movement, review before publishing',
            type: 'AI',
            suggestedQuestion: 'Which reporting variances require the most manual explanation?',
          },
        ],
      },
    ],
  },
  {
    id: 'sales',
    name: 'Sales',
    description: 'Finding customers, winning work and managing accounts.',
    roles: [
      {
        id: 'sales-account-manager',
        name: 'Account manager',
        description: 'Builds customer relationships and keeps commitments moving.',
        useCases: [
          {
            id: 'sales-meeting-actions',
            title: 'Client meeting action capture',
            description: 'Create a reviewed summary and draft customer relationship actions after a meeting.',
            pattern: 'Summarise conversations, identify actions, update a system',
            type: 'AI + Automation',
            suggestedQuestion: 'Where are meeting actions currently recorded and followed up?',
          },
          {
            id: 'sales-account-insight',
            title: 'Account insight brief',
            description: 'Create a concise account brief from approved notes, activity and open commitments.',
            pattern: 'Find relevant context, summarise it, prepare for a decision',
            type: 'AI',
            suggestedQuestion: 'What information does an account manager repeatedly search for?',
          },
          {
            id: 'sales-renewal-risk-signal',
            title: 'Renewal risk signals',
            description: 'Bring together service issues, engagement changes and open commitments to highlight accounts needing attention.',
            pattern: 'Combine account signals, highlight risk, focus the next action',
            type: 'AI',
            suggestedQuestion: 'Which early signs suggest a customer renewal may need intervention?',
          },
        ],
      },
      {
        id: 'sales-bid-manager',
        name: 'Bid and proposal manager',
        description: 'Coordinates responses, evidence and approvals for new business.',
        useCases: [
          {
            id: 'sales-proposal-copilot',
            title: 'Proposal knowledge copilot',
            description: 'Find approved evidence and draft first-pass proposal responses while keeping human review in place.',
            pattern: 'Search trusted content, draft a response, review before sending',
            type: 'AI',
            suggestedQuestion: 'How much proposal content is reused or searched for today?',
          },
          {
            id: 'sales-bid-compliance',
            title: 'Bid compliance checker',
            description: 'Check a response against mandatory questions, deadlines and approval requirements.',
            pattern: 'Read a document, check a checklist, flag gaps',
            type: 'AI + Automation',
            suggestedQuestion: 'Which bid requirements are most often missed or found late?',
          },
          {
            id: 'sales-bid-action-tracking',
            title: 'Bid action and dependency tracking',
            description: 'Collect contributor actions, evidence requests and deadlines into a shared view and flag items at risk.',
            pattern: 'Collect updates, track dependencies, escalate exceptions',
            type: 'Automation',
            suggestedQuestion: 'Where are bid actions and dependencies currently tracked?',
          },
        ],
      },
    ],
  },
  {
    id: 'operations',
    name: 'Operations',
    description: 'The work that delivers products or services to customers.',
    roles: [
      {
        id: 'operations-service-manager',
        name: 'Service delivery manager',
        description: 'Keeps work flowing, resolves exceptions and protects service quality.',
        useCases: [
          {
            id: 'operations-work-queue',
            title: 'Work queue prioritisation',
            description: 'Combine urgency, customer impact and capacity to suggest which work should be handled first.',
            pattern: 'Read incoming work, rank it, route it to a team',
            type: 'AI + Automation',
            suggestedQuestion: 'What makes one piece of work more urgent than another?',
          },
          {
            id: 'operations-quality-review',
            title: 'Quality review support',
            description: 'Sample completed work, highlight likely quality issues and prepare a review summary.',
            pattern: 'Inspect records, spot patterns, support a human review',
            type: 'AI',
            suggestedQuestion: 'Which quality checks are repetitive but still need judgement?',
          },
          {
            id: 'operations-service-update-draft',
            title: 'Service update drafting',
            description: 'Turn approved status information into a clear service update for customers or internal stakeholders to review.',
            pattern: 'Gather status, draft an update, approve before sending',
            type: 'AI + Automation',
            suggestedQuestion: 'Which service updates are repeatedly written from the same source information?',
          },
        ],
      },
      {
        id: 'operations-planner',
        name: 'Resource planner',
        description: 'Balances demand, people, skills and available capacity.',
        useCases: [
          {
            id: 'operations-capacity-forecast',
            title: 'Delivery capacity forecasting',
            description: 'Combine pipeline, utilisation and skills data to identify capacity constraints before they affect delivery.',
            pattern: 'Combine planning data, forecast pressure, test scenarios',
            type: 'AI',
            suggestedQuestion: 'Which demand or capacity signals are hardest to forecast today?',
          },
          {
            id: 'operations-schedule-draft',
            title: 'Schedule draft assistant',
            description: 'Create a first-pass schedule that respects skills, availability and customer commitments.',
            pattern: 'Apply constraints, produce a draft, let a planner approve it',
            type: 'AI + Automation',
            suggestedQuestion: 'How often is a schedule rebuilt because the first version misses a constraint?',
          },
          {
            id: 'operations-skills-gap-signal',
            title: 'Skills gap signal',
            description: 'Compare upcoming demand with available skills and highlight gaps that may affect delivery.',
            pattern: 'Compare demand and capacity, highlight a gap, plan a response',
            type: 'AI',
            suggestedQuestion: 'Which skills gaps are hardest to identify before delivery pressure appears?',
          },
        ],
      },
    ],
  },
  {
    id: 'customer-service',
    name: 'Customer service',
    description: 'Customer enquiries, cases, complaints and service experience.',
    roles: [
      {
        id: 'customer-service-team-lead',
        name: 'Customer service team lead',
        description: 'Manages incoming cases, response quality and team performance.',
        useCases: [
          {
            id: 'customer-service-triage',
            title: 'Service request triage',
            description: 'Classify incoming requests, detect urgency and route work with a human escalation path.',
            pattern: 'Understand a request, set priority, route it',
            type: 'AI + Automation',
            suggestedQuestion: 'How many requests arrive through free text or unstructured channels?',
          },
          {
            id: 'customer-service-case-summary',
            title: 'Case history summary',
            description: 'Create a concise case history so an adviser can understand the issue without reading every interaction.',
            pattern: 'Gather a history, summarise it, support the next conversation',
            type: 'AI',
            suggestedQuestion: 'How much time is spent bringing a new adviser up to speed?',
          },
          {
            id: 'customer-service-complaint-themes',
            title: 'Complaint theme analysis',
            description: 'Group complaint themes and prepare a summary of recurring causes, affected services and possible actions.',
            pattern: 'Group conversations, identify themes, focus improvement work',
            type: 'AI',
            suggestedQuestion: 'Which complaint themes are difficult to quantify consistently today?',
          },
        ],
      },
      {
        id: 'customer-service-knowledge-owner',
        name: 'Service knowledge owner',
        description: 'Maintains the guidance that helps teams answer customers consistently.',
        useCases: [
          {
            id: 'customer-service-knowledge-gap',
            title: 'Knowledge gap detection',
            description: 'Find repeated questions that are not well covered by current service guidance.',
            pattern: 'Analyse questions, find missing guidance, improve the source',
            type: 'AI',
            suggestedQuestion: 'Which questions are answered differently by different people?',
          },
          {
            id: 'customer-service-response-draft',
            title: 'Approved response drafting',
            description: 'Draft a response from approved service content for an adviser to check and send.',
            pattern: 'Find approved guidance, draft a response, review before sending',
            type: 'AI',
            suggestedQuestion: 'Which responses are safe to draft from existing approved content?',
          },
          {
            id: 'customer-service-guidance-change-review',
            title: 'Guidance change review',
            description: 'Compare new service information with current guidance and identify responses that need updating.',
            pattern: 'Compare sources, flag changes, assign a review',
            type: 'AI + Automation',
            suggestedQuestion: 'How do you currently find every piece of guidance affected by a service change?',
          },
        ],
      },
    ],
  },
  {
    id: 'people',
    name: 'People & culture',
    description: 'Hiring, employee support, development and workforce planning.',
    roles: [
      {
        id: 'people-hr-manager',
        name: 'HR manager',
        description: 'Supports employees and ensures people processes are completed consistently.',
        useCases: [
          {
            id: 'people-joiner-leaver',
            title: 'Joiner and leaver orchestration',
            description: 'Coordinate approvals, account requests, equipment and mandatory tasks across HR and IT.',
            pattern: 'Collect a request, trigger tasks, track completion',
            type: 'Automation',
            suggestedQuestion: 'Which joiner or leaver tasks are chased manually today?',
          },
          {
            id: 'people-policy-answers',
            title: 'People policy assistant',
            description: 'Answer common employee questions from approved policy and direct sensitive cases to an HR colleague.',
            pattern: 'Find policy guidance, answer safely, escalate exceptions',
            type: 'AI',
            suggestedQuestion: 'Which employee questions are repeated most often?',
          },
          {
            id: 'people-case-routing',
            title: 'People case routing',
            description: 'Classify employee requests, identify sensitive cases and route them to the right HR owner with a clear audit trail.',
            pattern: 'Understand a request, apply routing rules, escalate safely',
            type: 'AI + Automation',
            suggestedQuestion: 'Which people requests are currently routed manually or to the wrong owner?',
          },
        ],
      },
      {
        id: 'people-recruitment-lead',
        name: 'Recruitment lead',
        description: 'Moves candidates through a fair, timely and well-documented process.',
        useCases: [
          {
            id: 'people-interview-summary',
            title: 'Interview evidence summary',
            description: 'Turn structured interview notes into a consistent summary for the hiring panel to review.',
            pattern: 'Structure notes, surface evidence, keep the panel accountable',
            type: 'AI',
            suggestedQuestion: 'Where do hiring panels lose time after an interview?',
          },
          {
            id: 'people-candidate-comms',
            title: 'Candidate communication workflow',
            description: 'Trigger consistent candidate updates when a stage changes, with human approval for sensitive messages.',
            pattern: 'Detect a stage change, prepare communication, send with control',
            type: 'Automation',
            suggestedQuestion: 'Which candidate updates are delayed or forgotten today?',
          },
          {
            id: 'people-interview-scheduling',
            title: 'Interview scheduling coordination',
            description: 'Coordinate interviewer availability, candidate preferences and meeting details while keeping a recruiter in control.',
            pattern: 'Collect availability, find a workable slot, confirm with a person',
            type: 'Automation',
            suggestedQuestion: 'How much recruiter time is spent arranging or rearranging interviews?',
          },
        ],
      },
    ],
  },
  {
    id: 'it',
    name: 'IT',
    description: 'Technology support, security, data and platform enablement.',
    roles: [
      {
        id: 'it-service-desk',
        name: 'Service desk lead',
        description: 'Keeps colleagues productive by resolving and routing technology issues.',
        useCases: [
          {
            id: 'it-ticket-triage',
            title: 'IT ticket triage',
            description: 'Classify incoming tickets, suggest a priority and route them to the right support queue.',
            pattern: 'Understand a ticket, set priority, route it',
            type: 'AI + Automation',
            suggestedQuestion: 'Which ticket categories are easiest to classify reliably?',
          },
          {
            id: 'it-resolution-assistant',
            title: 'Resolution knowledge assistant',
            description: 'Suggest approved troubleshooting steps from previous resolutions and current support guidance.',
            pattern: 'Find trusted instructions, suggest next steps, escalate safely',
            type: 'AI',
            suggestedQuestion: 'Which incidents require engineers to search several sources?',
          },
          {
            id: 'it-incident-trend-summary',
            title: 'Incident trend summary',
            description: 'Group recurring incidents and prepare a summary of likely themes, affected services and follow-up actions.',
            pattern: 'Group records, identify patterns, focus problem management',
            type: 'AI',
            suggestedQuestion: 'Which recurring incidents are hardest to spot across separate tickets?',
          },
        ],
      },
      {
        id: 'it-security-manager',
        name: 'Security manager',
        description: 'Monitors risk, investigates signals and maintains security controls.',
        useCases: [
          {
            id: 'it-security-alert-summary',
            title: 'Security alert summary',
            description: 'Group related alerts and prepare a concise investigation brief for an analyst.',
            pattern: 'Group signals, summarise context, support investigation',
            type: 'AI',
            suggestedQuestion: 'Which alerts take the most analyst time to understand?',
          },
          {
            id: 'it-access-review',
            title: 'Access review preparation',
            description: 'Prepare a review list of unusual access changes for an authorised owner to approve or reject.',
            pattern: 'Gather changes, flag exceptions, keep the decision with the owner',
            type: 'AI + Automation',
            suggestedQuestion: 'Which access reviews are slow because the evidence is spread across systems?',
          },
          {
            id: 'it-control-evidence-pack',
            title: 'Security control evidence pack',
            description: 'Collect approved security records and prepare a complete evidence pack for an authorised reviewer.',
            pattern: 'Gather evidence, check completeness, prepare a controlled review',
            type: 'Automation',
            suggestedQuestion: 'Which security control evidence requests create the most manual chasing?',
          },
        ],
      },
    ],
  },
  {
    id: 'marketing',
    name: 'Marketing',
    description: 'Market insight, campaigns, content and demand generation.',
    roles: [
      {
        id: 'marketing-campaign-manager',
        name: 'Campaign manager',
        description: 'Plans campaigns, coordinates channels and reports on performance.',
        useCases: [
          {
            id: 'marketing-campaign-brief',
            title: 'Campaign brief assistant',
            description: 'Turn a business goal and audience insight into a structured first-pass campaign brief.',
            pattern: 'Combine context, create a draft, review against the goal',
            type: 'AI',
            suggestedQuestion: 'Which parts of a campaign brief are repeatedly recreated?',
          },
          {
            id: 'marketing-performance-narrative',
            title: 'Performance narrative',
            description: 'Explain campaign movement and prepare the questions that need a marketing decision.',
            pattern: 'Read measures, explain movement, focus the next decision',
            type: 'AI',
            suggestedQuestion: 'How long does it take to turn campaign numbers into a useful story?',
          },
          {
            id: 'marketing-audience-insight',
            title: 'Audience insight brief',
            description: 'Combine approved research and campaign signals into a concise view of audience needs and opportunities.',
            pattern: 'Combine research, summarise insight, inform the next campaign decision',
            type: 'AI',
            suggestedQuestion: 'Which audience questions require repeated manual research today?',
          },
        ],
      },
      {
        id: 'marketing-content-lead',
        name: 'Content lead',
        description: 'Produces useful, consistent content across a range of channels.',
        useCases: [
          {
            id: 'marketing-content-repurpose',
            title: 'Content repurposing',
            description: 'Create channel-specific drafts from approved source content while preserving the original message.',
            pattern: 'Transform approved content, adapt to a channel, review before publishing',
            type: 'AI',
            suggestedQuestion: 'Which approved content is reused most often across channels?',
          },
          {
            id: 'marketing-content-review',
            title: 'Content compliance review',
            description: 'Check drafts against brand, legal and accessibility guidance before human approval.',
            pattern: 'Read a draft, check rules, flag changes',
            type: 'AI + Automation',
            suggestedQuestion: 'Which content checks are repetitive but important to complete every time?',
          },
          {
            id: 'marketing-content-freshness',
            title: 'Content freshness monitoring',
            description: 'Find published content with outdated dates, claims or links and prepare a review list for content owners.',
            pattern: 'Scan content, flag likely changes, assign an owner',
            type: 'AI + Automation',
            suggestedQuestion: 'How do you currently find content that has become outdated?',
          },
        ],
      },
    ],
  },
  {
    id: 'legal',
    name: 'Legal & compliance',
    description: 'Contracts, policy, regulatory obligations and assurance.',
    roles: [
      {
        id: 'legal-contracts-manager',
        name: 'Contracts manager',
        description: 'Coordinates contract review, obligations, dates and approvals.',
        useCases: [
          {
            id: 'legal-contract-review',
            title: 'Contract obligation review',
            description: 'Extract obligations, dates and unusual clauses for qualified human review.',
            pattern: 'Read a document, extract signals, keep the legal decision with a person',
            type: 'AI',
            suggestedQuestion: 'Which contract details are most often found late or tracked manually?',
          },
          {
            id: 'legal-renewal-alerts',
            title: 'Renewal and obligation alerts',
            description: 'Track key dates and notify owners before a renewal or obligation becomes urgent.',
            pattern: 'Extract dates, trigger reminders, keep ownership visible',
            type: 'AI + Automation',
            suggestedQuestion: 'Which obligations are currently tracked outside a shared system?',
          },
          {
            id: 'legal-clause-comparison',
            title: 'Clause comparison support',
            description: 'Compare proposed clauses with approved positions and highlight differences for qualified legal review.',
            pattern: 'Compare documents, highlight differences, keep the legal decision with a person',
            type: 'AI',
            suggestedQuestion: 'Which contract clauses are repeatedly compared during review?',
          },
        ],
      },
      {
        id: 'legal-compliance-manager',
        name: 'Compliance manager',
        description: 'Maintains controls, evidence and responses to regulatory requirements.',
        useCases: [
          {
            id: 'legal-control-evidence',
            title: 'Control evidence collection',
            description: 'Request, organise and check recurring evidence before a compliance review.',
            pattern: 'Request evidence, check completeness, escalate gaps',
            type: 'Automation',
            suggestedQuestion: 'Which control evidence requests create the most chasing?',
          },
          {
            id: 'legal-policy-change',
            title: 'Policy change impact scan',
            description: 'Compare a policy change with internal guidance and identify areas that need review.',
            pattern: 'Compare documents, highlight differences, assign a review',
            type: 'AI',
            suggestedQuestion: 'How do you currently find every process affected by a policy change?',
          },
          {
            id: 'legal-issue-action-tracking',
            title: 'Compliance issue action tracking',
            description: 'Turn identified compliance gaps into named actions, due dates and escalation reminders for owners.',
            pattern: 'Create actions, track progress, escalate overdue items',
            type: 'Automation',
            suggestedQuestion: 'Which compliance actions are most often followed up manually?',
          },
        ],
      },
    ],
  },
]
