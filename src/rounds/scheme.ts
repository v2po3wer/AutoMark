import type { Question } from '../core/types'
import { normaliseResponse } from '../core/response'
import { definitionError, type RoundDefinition } from './model'

export const formats = {
  total: 'Written · total only',
  written: 'Written · per question',
  one: 'Multiple choice',
  integer: 'Integer answers',
  mixed: 'Mixed questions',
}
export type Format = keyof typeof formats
export type QuestionDraft = Omit<Question, 'right' | 'wrong' | 'blank'> & {
  right: string
  wrong: string
  blank: string
}
export type Configuration = {
  title: string
  date: string
  options: number
  mode: Format
  count: string
  points: string
}

export function draftQuestion(q: Question): QuestionDraft {
  return { ...q, right: String(q.right), wrong: String(q.wrong), blank: String(q.blank) }
}
export function freshQuestion(mode: Question['mode'], right: string): QuestionDraft {
  return {
    mode,
    correct: '',
    right,
    wrong: '0',
    blank: '0',
    ...(mode === 'integer' ? { integerDigits: 3, integerSigned: false, integerGrid: false } : {}),
  }
}
function mark(s: string): number {
  const value = s.trim()
  if (!/^[+-]?(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/.test(value) || Math.abs(Number(value)) > 10000)
    throw new Error('Enter a mark between −10,000 and 10,000 with up to four decimal places.')
  return Number(value)
}
export function initialQuestions(config: Configuration): QuestionDraft[] {
  const n = config.mode === 'total' ? 1 : Number(config.count)
  if (!Number.isInteger(n) || n < 1 || n > 100 || !/^[0-9]+$/.test(config.count))
    throw new Error('Choose between 1 and 100 questions.')
  const points = mark(config.points)
  if (points <= 0) throw new Error('Enter a positive maximum.')
  return Array.from({ length: n }, (_, i) => {
    const mode =
      config.mode === 'mixed'
        ? i === 1
          ? 'integer'
          : i === 2
            ? 'written'
            : 'one'
        : config.mode === 'total'
          ? 'written'
          : config.mode
    return freshQuestion(mode, String(points))
  })
}
export function draftOf(d: RoundDefinition): Configuration {
  const one = d.questions[0]
  const mode: Format = d.totalOnly
    ? 'total'
    : !d.questions.every((q) => q.mode === one.mode)
      ? 'mixed'
      : one.mode === 'all'
        ? 'one'
        : one.mode
  return {
    title: d.title,
    date: d.date,
    options: d.options,
    mode,
    count: String(d.questions.length),
    points: String(one.right),
  }
}
export function parseDefinition(c: Configuration, drafts: QuestionDraft[]): RoundDefinition {
  const questions = drafts.map((draft, i) => {
    try {
      const q: Question = {
        ...draft,
        right: mark(draft.right),
        blank: mark(draft.blank),
        wrong: mark(draft.wrong),
      }
      q.correct = normaliseResponse(q, q.correct)
      return q
    } catch (error) {
      throw new Error(
        'Q' + (i + 1) + ' · ' + (error instanceof Error ? error.message : 'Check the question.')
      )
    }
  })
  const d: RoundDefinition = {
    title: c.title.trim(),
    date: c.date,
    options: c.options,
    questions,
    totalOnly: c.mode === 'total',
  }
  const error = definitionError(d)
  if (error) throw new Error(error)
  return d
}
/** A compact letter string is only split for a purely single-answer key.
 * Mixed keys are pasted as one token per question, including written maxima. */
export function pasteKeys(rows: QuestionDraft[], content: string): QuestionDraft[] {
  const raw = content.trim()
  const tokens =
    rows.every((q) => q.mode === 'one') && /^[a-j]+$/i.test(raw) && raw.length === rows.length
      ? raw.split('')
      : raw.split(/[\s,;]+/)
  if (!raw || tokens.length !== rows.length)
    throw new Error('Paste exactly ' + rows.length + ' values in question order.')
  return rows.map((q, i) =>
    q.mode === 'written' ? { ...q, right: tokens[i] } : { ...q, correct: tokens[i].toUpperCase() }
  )
}
