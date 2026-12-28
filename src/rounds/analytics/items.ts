import { outcome, partialFraction } from '../../core/scoring'
import type { Question } from '../../core/types'
import type { Round } from '../model'
import { natural, pairedCorrelation, type Candidate } from './cohort'

export const modes: Record<Question['mode'], string> = {
  one: 'Single choice',
  all: 'Multiple choice',
  integer: 'Integer',
  written: 'Written',
}

export type Item = {
  number: number
  mode: Question['mode']
  voided?: Question['voided']
  count: number
  mean: number | null
  maximum: number
  full: number
  partial: number
  writtenZeros: number
  blanks: number
  discrimination: number | null
}
export const average = (n: number, d: number) => (d ? n / d : null)

/** Exclude a partial script altogether. Counting its answered questions
 * alongside complete scripts would vary the denominator between items. */
export function roundItems(round: Round, rows: Candidate[]): Item[] {
  if (round.totalOnly) return []
  const complete = rows.filter((r) => r.later !== undefined)
  return round.questions.map((q, index) => {
    const marks: number[] = [],
      rest: number[] = []
    let full = 0,
      partial = 0,
      writtenZeros = 0,
      blanks = 0,
      total = 0
    for (const row of complete) {
      const result = row.later!
      const mark = result.marks[index],
        value = row.entry.answers[index]!
      total += mark
      if (q.voided) continue
      if (value === '') blanks++
      else if (q.mode === 'written' ? mark === q.right : outcome(q, value) === 'correct') full++
      else if (partialFraction(q, value) > 0) partial++
      else if (q.mode === 'written' && mark === 0) writtenZeros++
      marks.push(mark)
      // Round scores are the sum of awarded marks. Round away binary noise
      // before checking for a constant total on the other questions.
      rest.push(+(result.score - mark).toFixed(4))
    }
    return {
      number: index + 1,
      mode: q.mode,
      voided: q.voided,
      count: complete.length,
      mean: average(total, complete.length),
      maximum:
        q.voided === 'drop' ? 0 : q.voided === 'credit' ? q.right : Math.max(q.right, q.wrong, q.blank),
      full,
      partial,
      writtenZeros,
      blanks,
      discrimination: pairedCorrelation(marks, rest),
    }
  })
}

export type ResponseBin = { answer: string; label: string; points: number; rows: Candidate[] }
/** Local drill-down only. The aggregate export never gets answer values. */
export function responseBins(rows: Candidate[], item: Item): ResponseBin[] {
  if (item.voided) return []
  const map = new Map<string, ResponseBin>()
  for (const r of rows) {
    if (!r.later) continue
    const answer = r.entry.answers[item.number - 1]!
    let bin = map.get(answer)
    if (!bin) {
      const label =
        answer === ''
          ? 'Blank'
          : item.mode === 'written'
            ? answer + (Number(answer) === 1 ? ' mark' : ' marks')
            : answer
      bin = { answer, label, points: r.later.marks[item.number - 1], rows: [] }
      map.set(answer, bin)
    }
    bin.rows.push(r)
  }
  return [...map.values()].sort((a, b) => {
    if (a.answer === '') return 1
    if (b.answer === '') return -1
    if (item.mode === 'written') return b.points - a.points
    return b.rows.length - a.rows.length || natural.compare(a.answer, b.answer)
  })
}
