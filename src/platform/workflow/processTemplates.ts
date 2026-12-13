export type ProcessGranularity = 'high' | 'standard' | 'detailed'

interface ProcessTemplateActivity {
  name: string
  description: string
}

interface ProcessTemplate {
  name: string
  description: string
  activities: ProcessTemplateActivity[]
  highLevelActivities?: ProcessTemplateActivity[]
  detailedActivities?: ProcessTemplateActivity[]
  systems: string[]
  controls: string[]
  evidencePrompts: string[]
}

export function getActivitiesForGranularity(
  template: ProcessTemplate,
  granularity: ProcessGranularity,
): ProcessTemplateActivity[] {
  if (granularity === 'high') {
    if (template.highLevelActivities && template.highLevelActivities.length > 0) {
      return template.highLevelActivities
    }
    if (template.activities.length <= 3) return template.activities
    return [
      template.activities[0],
      template.activities[Math.floor(template.activities.length / 2)],
      template.activities[template.activities.length - 1],
    ]
  }

  if (granularity === 'detailed') {
    if (template.detailedActivities && template.detailedActivities.length > 0) {
      return template.detailedActivities
    }
    const base = template.activities
    if (base.length >= 6) return base
    const expanded: ProcessTemplateActivity[] = []
    base.forEach((act, idx) => {
      expanded.push(act)
      if (idx === 0) {
        expanded.push({
          name: `Validate ${act.name.toLowerCase()} completeness`,
          description: `Perform automated data verification and intake check for ${template.name.toLowerCase()}.`,
        })
      } else if (idx === base.length - 2) {
        expanded.push({
          name: `Review exceptions and compliance approvals`,
          description: `Triage operational discrepancies and capture sign-off for ${template.name.toLowerCase()}.`,
        })
      }
    })
    return expanded
  }

  return template.activities
}

export const processTemplates: Record<string, ProcessTemplate[]> = {
  finance: [
    {
      name: 'Accounts payable',
      description: 'Receive, validate and approve supplier invoices.',
      highLevelActivities: [
        { name: 'Ingest and capture invoices', description: 'Intake supplier invoices and match basic purchase orders.' },
        { name: 'Review discrepancies and route approval', description: 'Triage exceptions and obtain management sign-off.' },
        { name: 'Disburse payment and reconcile accounts', description: 'Execute bank payment batches and clear ledger liabilities.' },
      ],
      activities: [
        { name: 'Receive and log invoices', description: 'Capture incoming supplier invoices from mailbox or portal.' },
        { name: 'Match to purchase order', description: 'Check invoice details against the purchase order and receipt.' },
        { name: 'Route for approval', description: 'Send discrepancies and sign-off requests to the right approver.' },
        { name: 'Authorize and disburse payment', description: 'Execute approved payment batches and issue remittance advice.' },
      ],
      detailedActivities: [
        { name: 'Multichannel invoice capture', description: 'Ingest electronic EDI, email PDFs, and supplier portal invoices.' },
        { name: 'Data extraction and header validation', description: 'Extract tax IDs, totals, line items, and invoice dates with AI confidence scoring.' },
        { name: '3-way matching against PO and receipt', description: 'Reconcile invoice lines against ERP purchase orders and warehouse goods receipts.' },
        { name: 'Exception management and dispute triage', description: 'Flag price/quantity variances, issue vendor inquiries, and track credit notes.' },
        { name: 'Delegation of authority approval routing', description: 'Route invoices exceeding thresholds through managerial sign-off workflows.' },
        { name: 'ERP posting and bank payment scheduling', description: 'Post liabilities into general ledger and schedule BACS/SEPA payment disbursements.' },
      ],
      systems: ['ERP / finance system', 'Shared invoice mailbox'],
      controls: ['Segregation of duties between requester and approver', 'Approval threshold enforced before payment'],
      evidencePrompts: ['What is the monthly invoice volume and exception rate?', 'Who currently approves payments above the delegated limit?'],
    },
    {
      name: 'Vendor and supplier onboarding',
      description: 'Verify supplier compliance, bank details, and tax credentials before trading.',
      highLevelActivities: [
        { name: 'Collect supplier information', description: 'Receive vendor registration, credentials, and bank account forms.' },
        { name: 'Verify compliance and fraud risk', description: 'Screen sanctions lists, company creditworthiness, and verify bank details.' },
        { name: 'Activate supplier in ERP', description: 'Create supplier master record and enable trading terms.' },
      ],
      activities: [
        { name: 'Collect vendor credentials', description: 'Obtain company registration, VAT/tax certificates and bank details.' },
        { name: 'Verify compliance and fraud risk', description: 'Perform anti-money laundering, sanctions and bank account verification.' },
        { name: 'Create vendor master record', description: 'Provision vendor account in the ERP with approved payment terms.' },
      ],
      detailedActivities: [
        { name: 'Supplier self-service registration', description: 'Supplier submits registration documents, tax certificates, and insurance policies.' },
        { name: 'Sanctions, AML, and credit screening', description: 'Screen corporate entities and ultimate beneficial owners against risk watchlists.' },
        { name: 'Cybersecurity and ESG compliance audit', description: 'Evaluate data protection, information security standards, and ESG credentials.' },
        { name: 'Dual-control bank verification callback', description: 'Perform mandatory independent callback verification to prevent payment diversion fraud.' },
        { name: 'Commercial agreement and NDA execution', description: 'Execute master services agreement, SLAs, and non-disclosure commitments.' },
        { name: 'ERP master record provisioning and activation', description: 'Create vendor master profile with assigned ledger accounts and payment cycles.' },
      ],
      systems: ['ERP / finance system', 'Compliance verification portal'],
      controls: ['Dual-signoff on supplier bank account changes', 'Sanctions screening prior to activation'],
      evidencePrompts: ['How many new vendors are onboarded each month?', 'How are supplier bank account modifications verified today?'],
    },
    {
      name: 'Expense processing',
      description: 'Capture, review and reimburse employee expenses.',
      highLevelActivities: [
        { name: 'Submit employee expense claims', description: 'Log expenses with receipts and budget codes.' },
        { name: 'Managerial policy review', description: 'Verify business purpose and approve allowable spend.' },
        { name: 'Reimburse through payroll', description: 'Disburse approved expenses and update financial ledgers.' },
      ],
      activities: [
        { name: 'Submit expense claim', description: 'Employee records spend with receipts and a cost category.' },
        { name: 'Review and approve claim', description: 'Manager checks policy compliance before reimbursement.' },
      ],
      detailedActivities: [
        { name: 'Receipt capture and optical extraction', description: 'Capture receipts on mobile devices and extract date, amount, VAT, and vendor.' },
        { name: 'Policy compliance audit and tax validation', description: 'Automate per-diem limit checks, duplicate claim detection, and VAT recovery categorization.' },
        { name: 'Line-manager business review', description: 'Verify legitimate commercial justification against project and client cost codes.' },
        { name: 'Central finance exception audit', description: 'Audit out-of-policy claims, entertainment expenses, and high-value transactions.' },
        { name: 'Payroll and ERP ledger posting', description: 'Export approved batches into payroll system and departmental cost centers.' },
        { name: 'Direct deposit reimbursement and employee notification', description: 'Execute BACS/direct deposit reimbursement and notify claimant.' },
      ],
      systems: ['Expense management system', 'Payroll or finance system'],
      controls: ['Policy limit checks before approval', 'Receipt evidence retained for audit'],
      evidencePrompts: ['How many expense claims are processed each month?', 'What proportion of claims need manual policy checks today?'],
    },
    {
      name: 'Management reporting',
      description: 'Assemble performance information for leadership decisions.',
      highLevelActivities: [
        { name: 'Extract cross-system data', description: 'Consolidate finance, sales, and operational metrics.' },
        { name: 'Analyze variances and risks', description: 'Calculate budget differences and collect performance commentary.' },
        { name: 'Distribute leadership board pack', description: 'Publish final reports to senior executives and stakeholders.' },
      ],
      activities: [
        { name: 'Consolidate source data', description: 'Pull actuals from finance, sales and operational systems.' },
        { name: 'Prepare leadership pack', description: 'Summarise variances, risks and required decisions.' },
      ],
      detailedActivities: [
        { name: 'Multi-source financial and operational extraction', description: 'Automate data feeds from general ledger, CRM pipeline, and service systems.' },
        { name: 'Intercompany elimination and month-end adjustments', description: 'Post accruals, prepayments, depreciation, and intercompany balancing.' },
        { name: 'Variance analysis against budget and forecast', description: 'Calculate variance percentages across gross margin, OpEx, and EBITDA.' },
        { name: 'Qualitative commentary and risk synthesis', description: 'Gather operational explanations, mitigation strategies, and forecast updates.' },
        { name: 'Executive dashboard and report pack compilation', description: 'Generate interactive Power BI dashboards and executive slide summaries.' },
        { name: 'Steering committee sign-off and distribution', description: 'Obtain CFO authorization and distribute via governed security workspaces.' },
      ],
      systems: ['ERP / finance system', 'Reporting or BI tool'],
      controls: ['Data reconciliation before publication', 'Named reviewer sign-off before distribution'],
      evidencePrompts: ['How long does the current reporting cycle take end to end?', 'Which figures require manual reconciliation each month?'],
    },
  ],
  sales: [
    {
      name: 'Lead qualification',
      description: 'Assess incoming demand and route viable opportunities.',
      activities: [
        { name: 'Capture inbound lead', description: 'Record lead source, need and contact details.' },
        { name: 'Score and route lead', description: 'Assess fit and assign to the right owner.' },
      ],
      systems: ['CRM', 'Marketing automation platform'],
      controls: ['Data protection consent captured at intake', 'Lead routing rules kept current'],
      evidencePrompts: ['What proportion of leads are currently qualified manually?', 'What is the average time from lead capture to first response?'],
    },
    {
      name: 'Bid and proposal management',
      description: 'Find evidence and prepare responses for prospective work.',
      activities: [
        { name: 'Assemble supporting evidence', description: 'Find case studies, pricing and capability statements.' },
        { name: 'Draft and review proposal', description: 'Prepare the response and route it for approval.' },
      ],
      systems: ['CRM', 'Document and content library'],
      controls: ['Approved content library maintained', 'Commercial sign-off before submission'],
      evidencePrompts: ['How many proposals are produced per month and by whom?', 'What content is reused most often across proposals?'],
    },
    {
      name: 'Pipeline review',
      description: 'Review commercial opportunities, risks and next actions.',
      activities: [
        { name: 'Update opportunity status', description: 'Confirm stage, value and next action for each deal.' },
        { name: 'Review at-risk opportunities', description: 'Identify stalled deals and agree recovery actions.' },
      ],
      systems: ['CRM'],
      controls: ['Consistent stage definitions across the team'],
      evidencePrompts: ['How often is the pipeline reviewed and by whom?', 'What causes the most forecast variance today?'],
    },
  ],
  operations: [
    {
      name: 'Service delivery planning',
      description: 'Plan capacity, work allocation and delivery commitments.',
      activities: [
        { name: 'Forecast demand and capacity', description: 'Compare expected work against available resource.' },
        { name: 'Allocate work and commitments', description: 'Assign delivery owners and confirm dates.' },
      ],
      systems: ['Resource or project planning tool'],
      controls: ['Capacity assumptions reviewed before commitments are made'],
      evidencePrompts: ['How far ahead is capacity currently planned?', 'What data feeds the current forecast?'],
    },
    {
      name: 'Purchase order and requisition management',
      description: 'Review department purchase requisitions, verify budget, and issue purchase orders.',
      activities: [
        { name: 'Review purchase requisition', description: 'Assess business need, technical specifications and cost center allocation.' },
        { name: 'Check budget and approve', description: 'Validate funding against approved departmental budget limits.' },
        { name: 'Dispatch purchase order', description: 'Generate binding purchase order to supplier and record commitment in ERP.' },
      ],
      systems: ['ERP / procurement platform', 'Budget management system'],
      controls: ['Delegation of authority spend thresholds', 'Approved supplier catalog enforcement'],
      evidencePrompts: ['What is the turnaround time from requisition submission to PO generation?', 'What percentage of spend is off-contract today?'],
    },
    {
      name: 'Quality assurance',
      description: 'Check delivered work against standards and resolve exceptions.',
      activities: [
        { name: 'Review delivered work', description: 'Check output against the defined quality standard.' },
        { name: 'Resolve exceptions', description: 'Investigate and correct non-conforming work.' },
        { name: 'Track corrective actions and trends', description: 'Record recurring quality failure modes and update standard operating procedures.' },
      ],
      systems: ['Quality management system'],
      controls: ['Independent review of a sample of completed work'],
      evidencePrompts: ['What proportion of work fails quality review today?', 'How are recurring quality issues currently tracked?'],
    },
    {
      name: 'Incident management',
      description: 'Record, triage and resolve operational incidents.',
      activities: [
        { name: 'Log incident', description: 'Capture the incident, severity and impacted area.' },
        { name: 'Triage and resolve', description: 'Assign an owner and track resolution to closure.' },
        { name: 'Conduct post-incident review', description: 'Identify root cause, preventative remediations and update operational runbooks.' },
      ],
      systems: ['Incident or service management system'],
      controls: ['Severity-based escalation path', 'Root cause review for major incidents'],
      evidencePrompts: ['How many incidents are logged per month, by severity?', 'What is the average time to resolution today?'],
    },
  ],
  'customer service': [
    {
      name: 'Case intake and routing',
      description: 'Classify incoming requests and route them to the right team.',
      activities: [
        { name: 'Capture incoming request', description: 'Log the request from email, phone or web form.' },
        { name: 'Classify and route', description: 'Determine priority and assign to the right queue.' },
      ],
      systems: ['Customer service / case management system'],
      controls: ['Service level targets defined per case type'],
      evidencePrompts: ['What is the current monthly case volume?', 'How is priority currently assessed for new cases?'],
    },
    {
      name: 'Customer enquiry resolution',
      description: 'Investigate questions, provide answers and close cases.',
      activities: [
        { name: 'Investigate enquiry', description: 'Gather the information needed to answer the customer.' },
        { name: 'Respond and close case', description: 'Provide the answer and confirm resolution.' },
        { name: 'Capture knowledge and escalation feedback', description: 'Update support knowledge base and escalate systemic issues to product teams.' },
      ],
      systems: ['Customer service / case management system', 'Knowledge base'],
      controls: ['Answers checked against approved knowledge content'],
      evidencePrompts: ['What proportion of enquiries are resolved on first contact?', 'Which questions come up most frequently?'],
    },
    {
      name: 'Service feedback review',
      description: 'Analyse feedback and turn recurring issues into improvements.',
      activities: [
        { name: 'Collect feedback', description: 'Gather survey, review and complaint data.' },
        { name: 'Identify recurring themes', description: 'Turn feedback into prioritised improvement actions.' },
      ],
      systems: ['Survey or feedback platform'],
      controls: ['Improvement actions tracked to closure'],
      evidencePrompts: ['How is feedback currently reviewed and by whom?', 'What recurring issues have been raised in the last quarter?'],
    },
  ],
  'people & culture': [
    {
      name: 'Recruitment and onboarding',
      description: 'Move candidates through selection and prepare new starters.',
      activities: [
        { name: 'Screen candidates', description: 'Review applications against the role requirements.' },
        { name: 'Coordinate interviews and offer', description: 'Manage interview loops, collect feedback, and prepare contract offers.' },
        { name: 'Deliver new starter induction', description: 'Coordinate IT hardware, system provisioning, and induction curriculum.' },
      ],
      systems: ['Applicant tracking system', 'HR information system'],
      controls: ['Right-to-work and reference checks completed before start', 'Standardized compensation banding review'],
      evidencePrompts: ['How many roles are recruited for each quarter?', 'What causes the most delay in the current onboarding process?'],
    },
    {
      name: 'Absence and leave management',
      description: 'Capture leave requests, approvals and workforce coverage.',
      activities: [
        { name: 'Submit leave request', description: 'Employee records requested leave dates.' },
        { name: 'Approve and update coverage', description: 'Manager approves and confirms cover for the absence.' },
      ],
      systems: ['HR information system'],
      controls: ['Approval required before leave is confirmed'],
      evidencePrompts: ['How is leave currently tracked and approved?', 'What proportion of requests need manual coverage checks?'],
    },
    {
      name: 'Performance review cycle',
      description: 'Coordinate goals, conversations and development actions.',
      activities: [
        { name: 'Set goals', description: 'Agree objectives for the review period.' },
        { name: 'Conduct review conversation', description: 'Discuss performance and agree development actions.' },
      ],
      systems: ['HR information system'],
      controls: ['Calibration step before ratings are finalised'],
      evidencePrompts: ['How much manager time does the current cycle take?', 'What information is manually consolidated for calibration?'],
    },
  ],
  it: [
    {
      name: 'Service request management',
      description: 'Receive, prioritise and fulfil internal technology requests.',
      activities: [
        { name: 'Log service request', description: 'Capture the request and required approvals.' },
        { name: 'Fulfil request', description: 'Complete the requested change and confirm with the requester.' },
        { name: 'Verify user acceptance', description: 'Confirm resolution with user and capture satisfaction feedback.' },
      ],
      systems: ['IT service management system'],
      controls: ['Approval required for privileged or costly requests'],
      evidencePrompts: ['What is the current monthly request volume?', 'Which request types take the longest to fulfil?'],
    },
    {
      name: 'Access management',
      description: 'Approve, provision and review access to systems and data.',
      activities: [
        { name: 'Approve access request', description: 'Confirm business justification before granting access.' },
        { name: 'Provision identity credentials', description: 'Assign least-privilege roles in identity directory and configure MFA.' },
        { name: 'Review access periodically', description: 'Check existing access remains appropriate.' },
      ],
      systems: ['Identity and access management platform'],
      controls: ['Least-privilege access reviewed on a fixed cycle', 'Joiner/leaver access changes logged'],
      evidencePrompts: ['How often is access currently reviewed?', 'How many access requests are processed manually each month?'],
    },
    {
      name: 'Change management',
      description: 'Assess, schedule and communicate technology changes.',
      activities: [
        { name: 'Assess proposed change', description: 'Review risk, impact and rollback plan.' },
        { name: 'Schedule and communicate', description: 'Agree the change window and notify affected teams.' },
      ],
      systems: ['IT service management system'],
      controls: ['Change advisory review before high-risk changes'],
      evidencePrompts: ['How many changes are processed per month?', 'What causes changes to be delayed or rejected today?'],
    },
  ],
  marketing: [
    {
      name: 'Campaign planning and execution',
      description: 'Plan campaigns, coordinate content and track performance.',
      activities: [
        { name: 'Plan campaign', description: 'Define audience, message and channels.' },
        { name: 'Execute and monitor', description: 'Launch the campaign and track performance against targets.' },
      ],
      systems: ['Marketing automation platform', 'Analytics platform'],
      controls: ['Brand and compliance review before launch'],
      evidencePrompts: ['How many campaigns run each quarter?', 'What reporting is manually assembled after each campaign?'],
    },
    {
      name: 'Content production',
      description: 'Create, review and publish approved marketing content.',
      activities: [
        { name: 'Draft content', description: 'Produce copy or assets against the brief.' },
        { name: 'Review and publish', description: 'Approve content and publish to the agreed channel.' },
      ],
      systems: ['Content management system'],
      controls: ['Brand and legal review before publication'],
      evidencePrompts: ['How much content is produced per month?', 'How long does review and approval currently take?'],
    },
    {
      name: 'Market insight review',
      description: 'Collect and synthesise market, customer and competitor insight.',
      activities: [
        { name: 'Collect insight sources', description: 'Gather market, customer and competitor information.' },
        { name: 'Synthesise findings', description: 'Turn raw insight into recommendations for the business.' },
      ],
      systems: ['Analytics or research platform'],
      controls: ['Source reliability checked before findings are shared'],
      evidencePrompts: ['What sources currently feed market insight work?', 'How often is insight synthesised and shared?'],
    },
  ],
  'legal & compliance': [
    {
      name: 'Contract review',
      description: 'Review agreements, identify risks and route approvals.',
      activities: [
        { name: 'Review contract terms', description: 'Identify obligations, dates and non-standard clauses.' },
        { name: 'Route for approval', description: 'Send flagged terms to the right approver.' },
        { name: 'Route for execution and archive', description: 'Secure executive digital signatures and index contractual obligations.' },
      ],
      systems: ['Contract lifecycle management system'],
      controls: ['Qualified legal review before non-standard terms are accepted'],
      evidencePrompts: ['How many contracts are reviewed per month?', 'What clauses most often need escalation today?'],
    },
    {
      name: 'Policy management',
      description: 'Draft, approve, publish and review organisational policies.',
      activities: [
        { name: 'Draft or update policy', description: 'Prepare the policy content and required approvals.' },
        { name: 'Publish and communicate', description: 'Publish the approved policy and notify affected teams.' },
      ],
      systems: ['Policy or document management system'],
      controls: ['Formal approval required before publication', 'Scheduled review date set for every policy'],
      evidencePrompts: ['How many policies are due for review this year?', 'Who currently owns policy approval?'],
    },
    {
      name: 'Regulatory monitoring',
      description: 'Track obligations, changes and required actions.',
      activities: [
        { name: 'Monitor regulatory sources', description: 'Track changes relevant to the organisation.' },
        { name: 'Assess and act', description: 'Determine required changes and assign owners.' },
      ],
      systems: ['Regulatory tracking tool or register'],
      controls: ['Register of obligations kept current with an owner per item'],
      evidencePrompts: ['How are regulatory changes currently tracked?', 'What is the current backlog of required actions?'],
    },
  ],
  procurement: [
    {
      name: 'Supplier onboarding and due diligence',
      description: 'Validate supplier credentials, compliance certifications and bank details.',
      activities: [
        { name: 'Collect supplier documentation', description: 'Gather insurance, tax registration, ISO certifications and bank details.' },
        { name: 'Perform compliance and risk screening', description: 'Run sanctions checks, financial health audits and cyber risk assessments.' },
        { name: 'Activate supplier master record', description: 'Approve vendor profile in ERP with negotiated commercial payment terms.' },
      ],
      systems: ['ERP / finance system', 'Supplier management portal', 'Third-party screening service'],
      controls: ['Mandatory independent callback for bank detail verification', 'Dual authorization before vendor activation'],
      evidencePrompts: ['How many suppliers are onboarded annually?', 'What is the average lead time to complete supplier due diligence?'],
    },
    {
      name: 'Purchase requisition and PO processing',
      description: 'Capture internal purchase requests, verify budget allocations and issue orders.',
      activities: [
        { name: 'Review purchase request', description: 'Assess business need, technical specifications and contract compliance.' },
        { name: 'Check budget and approve', description: 'Validate funding against departmental cost centers and spend limits.' },
        { name: 'Dispatch purchase order', description: 'Generate binding PO to supplier and record commitment in ERP.' },
      ],
      systems: ['ERP / procurement system', 'Budget tracking tool'],
      controls: ['Enforce approved vendor catalogs', 'Delegation of authority spend approval thresholds'],
      evidencePrompts: ['What is the average cycle time from requisition to issued PO?', 'What percentage of invoices arrive without a matching PO?'],
    },
    {
      name: 'Supplier performance and contract compliance',
      description: 'Track vendor SLA delivery, rebate achievements and contract renewal dates.',
      activities: [
        { name: 'Monitor delivery against SLA', description: 'Track order fulfillment timeliness, defect rates and service responsiveness.' },
        { name: 'Review rebate and pricing compliance', description: 'Ensure invoiced prices conform to agreed master service agreements.' },
        { name: 'Conduct periodic supplier reviews', description: 'Score supplier performance and negotiate contract renewals.' },
      ],
      systems: ['ERP / procurement system', 'Contract repository', 'BI reporting tool'],
      controls: ['Documented quarterly business reviews for tier-1 suppliers', 'Annual contract compliance audit'],
      evidencePrompts: ['How are supplier SLAs currently tracked and scored?', 'How much value is recovered annually through invoice price verification?'],
    },
  ],
}

export const defaultProcessTemplates: ProcessTemplate[] = [
  {
    name: 'Core service process',
    description: 'Describe the repeatable work that produces an important outcome.',
    activities: [
      { name: 'Receive input', description: 'Capture the trigger, request or information that starts the work.' },
      { name: 'Complete core work', description: 'Perform the main steps that produce the outcome.' },
    ],
    systems: [],
    controls: [],
    evidencePrompts: ['What starts this process and how often does it happen?'],
  },
  {
    name: 'Exception and escalation handling',
    description: 'Record how exceptions are identified, resolved and escalated.',
    activities: [
      { name: 'Identify exception', description: 'Recognise work that falls outside the standard path.' },
      { name: 'Escalate and resolve', description: 'Route the exception to the right owner for resolution.' },
    ],
    systems: [],
    controls: [],
    evidencePrompts: ['How often do exceptions occur and who resolves them today?'],
  },
  {
    name: 'Performance and reporting',
    description: 'Track performance information and decide what needs attention.',
    activities: [
      { name: 'Collect performance data', description: 'Gather the information needed to assess performance.' },
      { name: 'Review and act', description: 'Decide what needs attention based on the data.' },
    ],
    systems: [],
    controls: [],
    evidencePrompts: ['What performance data is currently tracked, and how?'],
  },
]
