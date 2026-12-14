import { z } from 'zod'

const score = z.number().min(1).max(5).multipleOf(.5).optional()
const axis = z.strictObject({ aiMaturity: score, dataMaturity: score, automationMaturity: score, governanceMaturity: score })
const source = z.string().trim().max(240).optional()
// One atomic choice per cell. Pointers are resolved against live evidence, never trusted as scores.
const level = z.union([z.int().min(1).max(5), z.string().max(200)
  .regex(/^(?:source|response):[\w-]+:\d+:(?:[\w-]+:\d+:)?(?:explicit|inferred):[1-5]$/)]).optional()
const row = z.strictObject({
  data: level, skills: level, technology: level, governance: level, sponsorship: level, change: level, source,
})

export const maturityPlanSchema = z.strictObject({
  baseline: axis.optional(),
  target: axis.optional(),
  pilot: axis.optional(),
  source,
  readiness: z.record(z.string().regex(/^fn:.{1,500}$/u), row)
    .refine(rows => Object.keys(rows).length <= 500).optional(),
})
