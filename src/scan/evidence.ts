import { z } from 'zod'

/**
 * Compact measurements to display alongside a script, separate from the
 * stored provisional ink readings and the human's final answers. No pixel
 * data, names, answer keys or grades. Archived projects can omit this block.
 */
export const opticalSchema = z
  .object({
    /** Independent geometric reading, in question order. */
    answers: z.array(z.string().regex(/^(?:[A-J]{0,10}|-?\d{1,9})$/)).max(100),
    /** Effective sampling resolution of the raster supplied to registration. */
    resolution: z.number().int().min(1).max(100000),
    /** Count of questions whose bubble centres needed local correction. */
    aligned: z.number().int().min(0).max(100),
    /** Zero-based questions originally requiring an answer check. */
    caution: z.array(z.number().int().min(0).max(99)).max(100),
    /** Scan quality index out of 100, not a probability of correct reading. */
    quality: z.number().int().min(0).max(100),
  })
  .refine(
    (v) =>
      v.aligned <= v.answers.length &&
      new Set(v.caution).size === v.caution.length &&
      v.caution.every((i) => i < v.answers.length),
    'Scan measurements are inconsistent.'
  )
export type OpticalEvidence = z.infer<typeof opticalSchema>
