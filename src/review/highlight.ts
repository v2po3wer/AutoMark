import { outcome, partialFraction } from '../core/scoring'
import { validResponse } from '../core/response'

import type { Question } from '../core/types'

/** Return one symbol per printed row, including explicit sign and leading
 * zeroes on a signed digit grid. No unmarked cell should look like zero. */
export function gridSymbols(question: Question, response: string) {
  if (!response || question.mode !== 'integer' || !question.integerGrid || !/^-?\d+$/.test(response))
    return []
  const magnitude = response.replace(/^-/, '')
  const digits = question.integerDigits ?? 3
  if (magnitude.length > digits || (!question.integerSigned && response.startsWith('-'))) return []
  return [
    ...(question.integerSigned ? [response.startsWith('-') ? '-' : '+'] : []),
    ...magnitude.padStart(digits, '0'),
  ]
}

/** The showing of an answer key is an explicit opt-in. A pending decision
 * takes priority over marks and an invalid draft can never be scored. */
export function overlayMark(q: Question, value: string, options: number, pending: boolean, showKey: boolean) {
  if (pending || !validResponse(q, value, options)) return { state: 'uncertain', symbol: '?' }
  if (!showKey) return { state: 'selected', symbol: '' }
  if (q.voided) return { state: 'voided', symbol: q.voided === 'drop' ? '∅' : '+' }
  const status = outcome(q, value)
  if (status === 'blank') return { state: 'blank', symbol: '' }
  if (status === 'correct') return { state: 'correct', symbol: '✓' }
  if (partialFraction(q, value) > 0) return { state: 'partial', symbol: '~' }
  return { state: 'wrong', symbol: '×' }
}
