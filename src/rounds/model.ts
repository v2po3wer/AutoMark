/**
 * A follow-on belongs to the competition, not to its current rank order.
 * Every entry refers to the original script ID. A short, never reused number
 * is issued within each round for the optical scanner and marksheet.
 */
import { proofSchema } from '../learning/schema'
import { z } from 'zod'
import type { Question } from '../core/types'
import { questionPoints, total } from '../core/scoring'
import { validKey, validResponse } from '../core/response'

const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((v) => !['prototype', 'constructor', '__proto__'].includes(v))
const code = z.string().regex(/^[1-9][0-9]{0,5}$/)
const short = z.string().trim().min(1).max(120)
const points = z
  .number()
  .gte(-10000)
  .lte(10000)
  .refine((n) => Math.abs(Math.round(n * 10000) - n * 10000) < 1e-6, 'Use up to four decimal places.')
const question = z.object({
  mode: z.enum(['one', 'all', 'written', 'integer']),
  correct: z.string().max(10),
  right: points,
  wrong: points,
  blank: points,
  partial: z.enum(['subset', 'balanced']).optional(),
  voided: z.enum(['credit', 'drop']).optional(),
  integerDigits: z.number().int().min(1).max(9).optional(),
  integerSigned: z.boolean().optional(),
  integerGrid: z.boolean().optional(),
})

/** A shortcut used to select entrants. Manual changes always take precedence. */
export const selectionSchema = z
  .object({
    kind: z.enum(['all', 'manual', 'invite', 'rank', 'minimum']),
    paperId: id.optional(),
    inviteId: id.optional(),
    cut: z.number().optional(),
  })
  .refine((v) => v.kind !== 'invite' || !!v.inviteId, 'Choose an invitation.')
  .refine(
    (v) =>
      v.kind !== 'rank' ||
      (v.cut !== undefined && Number.isSafeInteger(v.cut) && v.cut > 0 && v.cut <= 20000),
    'Use a whole rank from 1 to 20,000.'
  )
  .refine((v) => v.kind !== 'minimum' || v.cut !== undefined, 'Choose a minimum mark.')
export type Selection = z.infer<typeof selectionSchema>

const source = z
  .object({
    paperId: id,
    code: code.or(z.literal('')),
    score: z.number(),
    maximum: z.number(),
    rank: z.number().int().positive().max(20000),
    size: z.number().int().positive().max(20000),
    invited: z.boolean(),
  })
  .refine((v) => v.rank <= v.size, 'Invalid source rank.')
export type RoundSource = z.infer<typeof source>

const cell = z.string().max(10).nullable()
const notes = z.string().max(500)
const status = z.enum(['pending', 'present', 'absent', 'withdrawn'])
const response = z.object({
  status,
  answers: z.array(cell).min(1).max(100),
  notes,
})
export type Response = z.infer<typeof response>
export type EntryStatus = Response['status']
export const entryLabels: Record<EntryStatus, string> = {
  pending: 'Awaiting marks',
  present: 'Present',
  absent: 'Absent',
  withdrawn: 'Withdrawn',
}

const entry = response.extend({
  scriptId: id,
  name: z.string().min(1).max(500),
  code,
  source,
})
export type RoundEntry = z.infer<typeof entry>

// Audit changes are bounded and contain no scans or email addresses. Keys and
// membership edits are audit boundaries, never silently reverted with marks.
const change = z.object({ scriptId: id, before: response, after: response })
export type MarkChange = z.infer<typeof change>
const event = z.object({
  at: z.iso.datetime(),
  kind: z.enum(['create', 'enrol', 'edit', 'mark', 'csv', 'scan', 'confirm', 'reopen', 'undo', 'reconcile']),
  message: z.string().min(1).max(500),
  changed: z.number().int().min(0).max(20000).optional(),
  changes: z.array(change).max(20000).optional(),
})
export type RoundEvent = z.infer<typeof event>

const roundObject = z.object({
  proof: proofSchema.optional(),
  id,
  title: short,
  date: z.literal('').or(z.iso.date()),
  sourceId: id.optional(),
  selection: selectionSchema,
  // Freeze the eligible pool as well as the actual register. An intentional
  // selection of, say, 5 of 10 invitees should never cause a false alert.
  eligibleIds: z.array(id).max(20000),
  options: z.number().int().min(2).max(10),
  questions: z.array(question).min(1).max(100),
  totalOnly: z.boolean().optional(),
  entries: z.array(entry).min(1).max(20000),
  confirmedAt: z.iso.datetime().optional(),
  history: z.array(event).max(500),
})
export type Round = z.infer<typeof roundObject>
export type RoundDefinition = Pick<Round, 'title' | 'date' | 'options' | 'questions' | 'totalOnly'>

export function complete(entry: Response) {
  return entry.status === 'present' && entry.answers.every((a) => a !== null)
}
export function unresolved(entry: Response) {
  return entry.status === 'pending' || (entry.status === 'present' && !complete(entry))
}
export function entryState(entry: Response) {
  return complete(entry) ? 'Marked' : entry.status === 'present' ? 'Part marked' : entryLabels[entry.status]
}
export function roundMaximum(round: Pick<Round, 'questions'>) {
  return total(round.questions.map((q) => (q.voided === 'drop' ? 0 : q.right)))
}
export function roundFormat(round: Pick<Round, 'questions' | 'totalOnly'>) {
  if (round.totalOnly) return 'Written total'
  const types = new Set(round.questions.map((q) => (q.mode === 'all' ? 'one' : q.mode)))
  if (types.size > 1) return 'Mixed'
  if (types.has('written')) return 'Written'
  if (types.has('integer')) return 'Integer'
  return 'Multiple choice'
}
export function roundQuestionError(q: Question, options: number): string | undefined {
  const check = question.safeParse(q)
  if (!check.success) return 'Check the answer, mark values and integer settings.'
  if (q.right <= 0) return 'Enter a positive maximum.'
  if (q.wrong > q.right || q.blank > q.right) return 'A wrong or blank answer cannot exceed full credit.'
  if (q.mode === 'written' && (q.correct !== '' || q.blank !== 0 || q.wrong !== 0))
    return 'Enter only a maximum for human marking.'
  if (q.partial && q.mode !== 'all') return 'Partial credit requires a multiple-selection question.'
  if (
    q.mode !== 'integer' &&
    (q.integerDigits !== undefined || q.integerSigned !== undefined || q.integerGrid !== undefined)
  )
    return 'Digit settings require an integer question.'
  if (!validKey(q, options))
    return q.mode === 'integer'
      ? 'Enter a whole number within the selected digit and sign limits.'
      : 'Check the key against the available answer letters.'
}
export function definitionError(d: RoundDefinition): string | undefined {
  if (!short.safeParse(d.title).success) return 'Enter a round name of up to 120 characters.'
  if (d.date && !z.iso.date().safeParse(d.date).success) return 'Check the round date.'
  if (!Number.isInteger(d.options) || d.options < 2 || d.options > 10)
    return 'Choose between 2 and 10 options.'
  if (!d.questions.length || d.questions.length > 100) return 'Use between 1 and 100 questions.'
  if (d.totalOnly && (d.questions.length !== 1 || d.questions[0].mode !== 'written'))
    return 'A written total needs one maximum mark.'
  for (const [index, q] of d.questions.entries()) {
    const error = roundQuestionError(q, d.options)
    if (error) return (d.totalOnly ? 'Written total' : 'Q' + (index + 1)) + ' · ' + error
  }
  if (roundMaximum(d) <= 0) return 'At least one question must count towards the score.'
}
export function validEntry(row: Response, d: Pick<Round, 'questions' | 'options'>) {
  return (
    row.answers.length === d.questions.length &&
    row.answers.every(
      (a, i) => a === null || (row.status !== 'pending' && validResponse(d.questions[i], a, d.options))
    )
  )
}

const unique = (ids: string[]) => new Set(ids).size === ids.length
const roundSchema = roundObject.superRefine((r, c) => {
  function issue(message: string) {
    c.addIssue({ code: 'custom', message })
  }
  const error = definitionError(r)
  if (error) {
    issue(error)
    return
  }
  if (!unique(r.entries.map((e) => e.code)) || !unique(r.entries.map((e) => e.scriptId)))
    issue('Candidate numbers and original scripts must be unique within a round.')
  if (!unique(r.eligibleIds)) issue('Duplicate eligible script.')
  if (r.sourceId && (r.selection.kind === 'invite' || r.selection.paperId))
    issue('Only the opening stage has papers and invitation rules.')
  if (r.entries.some((e) => !validEntry(e, r))) issue('Check the number and values of the marks on each row.')
  if (r.confirmedAt && r.entries.some(unresolved)) issue('A confirmed round has unfinished marks.')
  const members = new Set(r.entries.map((e) => e.scriptId))
  if (
    r.history.some(
      (h) =>
        h.changes &&
        (h.changed !== h.changes.length ||
          !unique(h.changes.map((change) => change.scriptId)) ||
          h.changes.some(
            (change) =>
              !members.has(change.scriptId) ||
              change.before.answers.length !== r.questions.length ||
              change.after.answers.length !== r.questions.length
          ))
    )
  )
    issue('Mark history is inconsistent with the round register.')
})

export const progressionSchema = z
  .object({
    rounds: z.array(roundSchema).max(1000),
  })
  .superRefine((v, c) => {
    const earlier = new Map<string, Set<string>>()
    for (const [index, r] of v.rounds.entries()) {
      const src = r.sourceId ? earlier.get(r.sourceId) : undefined
      if (
        earlier.has(r.id) ||
        (r.sourceId &&
          (!src || r.entries.some((e) => !src.has(e.scriptId) || e.source.paperId !== r.sourceId)))
      ) {
        c.addIssue({
          code: 'custom',
          path: ['rounds', index],
          message: 'Each follow-on must have a distinct ID and refer to an earlier register.',
        })
        return
      }
      earlier.set(r.id, new Set(r.entries.map((e) => e.scriptId)))
    }
  })
export type Progression = z.infer<typeof progressionSchema>

export type RoundResult = {
  entry: RoundEntry
  marks: number[]
  score: number
  maximum: number
  rank: number
  size: number
}
export function scoreEntry(round: Pick<Round, 'questions'>, row: Response) {
  if (!complete(row)) return
  const marks = round.questions.map((q, i) => questionPoints(q, row.answers[i] ?? ''))
  return { marks, score: total(marks) }
}
/** Rank only complete candidates. Missing marks are never inferred as zero. */
export function standings(round: Round): RoundResult[] {
  const maximum = roundMaximum(round)
  const rows: RoundResult[] = []
  for (const entry of round.entries) {
    const scores = scoreEntry(round, entry)
    if (scores) rows.push({ entry, ...scores, maximum, rank: 0, size: 0 })
  }
  rows.sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.name.localeCompare(b.entry.name, 'en-GB') ||
      Number(a.entry.code) - Number(b.entry.code)
  )
  for (const [i, row] of rows.entries()) {
    row.size = rows.length
    row.rank = i > 0 && rows[i - 1].score === row.score ? rows[i - 1].rank : i + 1
  }
  return rows
}

// Child archives have an independent register. Preserve the links originally
// issued rather than trusting a later edit to a name or a candidate number.
export const roundLinkSchema = z
  .object({
    roundId: id,
    parentName: short,
    paperCode: z.string().regex(/^F[0-9a-f]{14}$/),
    participants: z
      .array(z.object({ code, scriptId: id }))
      .min(1)
      .max(20000),
  })
  .refine(
    (v) => unique(v.participants.map((c) => c.code)) && unique(v.participants.map((c) => c.scriptId)),
    'Duplicate candidate in scan links.'
  )
export type RoundLink = z.infer<typeof roundLinkSchema>
