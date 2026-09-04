import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Calculator,
  Check,
  CircleAlert,
  ClipboardList,
  FileText,
  Layers3,
  Plus,
  Route,
  Save,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import type { ViewId } from '../types'
import type {
  BulkOpportunityStarterPackDraft,
  DiscoveryItem,
  KnowledgeItem,
  OpportunityStarterPackDraft,
  ProductionOpportunity,
  ProductionPriorityBand,
  RoadmapInitiativeRecord,
  ValidationRecord,
  SharedAssessment,
} from './types'
import { DeliveryPreviewPanel, type RoadmapValidationFinding, RoadmapValidationPanel } from './workflow/DeliveryPanels'

interface ProductionStageProps {
  organisationId: string
  assessment: SharedAssessment
  onNavigate: (view: ViewId) => void
  canEdit?: boolean
  canContribute?: boolean
  onNotify?: (message: string) => void
}

interface StageData {
  discovery: DiscoveryItem[]
  knowledge: KnowledgeItem[]
  opportunities: ProductionOpportunity[]
  validations: ValidationRecord[]
  initiatives: RoadmapInitiativeRecord[]
  artifacts: Array<{ id: string; title: string; kind: string; status: string }>
}

const safeOpportunityStatuses: ProductionOpportunity['status'][] = [
  'candidate',
  'review',
  'modelled',
  'prioritised',
  'rejected',
]

function safeOpportunityUpdate(input: Record<string, unknown>) {
  const next = { ...input }
  if (next.valueValidated === true) delete next.valueValidated
  if (
    next.status === 'validated' ||
    next.status === 'approved' ||
    next.status === 'archived'
  ) {
    delete next.status
  }
  return next
}

interface RoadmapMember {
  id: string
  displayName: string
  email: string
}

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

const processTemplates: Record<string, ProcessTemplate[]> = {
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

const defaultProcessTemplates: ProcessTemplate[] = [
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

const pathFor = (organisationId: string, assessmentId: string) =>
  `/api/organisations/${organisationId}/assessments/${assessmentId}`


function useStageData(organisationId: string, assessmentId: string) {
  const [data, setData] = useState<StageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    const path = pathFor(organisationId, assessmentId)
    void Promise.all([
      apiRequest<{ items: DiscoveryItem[] }>(`${path}/discovery`),
      apiRequest<{ items: KnowledgeItem[] }>(
        `/api/organisations/${organisationId}/knowledge?assessmentId=${encodeURIComponent(assessmentId)}`,
      ),
      apiRequest<{ opportunities: ProductionOpportunity[] }>(
        `${path}/opportunities`,
      ),
      apiRequest<{ validations: ValidationRecord[] }>(`${path}/validations`),
      apiRequest<{ initiatives: RoadmapInitiativeRecord[] }>(
        `${path}/roadmap`,
      ),
      apiRequest<{ artifacts: StageData['artifacts'] }>(`${path}/source-artifacts`),
    ])
      .then(([discovery, knowledge, opportunities, validations, roadmap, artifacts]) => {
        if (!cancelled) {
          setData({
            discovery: discovery.items,
            knowledge: knowledge.items,
            opportunities: opportunities.opportunities,
            validations: validations.validations,
            initiatives: roadmap.initiatives,
            artifacts: artifacts.artifacts,
          })
          setError(null)
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Production stage data could not be loaded.',
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [assessmentId, organisationId, refreshKey])

  return { data, error, refresh }
}

function StageHeader({
  assessment,
  title,
  description,
  onNavigate,
}: ProductionStageProps & { title: string; description: string }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="breadcrumb-line">
            {assessment.name} <span aria-hidden="true">/</span> Assessment stages
          </span>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="heading-actions">
          <span className="data-label">Shared production record</span>
          <button className="secondary-button" onClick={() => onNavigate('assessment')}>
            <ClipboardList size={15} /> Open assessment
          </button>
        </div>
      </div>
      <StageNavigation active={title} onNavigate={onNavigate} />
    </>
  )
}

function StageNavigation({
  active,
  onNavigate,
}: {
  active: string
  onNavigate: (view: ViewId) => void
}) {
  const stages: Array<{ id: ViewId; label: string; icon: typeof Layers3 }> = [
    { id: 'process', label: 'Process', icon: Layers3 },
    { id: 'portfolio', label: 'Opportunities', icon: Sparkles },
    { id: 'value', label: 'Value', icon: BarChart3 },
    { id: 'roadmap', label: 'Roadmap', icon: Route },
  ]
  return (
    <nav className="production-stage-tabs" aria-label="Assessment stages">
      {stages.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          className={active === label ? 'active' : ''}
          onClick={() => onNavigate(id)}
          aria-current={active === label ? 'page' : undefined}
        >
          <Icon size={15} />
          {label}
        </button>
      ))}
    </nav>
  )
}

function StageState({
  error,
  loading,
  children,
}: {
  error: string | null
  loading: boolean
  children: React.ReactNode
}) {
  if (error) {
    return (
      <div className="production-stage-notice" role="alert">
        <CircleAlert size={23} aria-hidden="true" />
        <div>
          <h2>Stage data could not be loaded</h2>
          <p>{error} Refresh the page and try again.</p>
        </div>
      </div>
    )
  }
  if (loading) {
    return (
      <div className="production-stage-notice" aria-live="polite">
        <Sparkles size={23} aria-hidden="true" />
        <div>
          <h2>Loading shared assessment data</h2>
          <p>Reading validated work, opportunities and decisions.</p>
        </div>
      </div>
    )
  }
  return <>{children}</>
}

function useMutation(refresh: () => void) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (operation: () => Promise<void>) => {
    setSaving(true)
    setError(null)
    try {
      await operation()
      refresh()
    } catch (mutationError) {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : 'The production record could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }
  return { saving, error, run }
}

export interface ValueArchetypePreset {
  id: string
  name: string
  annualValue: number
  annualValueLow: number
  annualValueBase: number
  annualValueHigh: number
  investmentRequired: number
  investmentRequiredLow: number
  investmentRequiredBase: number
  investmentRequiredHigh: number
  annualHoursSaved: number
  valueFormula: string
  valueSource: string
  valueAssumptions: string[]
}

export const valueArchetypes: Record<string, ValueArchetypePreset> = {
  document_processing: {
    id: 'document_processing',
    name: 'Document & Invoice Processing (12k docs · £75k base)',
    annualValue: 75000,
    annualValueLow: 50000,
    annualValueBase: 75000,
    annualValueHigh: 105000,
    investmentRequired: 18000,
    investmentRequiredLow: 12000,
    investmentRequiredBase: 18000,
    investmentRequiredHigh: 25000,
    annualHoursSaved: 2200,
    valueFormula: 'Volume (12,000 docs) × 11 mins saved/doc × £34/hr loaded rate',
    valueSource: 'Operational volume logs and departmental time audit',
    valueAssumptions: [
      '12,000 documents processed annually across operations',
      'Average processing and exception handling reduced by 11 mins per document',
      'Blended loaded labour rate of £34/hr for administrative staff',
      '85% straight-through automation with 15% manual exception review',
    ],
  },
  service_triage: {
    id: 'service_triage',
    name: 'Customer & Service Request Triage (24k tickets · £48k base)',
    annualValue: 48000,
    annualValueLow: 32000,
    annualValueBase: 48000,
    annualValueHigh: 68000,
    investmentRequired: 15000,
    investmentRequiredLow: 10000,
    investmentRequiredBase: 15000,
    investmentRequiredHigh: 22000,
    annualHoursSaved: 1450,
    valueFormula: '24,000 tickets × 25% deflection/routing × 14 mins saved × £34/hr',
    valueSource: 'Helpdesk ticketing metrics and team walkthrough',
    valueAssumptions: [
      '24,000 inbound tickets or inquiries received per year',
      '25% auto-categorisation or self-service deflection via AI triage',
      'Response turnaround time reduced from 4 hours to under 15 minutes',
    ],
  },
  quality_review: {
    id: 'quality_review',
    name: 'Quality & Compliance Review Support (5k reviews · £58k base)',
    annualValue: 58000,
    annualValueLow: 40000,
    annualValueBase: 58000,
    annualValueHigh: 82000,
    investmentRequired: 20000,
    investmentRequiredLow: 14000,
    investmentRequiredBase: 20000,
    investmentRequiredHigh: 28000,
    annualHoursSaved: 1700,
    valueFormula: '5,000 reviews × 20 mins saved/review × £35/hr loaded rate',
    valueSource: 'Quality audit sample and compliance incident history',
    valueAssumptions: [
      'Automated pre-validation flags 90% of checklist errors prior to formal audit',
      'Reduces manual audit sample preparation by 60%',
      'Eliminates compliance reporting penalties and rework overhead',
    ],
  },
  work_queue: {
    id: 'work_queue',
    name: 'Work Queue Prioritisation & Scheduling (35 staff · £38k base)',
    annualValue: 38000,
    annualValueLow: 25000,
    annualValueBase: 38000,
    annualValueHigh: 52000,
    investmentRequired: 12000,
    investmentRequiredLow: 8000,
    investmentRequiredBase: 12000,
    investmentRequiredHigh: 18000,
    annualHoursSaved: 1100,
    valueFormula: '35 staff × 40 mins/wk scheduling optimization × 48 wks × £34/hr',
    valueSource: 'Departmental timesheets and dispatch logs',
    valueAssumptions: [
      'Intelligent scheduling cuts idle queue wait time by 35%',
      'SLA breaches reduced from 8% to below 1.5%',
      'Consistent workload balancing across active team members',
    ],
  },
  knowledge_retrieval: {
    id: 'knowledge_retrieval',
    name: 'Knowledge Retrieval & Case Summary (20 staff · £65k base)',
    annualValue: 65000,
    annualValueLow: 45000,
    annualValueBase: 65000,
    annualValueHigh: 90000,
    investmentRequired: 16000,
    investmentRequiredLow: 11000,
    investmentRequiredBase: 16000,
    investmentRequiredHigh: 24000,
    annualHoursSaved: 1900,
    valueFormula: '20 knowledge workers × 2 hrs/wk saved × 48 wks × £36/hr',
    valueSource: 'Internal SME survey and intranet search audit',
    valueAssumptions: [
      'Consolidates policy, procedural guidelines and case history search',
      'Reduces average case research time from 25 mins to 5 mins',
      'Significantly accelerates onboarding ramp-up for new joiners',
    ],
  },
}

export interface TechnicalBlueprintData {
  microsoftSolutionArea: string
  microsoftProducts: string[]
  microsoftCapability: string
  solutionRationale: string
  solutionArchitecture: string
  solutionPrerequisites: string[]
  solutionControls: string[]
  licensingConsiderations: string
  implementationConsiderations: string
  pilotPlan: string
  leadershipRationale: string
  solutionConfidence: 'low' | 'medium' | 'high'
}

export function getTechnicalBlueprint(archetypeKey: string, opportunityTitle: string): TechnicalBlueprintData {
  switch (archetypeKey) {
    case 'document_processing':
      return {
        microsoftSolutionArea: 'Azure AI Foundry & Document Intelligence',
        microsoftProducts: ['Azure Document Intelligence', 'Azure OpenAI GPT-4o', 'Azure AI Search', 'Azure Blob Storage', 'Microsoft Purview'],
        microsoftCapability: 'Automated multimodal document parsing, key-value extraction, table structure reconstruction, and zero-data-leakage enterprise validation',
        solutionRationale: `Purpose-built for ${opportunityTitle.toLowerCase()}; leverages prebuilt neural document models with zero prompt hallucination risk for tabular figures, orchestrated in a private Azure landing zone.`,
        solutionArchitecture: 'Event-driven serverless architecture: Inbound documents land in an encrypted Azure Blob container triggering an Azure Function over Private Endpoints. Azure Document Intelligence extracts text, tables, and key-value pairs; Azure OpenAI GPT-4o standardizes fields against the ERP schema with deterministic JSON outputs. Zero public internet ingress.',
        solutionPrerequisites: [
          'Azure subscription with Microsoft.CognitiveServices and Microsoft.Search registered in UK South / Sweden Central for data residency',
          'Virtual Network subnet delegation (/28) for Private Endpoints and private DNS zone privatelink.openai.azure.com',
          'System-Assigned Managed Identity enabled across Azure Functions and Storage',
          'Entra ID App Registration with Cognitive Services OpenAI User and Storage Blob Data Contributor RBAC roles',
        ],
        solutionControls: [
          'Strict zero public network access: Private Endpoints on storage, search, and inference endpoints',
          'Automated confidence gating: documents with extraction confidence < 88% routed to human-in-the-loop review queue',
          'Microsoft Purview sensitivity labeling and customer data loss prevention (DLP) boundaries enforced on all output containers',
          'Immutable audit logging of every inference payload with user hash and timestamp to Azure Log Analytics',
        ],
        licensingConsiderations: 'Azure consumption billing: Azure Document Intelligence (Layout/Invoice S0 @ ~£0.012/page) + Azure OpenAI GPT-4o Pay-As-You-Go tokens. No long-term license commitments required.',
        implementationConsiderations: 'Unit Economics: Estimated ~£0.015 per document vs £3.85 manual processing baseline. P95 extraction latency < 2,400ms. Deployed via Terraform/Bicep with continuous automated eval harness.',
        pilotPlan: '30-Day Bounded Engineering Pilot: Week 1: VNet, Private Endpoints, and Managed Identity landing zone provisioning. Week 2: Blob ingestion trigger and Document Intelligence schema mapping. Week 3: GPT-4o extraction validation against 50 historical documents with confidence scoring. Week 4: Exception review UI integration, Purview audit sign-off, and 20% live volume cutover.',
        leadershipRationale: 'Delivers £75,000+ in annualised operational efficiency and reduces processing cycle time from 3 business days to under 4 minutes while establishing an enterprise-grade AI foundation.',
        solutionConfidence: 'high',
      }
    case 'service_triage':
      return {
        microsoftSolutionArea: 'Microsoft Copilot Studio & Azure AI Search',
        microsoftProducts: ['Microsoft Copilot Studio', 'Azure AI Search (Hybrid Semantic)', 'Power Automate Premium', 'Microsoft Dataverse', 'Entra ID'],
        microsoftCapability: 'Generative customer and service request classification, hybrid semantic knowledge retrieval, and automated routing flows',
        solutionRationale: `Combines native Microsoft 365 security and DLP governance with Copilot Studio orchestration, eliminating custom bot maintenance while enabling immediate ERP/CRM connectors for ${opportunityTitle.toLowerCase()}.`,
        solutionArchitecture: 'Frontline intake requests are received via Copilot Studio channel endpoints, authenticated against Entra ID. Copilot Studio orchestrates queries against Azure AI Search (hybrid vector + semantic reranking over verified knowledge bases). High-confidence intents trigger Power Automate actions in Dataverse; low-confidence queries route directly to human support.',
        solutionPrerequisites: [
          'Microsoft Copilot Studio user/tenant licensing with Power Platform Environment administrator access',
          'Azure AI Search Standard tier (S1) configured with integrated vectorization and semantic ranker',
          'Dataverse environment capacity and verified connector credentials for ticketing / CRM backends',
          'Entra ID Conditional Access policies configured for conversational endpoints',
        ],
        solutionControls: [
          'Content moderation and prompt defense filters enabled on Copilot Studio orchestrator',
          'Mandatory escalation to human agent whenever user expresses negative sentiment or confidence is < 82%',
          'No training on customer data: Azure OpenAI commercial enterprise commitments apply',
          'Granular Data Loss Prevention (DLP) policy isolating customer tenant connectors',
        ],
        licensingConsiderations: 'Microsoft Copilot Studio tenant pack (25k messages/month) plus Power Automate process licenses for backend automations.',
        implementationConsiderations: 'Unit Economics: ~£0.008 per conversational triage vs £4.50 human agent intake. P95 response latency < 1,600ms. Integrated with existing service desk tooling.',
        pilotPlan: '30-Day Bounded Engineering Pilot: Week 1: Tenant environment provisioning, DLP security policy enforcement, and Entra ID SSO. Week 2: Knowledge base ingestion and Azure AI Search index schema configuration. Week 3: Topic triggers, fallback escalation flows, and sentiment evaluation testing. Week 4: Departmental pilot rollout across 1 live inquiry queue, satisfaction & resolution benchmarking.',
        leadershipRationale: 'Transforms customer response velocity from hours to seconds while reducing agent burnout and capturing comprehensive structured inquiry analytics.',
        solutionConfidence: 'high',
      }
    case 'quality_review':
      return {
        microsoftSolutionArea: 'Azure AI Foundry & Semantic Kernel',
        microsoftProducts: ['Azure OpenAI GPT-4o', 'Semantic Kernel SDK', 'Azure Functions', 'Azure Cosmos DB', 'Microsoft Purview'],
        microsoftCapability: 'Autonomous compliance validation, multi-rule contract checking, and explainable audit trail synthesis',
        solutionRationale: `Gives compliance and audit teams verifiable AI-assisted checks with deterministic rule validation and full audit chain-of-custody for ${opportunityTitle.toLowerCase()}.`,
        solutionArchitecture: 'Audit assets are ingested into a secure Cosmos DB document store. Semantic Kernel orchestrates specialized validation agents executing declarative compliance checklists against Azure OpenAI GPT-4o with strict temperature (0.0). Results, citations, and confidence scores are written into an immutable audit ledger.',
        solutionPrerequisites: [
          'Azure subscription with Azure OpenAI GPT-4o provisioned in UK South / Western Europe',
          'Cosmos DB serverless account with private endpoint and Managed Identity role assignments',
          'Standardized digital audit checklist and sample ground-truth datasets for validation',
          'Microsoft Purview audit policy enabled for compliance records',
        ],
        solutionControls: [
          'Deterministic zero-temperature extraction with citation anchor requirements for every asserted compliance finding',
          'Dual-signoff gate: AI findings remain provisional until certified by a qualified compliance officer',
          'Role-based access control restricting audit ledger visibility to authorized compliance personas',
          'Full cryptographic hash verification on original source documents',
        ],
        licensingConsiderations: 'Azure consumption pricing for Cosmos DB and Azure OpenAI token usage. Estimated monthly compute under £250 for 5k reviews.',
        implementationConsiderations: 'Unit Economics: ~£0.04 per complete multi-point review vs £12.00 manual compliance pre-audit. P95 processing time < 4.8s per checklist.',
        pilotPlan: '30-Day Bounded Engineering Pilot: Week 1: Cosmos DB & Azure OpenAI resource provisioning with private VNet endpoints. Week 2: Semantic Kernel agent checklist rules and prompt assertion harness. Week 3: Benchmark evaluation run against 100 historical compliance audits measuring precision and recall. Week 4: Compliance dashboard integration and pilot sign-off.',
        leadershipRationale: 'Eliminates regulatory exposure and audit backlog without inflating expensive compliance headcount.',
        solutionConfidence: 'medium',
      }
    case 'work_queue':
      return {
        microsoftSolutionArea: 'Power Platform & Azure Service Bus',
        microsoftProducts: ['Power Automate', 'Azure Service Bus', 'Dataverse', 'Power BI Embedded', 'Azure Logic Apps'],
        microsoftCapability: 'Real-time work order optimization, predictive SLA triage, and dynamic workforce dispatch',
        solutionRationale: `Provides resilient message queuing and dynamic scheduling without requiring complex custom middleware for ${opportunityTitle.toLowerCase()}.`,
        solutionArchitecture: 'Inbound work requests are published to an Azure Service Bus queue. Logic Apps / Power Automate processes messages using a predictive prioritization algorithm that weights SLA urgency, operational skill requirements, and worker availability stored in Dataverse. Optimized schedules update live dispatch boards.',
        solutionPrerequisites: [
          'Azure Service Bus Standard tier namespace with SAS / Managed Identity auth',
          'Power Platform environment with Dataverse capacity and Power Automate process license',
          'Work order schema definition and historical dispatch dataset for queue tuning',
          'Entra ID security groups mapped to dispatch operational roles',
        ],
        solutionControls: [
          'Dead-letter queuing with automated alerts for unprocessable or malformed work orders',
          'Manual override capability allowing supervisors to freeze or reroute queues instantly',
          'Audit logging on all dynamic reassignment decisions in Dataverse',
          'SLA monitoring with proactive escalation alerts 30 minutes prior to breach',
        ],
        licensingConsiderations: 'Power Automate per-flow license + Azure Service Bus standard messaging (~£10/month).',
        implementationConsiderations: 'Unit Economics: Negligible compute cost (<£0.001 per message). Reduces average queue wait time by 35% with zero dropped tickets.',
        pilotPlan: '30-Day Bounded Engineering Pilot: Week 1: Azure Service Bus queue and Dataverse table architecture setup. Week 2: Priority algorithm and Power Automate dispatch flow development. Week 3: Load simulation and failover testing with 200 synthetic work items. Week 4: Pilot deployment with single operational team, SLA monitoring and supervisor feedback review.',
        leadershipRationale: 'Directly improves operational SLA performance and customer satisfaction while giving dispatch supervisors real-time resource visibility.',
        solutionConfidence: 'medium',
      }
    case 'knowledge_retrieval':
    default:
      return {
        microsoftSolutionArea: 'Azure AI Search & Azure OpenAI (Enterprise RAG)',
        microsoftProducts: ['Azure AI Search', 'Azure OpenAI GPT-4o', 'Azure Blob Storage', 'Microsoft Entra ID', 'Azure App Service'],
        microsoftCapability: 'Enterprise retrieval-augmented generation (RAG) with hybrid vector search and semantic reranking over internal knowledge assets',
        solutionRationale: `Delivers enterprise-grounded knowledge assistance with strict security trimming, ensuring users only see information they are authorized to access for ${opportunityTitle.toLowerCase()}.`,
        solutionArchitecture: 'Internal repositories sync to encrypted Azure Blob Storage. Azure AI Search indexes content using integrated vectorization (text-embedding-3-large) and semantic rankers with security trimming filters based on Entra ID group claims. Queries execute over private endpoints, and responses include direct citation deep-links.',
        solutionPrerequisites: [
          'Azure subscription with Azure AI Search (S1 minimum) and Azure OpenAI GPT-4o in UK South / Sweden Central',
          'Blob storage container with Entra ID system-assigned managed identity',
          'Knowledge repository export access and document owner sign-off for corpus ingestion',
          'Entra ID security group claims mapping for document-level authorization',
        ],
        solutionControls: [
          'Security trimming: search queries filtered at the vector index level by user Entra ID group membership',
          'Zero data retention & no model training on corporate knowledge assets',
          'Automated hallucination and groundedness evaluation metrics enforced prior to production cutover',
          'Private endpoint connectivity with zero public IP exposure',
        ],
        licensingConsiderations: 'Azure AI Search S1 instance + Azure OpenAI consumption tokens. Scalable as organization knowledge grows.',
        implementationConsiderations: 'Unit Economics: ~£0.02 per complex research query vs 25 minutes of manual internal search. P95 latency < 2,100ms.',
        pilotPlan: '30-Day Bounded Engineering Pilot: Week 1: Azure AI Search, Blob, and OpenAI provisioning with private endpoints. Week 2: Knowledge corpus ingestion, chunking strategy implementation, and embedding index build. Week 3: Prompt engineering, citation grounding verification, and evaluation testing across 50 test queries. Week 4: Team pilot launch with feedback widget, query analytics monitoring, and accuracy sign-off.',
        leadershipRationale: 'Unlocks institutional knowledge, accelerates onboarding, and saves hours of employee time previously lost searching across scattered internal drives.',
        solutionConfidence: 'high',
      }
  }
}

type OpportunityBatchAction = 'priority' | 'status' | 'owner' | 'nextStep' | 'enrich'

interface OpportunityBatchRecommendation {
  title: string
  description: string
  actionMode: OpportunityBatchAction
  targetIds: string[]
  buttonLabel: string
}

function buildOpportunityBatchRecommendation(
  opportunities: ProductionOpportunity[],
  selectedIds: Set<string>,
): OpportunityBatchRecommendation {
  const selected = opportunities.filter((item) => selectedIds.has(item.id))
  const focus = selected.length ? selected : opportunities.slice(0, 4)
  const hasSelection = selected.length > 0
  const count = (value: number, singular: string, plural = `${singular}s`) =>
    `${value} ${value === 1 ? singular : plural}`

  const ownerless = focus.filter((item) => !item.ownerUserId)
  if (ownerless.length) {
    return {
      title: hasSelection
        ? `${count(ownerless.length, 'selected opportunity', 'selected opportunities')} need an owner`
        : `${count(ownerless.length, 'opportunity', 'opportunities')} still need owners`,
      description: hasSelection
        ? 'Use the owner batch action to assign accountability across the selection.'
        : 'Select the ownerless rows, then assign one person to keep follow-up moving.',
      actionMode: 'owner',
      targetIds: ownerless.map((item) => item.id),
      buttonLabel: `Select ${count(ownerless.length, 'ownerless opportunity', 'ownerless opportunities')}`,
    }
  }

  const unprioritised = focus.filter((item) => item.priorityBand === 'unscored')
  if (unprioritised.length) {
    return {
      title: hasSelection
        ? `${count(unprioritised.length, 'selected opportunity', 'selected opportunities')} need a priority band`
        : `${count(unprioritised.length, 'opportunity', 'opportunities')} are unscored`,
      description: hasSelection
        ? 'Pick a band once, then apply it to the current selection.'
        : 'Select the rows you want to move, then set a shared priority band in one pass.',
      actionMode: 'priority',
      targetIds: unprioritised.map((item) => item.id),
      buttonLabel: `Select ${count(unprioritised.length, 'unscored opportunity', 'unscored opportunities')}`,
    }
  }

  const missingNextStep = focus.filter((item) => !item.nextStep.trim())
  if (missingNextStep.length) {
    return {
      title: hasSelection
        ? `${count(missingNextStep.length, 'selected opportunity', 'selected opportunities')} need a next validation`
        : `${count(missingNextStep.length, 'opportunity', 'opportunities')} need a next validation`,
      description: hasSelection
        ? 'Use the next validation batch action to seed a shared follow-up step.'
        : 'Select the rows that still need a clear follow-up step, then seed the next validation together.',
      actionMode: 'nextStep',
      targetIds: missingNextStep.map((item) => item.id),
      buttonLabel: `Select ${count(missingNextStep.length, 'opportunity needing validation', 'opportunities needing validation')}`,
    }
  }

  const needsStatus = focus.filter(
    (item) => item.status === 'candidate' || item.status === 'review',
  )
  if (needsStatus.length) {
    return {
      title: hasSelection
        ? `${count(needsStatus.length, 'selected opportunity', 'selected opportunities')} can move forward`
        : `${count(needsStatus.length, 'opportunity', 'opportunities')} can move forward`,
      description: hasSelection
        ? 'Move the current selection to the next stage when the evidence is ready.'
        : 'Select the rows that are ready, then apply one status change in a batch.',
      actionMode: 'status',
      targetIds: needsStatus.map((item) => item.id),
      buttonLabel: `Select ${count(needsStatus.length, 'ready opportunity', 'ready opportunities')}`,
    }
  }

  return {
    title: hasSelection
      ? 'Selected opportunities are broadly shaped'
      : 'Top opportunities are ready for batch refinement',
    description: hasSelection
      ? 'Use batch actions to tighten priority, owner, status or next validation on the current selection.'
      : 'Select the rows you want to refine, then use the batch tools to update them together.',
    actionMode: 'priority',
    targetIds: focus.map((item) => item.id),
    buttonLabel: hasSelection
      ? 'Keep current selection'
      : `Select top ${focus.length}`,
  }
}

export function ProductionProcessStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(
    props.organisationId,
    props.assessment.id,
  )
  const [selectedProcessId, setSelectedProcessId] = useState<string | null>(null)
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [granularity, setGranularity] = useState<ProcessGranularity>('standard')
  const [activityName, setActivityName] = useState('')
  const [activityDescription, setActivityDescription] = useState('')
  const [bulkEvidenceIds, setBulkEvidenceIds] = useState<string[]>([])
  const [bulkEvidenceOpen, setBulkEvidenceOpen] = useState(false)
  const [bulkResponse, setBulkResponse] = useState('')
  const [bulkOutcome, setBulkOutcome] = useState<ValidationRecord['outcome']>('review')
  const [bulkSourceReference, setBulkSourceReference] = useState('')
  const [bulkEvidenceType, setBulkEvidenceType] = useState<ValidationRecord['evidenceType']>('interview')
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [intakeText, setIntakeText] = useState('')
  const [intakeSource, setIntakeSource] = useState('Process Discovery Workshop')
  const [stagedIntake, setStagedIntake] = useState<Array<{
    activityId: string
    activityName: string
    note: string
    selected: boolean
  }>>([])
  const { saving, error: saveError, run } = useMutation(refresh)
  const processes = data?.knowledge.filter((item) => item.kind === 'process') ?? []
  const functions = data?.knowledge.filter((item) => item.kind === 'function') ?? []
  const validations = data?.validations ?? []
  const selectedProcess =
    processes.find((item) => item.id === selectedProcessId) ?? processes[0]
  const activities = selectedProcess
    ? data?.knowledge.filter(
        (item) => item.kind === 'activity' && item.parentId === selectedProcess.id,
      ) ?? []
    : []
  const existingValidation = selectedProcess
    ? validations.find((item) => item.knowledgeItemId === selectedProcess.id)
    : undefined
  const selectedFunction =
    functions.find((item) => item.id === selectedFunctionId) ??
    (selectedProcess?.parentId
      ? data?.knowledge.find(
          (item) => item.id === selectedProcess.parentId && item.kind === 'function',
        )
      : undefined) ??
    functions[0]
  const suggestedTemplates =
    processTemplates[selectedFunction?.name.toLowerCase() ?? ''] ?? defaultProcessTemplates
  const processOpportunity = selectedProcess
    ? data?.opportunities.find((item) => item.processKnowledgeId === selectedProcess.id)
    : undefined
  const evidencePrompts = selectedProcess &&
    Array.isArray(selectedProcess.metadata.evidencePrompts)
    ? selectedProcess.metadata.evidencePrompts.filter(
      (item): item is string => typeof item === 'string',
    )
    : []

  const toggleBulkEvidenceSelection = (activityId: string, checked: boolean) => {
    setBulkEvidenceIds((current) => {
      if (checked) return current.includes(activityId) ? current : [...current, activityId]
      return current.filter((id) => id !== activityId)
    })
  }

  const submitBulkEvidence = async () => {
    if (!bulkEvidenceIds.length || bulkResponse.trim().length < 2 || saving) return
    await run(async () => {
      const result = await apiRequest<{
        validations: ValidationRecord[]
        failed: Array<{ index: number; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/validations/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          operationId: `bulk-evidence:${Date.now()}`,
          shared: {
            subjectType: 'activity',
            response: bulkResponse.trim(),
            outcome: bulkOutcome,
            evidenceType: bulkEvidenceType,
            sourceReference: bulkSourceReference.trim() || 'Process route review',
          },
          subjects: bulkEvidenceIds.map((activityId) => ({ knowledgeItemId: activityId })),
        }),
      })
      props.onNotify?.(
        `Captured evidence for ${result.validations.length} activit${result.validations.length === 1 ? 'y' : 'ies'}`
        + (result.failed.length ? `; ${result.failed.length} could not be saved` : ''),
      )
      setBulkEvidenceIds([])
      setBulkResponse('')
      setBulkSourceReference('')
      setBulkEvidenceOpen(false)
    })
  }

  const analyzeAndStageNotes = () => {
    if (!intakeText.trim() || !activities.length) return
    const lines = intakeText.split('\n').map((l) => l.trim()).filter(Boolean)
    const staged = activities.map((activity) => {
      const words = activity.name.toLowerCase().split(/\W+/).filter((w) => w.length > 3)
      const matchingLines = lines.filter((line) => {
        const lower = line.toLowerCase()
        return words.some((w) => lower.includes(w))
      })
      const note = matchingLines.length > 0
        ? matchingLines.join(' ')
        : lines[0] || `Validated during process walkthrough: ${activity.name}.`
      return {
        activityId: activity.id,
        activityName: activity.name,
        note,
        selected: true,
      }
    })
    setStagedIntake(staged)
  }

  const applyStagedIntake = async () => {
    const toApply = stagedIntake.filter((item) => item.selected)
    if (!toApply.length || saving) return
    await run(async () => {
      const result = await apiRequest<{
        validations: ValidationRecord[]
        failed: Array<{ index: number; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/validations/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          operationId: `workshop-intake:${Date.now()}`,
          shared: {
            subjectType: 'activity',
            response: intakeText.trim().slice(0, 300) || 'Recorded through workshop note intake.',
            outcome: 'review',
            evidenceType: 'workshop',
            sourceReference: intakeSource.trim() || 'Workshop intake',
          },
          subjects: toApply.map((item) => ({ knowledgeItemId: item.activityId })),
        }),
      })
      props.onNotify?.(`Applied evidence to ${result.validations.length} activit${result.validations.length === 1 ? 'y' : 'ies'} from note intake`)
      setIntakeOpen(false)
      setIntakeText('')
      setStagedIntake([])
    })
  }

  return (
    <div className="page production-stage-page">
      <StageHeader
        {...props}
        title="Process"
        description="Confirm how work happens before turning a suggestion into an opportunity."
      />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro">
          <div>
            <strong>Validate the operating model with the people who do the work</strong>
            <p>
              Processes come from the organisation knowledge base. Record a source,
              outcome and confidence for each process so opportunity decisions remain
              traceable.
            </p>
          </div>
          <div className="heading-actions">
            <button className="secondary-button" onClick={() => setLibraryOpen((value) => !value)} aria-expanded={libraryOpen}>
              <Layers3 size={15} /> Process library
            </button>
            <button className="secondary-button" onClick={() => props.onNavigate('admin')}>
              Edit knowledge base <ArrowRight size={15} />
            </button>
          </div>
        </section>
        <div className="production-stage-metrics">
          <div><small>Processes</small><strong>{processes.length}</strong><span>Organisation-owned work</span></div>
          <div><small>Validated</small><strong>{validations.filter((item) => item.outcome === 'confirmed').length}</strong><span>Attested records</span></div>
          <div><small>Needs review</small><strong>{validations.filter((item) => item.outcome === 'review' || item.outcome === 'partial').length}</strong><span>Open evidence</span></div>
        </div>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        {libraryOpen && (
          <section className="production-process-library">
            <header>
              <div><Layers3 size={16} /><strong>Starter process library</strong></div>
              <div className="production-library-controls">
                <div className="production-library-granularity" role="group" aria-label="Process depth">
                  <span className="production-granularity-label">Depth:</span>
                  <button
                    type="button"
                    className={`production-granularity-btn ${granularity === 'high' ? 'active' : ''}`}
                    onClick={() => setGranularity('high')}
                    title="High-Level (3 activities) — fast leadership discovery"
                  >
                    High-Level (3)
                  </button>
                  <button
                    type="button"
                    className={`production-granularity-btn ${granularity === 'standard' ? 'active' : ''}`}
                    onClick={() => setGranularity('standard')}
                    title="Standard (4–5 activities) — balanced operational flow"
                  >
                    Standard (4–5)
                  </button>
                  <button
                    type="button"
                    className={`production-granularity-btn ${granularity === 'detailed' ? 'active' : ''}`}
                    onClick={() => setGranularity('detailed')}
                    title="Detailed (6–8 activities) — deep-dive task decomposition"
                  >
                    Detailed (6–8)
                  </button>
                </div>
                <label className="production-library-function">
                  Function
                  <select
                    value={selectedFunction?.id ?? ''}
                    onChange={(event) => {
                      setSelectedFunctionId(event.target.value)
                      setSelectedProcessId(
                        processes.find((item) => item.parentId === event.target.value)?.id ?? null,
                      )
                    }}
                  >
                    {functions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              </div>
            </header>
            <p>
              These are editable starting points, not facts about the organisation.
              The card is the preview; choose your preferred depth (High-Level, Standard, or Detailed)
              and apply the starter pack to add the process, its typical activities, systems,
              controls and evidence prompts in one step.
            </p>
            <div className="production-library-grid">
              {suggestedTemplates.map((template) => {
                const existing = processes.find(
                  (item) =>
                    item.parentId === selectedFunction?.id &&
                    item.name.toLowerCase() === template.name.toLowerCase(),
                )
                const activeActivities = getActivitiesForGranularity(template, granularity)
                const depthLabel =
                  granularity === 'high'
                    ? 'High-Level'
                    : granularity === 'detailed'
                      ? 'Detailed'
                      : 'Standard'
                return (
                  <article key={template.name} className="production-template-card">
                    <div>
                      <strong>{template.name}</strong>
                      <small>{template.description}</small>
                      <p className="production-template-summary">
                        <strong>{activeActivities.length} starter activities</strong> ({depthLabel})
                        {template.systems.length ? ` · ${template.systems.length} typical systems` : ''}
                        {template.controls.length ? ` · ${template.controls.length} controls` : ''}
                      </p>
                      <div className="production-template-activities-preview">
                        <ol className="production-template-activity-steps">
                          {activeActivities.map((act) => (
                            <li key={act.name}>
                              <strong>{act.name}</strong>
                              {act.description ? <span className="production-activity-desc"> — {act.description}</span> : null}
                            </li>
                          ))}
                        </ol>
                      </div>
                      {(template.systems.length > 0 || template.controls.length > 0) && (
                        <div className="production-template-chips">
                          {template.systems.map((system) => (
                            <span key={system} className="production-chip production-chip-system">{system}</span>
                          ))}
                          {template.controls.map((control) => (
                            <span key={control} className="production-chip production-chip-control">{control}</span>
                          ))}
                        </div>
                      )}
                      {template.evidencePrompts.length > 0 && (
                        <ul className="production-template-prompts">
                          {template.evidencePrompts.map((prompt) => <li key={prompt}>{prompt}</li>)}
                        </ul>
                      )}
                    </div>
                    {existing ? (
                      <span className="production-status"><Check size={13} /> Added</span>
                    ) : (
                      props.canEdit && selectedFunction && (
                        <button
                          className="secondary-button"
                          disabled={saving}
                          onClick={() => void run(async () => {
                            const result = await apiRequest<{
                              process: KnowledgeItem
                              activitiesCreated: KnowledgeItem[]
                              activitiesAlreadyPresent: number
                              wasExisting: boolean
                            }>(`/api/organisations/${props.organisationId}/knowledge/process-starter-packs`, {
                              method: 'POST',
                              body: JSON.stringify({
                                parentId: selectedFunction.id,
                                name: template.name,
                                description: template.description,
                                metadata: {
                                  systems: template.systems,
                                  controls: template.controls,
                                  evidencePrompts: template.evidencePrompts,
                                },
                                assessmentId: props.assessment.id,
                                activities: activeActivities,
                              }),
                            })
                            setSelectedProcessId(result.process.id)
                            props.onNotify?.(
                              `Added starter pack "${template.name}" with ${result.activitiesCreated.length} ${depthLabel.toLowerCase()} activities`,
                            )
                          })}
                        >
                          <Plus size={14} /> Apply starter pack
                        </button>
                      )
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        )}
        <div className="assessment-workspace production-process-workspace">
          <aside className="function-index production-function-index">
            <div className="index-heading">
              <div>
                <h2>Operating model</h2>
                <p>{functions.length} functions · {processes.length} processes</p>
              </div>
            </div>
            <div className="function-list">
              {functions.map((item) => {
                const count = processes.filter((process) => process.parentId === item.id).length
                return (
                  <button
                    key={item.id}
                    className={selectedFunction?.id === item.id ? 'active' : ''}
                    onClick={() => {
                      setSelectedFunctionId(item.id)
                      setSelectedProcessId(
                        processes.find((process) => process.parentId === item.id)?.id ?? null,
                      )
                    }}
                  >
                    <span>
                      <strong>{item.name}</strong>
                      <small>{count} process{count === 1 ? '' : 'es'}</small>
                    </span>
                    <i style={{ '--completion': count ? '100%' : '0%' } as React.CSSProperties} />
                  </button>
                )
              })}
            </div>
          </aside>
          <section className="process-sheet production-process-sheet">
            <div className="sheet-coordinate coordinate-top">PROD / {selectedFunction?.name.slice(0, 3).toUpperCase() ?? '—'} / ROUTE</div>
            <div className="sheet-coordinate coordinate-side">ASSESSMENT {props.assessment.version}</div>
            <div className="process-heading">
              <div>
                <span className="breadcrumb-line">
                  {selectedFunction?.name ?? 'Function'} <ArrowRight size={11} /> Process route
                </span>
                <h2>{selectedProcess?.name ?? 'Select a process'}</h2>
                <p>
                  {selectedProcess
                    ? `${activities.length} activities mapped · ${validations.filter((item) => item.knowledgeItemId === selectedProcess.id && item.outcome === 'confirmed').length} confirmed · ${validations.filter((item) => item.knowledgeItemId === selectedProcess.id && item.outcome !== 'confirmed').length} open questions`
                    : 'Choose a function with an organisation-owned process.'}
                </p>
              </div>
              {selectedFunction && processes.filter((item) => item.parentId === selectedFunction.id).length > 1 && (
                <label className="production-process-picker">
                  Process
                  <select
                    value={selectedProcess?.id ?? ''}
                    onChange={(event) => setSelectedProcessId(event.target.value)}
                  >
                    {processes.filter((item) => item.parentId === selectedFunction.id).map((process) => (
                      <option key={process.id} value={process.id}>{process.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {selectedProcess && (props.canContribute ?? props.canEdit) && (
                <>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setIntakeOpen((value) => !value)}
                  >
                    <FileText size={14} /> {intakeOpen ? 'Close note intake' : 'Ingest notes / workshop intake'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setBulkEvidenceOpen((value) => !value)}
                  >
                    <ClipboardList size={14} /> {bulkEvidenceOpen ? 'Close bulk evidence' : `Bulk capture evidence${bulkEvidenceIds.length ? ` (${bulkEvidenceIds.length})` : ''}`}
                  </button>
                </>
              )}
            </div>
            {intakeOpen && (
              <div className="production-intake-form">
                <p>Paste interview transcripts, workshop summaries, or operating notes. Observations will be mapped to matching process activities for instant verification.</p>
                <label>
                  Raw notes / transcript
                  <textarea
                    value={intakeText}
                    onChange={(event) => setIntakeText(event.target.value)}
                    rows={4}
                    placeholder="e.g. Finance manager confirmed that invoice receiving takes 2 hours/day with 18% exception rate requiring manual query."
                  />
                </label>
                <div className="production-form-grid">
                  <label>
                    Source reference
                    <input
                      value={intakeSource}
                      onChange={(event) => setIntakeSource(event.target.value)}
                      placeholder="e.g. Discovery Workshop - Finance"
                    />
                  </label>
                  <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={!intakeText.trim()}
                      onClick={analyzeAndStageNotes}
                    >
                      <Sparkles size={14} /> Stage evidence for activities
                    </button>
                  </div>
                </div>
                {stagedIntake.length > 0 && (
                  <div className="production-intake-staged">
                    <strong>Staged evidence for {stagedIntake.length} activities:</strong>
                    <ul className="production-intake-list">
                      {stagedIntake.map((item, index) => (
                        <li key={item.activityId}>
                          <label>
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) => {
                                const checked = e.target.checked
                                setStagedIntake((curr) =>
                                  curr.map((it, i) => (i === index ? { ...it, selected: checked } : it)),
                                )
                              }}
                            />
                            <strong>{item.activityName}:</strong> {item.note}
                          </label>
                        </li>
                      ))}
                    </ul>
                    <div className="production-editor-footer">
                      <span>{stagedIntake.filter((i) => i.selected).length} activities to confirm</span>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={saving || !stagedIntake.some((i) => i.selected)}
                        onClick={() => void applyStagedIntake()}
                      >
                        {saving ? 'Applying...' : `Apply staged evidence to ${stagedIntake.filter((i) => i.selected).length} selected`}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {bulkEvidenceOpen && (
              <div className="production-bulk-evidence-form">
                <p>Check the activities this evidence covers, then record it once. Each selection creates its own traceable validation record.</p>
                <label>
                  What did you learn?
                  <textarea
                    value={bulkResponse}
                    onChange={(event) => setBulkResponse(event.target.value)}
                    rows={2}
                    minLength={2}
                    placeholder="e.g. Process owner said invoice exceptions take 2 hours/day during a walkthrough on 4 March."
                  />
                </label>
                <div className="production-form-grid">
                  <label>
                    Outcome
                    <select value={bulkOutcome} onChange={(event) => setBulkOutcome(event.target.value as ValidationRecord['outcome'])}>
                      <option value="partial">Partial</option>
                      <option value="review">Needs review</option>
                      <option value="rejected">Rejected</option>
                      <option value="not_applicable">Not applicable</option>
                    </select>
                  </label>
                  <label>
                    Evidence type
                    <select value={bulkEvidenceType} onChange={(event) => setBulkEvidenceType(event.target.value as ValidationRecord['evidenceType'])}>
                      <option value="interview">Interview</option>
                      <option value="document">Document</option>
                      <option value="system_observation">System observation</option>
                      <option value="data_extract">Data extract</option>
                      <option value="workshop">Workshop</option>
                      <option value="assumption">Assumption</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>
                <label>
                  Source reference
                  <input value={bulkSourceReference} onChange={(event) => setBulkSourceReference(event.target.value)} placeholder="Process route review" />
                </label>
                <div className="production-editor-footer">
                  <span>{bulkEvidenceIds.length} activit{bulkEvidenceIds.length === 1 ? 'y' : 'ies'} selected</span>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={!bulkEvidenceIds.length || bulkResponse.trim().length < 2 || saving}
                    onClick={() => void submitBulkEvidence()}
                  >
                    {saving ? 'Saving...' : `Apply to ${bulkEvidenceIds.length} selected`}
                  </button>
                </div>
              </div>
            )}
            {selectedProcess ? (
              <>
                <div className="process-route" aria-label={`${selectedProcess.name} activities`}>
                  {activities.length ? activities.map((activity, index) => {
                    const validation = validations.find((item) => item.knowledgeItemId === activity.id)
                    const question = validation?.question ||
                      evidencePrompts[index % Math.max(evidencePrompts.length, 1)] ||
                      `Confirm how "${activity.name}" is performed and what evidence supports it.`
                    const tag = processOpportunity?.opportunityType ?? 'No opportunity'
                    return (
                      <div className="activity-row production-activity-route-row" key={activity.id}>
                        <div className="route-index">
                          {(props.canContribute ?? props.canEdit) && (
                            <input
                              type="checkbox"
                              className="production-bulk-evidence-checkbox"
                              aria-label={`Select ${activity.name} for bulk evidence capture`}
                              checked={bulkEvidenceIds.includes(activity.id)}
                              onChange={(event) => toggleBulkEvidenceSelection(activity.id, event.target.checked)}
                            />
                          )}
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          {index < activities.length - 1 && <i />}
                        </div>
                        <div className="activity-copy">
                          <strong>{activity.name}</strong>
                          <small>{activity.description || 'No activity description recorded'}</small>
                          <em className="production-open-question">{question}</em>
                        </div>
                        <span className={`opportunity-tag ${tag.toLowerCase().replaceAll(' ', '-').replaceAll('+', 'plus')}`}>
                          {tag}
                        </span>
                        <select
                          className={`validation-select ${validation?.outcome ?? 'review'}`}
                          aria-label={`Review status for ${activity.name}`}
                          value={validation?.outcome ?? 'review'}
                          disabled={!(props.canContribute ?? props.canEdit) || saving}
                          onChange={(event) => {
                            const outcome = event.target.value as ValidationRecord['outcome']
                            void run(async () => {
                              const endpoint = validation
                                ? `${pathFor(props.organisationId, props.assessment.id)}/validations/${validation.id}`
                                : `${pathFor(props.organisationId, props.assessment.id)}/validations`
                              await apiRequest(endpoint, {
                                method: validation ? 'PATCH' : 'POST',
                                body: JSON.stringify({
                                  knowledgeItemId: activity.id,
                                  subjectType: 'activity',
                                  response: validation?.response ?? `Review status recorded for ${activity.name}.`,
                                  outcome,
                                  question,
                                  evidenceType: validation?.evidenceType ?? 'assumption',
                                  sourceReference: validation?.sourceReference ?? 'Process route review',
                                  ...(validation ? { expectedVersion: validation.version } : {}),
                                }),
                              })
                            })
                          }}
                        >
                          <option value="partial">Partial</option>
                          <option value="review">Needs review</option>
                          <option value="rejected">Rejected</option>
                          <option value="not_applicable">Not applicable</option>
                        </select>
                      </div>
                    )
                  }) : (
                    <div className="production-stage-empty">
                      <h2>No activities in this process yet</h2>
                      <p>Add the repeatable tasks people perform, then capture evidence for each route step.</p>
                    </div>
                  )}
                </div>
                {props.canEdit && (
                  <form className="production-add-activity" onSubmit={(event) => {
                    event.preventDefault()
                    if (activityName.trim().length < 2) return
                    void run(async () => {
                      await apiRequest(`/api/organisations/${props.organisationId}/knowledge`, {
                        method: 'POST',
                        body: JSON.stringify({
                          parentId: selectedProcess.id,
                          kind: 'activity',
                          name: activityName.trim(),
                          description: activityDescription.trim(),
                          assessmentId: props.assessment.id,
                        }),
                      })
                      setActivityName('')
                      setActivityDescription('')
                    })
                  }}>
                    <input value={activityName} onChange={(event) => setActivityName(event.target.value)} placeholder="Add an activity name" minLength={2} required />
                    <input value={activityDescription} onChange={(event) => setActivityDescription(event.target.value)} placeholder="Current state or outcome (optional)" />
                    <button className="primary-button" disabled={saving || activityName.trim().length < 2}><Plus size={14} /> Add activity</button>
                  </form>
                )}
              </>
            ) : (
              <div className="production-stage-empty">
                <h2>No processes have been added yet</h2>
                <p>Apply a starter pack to add a process route and its typical activities.</p>
              </div>
            )}
          </section>
          <aside className="advisor-rail production-process-rail">
            <div className="advisor-heading">
              <span><Target size={16} /></span>
              <div><h2>Evidence route</h2><p>Traceable production data</p></div>
            </div>
            <div className="production-process-rail-body">
              <strong>{processOpportunity?.opportunityType ?? 'Approach to confirm'}</strong>
              <p>{processOpportunity?.title ?? 'No opportunity linked to this process yet.'}</p>
              <small>{processOpportunity ? 'Opportunity tag is linked to the assessment record.' : 'Promote a discovery use case to connect an opportunity.'}</small>
              <div className="production-rail-stat"><span>Open questions</span><strong>{selectedProcess ? activities.filter((activity) => validations.find((item) => item.knowledgeItemId === activity.id)?.outcome !== 'confirmed').length : 0}</strong></div>
              <div className="production-rail-stat"><span>Evidence records</span><strong>{selectedProcess ? validations.filter((item) => item.knowledgeItemId === selectedProcess.id || activities.some((activity) => activity.id === item.knowledgeItemId)).length : 0}</strong></div>
            </div>
          </aside>
        </div>
        {selectedProcess && (
          <>
            <ProcessValidationForm
              key={`${selectedProcess.id}-${existingValidation?.id ?? 'new'}-${existingValidation?.version ?? 0}`}
              process={selectedProcess}
              existing={existingValidation}
              canEdit={props.canContribute ?? props.canEdit ?? false}
              saving={saving}
              artifacts={data?.artifacts ?? []}
              onSave={(input) => void run(async () => {
                const endpoint = existingValidation
                  ? `${pathFor(props.organisationId, props.assessment.id)}/validations/${existingValidation.id}`
                  : `${pathFor(props.organisationId, props.assessment.id)}/validations`
                await apiRequest(endpoint, {
                  method: existingValidation ? 'PATCH' : 'POST',
                  body: JSON.stringify({
                    ...input,
                    knowledgeItemId: selectedProcess.id,
                    subjectType: 'process',
                    ...(existingValidation ? { expectedVersion: existingValidation.version } : {}),
                  }),
                })
              })}
            />
            {existingValidation && (
              <ValidationAttestationPanel
                validation={existingValidation}
                saving={saving}
                canEdit={props.canContribute ?? props.canEdit ?? false}
                onAttest={(input) => void run(async () => {
                  await apiRequest(
                    `${pathFor(props.organisationId, props.assessment.id)}/validations/${existingValidation.id}/attest`,
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        expectedVersion: existingValidation.version,
                        ...input,
                      }),
                    },
                  )
                })}
              />
            )}
          </>
        )}
      </StageState>
    </div>
  )
}

function ProcessValidationForm({
  process,
  existing,
  canEdit,
  saving,
  artifacts,
  onSave,
}: {
  process: KnowledgeItem
  existing?: ValidationRecord
  canEdit: boolean
  saving: boolean
  artifacts: Array<{ id: string; title: string; kind: string; status: string }>
  onSave: (input: Record<string, unknown>) => void
}) {
  const [response, setResponse] = useState(existing?.response ?? '')
  const [outcome, setOutcome] = useState(existing?.outcome ?? 'review')
  const [evidenceType, setEvidenceType] = useState(existing?.evidenceType ?? 'interview')
  const [sourceReference, setSourceReference] = useState(existing?.sourceReference ?? '')
  const [sourceArtifactId, setSourceArtifactId] = useState(existing?.sourceArtifactId ?? '')
  return (
    <form
      className="production-validation-sheet"
      onSubmit={(event) => {
        event.preventDefault()
        if (response.trim().length < 2) return
        onSave({
          response,
          outcome: outcome === 'confirmed' ? 'review' : outcome,
          evidenceType,
          sourceReference,
          sourceArtifactId: sourceArtifactId || null,
          confidence: 'medium',
          provenance: 'organisation',
        })
      }}
    >
      <div><div><Target size={16} /><strong>Evidence for {process.name}</strong></div><small>{existing ? 'Update the open evidence record' : 'Create an open evidence record'}</small></div>
      <label>What did the team report?<textarea value={response} onChange={(event) => setResponse(event.target.value)} rows={3} disabled={!canEdit} placeholder="Describe the current workflow, exception or constraint." /></label>
      <div className="production-form-grid">
        <label>Outcome<select value={outcome === 'confirmed' ? 'review' : outcome} onChange={(event) => setOutcome(event.target.value as ValidationRecord['outcome'])} disabled={!canEdit}><option value="partial">Partial</option><option value="review">Needs review</option><option value="rejected">Rejected</option><option value="not_applicable">Not applicable</option></select><small className="field-help">Confirmed/validated evidence is recorded through the attestation command below.</small></label>
        <label>Evidence type<select value={evidenceType} onChange={(event) => setEvidenceType(event.target.value as ValidationRecord['evidenceType'])} disabled={!canEdit}><option value="interview">Interview</option><option value="document">Document</option><option value="system_observation">System observation</option><option value="data_extract">Data extract</option><option value="workshop">Workshop</option><option value="assumption">Assumption</option></select></label>
      </div>
      <label>Source reference<input value={sourceReference} onChange={(event) => setSourceReference(event.target.value)} disabled={!canEdit} placeholder="Document name, meeting, system or link" /></label>
      <label>Registered source (optional but recommended)<select value={sourceArtifactId} onChange={(event) => setSourceArtifactId(event.target.value)} disabled={!canEdit}><option value="">No registered source</option>{artifacts.filter((artifact) => artifact.status === 'active').map((artifact) => <option key={artifact.id} value={artifact.id}>{artifact.title} · {artifact.kind.replace('_', ' ')}</option>)}</select></label>
      {canEdit && <button className="primary-button" type="submit" disabled={saving || response.trim().length < 2}>{saving ? 'Saving validation...' : 'Save validation'} <Save size={14} /></button>}
    </form>
  )
}

function ValidationAttestationPanel({
  validation,
  canEdit,
  saving,
  onAttest,
}: {
  validation: ValidationRecord
  canEdit: boolean
  saving: boolean
  onAttest: (input: Record<string, unknown>) => void
}) {
  const [rationale, setRationale] = useState('')
  const [outcome, setOutcome] = useState<'confirmed' | 'partial' | 'rejected' | 'not_applicable'>('confirmed')
  const [status, setStatus] = useState<'validated' | 'open' | 'superseded'>('validated')
  const hasActiveSource = Boolean(validation.sourceArtifactId)
  const canSubmit = canEdit && !saving && rationale.trim().length >= 8 && (outcome !== 'confirmed' || hasActiveSource) && (status !== 'validated' || hasActiveSource)
  return (
    <section className="production-validation-sheet workflow-attestation-panel">
      <div><div><ShieldCheck size={16} /><strong>Evidence attestation</strong></div><small>Explicit command · v{validation.version}</small></div>
      <p className="production-sheet-note">Attestation is separate from editing an evidence record. Confirmed or validated outcomes require a source and rationale.</p>
      <div className="production-form-grid">
        <label>Outcome<select value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)} disabled={!canEdit}><option value="confirmed">Confirmed</option><option value="partial">Partial</option><option value="rejected">Rejected</option><option value="not_applicable">Not applicable</option></select></label>
        <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} disabled={!canEdit}><option value="validated">Validated</option><option value="open">Open</option><option value="superseded">Superseded</option></select></label>
      </div>
      <label>Rationale<textarea rows={2} value={rationale} onChange={(event) => setRationale(event.target.value)} disabled={!canEdit} placeholder="Why this evidence can be relied on, and what source was checked." /></label>
      {!hasActiveSource && <p className="production-sheet-note">Select an active registered source before confirming or validating this evidence.</p>}
      <button
        type="button"
        className="primary-button"
        disabled={!canSubmit}
        onClick={() => onAttest({
          outcome,
          status,
          confidence: validation.confidence === 'unverified' ? 'medium' : validation.confidence,
          rationale: rationale.trim(),
          sourceArtifactId: validation.sourceArtifactId,
          sourceReference: validation.sourceReference,
          observedOn: validation.observedOn,
        })}
      >
        {saving ? 'Attesting...' : 'Record attestation'} <ShieldCheck size={14} />
      </button>
    </section>
  )
}

export function ProductionOpportunitiesStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id)
  const { saving, error: saveError, run } = useMutation(refresh)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedOpportunityIds, setSelectedOpportunityIds] = useState<string[]>([])
  const [batchActionMode, setBatchActionMode] = useState<OpportunityBatchAction>('priority')
  const [batchPriority, setBatchPriority] = useState<ProductionPriorityBand>('next')
  const [batchStatus, setBatchStatus] = useState<ProductionOpportunity['status']>('prioritised')
  const [batchOwnerUserId, setBatchOwnerUserId] = useState('')
  const [batchNextStep, setBatchNextStep] = useState('Confirm owner, evidence and next validation step.')
  const [batchArchetype, setBatchArchetype] = useState('document_processing')
  const [batchSynthesizeSolution, setBatchSynthesizeSolution] = useState(true)
  const [starterPackItem, setStarterPackItem] = useState<DiscoveryItem | null>(null)
  const [starterPackDraft, setStarterPackDraft] = useState<OpportunityStarterPackDraft | null>(null)
  const [starterPackLoadingId, setStarterPackLoadingId] = useState<string | null>(null)
  const [starterPackError, setStarterPackError] = useState<string | null>(null)
  const [bulkPackSelection, setBulkPackSelection] = useState<string[]>([])
  const [bulkPackDrafts, setBulkPackDrafts] = useState<BulkOpportunityStarterPackDraft[] | null>(null)
  const [bulkPackIncluded, setBulkPackIncluded] = useState<Set<string>>(new Set())
  const [bulkPackLoading, setBulkPackLoading] = useState(false)
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const selectedOpportunities = useMemo(() => data?.opportunities ?? [], [data?.opportunities])
  const selectedDiscovery = useMemo(
    () => data?.discovery.filter((item) => item.kind === 'use_case' && item.status === 'selected') ?? [],
    [data?.discovery],
  )
  const selectedOpportunitySet = useMemo(() => new Set(selectedOpportunityIds), [selectedOpportunityIds])
  const selectedBatch = useMemo(
    () => selectedOpportunities.filter((item) => selectedOpportunitySet.has(item.id)),
    [selectedOpportunities, selectedOpportunitySet],
  )
  const opportunitiesByDiscovery = useMemo(
    () => new Set(selectedOpportunities.map((item) => item.discoveryItemId)),
    [selectedOpportunities],
  )
  const recommendation = useMemo(
    () => buildOpportunityBatchRecommendation(selectedOpportunities, selectedOpportunitySet),
    [selectedOpportunities, selectedOpportunitySet],
  )
  const effectiveBatchActionMode = selectedOpportunityIds.length
    ? batchActionMode
    : recommendation.actionMode
  const effectiveBatchOwnerUserId = batchOwnerUserId || (
    effectiveBatchActionMode === 'owner' ? members[0]?.id ?? '' : ''
  )
  const selected = selectedOpportunities.find((item) => item.id === selectedId) ?? selectedOpportunities[0]
  const canPromote = props.canEdit ?? false
  const canBatchUpdate = props.canEdit ?? false

  useEffect(() => {
    if (!props.canEdit) return
    let cancelled = false
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => {
      if (!cancelled) {
        setMembers(result.members)
      }
    })
    return () => {
      cancelled = true
    }
  }, [props.canEdit, props.organisationId])

  const toggleOpportunitySelection = (opportunityId: string, selected: boolean) => {
    setSelectedOpportunityIds((current) => {
      if (selected) {
        return current.includes(opportunityId) ? current : [...current, opportunityId]
      }
      return current.filter((item) => item !== opportunityId)
    })
    setSelectedId(opportunityId)
  }

  const selectRecommendedSet = () => {
    setSelectedOpportunityIds(recommendation.targetIds)
    if (recommendation.targetIds[0]) {
      setSelectedId(recommendation.targetIds[0])
    }
    setBatchActionMode(recommendation.actionMode)
  }

  const clearSelection = () => setSelectedOpportunityIds([])

  const selectGaps = (
    predicate: (item: ProductionOpportunity) => boolean,
    mode: OpportunityBatchAction,
  ) => {
    const ids = selectedOpportunities.filter(predicate).map((item) => item.id)
    setSelectedOpportunityIds(ids)
    if (ids[0]) {
      setSelectedId(ids[0])
    }
    setBatchActionMode(mode)
  }

  const applyBatchAction = async () => {
    if (!canBatchUpdate || !selectedBatch.length || saving) return

    const targetItems = selectedBatch.filter((item) => {
      if (effectiveBatchActionMode === 'priority') return item.priorityBand !== batchPriority
      if (effectiveBatchActionMode === 'status') return item.status !== batchStatus
      if (effectiveBatchActionMode === 'owner') return item.ownerUserId !== (effectiveBatchOwnerUserId || null)
      if (effectiveBatchActionMode === 'enrich') return true
      return item.nextStep.trim() !== batchNextStep.trim()
    })

    if (!targetItems.length) {
      props.onNotify?.('The selected opportunities already match that batch action.')
      return
    }

    await run(async () => {
      await Promise.all(targetItems.map((item) => {
        let payload: Record<string, unknown>
        if (effectiveBatchActionMode === 'priority') {
          payload = { priorityBand: batchPriority }
        } else if (effectiveBatchActionMode === 'status') {
          payload = { status: batchStatus }
        } else if (effectiveBatchActionMode === 'owner') {
          payload = { ownerUserId: effectiveBatchOwnerUserId || null }
        } else if (effectiveBatchActionMode === 'enrich') {
          const arch = valueArchetypes[batchArchetype] ?? valueArchetypes.document_processing
          payload = {
            annualValue: arch.annualValue,
            annualValueLow: arch.annualValueLow,
            annualValueBase: arch.annualValueBase,
            annualValueHigh: arch.annualValueHigh,
            investmentRequired: arch.investmentRequired,
            investmentRequiredLow: arch.investmentRequiredLow,
            investmentRequiredBase: arch.investmentRequiredBase,
            investmentRequiredHigh: arch.investmentRequiredHigh,
            annualHoursSaved: arch.annualHoursSaved,
            valueFormula: arch.valueFormula,
            valueSource: arch.valueSource,
            valueAssumptions: arch.valueAssumptions,
            valueScore: 4,
            feasibilityScore: 4,
            readinessScore: 4,
            strategicAlignmentScore: 4,
            riskScore: 2,
            valueConfidence: 'medium',
            status: item.status === 'candidate' ? 'review' : item.status,
            priorityBand: 'now',
            nextStep: item.nextStep || 'Validate the evidence, ranges and source before marking this opportunity as value validated.',
          }
          if (batchSynthesizeSolution) {
            const blueprint = getTechnicalBlueprint(batchArchetype, item.title)
            payload.microsoftSolutionArea = blueprint.microsoftSolutionArea
            payload.microsoftProducts = blueprint.microsoftProducts
            payload.microsoftCapability = blueprint.microsoftCapability
            payload.solutionRationale = blueprint.solutionRationale
            payload.solutionArchitecture = blueprint.solutionArchitecture
            payload.solutionPrerequisites = blueprint.solutionPrerequisites
            payload.solutionControls = blueprint.solutionControls
            payload.licensingConsiderations = blueprint.licensingConsiderations
            payload.implementationConsiderations = blueprint.implementationConsiderations
            payload.pilotPlan = blueprint.pilotPlan
            payload.leadershipRationale = blueprint.leadershipRationale
            payload.solutionConfidence = blueprint.solutionConfidence
          }
        } else {
          payload = { nextStep: batchNextStep.trim() }
        }
        return apiRequest(
          `${pathFor(props.organisationId, props.assessment.id)}/opportunities/${item.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ ...safeOpportunityUpdate(payload), expectedVersion: item.version }),
          },
        )
      }))
      props.onNotify?.(
        effectiveBatchActionMode === 'enrich'
          ? `Enriched ${targetItems.length} opportunity record${targetItems.length === 1 ? '' : 's'} with value and solution model`
          : `Updated ${targetItems.length} opportunity record${targetItems.length === 1 ? '' : 's'}`,
      )
    })
  }

  const openStarterPack = async (item: DiscoveryItem) => {
    setStarterPackError(null)
    setStarterPackLoadingId(item.id)
    try {
      const result = await apiRequest<{ draft: OpportunityStarterPackDraft }>(
        `${pathFor(props.organisationId, props.assessment.id)}/discovery/${item.id}/opportunity-starter-pack`,
      )
      setStarterPackItem(item)
      setStarterPackDraft(result.draft)
    } catch (starterPackLoadError) {
      setStarterPackError(
        starterPackLoadError instanceof Error
          ? starterPackLoadError.message
          : 'The opportunity starter pack could not be drafted.',
      )
    } finally {
      setStarterPackLoadingId(null)
    }

  }

  const promoteSelectedUseCases = async () => {
    if (!canPromote || saving) return
    const candidates = selectedDiscovery.filter((item) => !opportunitiesByDiscovery.has(item.id))
    if (!candidates.length) return
    await run(async () => {
      await Promise.all(candidates.map((item) =>
        apiRequest<{ opportunity: ProductionOpportunity }>(
          `${pathFor(props.organisationId, props.assessment.id)}/opportunities`,
          {
            method: 'POST',
            body: JSON.stringify({
              discoveryItemId: item.id,
              nextStep: item.suggestedQuestion || 'Confirm owner, evidence and pilot scope.',
              provenance: {
                source: 'bulk_promotion',
                basis: 'Selected discovery item; review Microsoft fit and value before approval.',
              },
            }),
          },
        ),
      ))
      props.onNotify?.(`Promoted ${candidates.length} selected use case${candidates.length === 1 ? '' : 's'}; review each starter record before approval.`)
    })
  }

  const toggleBulkPackSelection = (discoveryItemId: string, checked: boolean) => {
    setBulkPackSelection((current) => {
      if (checked) return current.includes(discoveryItemId) ? current : [...current, discoveryItemId]
      return current.filter((id) => id !== discoveryItemId)
    })
  }

  const generateBulkPacks = async () => {
    if (!bulkPackSelection.length || bulkPackLoading) return
    setBulkPackLoading(true)
    setStarterPackError(null)
    try {
      const result = await apiRequest<{
        drafts: BulkOpportunityStarterPackDraft[]
        skipped: Array<{ discoveryItemId: string; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/discovery/opportunity-starter-packs/bulk`, {
        method: 'POST',
        body: JSON.stringify({ discoveryItemIds: bulkPackSelection }),
      })
      setBulkPackDrafts(result.drafts)
      setBulkPackIncluded(new Set(result.drafts.map((item) => item.discoveryItemId)))
      if (result.skipped.length) {
        props.onNotify?.(`${result.skipped.length} item${result.skipped.length === 1 ? '' : 's'} could not be drafted and were skipped.`)
      }
    } catch (bulkPackError) {
      setStarterPackError(
        bulkPackError instanceof Error ? bulkPackError.message : 'Opportunity packs could not be drafted.',
      )
    } finally {
      setBulkPackLoading(false)
    }
  }

  const applyBulkPacks = async () => {
    if (!bulkPackDrafts || saving) return
    const items = bulkPackDrafts
      .filter((item) => bulkPackIncluded.has(item.discoveryItemId))
      .map((item) => ({ discoveryItemId: item.discoveryItemId, ...item.draft }))
    if (!items.length) return
    await run(async () => {
      const result = await apiRequest<{
        opportunities: ProductionOpportunity[]
        skipped: Array<{ discoveryItemId: string; reason: string }>
      }>(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/bulk`, {
        method: 'POST',
        body: JSON.stringify({ items }),
      })
      setBulkPackDrafts(null)
      setBulkPackSelection([])
      setBulkPackIncluded(new Set())
      props.onNotify?.(
        `Created ${result.opportunities.length} opportunit${result.opportunities.length === 1 ? 'y' : 'ies'} from reviewed packs`
        + (result.skipped.length ? `; ${result.skipped.length} skipped` : ''),
      )
    })
  }

  return (
    <div className="page production-stage-page">
      <StageHeader
        {...props}
        title="Opportunities"
        description="Promote shortlisted discovery into owned opportunities with Microsoft fit, evidence, value and priority."
      />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro">
          <div>
            <strong>
              {selectedOpportunities.length
                ? `${selectedOpportunities.length} production opportunities`
                : 'Your shortlist is ready to promote'}
            </strong>
            <p>
              Discovery is the starting point. Promote a selected use case when it is ready for an owner, Microsoft solution hypothesis and validation plan, or generate a starter pack to pre-fill a reviewable draft first.
            </p>
          </div>
          <button className="secondary-button" onClick={() => props.onNavigate('assessment')}>
            Adjust shortlist <ArrowRight size={15} />
          </button>
        </section>
        {saveError && (
          <div className="workbench-error" role="alert">
            <CircleAlert size={14} /> {saveError}
          </div>
        )}
        {starterPackError && (
          <div className="workbench-error" role="alert">
            <CircleAlert size={14} /> {starterPackError}
          </div>
        )}
        {selectedOpportunities.length > 0 && (
          <section className="production-data-sheet production-accelerator">
            <div className="production-accelerator-copy">
              <span className="eyebrow">
                <Sparkles size={14} /> Next best action
              </span>
              <h2>{recommendation.title}</h2>
              <p>{recommendation.description}</p>
              <small>
                {selectedBatch.length
                  ? `${selectedBatch.length} selected record${selectedBatch.length === 1 ? '' : 's'} can be updated together.`
                  : `${recommendation.targetIds.length} record${recommendation.targetIds.length === 1 ? '' : 's'} are ready to be selected for this batch.`}
              </small>
            </div>
            <div className="production-accelerator-panel">
              <div className="production-batch-tabs" role="tablist" aria-label="Batch action type">
                <button type="button" className={effectiveBatchActionMode === 'enrich' ? 'active' : ''} onClick={() => setBatchActionMode('enrich')}>Auto-enrich</button>
                <button type="button" className={effectiveBatchActionMode === 'priority' ? 'active' : ''} onClick={() => setBatchActionMode('priority')}>Priority</button>
                <button type="button" className={effectiveBatchActionMode === 'status' ? 'active' : ''} onClick={() => setBatchActionMode('status')}>Status</button>
                <button type="button" className={effectiveBatchActionMode === 'owner' ? 'active' : ''} onClick={() => setBatchActionMode('owner')}>Owner</button>
                <button type="button" className={effectiveBatchActionMode === 'nextStep' ? 'active' : ''} onClick={() => setBatchActionMode('nextStep')}>Next validation</button>
              </div>
              <div className="production-batch-fields">
                {effectiveBatchActionMode === 'enrich' && (
                  <div className="production-batch-enrich-fields" style={{ display: 'grid', gap: '8px' }}>
                    <label>
                      Calculation archetype
                      <select value={batchArchetype} onChange={(e) => setBatchArchetype(e.target.value)} disabled={!canBatchUpdate}>
                        {Object.values(valueArchetypes).map((arch) => (
                          <option key={arch.id} value={arch.id}>{arch.name}</option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={batchSynthesizeSolution}
                        onChange={(e) => setBatchSynthesizeSolution(e.target.checked)}
                        disabled={!canBatchUpdate}
                      />
                      <span>Auto-synthesize Microsoft solution architecture, governance & pilot plan</span>
                    </label>
                  </div>
                )}
                {effectiveBatchActionMode === 'priority' && (
                  <label>
                    Priority band
                    <select value={batchPriority} onChange={(event) => setBatchPriority(event.target.value as ProductionPriorityBand)} disabled={!canBatchUpdate}>
                      <option value="now">Now</option>
                      <option value="next">Next</option>
                      <option value="later">Later</option>
                      <option value="do_not_pursue">Do not pursue</option>
                      <option value="unscored">Unscored</option>
                    </select>
                  </label>
                )}
                {effectiveBatchActionMode === 'status' && (
                  <label>
                    Status
                    <select value={batchStatus} onChange={(event) => setBatchStatus(event.target.value as ProductionOpportunity['status'])} disabled={!canBatchUpdate}>
                      <option value="candidate">Candidate</option>
                      <option value="review">Review</option>
                      <option value="modelled">Modelled</option>
                      <option value="prioritised">Prioritised</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </label>
                )}
                {effectiveBatchActionMode === 'owner' && (
                  <label>
                    Owner
                    <select value={effectiveBatchOwnerUserId} onChange={(event) => setBatchOwnerUserId(event.target.value)} disabled={!canBatchUpdate}>
                      <option value="">Unassigned</option>
                      {members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.displayName} · {member.email}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {effectiveBatchActionMode === 'nextStep' && (
                  <label className="production-batch-next-step">
                    Next validation
                    <textarea
                      value={batchNextStep}
                      onChange={(event) => setBatchNextStep(event.target.value)}
                      rows={2}
                      disabled={!canBatchUpdate}
                      placeholder="Name the next fact, owner or decision needed."
                    />
                  </label>
                )}
              </div>
              <div className="production-batch-actions">
                <button
                  className="secondary-button"
                  type="button"
                  disabled={!recommendation.targetIds.length || saving}
                  onClick={selectRecommendedSet}
                >
                  {recommendation.buttonLabel}
                </button>
                <button
                  className="primary-button"
                  type="button"
                  disabled={!canBatchUpdate || !selectedBatch.length || saving}
                  onClick={() => void applyBatchAction()}
                >
                  {saving ? 'Applying...' : effectiveBatchActionMode === 'enrich' ? `Enrich ${selectedBatch.length} selected` : `Apply to ${selectedBatch.length} selected`}
                </button>
                <button
                  className="text-button"
                  type="button"
                  disabled={!selectedOpportunityIds.length || saving}
                  onClick={clearSelection}
                >
                  Clear selection
                </button>
              </div>
              <div className="production-batch-shortcuts">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => !item.valueValidated, 'enrich')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Unmodelled
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => !item.ownerUserId, 'owner')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Owner gaps
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => item.priorityBand === 'unscored', 'priority')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Unscored
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => selectGaps((item) => !item.nextStep.trim(), 'nextStep')}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Need validation
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSelectedOpportunityIds(selectedOpportunities.map((item) => item.id))}
                  disabled={!selectedOpportunities.length || saving}
                >
                  Select all
                </button>
              </div>
            </div>
          </section>
        )}
        {starterPackItem && starterPackDraft && (
          <OpportunityStarterPackReview
            discoveryItem={starterPackItem}
            draft={starterPackDraft}
            saving={saving}
            onCancel={() => {
              setStarterPackItem(null)
              setStarterPackDraft(null)
            }}
            onConfirm={(draft) =>
              void run(async () => {
                const result = await apiRequest<{ opportunity: ProductionOpportunity }>(
                  `${pathFor(props.organisationId, props.assessment.id)}/opportunities`,
                  {
                    method: 'POST',
                    body: JSON.stringify({ discoveryItemId: starterPackItem.id, ...draft }),
                  },
                )
                setSelectedId(result.opportunity.id)
                setStarterPackItem(null)
                setStarterPackDraft(null)
                props.onNotify?.(`Opportunity "${result.opportunity.title}" created from starter pack`)
              })
            }
          />
        )}
        {selectedDiscovery.length > 0 && (
          <section className="production-data-sheet">
            <header>
              <div>
                <Sparkles size={16} />
                <strong>Shortlist hand-off</strong>
              </div>
              <small>{selectedDiscovery.length} selected use cases</small>
            </header>
            <div className="production-promotion-list">
              {canPromote && selectedDiscovery.some((item) => !opportunitiesByDiscovery.has(item.id)) && (
                <div className="production-bulk-promotion">
                  <button className="secondary-button" disabled={saving} onClick={() => void promoteSelectedUseCases()}>
                    <Sparkles size={14} /> Promote unpromoted use cases
                  </button>
                  <small>Uses shared discovery defaults; no values, owners or approvals are asserted.</small>
                </div>
              )}
              {canPromote && selectedDiscovery.some((item) => !opportunitiesByDiscovery.has(item.id)) && (
                <div className="production-bulk-promotion production-bulk-pack">
                  <button
                    className="secondary-button"
                    disabled={!bulkPackSelection.length || bulkPackLoading}
                    onClick={() => void generateBulkPacks()}
                  >
                    <Sparkles size={14} /> {bulkPackLoading ? 'Drafting packs...' : `Generate opportunity packs for ${bulkPackSelection.length || ''} selected`}
                  </button>
                  <small>Check use cases below, then draft a reviewable Microsoft solution and value hypothesis for each before creating them.</small>
                </div>
              )}
              {bulkPackDrafts && (
                <div className="production-bulk-pack-review">
                  <header>
                    <strong>{bulkPackDrafts.length} opportunity pack draft{bulkPackDrafts.length === 1 ? '' : 's'} to review</strong>
                    <button className="text-button" onClick={() => { setBulkPackDrafts(null); setBulkPackIncluded(new Set()) }}>Discard drafts</button>
                  </header>
                  <ul>
                    {bulkPackDrafts.map((item) => (
                      <li key={item.discoveryItemId}>
                        <label>
                          <input
                            type="checkbox"
                            checked={bulkPackIncluded.has(item.discoveryItemId)}
                            onChange={(event) => setBulkPackIncluded((current) => {
                              const next = new Set(current)
                              if (event.target.checked) next.add(item.discoveryItemId)
                              else next.delete(item.discoveryItemId)
                              return next
                            })}
                          />
                          <span>
                            <strong>{item.draft.title}</strong>
                            <small>{item.draft.microsoftSolutionArea} · {item.draft.opportunityType} · {item.draft.solutionConfidence}</small>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="production-batch-actions">
                    <button
                      className="primary-button"
                      disabled={saving || !bulkPackIncluded.size}
                      onClick={() => void applyBulkPacks()}
                    >
                      {saving ? 'Creating...' : `Create ${bulkPackIncluded.size} opportunit${bulkPackIncluded.size === 1 ? 'y' : 'ies'}`}
                    </button>
                  </div>
                </div>
              )}
              {selectedDiscovery.map((item) => (
                <article key={item.id}>
                  {canPromote && !opportunitiesByDiscovery.has(item.id) && (
                    <input
                      type="checkbox"
                      className="production-bulk-pack-checkbox"
                      aria-label={`Select ${item.name} for bulk opportunity pack generation`}
                      checked={bulkPackSelection.includes(item.id)}
                      onChange={(event) => toggleBulkPackSelection(item.id, event.target.checked)}
                    />
                  )}
                  <div>
                    <strong>{item.name}</strong>
                    <p>{item.description}</p>
                    <small>
                      {item.opportunityType ?? 'Approach to confirm'} · {item.notes ? 'Context added' : 'Needs context'}
                    </small>
                  </div>
                  {opportunitiesByDiscovery.has(item.id) ? (
                    <span className="production-status">
                      <Check size={13} /> Promoted
                    </span>
                  ) : canPromote ? (
                    <div className="production-promotion-actions">
                      <button
                        className="secondary-button"
                        disabled={starterPackLoadingId === item.id}
                        onClick={() => void openStarterPack(item)}
                      >
                        <Sparkles size={14} /> {starterPackLoadingId === item.id ? 'Previewing…' : 'Preview starter pack'}
                      </button>
                      <button
                        className="secondary-button"
                        disabled={saving}
                        onClick={() => void run(async () => {
                          const result = await apiRequest<{ opportunity: ProductionOpportunity }>(
                            `${pathFor(props.organisationId, props.assessment.id)}/opportunities`,
                            {
                              method: 'POST',
                              body: JSON.stringify({ discoveryItemId: item.id }),
                            },
                          )
                          setSelectedId(result.opportunity.id)
                        })}
                      >
                        <Plus size={14} /> Promote
                      </button>
                    </div>
                  ) : (
                    <span className="production-status">Awaiting consultant</span>
                  )}
                </article>
              ))}
            </div>

          </section>
        )}
        {selectedOpportunities.length ? (
          <div className="production-opportunity-workspace">
            <section className="production-data-sheet">
              <header>
                <div>
                  <Target size={16} />
                  <strong>Opportunity portfolio</strong>
                </div>
                <small>{selectedOpportunityIds.length} selected · Persistent assessment records</small>
              </header>
              <div className="production-opportunity-list">
                {selectedOpportunities.map((item) => (
                  <article
                    key={item.id}
                    className={`production-opportunity-row ${selected?.id === item.id ? 'active' : ''}`}
                  >
                    <label className="production-opportunity-select">
                      <input
                        type="checkbox"
                        checked={selectedOpportunitySet.has(item.id)}
                        onChange={(event) => toggleOpportunitySelection(item.id, event.target.checked)}
                        aria-label={`Select ${item.title}`}
                      />
                    </label>
                    <button
                      type="button"
                      className="production-opportunity-row-main"
                      onClick={() => setSelectedId(item.id)}
                    >
                      <span className="production-opportunity-type">{item.opportunityType ?? 'Unclassified'}</span>
                      <span className="production-opportunity-copy">
                        <strong>{item.title}</strong>
                        <small>
                          {item.microsoftSolutionArea || 'Microsoft solution not mapped'} · {item.priorityBand.replaceAll('_', ' ')}
                        </small>
                      </span>
                    </button>
                    <span className="production-status">{item.status}</span>
                  </article>
                ))}
              </div>
            </section>
            {selected && (
              <OpportunityEditor
                key={`${selected.id}-${selected.version}`}
                opportunity={selected}
                members={members}
                canEdit={canPromote}
                saving={saving}
                onSave={(input) =>
                  void run(async () => {
                    await apiRequest(
                      `${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}`,
                      { method: 'PATCH', body: JSON.stringify({ ...safeOpportunityUpdate(input), expectedVersion: selected.version }) },
                    )
                  })
                }
              />
            )}
          </div>
        ) : (
          <div className="production-stage-empty">
            <h2>No production opportunities yet</h2>
            <p>Choose a use case in guided discovery, then promote it here to begin structured validation.</p>
            <button className="primary-button" onClick={() => props.onNavigate('assessment')}>
              Open guided discovery <ArrowRight size={15} />
            </button>
          </div>
        )}
      </StageState>
    </div>
  )
}

function OpportunityStarterPackReview({
  discoveryItem,
  draft,
  saving,
  onCancel,
  onConfirm,
}: {
  discoveryItem: DiscoveryItem
  draft: OpportunityStarterPackDraft
  saving: boolean
  onCancel: () => void
  onConfirm: (draft: OpportunityStarterPackDraft) => void
}) {
  const [edited, setEdited] = useState(draft)
  const set = <K extends keyof OpportunityStarterPackDraft>(key: K, value: OpportunityStarterPackDraft[K]) =>
    setEdited((current) => ({ ...current, [key]: value }))

  return (
    <form
      className="production-data-sheet production-starter-pack-review"
      onSubmit={(event) => { event.preventDefault(); onConfirm(edited) }}
    >
      <header>
        <div><Sparkles size={16} /><strong>Opportunity starter pack</strong></div>
        <small>Preview for "{discoveryItem.name}" · review before it becomes an assessment record</small>
      </header>
      <p className="production-sheet-note">
        This draft is a deterministic pattern match, not a validated fact. Edit anything before
        confirming, and treat the Microsoft solution hypothesis and value assumptions as starting
        points for a conversation with the process owner.
      </p>
      <label>Title<input value={edited.title} onChange={(event) => set('title', event.target.value)} minLength={2} maxLength={160} required /></label>
      <label>Description<textarea value={edited.description} onChange={(event) => set('description', event.target.value)} rows={2} /></label>
      <label>Desired outcome<textarea value={edited.desiredOutcome} onChange={(event) => set('desiredOutcome', event.target.value)} rows={2} /></label>
      <div className="production-form-grid">
        <label>Approach<select value={edited.opportunityType} onChange={(event) => set('opportunityType', event.target.value as OpportunityStarterPackDraft['opportunityType'])}>
          <option value="AI">AI</option>
          <option value="Automation">Automation</option>
          <option value="AI + Automation">AI + Automation</option>
        </select></label>
        <label>Microsoft solution area<input value={edited.microsoftSolutionArea} onChange={(event) => set('microsoftSolutionArea', event.target.value)} /></label>
      </div>
      <label>Recommended Microsoft products<input value={edited.microsoftProducts.join(', ')} onChange={(event) => set('microsoftProducts', event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} /></label>
      <label>Capability<input value={edited.microsoftCapability} onChange={(event) => set('microsoftCapability', event.target.value)} /></label>
      <label>Solution rationale<textarea value={edited.solutionRationale} onChange={(event) => set('solutionRationale', event.target.value)} rows={2} /></label>
      <label>Value assumptions<textarea value={edited.valueAssumptions.join('\n')} onChange={(event) => set('valueAssumptions', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={3} /></label>
      <label>Next validation step<textarea value={edited.nextStep} onChange={(event) => set('nextStep', event.target.value)} rows={2} /></label>
      <div className="production-editor-footer">
        <button type="button" className="secondary-button" onClick={onCancel}>Discard draft</button>
        <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Creating…' : 'Apply starter pack'} <Save size={14} /></button>
      </div>
    </form>
  )
}

function OpportunityEditor({
  opportunity,
  members = [],
  canEdit,
  saving,
  onSave,
}: {
  opportunity: ProductionOpportunity
  members?: RoadmapMember[]
  canEdit: boolean
  saving: boolean
  onSave: (input: Record<string, unknown>) => void
}) {
  const [draft, setDraft] = useState(opportunity)
  const set = <K extends keyof ProductionOpportunity>(key: K, value: ProductionOpportunity[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const payback = draft.annualValue && draft.investmentRequired
    ? Math.round((draft.investmentRequired / draft.annualValue) * 12 * 10) / 10
    : null

  const applyArchetype = (archetypeKey: string) => {
    const archetype = valueArchetypes[archetypeKey]
    if (!archetype) return
    setDraft((curr) => ({
      ...curr,
      annualValue: archetype.annualValue,
      annualValueLow: archetype.annualValueLow,
      annualValueBase: archetype.annualValueBase,
      annualValueHigh: archetype.annualValueHigh,
      investmentRequired: archetype.investmentRequired,
      investmentRequiredLow: archetype.investmentRequiredLow,
      investmentRequiredBase: archetype.investmentRequiredBase,
      investmentRequiredHigh: archetype.investmentRequiredHigh,
      annualHoursSaved: archetype.annualHoursSaved,
      valueFormula: archetype.valueFormula,
      valueSource: archetype.valueSource,
      valueAssumptions: archetype.valueAssumptions,
      valueScore: 4,
      feasibilityScore: 4,
      readinessScore: 4,
      strategicAlignmentScore: 4,
      riskScore: 2,
      valueConfidence: 'medium',
      nextStep: curr.nextStep || 'Validate the evidence, ranges and source before marking this opportunity as value validated.',
    }))
  }

  const synthesizeSolutionFit = () => {
    const titleLower = draft.title.toLowerCase()
    const matchedArchetype = Object.keys(valueArchetypes).find((k) =>
      titleLower.includes(k.replace('_', ' ')) ||
      (k === 'document_processing' && (titleLower.includes('invoice') || titleLower.includes('document') || titleLower.includes('receipt') || titleLower.includes('paper'))) ||
      (k === 'service_triage' && (titleLower.includes('triage') || titleLower.includes('inquir') || titleLower.includes('ticket') || titleLower.includes('customer') || titleLower.includes('helpdesk'))) ||
      (k === 'quality_review' && (titleLower.includes('audit') || titleLower.includes('compliance') || titleLower.includes('review') || titleLower.includes('contract'))) ||
      (k === 'work_queue' && (titleLower.includes('queue') || titleLower.includes('schedul') || titleLower.includes('dispatch') || titleLower.includes('work order')))
    ) || 'document_processing'
    const blueprint = getTechnicalBlueprint(matchedArchetype, draft.title)
    setDraft((curr) => ({
      ...curr,
      microsoftSolutionArea: blueprint.microsoftSolutionArea,
      microsoftProducts: blueprint.microsoftProducts,
      microsoftCapability: blueprint.microsoftCapability,
      solutionRationale: blueprint.solutionRationale,
      solutionArchitecture: blueprint.solutionArchitecture,
      solutionPrerequisites: blueprint.solutionPrerequisites,
      solutionControls: blueprint.solutionControls,
      licensingConsiderations: blueprint.licensingConsiderations,
      implementationConsiderations: blueprint.implementationConsiderations,
      pilotPlan: blueprint.pilotPlan,
      leadershipRationale: blueprint.leadershipRationale,
      solutionConfidence: blueprint.solutionConfidence,
      priorityBand: curr.priorityBand === 'unscored' ? 'now' : curr.priorityBand,
      status: curr.status === 'candidate' ? 'review' : curr.status,
    }))
  }

  return (
    <form className="production-opportunity-editor" onSubmit={(event) => {
      event.preventDefault()
      onSave({
        title: draft.title,
        description: draft.description,
        desiredOutcome: draft.desiredOutcome,
        ownerUserId: draft.ownerUserId,
        opportunityType: draft.opportunityType,
        status: safeOpportunityStatuses.includes(draft.status) ? draft.status : 'review',
        microsoftSolutionArea: draft.microsoftSolutionArea,
        microsoftProducts: draft.microsoftProducts,
        microsoftCapability: draft.microsoftCapability,
        solutionRationale: draft.solutionRationale,
        solutionConfidence: draft.solutionConfidence,
        solutionArchitecture: draft.solutionArchitecture ?? '',
        solutionPrerequisites: draft.solutionPrerequisites ?? [],
        solutionControls: draft.solutionControls ?? [],
        licensingConsiderations: draft.licensingConsiderations ?? '',
        implementationConsiderations: draft.implementationConsiderations ?? '',
        pilotPlan: draft.pilotPlan ?? '',
        leadershipRationale: draft.leadershipRationale ?? '',
        annualValue: draft.annualValue,
        investmentRequired: draft.investmentRequired,
        annualValueLow: draft.annualValueLow ?? null,
        annualValueBase: draft.annualValueBase ?? null,
        annualValueHigh: draft.annualValueHigh ?? null,
        investmentRequiredLow: draft.investmentRequiredLow ?? null,
        investmentRequiredBase: draft.investmentRequiredBase ?? null,
        investmentRequiredHigh: draft.investmentRequiredHigh ?? null,
        annualHoursSaved: draft.annualHoursSaved,
        paybackMonths: payback,
        valueConfidence: draft.valueConfidence,
        valueAssumptions: draft.valueAssumptions,
        valueDriverInputs: draft.valueDriverInputs ?? {},
        valueFormula: draft.valueFormula ?? '',
        valueSource: draft.valueSource ?? '',
        valueSourceMetadata: draft.valueSourceMetadata ?? {},
        valueScore: draft.valueScore,
        feasibilityScore: draft.feasibilityScore,
        readinessScore: draft.readinessScore,
        strategicAlignmentScore: draft.strategicAlignmentScore,
        riskScore: draft.riskScore,
        weightedScore: draft.weightedScore,
        priorityBand: draft.priorityBand,
        scoreRationale: draft.scoreRationale,
        nextStep: draft.nextStep,
      })
    }}>
      <header><div><Target size={16} /><strong>{draft.title}</strong></div><small>Opportunity inspector · v{draft.version}</small></header>
      <div className="production-accelerator-strip">
        <div className="production-archetype-picker">
          <label>
            <span><Calculator size={13} /> <strong>Financial calculation preset</strong></span>
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) applyArchetype(e.target.value)
              }}
              disabled={!canEdit}
            >
              <option value="">Choose conservative value archetype…</option>
              {Object.values(valueArchetypes).map((arch) => (
                <option key={arch.id} value={arch.id}>{arch.name}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={synthesizeSolutionFit}
          disabled={!canEdit}
        >
          <Sparkles size={13} /> Synthesize Microsoft fit & governance
        </button>
      </div>
      <label>Opportunity description<textarea value={draft.description} onChange={(event) => set('description', event.target.value)} rows={3} disabled={!canEdit} /></label>
      <label>Desired outcome<textarea value={draft.desiredOutcome} onChange={(event) => set('desiredOutcome', event.target.value)} rows={2} disabled={!canEdit} placeholder="What measurable change should this create?" /></label>
      <div className="production-form-grid">
        <label>Status<select value={safeOpportunityStatuses.includes(draft.status) ? draft.status : 'review'} onChange={(event) => set('status', event.target.value as ProductionOpportunity['status'])} disabled={!canEdit}><option value="candidate">Candidate</option><option value="review">Review</option><option value="modelled">Modelled</option><option value="prioritised">Prioritised</option><option value="rejected">Do not pursue</option></select><small className="field-help">Validated and approved are explicit attestation/governance commands, not generic edits.</small></label>
        <label>Priority band<select value={draft.priorityBand} onChange={(event) => set('priorityBand', event.target.value as ProductionPriorityBand)} disabled={!canEdit}><option value="unscored">Unscored</option><option value="now">Now</option><option value="next">Next</option><option value="later">Later</option><option value="do_not_pursue">Do not pursue</option></select></label>
      </div>
      <label>Accountable owner<select value={draft.ownerUserId ?? ''} onChange={(event) => set('ownerUserId', event.target.value || null)} disabled={!canEdit}><option value="">Owner to assign</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName} · {member.email}</option>)}</select></label>
      <div className="production-subsection-heading"><strong>Microsoft solution fit</strong><small>Map the recommendation to products the organisation can validate.</small></div>
      <label>Solution area<input value={draft.microsoftSolutionArea} onChange={(event) => set('microsoftSolutionArea', event.target.value)} disabled={!canEdit} placeholder="e.g. Power Platform, Dynamics 365, Fabric" /></label>
      <label>Recommended Microsoft products<input value={draft.microsoftProducts.join(', ')} onChange={(event) => set('microsoftProducts', event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} disabled={!canEdit} placeholder="Power Automate, AI Builder" /></label>
      <label>Capability<input value={draft.microsoftCapability} onChange={(event) => set('microsoftCapability', event.target.value)} disabled={!canEdit} placeholder="Document processing and workflow orchestration" /></label>
      <label>Why is this a fit?<textarea value={draft.solutionRationale} onChange={(event) => set('solutionRationale', event.target.value)} rows={2} disabled={!canEdit} /></label>
      <label>Architecture summary<textarea value={draft.solutionArchitecture ?? ''} onChange={(event) => set('solutionArchitecture', event.target.value)} rows={2} disabled={!canEdit} placeholder="How the components fit together, e.g. AI Builder extracts fields; Power Automate routes exceptions." /></label>
      <div className="production-form-grid">
        <label>Prerequisites<textarea value={(draft.solutionPrerequisites ?? []).join('\n')} onChange={(event) => set('solutionPrerequisites', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={2} disabled={!canEdit} placeholder="One per line: data, access or process readiness needed." /></label>
        <label>Controls<textarea value={(draft.solutionControls ?? []).join('\n')} onChange={(event) => set('solutionControls', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={2} disabled={!canEdit} placeholder="One per line: governance, security or human-review controls." /></label>
      </div>
      <div className="production-form-grid">
        <label>Licensing considerations<textarea value={draft.licensingConsiderations ?? ''} onChange={(event) => set('licensingConsiderations', event.target.value)} rows={2} disabled={!canEdit} /></label>
        <label>Implementation considerations<textarea value={draft.implementationConsiderations ?? ''} onChange={(event) => set('implementationConsiderations', event.target.value)} rows={2} disabled={!canEdit} /></label>
      </div>
      <label>Pilot plan<textarea value={draft.pilotPlan ?? ''} onChange={(event) => set('pilotPlan', event.target.value)} rows={2} disabled={!canEdit} placeholder="What a bounded pilot would test, and for how long." /></label>
      <label>Leadership rationale<textarea value={draft.leadershipRationale ?? ''} onChange={(event) => set('leadershipRationale', event.target.value)} rows={2} disabled={!canEdit} placeholder="Why leadership should care, independent of the technical detail." /></label>
      <div className="production-form-grid">
        <label>Solution confidence<select value={draft.solutionConfidence} onChange={(event) => set('solutionConfidence', event.target.value as ProductionOpportunity['solutionConfidence'])} disabled={!canEdit}><option value="unvalidated">Unvalidated</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
        <label>Value confidence<select value={draft.valueConfidence} onChange={(event) => set('valueConfidence', event.target.value as ProductionOpportunity['valueConfidence'])} disabled={!canEdit}><option value="unvalidated">Unvalidated</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      </div>
      <div className="production-subsection-heading"><strong>Value and priority model</strong><small>All numbers are assumptions until evidence and an owner validate them.</small></div>
      <div className="production-form-grid production-number-grid">
        <label>Annual value<input type="number" min="0" value={draft.annualValue ?? ''} onChange={(event) => set('annualValue', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Investment required<input type="number" min="0" value={draft.investmentRequired ?? ''} onChange={(event) => set('investmentRequired', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Hours saved / year<input type="number" min="0" value={draft.annualHoursSaved ?? ''} onChange={(event) => set('annualHoursSaved', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Payback months<input value={payback ?? 'Not enough data'} readOnly /></label>
      </div>
      <div className="production-subsection-heading"><strong>Range-based value case</strong><small>Use low, base and high assumptions so leadership can see uncertainty instead of a false point estimate.</small></div>
      <div className="production-form-grid production-number-grid">
        <label>Annual value · low<input type="number" min="0" value={draft.annualValueLow ?? ''} onChange={(event) => set('annualValueLow', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Annual value · base<input type="number" min="0" value={draft.annualValueBase ?? ''} onChange={(event) => set('annualValueBase', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Annual value · high<input type="number" min="0" value={draft.annualValueHigh ?? ''} onChange={(event) => set('annualValueHigh', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
      </div>
      <div className="production-form-grid production-number-grid">
        <label>Investment · low<input type="number" min="0" value={draft.investmentRequiredLow ?? ''} onChange={(event) => set('investmentRequiredLow', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Investment · base<input type="number" min="0" value={draft.investmentRequiredBase ?? ''} onChange={(event) => set('investmentRequiredBase', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
        <label>Investment · high<input type="number" min="0" value={draft.investmentRequiredHigh ?? ''} onChange={(event) => set('investmentRequiredHigh', event.target.value === '' ? null : Number(event.target.value))} disabled={!canEdit} /></label>
      </div>
      <div className="production-form-grid">
        <label>Value formula<input value={draft.valueFormula ?? ''} onChange={(event) => set('valueFormula', event.target.value)} disabled={!canEdit} placeholder="e.g. volume × hours × loaded rate" /></label>
        <label>Value source<input value={draft.valueSource ?? ''} onChange={(event) => set('valueSource', event.target.value)} disabled={!canEdit} placeholder="Interview, finance data, benchmark or assumption" /></label>
      </div>
      <label>Value assumptions<textarea value={draft.valueAssumptions.join('\n')} onChange={(event) => set('valueAssumptions', event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} rows={3} disabled={!canEdit} placeholder="One assumption per line: volumes, labour rate, adoption or benchmark." /></label>
      <div className="production-form-grid production-score-grid">
        {([
          ['valueScore', 'Value'],
          ['feasibilityScore', 'Feasibility'],
          ['readinessScore', 'Readiness'],
          ['strategicAlignmentScore', 'Strategic fit'],
          ['riskScore', 'Risk'],
        ] as const).map(([key, label]) => <label key={key}>{label} score<input type="number" min="1" max="5" value={draft[key] ?? ''} onChange={(event) => set(key, event.target.value ? Number(event.target.value) : null)} disabled={!canEdit} /></label>)}
      </div>
      <label>Next validation step<textarea value={draft.nextStep} onChange={(event) => set('nextStep', event.target.value)} rows={2} disabled={!canEdit} placeholder="Name the next fact, owner or decision needed." /></label>
      <div className="production-editor-footer"><span>{payback !== null ? `Calculated payback: ${payback} months` : 'Payback waits for value and investment inputs'}</span>{canEdit && <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save opportunity'} <Save size={14} /></button>}</div>
    </form>
  )
}

function ValueAttestationPanel({
  opportunity,
  artifacts,
  canEdit,
  saving,
  onValueAttest,
  onScoreAttest,
}: {
  opportunity: ProductionOpportunity
  artifacts: Array<{ id: string; title: string; kind: string; status: string }>
  canEdit: boolean
  saving: boolean
  onValueAttest: (input: Record<string, unknown>) => void
  onScoreAttest: (input: Record<string, unknown>) => void
}) {
  const [valueRationale, setValueRationale] = useState('')
  const [scoreRationale, setScoreRationale] = useState(opportunity.scoreRationale ?? '')
  const [sourceArtifactId, setSourceArtifactId] = useState('')
  const activeArtifacts = artifacts.filter((artifact) => artifact.status === 'active')
  const hasCompleteValueRange = [
    opportunity.annualValueLow,
    opportunity.annualValueBase,
    opportunity.annualValueHigh,
    opportunity.investmentRequiredLow,
    opportunity.investmentRequiredBase,
    opportunity.investmentRequiredHigh,
  ].every((value) => value !== null && value !== undefined)
  const valueReady =
    canEdit &&
    !saving &&
    valueRationale.trim().length >= 8 &&
    Boolean(sourceArtifactId) &&
    hasCompleteValueRange &&
    Boolean(opportunity.valueFormula?.trim()) &&
    Boolean(opportunity.valueSource?.trim()) &&
    opportunity.valueAssumptions.length > 0
  const scoreReady = canEdit && !saving && scoreRationale.trim().length >= 8
  return (
    <section className="production-validation-sheet workflow-attestation-panel">
      <div><div><ShieldCheck size={16} /><strong>Value and scoring attestation</strong></div><small>Explicit commands · v{opportunity.version}</small></div>
      <p className="production-sheet-note">Draft value and score fields can be edited above. Marking value as attested or priority as formally scored uses explicit endpoints with rationale.</p>
      <label>Source artifact<select value={sourceArtifactId} onChange={(event) => setSourceArtifactId(event.target.value)} disabled={!canEdit}><option value="">Select active source</option>{activeArtifacts.map((artifact) => <option key={artifact.id} value={artifact.id}>{artifact.title} · {artifact.kind.replace('_', ' ')}</option>)}</select></label>
      <label>Value attestation rationale<textarea rows={2} value={valueRationale} onChange={(event) => setValueRationale(event.target.value)} disabled={!canEdit} placeholder="Reference the evidence, assumptions and source used for the value range." /></label>
      <button
        type="button"
        className="primary-button"
        disabled={!valueReady}
        onClick={() => onValueAttest({
          rationale: valueRationale.trim(),
          valueConfidence: opportunity.valueConfidence,
          annualValueLow: opportunity.annualValueLow ?? opportunity.annualValue ?? null,
          annualValueBase: opportunity.annualValueBase ?? opportunity.annualValue ?? null,
          annualValueHigh: opportunity.annualValueHigh ?? opportunity.annualValue ?? null,
          investmentRequiredLow: opportunity.investmentRequiredLow ?? opportunity.investmentRequired ?? null,
          investmentRequiredBase: opportunity.investmentRequiredBase ?? opportunity.investmentRequired ?? null,
          investmentRequiredHigh: opportunity.investmentRequiredHigh ?? opportunity.investmentRequired ?? null,
          valueFormula: opportunity.valueFormula ?? '',
          valueSource: opportunity.valueSource ?? '',
          valueAssumptions: opportunity.valueAssumptions,
          sourceArtifactIds: [sourceArtifactId],
        })}
      >
        {saving ? 'Attesting...' : 'Attest value'} <ShieldCheck size={14} />
      </button>
      <label>Scoring rationale<textarea rows={2} value={scoreRationale} onChange={(event) => setScoreRationale(event.target.value)} disabled={!canEdit} placeholder="Why this score and priority band are appropriate." /></label>
      <button
        type="button"
        className="secondary-button"
        disabled={!scoreReady}
        onClick={() => onScoreAttest({
          rationale: scoreRationale.trim(),
          valueScore: opportunity.valueScore,
          feasibilityScore: opportunity.feasibilityScore,
          readinessScore: opportunity.readinessScore,
          strategicAlignmentScore: opportunity.strategicAlignmentScore,
          riskScore: opportunity.riskScore,
          scoringWeights: opportunity.scoringWeights,
          weightedScore: opportunity.weightedScore,
          scoreRationale: scoreRationale.trim(),
          priorityBand: opportunity.priorityBand,
          nextStep: opportunity.nextStep,
        })}
      >
        {saving ? 'Recording...' : 'Attest scoring'} <Check size={14} />
      </button>
      {!valueReady && <p className="production-sheet-note">Value attestation needs an active source, complete low/base/high value and investment ranges, formula, source, assumptions and rationale.</p>}
    </section>
  )
}

export function ProductionValueStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id)
  const { saving, error: saveError, run } = useMutation(refresh)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const opportunities = data?.opportunities ?? []
  const selected = opportunities.find((item) => item.id === selectedId) ?? opportunities[0]
  const modelled = opportunities.filter((item) => item.annualValue !== null && item.investmentRequired !== null)
  const totalValue = modelled.reduce((sum, item) => sum + (item.annualValue ?? 0), 0)
  useEffect(() => {
    if (!props.canEdit) return
    let cancelled = false
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => {
      if (!cancelled) setMembers(result.members)
    }).catch(() => {
      if (!cancelled) setMembers([])
    })
    return () => {
      cancelled = true
    }
  }, [props.canEdit, props.organisationId])
  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Value" description="Build conservative, transparent business cases from assumptions the organisation can validate." />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro"><div><strong>Value is a model, not a promise</strong><p>Record annual benefit, investment, hours saved, payback, confidence and assumptions. A value estimate is not ready for approval until its evidence and owner are clear.</p></div><button className="secondary-button" onClick={() => props.onNavigate('process')}>Review process evidence <ArrowRight size={15} /></button></section>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        <div className="production-stage-metrics"><div><small>Opportunities</small><strong>{opportunities.length}</strong><span>Production records</span></div><div><small>Modelled</small><strong>{modelled.length}</strong><span>Value and investment entered</span></div><div><small>Annual value</small><strong>{totalValue ? `${opportunities[0]?.currency ?? 'GBP'} ${Math.round(totalValue).toLocaleString()}` : 'Not set'}</strong><span>Unvalidated total</span></div></div>
        {opportunities.length ? <div className="production-opportunity-workspace"><section className="production-data-sheet"><header><div><BarChart3 size={16} /><strong>Value register</strong></div><small>Assumptions remain visible</small></header><div className="production-opportunity-list">{opportunities.map((item) => <button key={item.id} className={`production-opportunity-row ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelectedId(item.id)}><span className="production-opportunity-copy"><strong>{item.title}</strong><small>{item.annualValue !== null ? `${item.currency} ${Math.round(item.annualValue).toLocaleString()} annual value` : 'No value estimate'} · {item.valueConfidence}</small></span><span className="production-status">{item.valueValidated ? 'Value attested' : 'Hypothesis'}</span></button>)}</div></section>{selected && <><OpportunityEditor opportunity={selected} members={members} canEdit={props.canEdit ?? false} saving={saving} onSave={(input) => void run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ ...safeOpportunityUpdate(input), expectedVersion: selected.version }) }) })} /><ValueAttestationPanel opportunity={selected} artifacts={data?.artifacts ?? []} canEdit={props.canEdit ?? false} saving={saving} onValueAttest={(input) => void run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}/value-attestations`, { method: 'POST', body: JSON.stringify({ expectedVersion: selected.version, ...input }) }) })} onScoreAttest={(input) => void run(async () => { await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/opportunities/${selected.id}/scoring-attestations`, { method: 'POST', body: JSON.stringify({ expectedVersion: selected.version, ...input }) }) })} /></>}</div> : <div className="production-stage-empty"><h2>Promote an opportunity before modelling value</h2><p>Use the Opportunities stage to turn a selected discovery use case into a production record.</p><button className="primary-button" onClick={() => props.onNavigate('portfolio')}>Open opportunities <ArrowRight size={15} /></button></div>}
      </StageState>
    </div>
  )
}

export function ProductionRoadmapStage(props: ProductionStageProps) {
  const { data, error, refresh } = useStageData(props.organisationId, props.assessment.id)
  const { saving, error: saveError, run } = useMutation(refresh)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<RoadmapInitiativeRecord | null>(null)
  const [composing, setComposing] = useState(false)
  const [validatingRoadmap, setValidatingRoadmap] = useState(false)
  const [roadmapFindings, setRoadmapFindings] = useState<RoadmapValidationFinding[]>([])
  const [members, setMembers] = useState<RoadmapMember[]>([])
  const initiatives = useMemo(() => data?.initiatives ?? [], [data?.initiatives])
  const opportunities = useMemo(() => data?.opportunities ?? [], [data?.opportunities])
  const grouped = useMemo(() => ['quick_win', 'near_term', 'strategic', 'monitor'].map((stage) => ({ stage, items: initiatives.filter((item) => item.stage === stage) })), [initiatives])
  const approvedWithoutRoadmap = opportunities.filter(
    (opportunity) =>
      (opportunity.status === 'approved' || opportunity.status === 'prioritised') &&
      !initiatives.some((initiative) => initiative.opportunityId === opportunity.id),
  )
  useEffect(() => {
    if (!props.canEdit) return
    void apiRequest<{ members: RoadmapMember[] }>(
      `/api/organisations/${props.organisationId}/members`,
    ).then((result) => setMembers(result.members))
  }, [props.canEdit, props.organisationId])
  const validateRoadmap = () => {
    setValidatingRoadmap(true)
    void apiRequest<{ findings: RoadmapValidationFinding[] }>(
      `${pathFor(props.organisationId, props.assessment.id)}/delivery/validate-roadmap`,
      {
        method: 'POST',
        body: JSON.stringify({
          initiativeIds: initiatives.map((initiative) => initiative.id),
        }),
      },
    ).then((result) => {
      setRoadmapFindings(result.findings ?? [])
    }).catch((validationError) => {
      setRoadmapFindings([{
        severity: 'blocking',
        code: 'roadmap_validation_unavailable',
        message: validationError instanceof Error ? validationError.message : 'Roadmap validation endpoint is unavailable.',
      }])
    }).finally(() => setValidatingRoadmap(false))
  }
  return (
    <div className="page production-stage-page">
      <StageHeader {...props} title="Roadmap" description="Sequence validated opportunities into owned initiatives with timing, measures, dependencies and governance conditions." />
      <StageState error={error} loading={!data}>
        <section className="production-stage-intro"><div><strong>A roadmap is a set of decisions, not a shortlist sorted by position</strong><p>Each initiative should have an owner, period, success measure and known dependency. Keep unvalidated work in draft until the team agrees what happens next.</p></div>{props.canEdit && <div className="heading-actions"><button className="secondary-button" disabled={saving || composing || !approvedWithoutRoadmap.length} onClick={() => {
          setComposing(true)
          void run(async () => {
            await apiRequest(`${pathFor(props.organisationId, props.assessment.id)}/accelerators/roadmap-bundle`, {
              method: 'POST',
              body: JSON.stringify({
                idempotencyKey: `roadmap-bundle:${Date.now()}`,
                opportunityIds: approvedWithoutRoadmap.map((opportunity) => opportunity.id),
              }),
            })
            props.onNotify?.('Reviewed roadmap, pilot and governance proposals were drafted in the Decision Room queue.')
          }).finally(() => setComposing(false))
        }}><Sparkles size={14} /> {composing ? 'Drafting...' : `Draft ${approvedWithoutRoadmap.length || ''} delivery companions`}</button><button className="primary-button" onClick={() => setCreating((value) => !value)}><Plus size={15} /> Add initiative</button></div>}</section>
        {saveError && <div className="workbench-error" role="alert"><CircleAlert size={14} /> {saveError}</div>}
        <div className="workflow-delivery-grid">
          <RoadmapValidationPanel findings={roadmapFindings} validating={validatingRoadmap} onValidate={validateRoadmap} />
          <DeliveryPreviewPanel opportunities={opportunities} initiatives={initiatives} />
        </div>
        {(creating || editing) && <RoadmapForm
          key={editing?.id ?? 'new'}
          initial={editing ?? undefined}
          opportunities={opportunities}
          initiatives={initiatives}
          members={members}
          saving={saving}
          onCancel={() => { setCreating(false); setEditing(null) }}
          onSave={(input) => void run(async () => {
            const endpoint = editing
              ? `${pathFor(props.organisationId, props.assessment.id)}/roadmap/${editing.id}`
              : `${pathFor(props.organisationId, props.assessment.id)}/roadmap`
            await apiRequest(endpoint, {
              method: editing ? 'PATCH' : 'POST',
              body: JSON.stringify(editing ? { ...input, expectedVersion: editing.version } : input),
            })
            setCreating(false)
            setEditing(null)
          })}
        />}
        {initiatives.length ? <div className="production-roadmap production-roadmap-persisted">{grouped.map(({ stage, items }) => <section className="production-roadmap-column" key={stage}><header><strong>{stage === 'quick_win' ? 'Quick wins' : stage === 'near_term' ? 'Near-term' : stage === 'strategic' ? 'Strategic' : 'Monitor'}</strong><small>{items.length} initiative{items.length === 1 ? '' : 's'}</small></header>{items.length ? items.map((item) => <article key={item.id}><span className="roadmap-marker" /><div><strong>{item.title}</strong><p>{item.period || 'Timing to confirm'} · {item.status.replaceAll('_', ' ')}</p><small>{item.expectedValue !== null ? `${item.currency} ${Math.round(item.expectedValue).toLocaleString()} expected value` : 'Value not modelled'}</small></div>{props.canEdit && <button className="text-button" onClick={() => { setEditing(item); setCreating(false) }}>Edit</button>}</article>) : <div className="production-roadmap-empty">No initiatives here.</div>}</section>)}</div> : <div className="production-stage-empty"><h2>No roadmap initiatives yet</h2><p>Sequence a production opportunity once its owner, evidence and next decision are clear.</p>{props.canEdit && <button className="primary-button" onClick={() => setCreating(true)}><Plus size={15} /> Create first initiative</button>}</div>}
      </StageState>
    </div>
  )
}

function RoadmapForm({
  initial,
  opportunities,
  initiatives,
  members,
  saving,
  onCancel,
  onSave,
}: {
  initial?: RoadmapInitiativeRecord
  opportunities: ProductionOpportunity[]
  initiatives: RoadmapInitiativeRecord[]
  members: RoadmapMember[]
  saving: boolean
  onCancel: () => void
  onSave: (input: Record<string, unknown>) => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [stage, setStage] = useState<RoadmapInitiativeRecord['stage']>(initial?.stage ?? 'quick_win')
  const [period, setPeriod] = useState(initial?.period ?? '')
  const [startDate, setStartDate] = useState(initial?.startDate ?? '')
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? '')
  const [status, setStatus] = useState<RoadmapInitiativeRecord['status']>(initial?.status ?? 'draft')
  const [opportunityId, setOpportunityId] = useState(initial?.opportunityId ?? '')
  const [ownerUserId, setOwnerUserId] = useState(initial?.ownerUserId ?? '')
  const [expectedValue, setExpectedValue] = useState(initial?.expectedValue?.toString() ?? '')
  const [successMeasures, setSuccessMeasures] = useState(initial?.successMeasures.join('\n') ?? '')
  const [risks, setRisks] = useState(initial?.risks.join('\n') ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [dependencyIds, setDependencyIds] = useState<string[]>(initial?.dependencyIds ?? [])
  return <form className="production-validation-sheet" onSubmit={(event) => { event.preventDefault(); if (title.trim().length < 2) return; onSave({ title, description, stage, period, startDate: startDate || null, targetDate: targetDate || null, opportunityId: opportunityId || null, ownerUserId: ownerUserId || null, expectedValue: expectedValue ? Number(expectedValue) : null, successMeasures: successMeasures.split('\n').map((item) => item.trim()).filter(Boolean), risks: risks.split('\n').map((item) => item.trim()).filter(Boolean), notes, status, dependencyIds }) }}>
    <div><div><Route size={16} /><strong>{initial ? 'Edit roadmap initiative' : 'Create roadmap initiative'}</strong></div><small>Give the next decision a visible owner, period, measures and dependencies.</small></div>
    <label>Initiative title<input value={title} onChange={(event) => setTitle(event.target.value)} required minLength={2} placeholder="e.g. Pilot service request triage" /></label>
    <label>Linked opportunity<select value={opportunityId} onChange={(event) => setOpportunityId(event.target.value)}><option value="">No linked opportunity</option>{opportunities.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <div className="production-form-grid"><label>Stage<select value={stage} onChange={(event) => setStage(event.target.value as RoadmapInitiativeRecord['stage'])}><option value="quick_win">Quick win</option><option value="near_term">Near-term</option><option value="strategic">Strategic</option><option value="monitor">Monitor</option></select></label><label>Status<select value={status} onChange={(event) => setStatus(event.target.value as RoadmapInitiativeRecord['status'])}><option value="draft">Draft</option><option value="validate">Validate</option><option value="ready">Ready</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="complete">Complete</option><option value="cancelled">Cancelled</option></select></label></div>
    <div className="production-form-grid"><label>Period<input value={period} onChange={(event) => setPeriod(event.target.value)} placeholder="e.g. Q4 2026" /></label><label>Owner<select value={ownerUserId} onChange={(event) => setOwnerUserId(event.target.value)}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName} · {member.email}</option>)}</select></label></div>
    <div className="production-form-grid"><label>Start date<input type="date" value={startDate ?? ''} onChange={(event) => setStartDate(event.target.value)} /></label><label>Target date<input type="date" value={targetDate ?? ''} onChange={(event) => setTargetDate(event.target.value)} /></label></div>
    <label>What will happen?<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} /></label>
    <div className="production-form-grid"><label>Expected value<input type="number" min="0" value={expectedValue} onChange={(event) => setExpectedValue(event.target.value)} /></label><label>Success measures<textarea value={successMeasures} onChange={(event) => setSuccessMeasures(event.target.value)} rows={2} placeholder="One measure per line" /></label></div>
    <label>Risks<textarea value={risks} onChange={(event) => setRisks(event.target.value)} rows={2} placeholder="One risk per line" /></label>
    <label>Dependencies<select multiple value={dependencyIds} onChange={(event) => setDependencyIds(Array.from(event.target.selectedOptions, (option) => option.value))}>{initiatives.filter((item) => item.id !== initial?.id).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <label>Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Governance, handoffs or decision notes" /></label>
    <div className="production-editor-footer"><span>Save as draft until governance conditions are agreed.</span><span><button className="text-button" type="button" onClick={onCancel}>Cancel</button> <button className="primary-button" type="submit" disabled={saving || title.trim().length < 2}>{saving ? 'Saving...' : 'Save initiative'} <Save size={14} /></button></span></div>
  </form>
}
