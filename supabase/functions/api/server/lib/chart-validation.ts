import { compositionPlanSchema } from './composition-validation.ts'
import { capacityPlanSchema } from './capacity-validation.ts'
import { z } from 'zod'
import { maturityPlanSchema } from './maturity-validation.ts'
import type { ChartPlan } from './chart-contract.ts'

const chartPlanSchema: z.ZodType<ChartPlan> = z.strictObject({
  composition: compositionPlanSchema.optional(),
  capacity: capacityPlanSchema.optional(),
  realised: z.record(z.string().regex(/^[A-Z]{3}:\d{4} Q[1-4]$/),
    z.strictObject({ benefit: z.number().nonnegative().max(1e14), sourceId: z.uuid() })).optional(),
  effort: z.record(z.uuid(), z.number().min(0).max(1_000_000)).optional(),
  maturity: maturityPlanSchema.optional(),
})

export const chartPlanUpdate = z.strictObject({
  expectedVersion: z.int().nonnegative(),
  plan: chartPlanSchema,
})
