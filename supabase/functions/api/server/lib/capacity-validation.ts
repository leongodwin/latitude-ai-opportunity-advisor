import { z } from 'zod'

const month = z.string().regex(/^\d{4}-(0[1-9]|1[012])$/)
const days = z.number().min(0).max(1_000_000)
const label = z.string().trim().max(64).optional()
const assignment = z.strictObject({
  role: label, specialist: label,
  split: z.record(month, z.number().min(0).max(100)).optional(),
  standaloneDays: days.optional(),
})

export const capacityPlanSchema = z.strictObject({
  assignments: z.record(z.uuid(), assignment).optional(),
  availability: z.record(z.string().regex(/^role:.{1,128}$/u), z.record(month, days)).optional(),
})
