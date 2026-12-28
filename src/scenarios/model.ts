import { z } from 'zod'
import { validKey } from '../core/response'

// Scenarios are portable, typed edits to named targets. No candidate data,
// images, result snapshots, logos or copies of the rest of a preset are stored.
const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((value) => !['__proto__', 'constructor', 'prototype'].includes(value))
const points = z
  .number()
  .min(-10000)
  .max(10000)
  .refine((n) => Math.abs(n * 10000 - Math.round(n * 10000)) < 1e-6, 'Use up to four decimal places.')
const ordinal = z.number().int().min(1).max(100)
const questionValues = z.strictObject({
  correct: z.string().max(10),
  right: points,
  wrong: points,
  blank: points,
  partial: z.enum(['subset', 'balanced']).optional(),
  voided: z.enum(['drop', 'credit']).optional(),
})
const questionEdit = z
  .strictObject({
    kind: z.literal('question'),
    paperId: id,
    index: z.number().int().min(0).max(99),
    options: z.number().int().min(2).max(10),
    mode: z.enum(['one', 'all', 'integer', 'written']),
    integerDigits: z.number().int().min(1).max(9).optional(),
    integerSigned: z.boolean().optional(),
    before: questionValues,
    after: questionValues,
  })
  .refine(
    (edit) =>
      [edit.before, edit.after].every((change) =>
        validKey(
          {
            ...change,
            mode: edit.mode,
            integerDigits: edit.integerDigits,
            integerSigned: edit.integerSigned,
          },
          edit.options
        )
      ),
    'Check the answer key, marks and response type.'
  )
const scoring = z
  .strictObject({
    start: points,
    floor: points.nullable(),
    ceiling: points.nullable(),
    best: ordinal.nullable(),
    scale: z.number().positive().max(1000),
    rounding: z.enum(['none', 'up', 'down', 'nearest']),
    step: z.number().min(0.0001).max(10000),
  })
  .refine(
    (x) => x.floor === null || x.ceiling === null || x.floor <= x.ceiling,
    'The minimum total exceeds the maximum.'
  )
const scoringEdit = z.strictObject({
  kind: z.literal('scoring'),
  paperId: id,
  before: scoring,
  after: scoring,
})
const threshold = z
  .strictObject({ min: z.number(), max: z.number().nullable() })
  .refine(
    (limit) => limit.max === null || limit.max >= limit.min,
    'The upper limit is below the lower limit.'
  )
const thresholdEdit = z
  .strictObject({
    kind: z.literal('threshold'),
    group: z.enum(['awards', 'rounds']),
    ruleId: id,
    by: z.enum(['rank', 'score', 'percentile']),
    strictPercentile: z.boolean().optional(),
    before: threshold,
    after: threshold,
  })
  .refine(
    (e) =>
      (!e.strictPercentile || e.by === 'percentile') &&
      [e.before, e.after].every((v) => {
        if (e.by === 'rank')
          return Number.isInteger(v.min) && v.min >= 1 && (v.max === null || Number.isInteger(v.max))
        if (e.by === 'percentile') return v.min >= 0 && v.min <= 100 && (v.max === null || v.max <= 100)
        return true
      }),
    'Use whole ranks starting at 1 or percentiles between 0 and 100.'
  )
const tiebreak = z
  .strictObject({
    kind: z.enum([
      'last',
      'highest',
      'rarest',
      'range',
      'rangeMarks',
      'correct',
      'errors',
      'countback',
      'order',
    ]),
    from: ordinal,
    to: ordinal,
    paperId: id.optional(),
    order: z.array(ordinal).min(1).max(100).optional(),
  })
  .refine((r) => !['range', 'rangeMarks'].includes(r.kind) || r.from <= r.to, 'Check the question range.')
  .refine(
    (r) => r.kind !== 'order' || (!!r.order?.length && r.order.length === new Set(r.order).size),
    'Choose at least one priority question and use each number once.'
  )
const ties = z
  .strictObject({
    ties: z.enum(['share', 'all', 'first']),
    tieBreaks: z.array(tiebreak).max(20),
  })
  .refine(
    (settings) => settings.ties === 'share' || settings.tieBreaks.length > 0,
    'Add at least one tiebreak or share ranks.'
  )
const tieEdit = z.strictObject({ kind: z.literal('ties'), before: ties, after: ties })
export const editSchema = z.discriminatedUnion('kind', [questionEdit, scoringEdit, thresholdEdit, tieEdit])
export type Edit = z.infer<typeof editSchema>
export type QuestionValues = z.infer<typeof questionValues>
export type TieSettings = z.infer<typeof ties>
export type Threshold = z.infer<typeof threshold>
export function editKey(change: Edit) {
  switch (change.kind) {
    case 'question':
      return 'question/' + change.paperId + '/' + change.index
    case 'scoring':
      return 'scoring/' + change.paperId
    case 'threshold':
      return change.group + '/' + change.ruleId
    case 'ties':
      return 'ties'
  }
}
function distinct(values: string[]) {
  return new Set(values).size === values.length
}
export const editsSchema = z
  .array(editSchema)
  .max(10501)
  .refine((edits) => distinct(edits.map(editKey)), 'Each rule can appear only once in a scenario.')
export const scenarioName = z
  .string()
  .trim()
  .min(1, 'Name this scenario.')
  .max(80)
  .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), 'Use a single line for the name.')
const scenarioSchema = z.strictObject({
  id,
  name: scenarioName,
  updated: z.iso.datetime(),
  edits: editsSchema.refine((edits) => edits.length > 0, 'Add a rule change before saving.'),
})
export type Scenario = z.infer<typeof scenarioSchema>
export const scenarioLimit = 40
export const scenariosSchema = z
  .array(scenarioSchema)
  .max(scenarioLimit)
  .refine(
    (items) =>
      distinct(items.map((x) => x.id)) && distinct(items.map((x) => x.name.normalize('NFC').toLowerCase())),
    'Give each scenario a different name and ID.'
  )
