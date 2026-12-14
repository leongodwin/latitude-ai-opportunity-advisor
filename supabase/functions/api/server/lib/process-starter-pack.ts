export interface ProcessStarterPackActivityInput {
  name: string
  description?: string
}

export interface ProcessStarterPack {
  functionName: string
  functionDescription: string
  processName: string
  processDescription: string
  systems: string[]
  controls: string[]
  evidencePrompts: string[]
  activities: ProcessStarterPackActivityInput[]
}

/**
 * The first editable production route shown for a new assessment. Keep this
 * deliberately conservative: it is an assumption to validate, not a claim
 * about the organisation's actual operating model.
 */
export const defaultProcessStarterPack: ProcessStarterPack = {
  functionName: 'Finance',
  functionDescription: 'Financial control, planning, transactions and reporting.',
  processName: 'Accounts payable',
  processDescription: 'Receive, validate and approve supplier invoices.',
  systems: ['ERP / finance system', 'Shared invoice mailbox'],
  controls: [
    'Segregation of duties between requester and approver',
    'Approval threshold enforced before payment',
  ],
  evidencePrompts: [
    'What is the monthly invoice volume and exception rate?',
    'Who currently approves payments above the delegated limit?',
  ],
  activities: [
    {
      name: 'Receive and log invoices',
      description: 'Capture incoming supplier invoices from mailbox or portal.',
    },
    {
      name: 'Match to purchase order',
      description: 'Check invoice details against the purchase order and receipt.',
    },
    {
      name: 'Route for approval',
      description: 'Send discrepancies and sign-off requests to the right approver.',
    },
    {
      name: 'Authorize and disburse payment',
      description: 'Execute approved payment batches and issue remittance advice.',
    },
  ],
}

export interface ProcessStarterPackExistingActivity {
  id: string
  name: string
  sortOrder?: number
}

/**
 * Determines which activities from a process starter pack template still
 * need to be created under an existing (or newly created) process, matching
 * case-insensitively so applying the same starter pack twice never creates
 * duplicate activities.
 */
export function planStarterPackActivities(
  requested: ProcessStarterPackActivityInput[],
  existing: ProcessStarterPackExistingActivity[],
): { toCreate: Array<ProcessStarterPackActivityInput & { sortOrder: number }>; alreadyPresent: number } {
  const existingNames = new Set(existing.map((item) => item.name.trim().toLowerCase()))
  // A process can be shared across assessments. Respect its existing positions
  // and append genuinely new activities in the supplied business order.
  let position = existing.reduce((max, item) => Math.max(max, item.sortOrder ?? 0), 0)
  const toCreate: Array<ProcessStarterPackActivityInput & { sortOrder: number }> = []
  let alreadyPresent = 0
  const seen = new Set<string>()
  for (const activity of requested) {
    const key = activity.name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    if (existingNames.has(key)) {
      alreadyPresent += 1
      continue
    }
    toCreate.push({ ...activity, sortOrder: ++position })
  }
  return { toCreate, alreadyPresent }
}
