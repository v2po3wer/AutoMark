import { z } from 'zod'

// Kept independent of the UI and the archive loader to allow both to validate
// review records. Never store candidate details or copies of the image here.
const index = z.number().int().min(0).max(99)
const answer = z
  .string()
  .max(10)
  .regex(/^(?:[A-J]*|-?\d{1,9}|\d{1,5}\.\d{1,4})$/)
export const reviewStateSchema = z.object({
  hold: z.enum(['later', 'rescan']).optional(),
  checked: z
    .array(index)
    .max(100)
    .refine((v) => new Set(v).size === v.length)
    .optional(),
  flags: z
    .array(z.object({ question: index, message: z.string().max(1000) }))
    .max(500)
    .optional(),
  changes: z
    .array(z.object({ question: index, at: z.iso.datetime(), before: answer, after: answer }))
    .max(200)
    .optional(),
})
export type ReviewState = z.infer<typeof reviewStateSchema>
export type Hold = NonNullable<ReviewState['hold']>
