import { z } from 'zod'

export const tasks = [
  'key',
  'sheets',
  'scanner',
  'register',
  'collection',
  'awards',
  'documents',
  'backup',
] as const
export type Check = (typeof tasks)[number]

const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((key) => !['constructor', '__proto__', 'prototype'].includes(key))
const at = z.iso.datetime()
const stamp = z.string().regex(/^[0-9a-f]{16}$/)
const code = z.string().regex(/^[1-9][0-9]{0,5}$/)
const signOff = z.strictObject({ at, stamp })
const headcount = z.number().int().min(0).max(20000)
const perCent = z.number().int().min(1).max(100)
const answer = z.string().regex(/^(?:A?B?C?D?E?F?G?H?I?J?|0|-?[1-9][0-9]{0,8})$/)
const decision = z
  .strictObject({ index: z.number().int().min(0).max(99), read: answer, blind: answer.nullable() })
  .refine((d) => d.blind !== d.read, 'Matching answers cannot be recorded as differences.')
const receipt = z
  .strictObject({
    at,
    count: z.number().int().min(1).max(100),
    differences: z.array(decision).max(100),
  })
  .refine(
    (r) =>
      r.differences.length === new Set(r.differences.map((d) => d.index)).size &&
      r.differences.length <= r.count,
    'The same response was checked twice.'
  )
const draw = z
  .strictObject({
    scriptId: id,
    stamp,
    receipt: receipt.optional(),
    resolved: signOff.optional(),
  })
  .refine((d) => !d.resolved || !!d.receipt?.differences.length, 'Only a discrepancy can have a decision.')
const sampleInfo = {
  id,
  started: at,
  percent: perCent,
  eligible: headcount.min(1),
  paperId: id.optional(),
  paperCode: z.string().min(1).max(18).optional(),
}
const active = z
  .strictObject({
    ...sampleInfo,
    pool: stamp,
    draws: z.array(draw).min(1).max(20000),
  })
  .refine(
    (s) =>
      s.draws.length === Math.ceil((s.percent * s.eligible) / 100) &&
      new Set(s.draws.map((d) => d.scriptId)).size === s.draws.length,
    'Check the size and distinct scripts in the sample.'
  )
const archived = z
  .strictObject({
    ...sampleInfo,
    closed: at,
    changed: z.boolean(),
    checked: headcount,
    differences: headcount,
    mismatchCount: z.number().int().min(0).max(2000000),
    unclearCount: z.number().int().min(0).max(2000000),
    responses: z.number().int().min(0).max(2000000),
    retired: headcount,
  })
  .refine(
    (s) =>
      s.checked <= Math.ceil((s.percent * s.eligible) / 100) &&
      s.retired <= Math.ceil((s.percent * s.eligible) / 100) &&
      s.differences <= s.checked &&
      s.mismatchCount + s.unclearCount <= s.responses &&
      s.responses <= s.checked * 100 &&
      s.responses >= s.checked &&
      s.differences <= s.mismatchCount + s.unclearCount,
    'Check the saved second-marking counts.'
  )

export const verificationSchema = z.strictObject({
  checklist: z.partialRecord(z.enum(tasks), signOff).optional(),
  attendance: z.record(code, z.strictObject({ at, stamp, status: z.enum(['present', 'absent']) })).optional(),
  active: active.optional(),
  history: z.array(archived).max(100).optional(),
})
export type VerificationState = z.infer<typeof verificationSchema>
export type Draw = z.infer<typeof draw>
export type Receipt = z.infer<typeof receipt>
export type Sample = z.infer<typeof active>
export type SampleReport = z.infer<typeof archived>
export type Attendance = 'present' | 'absent'

export const countText = (n: number, one: string, many = one + 's') =>
  n.toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)

/** A compact change detector for ordinary edits. Never use as an integrity or identity proof.
 * Callers supply ordered tuples so an archive's property order cannot invalidate the check. */
export function revision(...values: unknown[]) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9
  for (const value of values) {
    const text = JSON.stringify(value) ?? 'undefined'
    a = Math.imul(a ^ text.length, 16777619)
    b = Math.imul(b ^ text.length, 2246822519)
    for (let i = 0; i < text.length; i++) {
      const n = text.charCodeAt(i)
      a = Math.imul(a ^ n, 16777619)
      b = Math.imul(b ^ n, 2246822519)
    }
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
}
