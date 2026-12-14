import { z } from 'zod'

const percent = z.number().min(0).max(100).optional()
const amount = z.number().min(0).max(1e14).optional()
export const compositionPlanSchema = z.record(z.uuid(), z.strictObject({
  cashablePct: percent, marginPct: percent, avoidancePct: percent,
  extraMargin: amount, extraAvoidance: amount, sourceId: z.uuid().optional(),
}).refine(row => (row.cashablePct ?? 0) + (row.marginPct ?? 0) + (row.avoidancePct ?? 0) <= 100 + 1e-10,
  'Benefit shares cannot exceed 100%.'))
