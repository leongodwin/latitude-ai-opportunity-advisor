import type { PoolClient } from 'pg'
import { AppError } from '../lib/errors.ts'
import { planStarterPackActivities } from '../lib/process-starter-pack.ts'
import type { AcceleratorProposalInput } from './accelerators.ts'

interface BlueprintProcessPackTemplate {
  id: string
  functionTemplateId: string
  functionName: string
  functionDescription: string
  processName: string
  processDescription: string
  activities: Array<{ name: string; description: string }>
  systems: string[]
  controls: string[]
  evidencePrompts: string[]
}

interface BlueprintDiscoveryTemplate {
  templateId: string
  kind: 'function' | 'role' | 'use_case'
  functionId: string
  roleId: string
  name: string
  description: string
  pattern: string
  suggestedQuestion: string
  opportunityType: 'AI' | 'Automation' | 'AI + Automation' | null
}

const processPackTemplates: Record<string, BlueprintProcessPackTemplate> = {
  'accounts-payable': {
    id: 'accounts-payable',
    functionTemplateId: 'finance',
    functionName: 'Finance',
    functionDescription: 'Money in, money out, reporting and financial control.',
    processName: 'Accounts payable',
    processDescription: 'Receive, validate and approve supplier invoices.',
    activities: [
      { name: 'Receive and log invoices', description: 'Capture incoming supplier invoices from mailbox or portal.' },
      { name: 'Match to purchase order', description: 'Check invoice details against the purchase order and receipt.' },
      { name: 'Route for approval', description: 'Send discrepancies and sign-off requests to the right approver.' },
      { name: 'Authorize and disburse payment', description: 'Execute approved payment batches and issue remittance advice.' },
    ],
    systems: ['ERP / finance system', 'Shared invoice mailbox'],
    controls: ['Segregation of duties between requester and approver', 'Approval threshold enforced before payment'],
    evidencePrompts: ['How many invoices need manual review each month?', 'Which exceptions require finance judgement before payment?'],
  },
  'management-reporting': {
    id: 'management-reporting',
    functionTemplateId: 'finance',
    functionName: 'Finance',
    functionDescription: 'Money in, money out, reporting and financial control.',
    processName: 'Management reporting',
    processDescription: 'Assemble performance information for leadership decisions.',
    activities: [
      { name: 'Consolidate source data', description: 'Pull actuals from finance, sales and operational systems.' },
      { name: 'Analyse variances and risks', description: 'Calculate budget differences and collect commentary.' },
      { name: 'Prepare leadership pack', description: 'Summarise variances, risks and required decisions.' },
    ],
    systems: ['ERP / finance system', 'Reporting or BI tool'],
    controls: ['Data reconciliation before publication', 'Named reviewer sign-off before distribution'],
    evidencePrompts: ['How long does month-end reporting take from close to review?', 'Which figures need manual reconciliation or commentary?'],
  },
  'service-delivery-planning': {
    id: 'service-delivery-planning',
    functionTemplateId: 'operations',
    functionName: 'Operations',
    functionDescription: 'The work that delivers products or services to customers.',
    processName: 'Service delivery planning',
    processDescription: 'Plan capacity, work allocation and delivery commitments.',
    activities: [
      { name: 'Forecast demand and capacity', description: 'Compare expected work against available resource.' },
      { name: 'Allocate work and commitments', description: 'Assign delivery owners and confirm dates.' },
      { name: 'Review exceptions and service risk', description: 'Escalate unstaffed or delayed commitments.' },
    ],
    systems: ['Service operations platform', 'Resource scheduling tool'],
    controls: ['Named planner approval before reallocation', 'Escalation path for customer-impacting delays'],
    evidencePrompts: ['Which constraints force planners to rebuild schedules?', 'What data is missing when commitments slip?'],
  },
  'bid-and-proposal-management': {
    id: 'bid-and-proposal-management',
    functionTemplateId: 'sales',
    functionName: 'Sales',
    functionDescription: 'Finding customers, winning work and managing accounts.',
    processName: 'Bid and proposal management',
    processDescription: 'Find evidence and prepare responses for prospective work.',
    activities: [
      { name: 'Assemble supporting evidence', description: 'Find approved case studies, pricing and capability statements.' },
      { name: 'Draft response and dependencies', description: 'Prepare the response and track contributor actions.' },
      { name: 'Route commercial approval', description: 'Confirm sign-off before submission.' },
    ],
    systems: ['CRM', 'Document and content library'],
    controls: ['Approved content library maintained', 'Commercial sign-off before submission'],
    evidencePrompts: ['How many proposals are created per month?', 'Where does proposal evidence go stale or get lost today?'],
  },
}

const discoveryTemplates: Record<string, BlueprintDiscoveryTemplate> = {
  finance: {
    templateId: 'finance',
    kind: 'function',
    functionId: 'finance',
    roleId: 'finance',
    name: 'Finance',
    description: 'Money in, money out, reporting and financial control.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'finance-ap-manager': {
    templateId: 'finance-ap-manager',
    kind: 'role',
    functionId: 'finance',
    roleId: 'finance-ap-manager',
    name: 'Accounts payable manager',
    description: 'Keeps supplier invoices accurate, approved and paid on time.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'finance-invoice-handling': {
    templateId: 'finance-invoice-handling',
    kind: 'use_case',
    functionId: 'finance',
    roleId: 'finance-ap-manager',
    name: 'Intelligent invoice handling',
    description: 'Extract invoice details, check them against purchase orders and route exceptions to the right approver.',
    pattern: 'Read documents, check rules, route exceptions',
    suggestedQuestion: 'How many invoices need manual checking each month?',
    opportunityType: 'AI + Automation',
  },
  'finance-duplicate-invoice-detection': {
    templateId: 'finance-duplicate-invoice-detection',
    kind: 'use_case',
    functionId: 'finance',
    roleId: 'finance-ap-manager',
    name: 'Duplicate invoice detection',
    description: 'Compare new invoices with previous records and flag likely duplicates for a finance colleague to review.',
    pattern: 'Compare records, flag an exception, keep the decision with a person',
    suggestedQuestion: 'How are duplicate invoices currently identified before payment?',
    opportunityType: 'AI + Automation',
  },
  'finance-financial-controller': {
    templateId: 'finance-financial-controller',
    kind: 'role',
    functionId: 'finance',
    roleId: 'finance-financial-controller',
    name: 'Financial controller',
    description: 'Prepares reliable reporting and investigates unusual movements.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'finance-month-end-pack': {
    templateId: 'finance-month-end-pack',
    kind: 'use_case',
    functionId: 'finance',
    roleId: 'finance-financial-controller',
    name: 'Month-end reporting pack',
    description: 'Bring together source figures, explain movements and draft a review-ready reporting pack.',
    pattern: 'Combine data, spot changes, explain the result',
    suggestedQuestion: 'How long does month-end reporting take from close to review?',
    opportunityType: 'AI + Automation',
  },
  operations: {
    templateId: 'operations',
    kind: 'function',
    functionId: 'operations',
    roleId: 'operations',
    name: 'Operations',
    description: 'The work that delivers products or services to customers.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'operations-service-manager': {
    templateId: 'operations-service-manager',
    kind: 'role',
    functionId: 'operations',
    roleId: 'operations-service-manager',
    name: 'Service delivery manager',
    description: 'Keeps work flowing, resolves exceptions and protects service quality.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'operations-work-queue': {
    templateId: 'operations-work-queue',
    kind: 'use_case',
    functionId: 'operations',
    roleId: 'operations-service-manager',
    name: 'Work queue prioritisation',
    description: 'Combine urgency, customer impact and capacity to suggest which work should be handled first.',
    pattern: 'Read incoming work, rank it, route it to a team',
    suggestedQuestion: 'What makes one piece of work more urgent than another?',
    opportunityType: 'AI + Automation',
  },
  'operations-planner': {
    templateId: 'operations-planner',
    kind: 'role',
    functionId: 'operations',
    roleId: 'operations-planner',
    name: 'Resource planner',
    description: 'Balances demand, people, skills and available capacity.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'operations-capacity-forecast': {
    templateId: 'operations-capacity-forecast',
    kind: 'use_case',
    functionId: 'operations',
    roleId: 'operations-planner',
    name: 'Delivery capacity forecasting',
    description: 'Combine pipeline, utilisation and skills data to identify capacity constraints before they affect delivery.',
    pattern: 'Combine planning data, forecast pressure, test scenarios',
    suggestedQuestion: 'Which demand or capacity signals are hardest to forecast today?',
    opportunityType: 'AI',
  },
  sales: {
    templateId: 'sales',
    kind: 'function',
    functionId: 'sales',
    roleId: 'sales',
    name: 'Sales',
    description: 'Finding customers, winning work and managing accounts.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'sales-bid-manager': {
    templateId: 'sales-bid-manager',
    kind: 'role',
    functionId: 'sales',
    roleId: 'sales-bid-manager',
    name: 'Bid and proposal manager',
    description: 'Coordinates responses, evidence and approvals for new business.',
    pattern: '',
    suggestedQuestion: '',
    opportunityType: null,
  },
  'sales-proposal-copilot': {
    templateId: 'sales-proposal-copilot',
    kind: 'use_case',
    functionId: 'sales',
    roleId: 'sales-bid-manager',
    name: 'Proposal knowledge copilot',
    description: 'Find approved evidence and draft first-pass proposal responses while keeping human review in place.',
    pattern: 'Search trusted content, draft a response, review before sending',
    suggestedQuestion: 'How much proposal content is reused or searched for today?',
    opportunityType: 'AI',
  },
}

const depthPlan = {
  rapid: {
    processPacks: ['accounts-payable'],
    discovery: ['finance', 'finance-ap-manager', 'finance-invoice-handling', 'finance-duplicate-invoice-detection'],
  },
  standard: {
    processPacks: ['accounts-payable', 'management-reporting', 'service-delivery-planning'],
    discovery: [
      'finance',
      'finance-ap-manager',
      'finance-invoice-handling',
      'finance-duplicate-invoice-detection',
      'finance-financial-controller',
      'finance-month-end-pack',
      'operations',
      'operations-service-manager',
      'operations-work-queue',
    ],
  },
  deep: {
    processPacks: ['accounts-payable', 'management-reporting', 'service-delivery-planning', 'bid-and-proposal-management'],
    discovery: [
      'finance',
      'finance-ap-manager',
      'finance-invoice-handling',
      'finance-duplicate-invoice-detection',
      'finance-financial-controller',
      'finance-month-end-pack',
      'operations',
      'operations-service-manager',
      'operations-work-queue',
      'operations-planner',
      'operations-capacity-forecast',
      'sales',
      'sales-bid-manager',
      'sales-proposal-copilot',
    ],
  },
} as const

export function buildLaunchBlueprint(args: {
  depth: 'rapid' | 'standard' | 'deep'
  selectedTemplateIds: Iterable<string>
  existingProcessNames: Iterable<string>
  goals?: string
  exclusions?: string[]
  clientProfile?: string
  technologyConstraints?: string[]
  processGranularity?: 'light' | 'standard' | 'detailed'
}): AcceleratorProposalInput[] {
  const selected = new Set(Array.from(args.selectedTemplateIds, (value) => value.toLowerCase()))
  const existingProcesses = new Set(Array.from(args.existingProcessNames, (value) => value.toLowerCase()))
  const plan = depthPlan[args.depth]
  const brief = [
    args.goals ?? '',
    args.clientProfile ?? '',
    ...(args.technologyConstraints ?? []),
  ].join(' ').toLowerCase()
  const exclusions = new Set((args.exclusions ?? []).flatMap((item) => item.toLowerCase().split(/[^a-z0-9]+/)).filter(Boolean))
  const excluded = (text: string) => {
    const lower = text.toLowerCase()
    return [...exclusions].some((token) => token.length > 3 && lower.includes(token))
  }
  const recommendedProcessIds = plan.processPacks.filter((processId) => {
    const pack = processPackTemplates[processId]
    if (!pack || excluded(`${pack.functionName} ${pack.processName} ${pack.processDescription}`)) return false
    if (!brief.trim()) return true
    const haystack = `${pack.functionName} ${pack.processName} ${pack.processDescription} ${pack.systems.join(' ')}`.toLowerCase()
    const briefRelevant = brief.split(/[^a-z0-9]+/).filter((word) => word.length >= 5)
      .some((word) => haystack.includes(word))
    return briefRelevant || args.depth === 'deep'
  })
  const recommendedDiscoveryIds = plan.discovery.filter((discoveryId) => {
    const item = discoveryTemplates[discoveryId]
    if (!item || excluded(`${discoveryId} ${item.templateId} ${item.functionId} ${item.roleId} ${item.name} ${item.description} ${item.pattern}`)) return false
    if (!brief.trim()) return true
    const haystack = `${item.name} ${item.description} ${item.pattern}`.toLowerCase()
    return brief.split(/[^a-z0-9]+/).filter((word) => word.length >= 5)
      .some((word) => haystack.includes(word)) || item.kind !== 'use_case' || args.depth === 'deep'
  })
  const proposals: AcceleratorProposalInput[] = []

  for (const processId of recommendedProcessIds) {
    const pack = processPackTemplates[processId]
    if (!pack || existingProcesses.has(pack.processName.toLowerCase())) continue
    const groupKey = `process-pack:${pack.id}`
    proposals.push({
      kind: 'launch_blueprint_process_pack',
      itemKey: groupKey,
      title: `Seed process pack: ${pack.processName}`,
      summary: `Create the ${pack.functionName} / ${pack.processName} route with starter activities, controls and evidence prompts for the ${args.depth} assessment.`,
      targetType: 'process_pack',
      operation: 'create',
      proposedChanges: {
        ...pack,
        assessmentDepth: args.depth,
        processGranularity: args.processGranularity ?? 'standard',
        briefGoals: args.goals ?? '',
        scopeExclusions: args.exclusions ?? [],
        technologyConstraints: args.technologyConstraints ?? [],
      },
      metadata: {
        groupTitle: `Process pack: ${pack.processName}`,
        recommendationReason: brief.trim()
          ? 'Matched the launch brief, client profile or technology constraints.'
          : `Included by the ${args.depth} assessment methodology.`,
      },
      group: {
        key: groupKey,
        role: 'process',
        strategy: 'ordered_atomic',
        companionKey: groupKey,
      },
    })
  }

  for (const discoveryId of recommendedDiscoveryIds) {
    const item = discoveryTemplates[discoveryId]
    if (!item || selected.has(item.templateId.toLowerCase())) continue
    const groupKey = `discovery:${item.functionId}:${item.roleId || item.templateId}`
    proposals.push({
      kind: 'launch_blueprint_discovery',
      itemKey: `discovery:${item.templateId}`,
      title: `${item.kind === 'use_case' ? 'Pre-populate use case' : item.kind === 'role' ? 'Pre-populate role' : 'Pre-populate function'}: ${item.name}`,
      summary: `Add this ${item.kind.replace('_', ' ')} to the reviewed ${args.depth} launch blueprint before discovery starts.`,
      targetType: 'discovery_item',
      operation: 'create',
      proposedChanges: {
        ...item,
        briefGoals: args.goals ?? '',
        scopeExclusions: args.exclusions ?? [],
        technologyConstraints: args.technologyConstraints ?? [],
      },
      metadata: {
        groupTitle: `Discovery seed: ${item.functionId}`,
        recommendationReason: brief.trim()
          ? 'Matched the launch brief or retained as structural context for selected use cases.'
          : `Included by the ${args.depth} assessment methodology.`,
      },
      group: {
        key: groupKey,
        role: item.kind,
        strategy: 'ordered_atomic',
        companionKey: `discovery:${item.templateId}`,
      },
      fields: item.kind === 'use_case'
        ? [
            { fieldPath: 'name', proposedValue: item.name, confidence: 'medium' },
            { fieldPath: 'description', proposedValue: item.description, confidence: 'medium' },
            { fieldPath: 'pattern', proposedValue: item.pattern, confidence: 'medium' },
            { fieldPath: 'suggestedQuestion', proposedValue: item.suggestedQuestion, confidence: 'medium' },
          ]
        : undefined,
    })
  }

  return proposals
}

export async function applyDiscoveryBlueprintItem(
  client: Pick<PoolClient, 'query'>,
  args: {
    organisationId: string
    assessmentId: string
    userId: string
    proposal: { proposedChanges: Record<string, unknown> }
  },
) {
  const item = args.proposal.proposedChanges as unknown as BlueprintDiscoveryTemplate
  if (!item.templateId || !item.kind || !item.name) {
    throw new AppError(400, 'invalid_blueprint', 'Discovery blueprint item is incomplete.')
  }
  const existing = await client.query<{ id: string }>(
    `SELECT id
     FROM assessment_discovery_items
     WHERE organisation_id = $1 AND assessment_id = $2 AND template_id = $3`,
    [args.organisationId, args.assessmentId, item.templateId],
  )
  if (existing.rowCount) {
    await client.query(
      `UPDATE assessment_discovery_items
       SET kind = $1, function_id = $2, role_id = $3, name = $4, description = $5,
           pattern = $6, suggested_question = $7, opportunity_type = $8,
           status = 'selected', updated_by = $9, version = version + 1, updated_at = now()
       WHERE id = $10`,
      [
        item.kind,
        item.functionId,
        item.roleId,
        item.name,
        item.description,
        item.pattern,
        item.suggestedQuestion,
        item.opportunityType,
        args.userId,
        existing.rows[0].id,
      ],
    )
    return existing.rows[0].id
  }

  const created = await client.query<{ id: string }>(
    `INSERT INTO assessment_discovery_items
      (organisation_id, assessment_id, template_id, kind, function_id, role_id, name,
       description, pattern, suggested_question, opportunity_type, status, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'selected', $12, $12)
     RETURNING id`,
    [
      args.organisationId,
      args.assessmentId,
      item.templateId,
      item.kind,
      item.functionId,
      item.roleId,
      item.name,
      item.description,
      item.pattern,
      item.suggestedQuestion,
      item.opportunityType,
      args.userId,
    ],
  )
  return created.rows[0].id
}

export async function applyProcessPackBlueprintItem(
  client: Pick<PoolClient, 'query'>,
  args: {
    organisationId: string
    assessmentId: string
    userId: string
    proposal: { proposedChanges: Record<string, unknown> }
  },
) {
  const pack = args.proposal.proposedChanges as unknown as BlueprintProcessPackTemplate
  if (!pack.functionName || !pack.processName || !Array.isArray(pack.activities)) {
    throw new AppError(400, 'invalid_blueprint', 'Process pack blueprint item is incomplete.')
  }

  const functionResult = await client.query<{ id: string }>(
    `SELECT id
     FROM knowledge_items
     WHERE organisation_id = $1 AND kind = 'function' AND status = 'active'
       AND lower(name) = lower($2)
     FOR UPDATE`,
    [args.organisationId, pack.functionName],
  )
  let functionId = functionResult.rows[0]?.id
  if (!functionId) {
    const created = await client.query<{ id: string }>(
      `INSERT INTO knowledge_items
        (organisation_id, kind, name, description, metadata, created_by, updated_by)
       VALUES ($1, 'function', $2, $3, '{}'::jsonb, $4, $4)
       RETURNING id`,
      [args.organisationId, pack.functionName, pack.functionDescription, args.userId],
    )
    functionId = created.rows[0].id
  }

  await client.query(
    `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
    [`${args.organisationId}:${functionId}:${pack.processName.toLowerCase()}`],
  )

  const processResult = await client.query<{ id: string }>(
    `SELECT id
     FROM knowledge_items
     WHERE organisation_id = $1 AND parent_id = $2 AND kind = 'process'
       AND status = 'active' AND lower(name) = lower($3)
     FOR UPDATE`,
    [args.organisationId, functionId, pack.processName],
  )
  let processId = processResult.rows[0]?.id
  if (!processId) {
    const created = await client.query<{ id: string }>(
      `INSERT INTO knowledge_items
        (organisation_id, parent_id, kind, name, description, metadata, created_by, updated_by)
       VALUES ($1, $2, 'process', $3, $4, $5::jsonb, $6, $6)
       RETURNING id`,
      [
        args.organisationId,
        functionId,
        pack.processName,
        pack.processDescription,
        JSON.stringify({
          systems: pack.systems,
          controls: pack.controls,
          evidencePrompts: pack.evidencePrompts,
          source: 'launch_blueprint',
        }),
        args.userId,
      ],
    )
    processId = created.rows[0].id
  }

  const existingActivities = await client.query<{ id: string; name: string; sortOrder: number }>(
    `SELECT id, name, sort_order AS "sortOrder"
     FROM knowledge_items
     WHERE organisation_id = $1 AND parent_id = $2 AND kind = 'activity'
       AND status = 'active' ORDER BY sort_order, created_at, id`,
    [args.organisationId, processId],
  )
  const existingByName = new Map(existingActivities.rows.map((row) => [row.name.trim().toLowerCase(), row.id]))
  const activityIds = [...existingActivities.rows.map((row) => row.id)]
  const plan = planStarterPackActivities(pack.activities, existingActivities.rows)
  for (const activity of plan.toCreate) {
    const key = activity.name.trim().toLowerCase()
    const created = await client.query<{ id: string }>(
      `INSERT INTO knowledge_items
        (organisation_id, parent_id, kind, name, description, sort_order, created_by, updated_by)
       VALUES ($1, $2, 'activity', $3, $4, $5, $6, $6)
       RETURNING id`,
      [args.organisationId, processId, activity.name, activity.description ?? '', activity.sortOrder, args.userId],
    )
    activityIds.push(created.rows[0].id)
    existingByName.set(key, created.rows[0].id)
  }

  for (const knowledgeItemId of [processId, ...activityIds]) {
    await client.query(
      `INSERT INTO assessment_knowledge_items
        (organisation_id, assessment_id, knowledge_item_id, created_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (assessment_id, knowledge_item_id) DO NOTHING`,
      [args.organisationId, args.assessmentId, knowledgeItemId, args.userId],
    )
  }

  if (pack.evidencePrompts[0]) {
    await client.query(
      `INSERT INTO assessment_validation_records
        (organisation_id, assessment_id, knowledge_item_id, subject_type, question, response,
         outcome, evidence_type, source_reference, confidence, provenance, status, created_by, updated_by)
       SELECT $1, $2, $3, 'process', $4, $5, 'review', 'assumption', $6,
              'unverified', 'assumption', 'open', $7, $7
       WHERE NOT EXISTS (
         SELECT 1 FROM assessment_validation_records
         WHERE organisation_id = $1 AND assessment_id = $2 AND knowledge_item_id = $3
           AND subject_type = 'process'
       )`,
      [
        args.organisationId,
        args.assessmentId,
        processId,
        pack.evidencePrompts[0],
        `Launch blueprint starter route for ${pack.processName}; confirm with the process owner.`,
        `Launch blueprint: ${pack.processName}`,
        args.userId,
      ],
    )
  }

  for (const activity of pack.activities) {
    const activityId = existingByName.get(activity.name.trim().toLowerCase())
    if (!activityId) continue
    await client.query(
      `INSERT INTO assessment_validation_records
        (organisation_id, assessment_id, knowledge_item_id, subject_type, question, response,
         outcome, evidence_type, source_reference, confidence, provenance, status, created_by, updated_by)
       SELECT $1, $2, $3, 'activity', $4, $5, 'review', 'assumption', $6,
              'unverified', 'assumption', 'open', $7, $7
       WHERE NOT EXISTS (
         SELECT 1 FROM assessment_validation_records
         WHERE organisation_id = $1 AND assessment_id = $2 AND knowledge_item_id = $3
           AND subject_type = 'activity'
       )`,
      [
        args.organisationId,
        args.assessmentId,
        activityId,
        `Confirm how "${activity.name}" is performed and what evidence supports it.`,
        `Launch blueprint starter activity for ${activity.name}; confirm with the process owner.`,
        `Launch blueprint: ${activity.name}`,
        args.userId,
      ],
    )
  }

  return processId
}
