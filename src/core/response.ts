import type { Question, Project, Preset, Script } from './types'

/** Letter sets have no order. Never run integers or awarded marks through this. */
export const normaliseAnswer = (value: string) =>
  [...new Set(value.toUpperCase().replace(/[\s,+|/]/g, ''))].sort().join('')

export const isNumeric = (q: Question) => q.mode === 'integer' || q.mode === 'written'

export const validMaximum = (n: number) =>
  Number.isFinite(n) && n >= 0.0001 && n <= 10000 && n === Number(n.toFixed(4))

const writtenNumber = /^(?:[0-9]{1,5}(?:\.[0-9]{1,4})?|\.[0-9]{1,4})$/

/** Zero is an invalid maximum, so the editor can keep an unfinished input
 * visible and block saving without clamping to a different valid number. */
export function maximumDraft(raw: string) {
  const text = raw.trim()
  return writtenNumber.test(text) && validMaximum(Number(text)) ? Number(text) : 0
}

export function responseLabel(q: Question) {
  switch (q.mode) {
    case 'written':
      return 'Written marks'
    case 'integer':
      return 'Integer'
    case 'all':
      return 'All'
    case 'one':
      return q.correct.length > 1 ? 'Any of' : 'One'
  }
}

export function responseHint(q: Question) {
  if (q.mode === 'written') return 'Mark from 0 to ' + q.right + ', up to four decimal places'
  if (q.mode === 'integer') {
    const digits = q.integerDigits ?? 3
    if (!Number.isInteger(digits) || digits < 1 || digits > 9) return 'Choose between one and nine digits'
    const max = '9'.repeat(digits)
    return 'Whole number from ' + (q.integerSigned ? '−' + max : '0') + ' to ' + max
  }
  return q.mode === 'all' ? 'Select every correct answer' : 'Select one answer'
}

/** Convert a complete transcription or key field to the value stored in a project.
 * A blank is distinct from an explicit zero. Reject exponent notation, grouping
 * commas and excess precision before converting to Number, without rounding. */
export function normaliseResponse(q: Question, value: string): string {
  const raw = value.trim()
  if (!raw) return ''
  if (q.mode === 'integer') {
    const width = q.integerDigits ?? 3
    const match = /^([+−-]?)([0-9]{1,9})$/.exec(raw)
    if (
      !match ||
      !Number.isInteger(width) ||
      width < 1 ||
      width > 9 ||
      match[2].length > width ||
      (!q.integerSigned && /[−-]/.test(match[1]))
    )
      throw new Error(responseHint(q) + '.')
    return String(Number(raw.replace('−', '-')))
  }
  if (q.mode === 'written') {
    if (!writtenNumber.test(raw) || !validMaximum(q.right) || Number(raw) > q.right)
      throw new Error(responseHint(q) + '.')
    return String(Number(raw))
  }
  if (!/^[a-j](?:(?:\s*[,|+/]\s*|\s*)[a-j])*$/i.test(raw))
    throw new Error('Use answer letters between A and J.')
  const letters = normaliseAnswer(raw)
  if (raw.replace(/[\s,+|/]/g, '').length !== letters.length) throw new Error('Use each letter only once.')
  return letters
}

/** Archive checks are strict. An import must not silently change any answer.
 * Multiple selections remain representable on single-choice questions, so an
 * ambiguous mark can be reviewed before scoring. */
export function validResponse(q: Question, value: string, options: number) {
  if (typeof value !== 'string' || value.length > 10) return false
  if (value === '') return true
  if (isNumeric(q)) {
    try {
      return value === normaliseResponse(q, value)
    } catch {
      return false
    }
  }
  if (!Number.isInteger(options) || options < 2 || options > 10) return false
  let previous = 64
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= previous || code >= 65 + options) return false
    previous = code
  }
  return true
}

export function validKey(q: Question, options: number) {
  if (
    q.mode !== 'integer' &&
    (q.integerDigits !== undefined || q.integerSigned !== undefined || q.integerGrid !== undefined)
  )
    return false
  if (isNumeric(q) && q.partial !== undefined) return false
  if (q.mode === 'written') {
    return q.correct === '' && validMaximum(q.right) && q.wrong === 0 && q.blank === 0
  }
  return q.correct !== '' && validResponse(q, q.correct, options)
}

/** Switch response type on a draft. Drop incompatible settings deliberately,
 * retaining the marks where possible and the cancellation policy in all cases. */
export function changeResponseMode(q: Question, mode: Question['mode']): Question {
  if (q.mode === mode) return q
  const { partial, integerDigits, integerSigned, integerGrid, ...base } = q
  if (mode === 'written')
    return { ...base, mode, correct: '', right: q.right > 0 ? q.right : 1, wrong: 0, blank: 0 }
  if (mode === 'integer') return { ...base, mode, correct: '0' }
  return { ...base, mode, correct: isNumeric(q) ? 'A' : q.correct }
}

/** Changing how a response is interpreted can invalidate an earlier decision.
 * Reopening an unanswered, cancelled question also needs a fresh check. Never
 * infer an intentional blank from the absence of a required transcription. */
export function updateConflicts(p: Pick<Project, 'preset' | 'scripts'>, clean: Preset): Script[] {
  const before = new Map(p.preset.papers.map((paper) => [paper.id, paper]))
  const changed = new Map<string, { q: Question; i: number; restored: boolean }[]>()
  for (const paper of clean.papers) {
    const original = before.get(paper.id)
    if (!original) continue
    const indices = paper.questions.flatMap((q, i) => {
      const prev = original.questions[i]
      if (!prev || q.voided) return []
      return prev.voided || (q.mode === 'one' && prev.mode === 'all')
        ? [{ q, i, restored: !!prev.voided }]
        : []
    })
    if (indices.length) changed.set(paper.id, indices)
  }
  if (!changed.size) return p.scripts
  return p.scripts.map((s) => {
    const indices = changed.get(s.paperId)
    if (!indices || s.status === 'excluded' || s.absent) return s
    const reopened = new Set<number>()
    const unmarked = new Set(s.unmarked)
    const issues = [...s.issues]
    for (const { q, i, restored } of indices) {
      const value = s.answers[i]
      if (value === undefined) continue
      const multiple = q.mode === 'one' && value.length > 1
      const flagged = s.issues.some((issue) => issue.kind === 'answer' && issue.question === i)
      const missing = s.manual
        ? value === ''
        : !s.review?.checked?.includes(i) && (flagged || (isNumeric(q) && !q.integerGrid))
      if (!multiple && !(restored && missing)) continue
      reopened.add(i)
      if (s.manual && missing) unmarked.add(i)
      const reason = multiple
        ? 'Multiple responses under the updated one-answer rule.'
        : 'Question reinstated. Check this response or confirm a blank.'
      const message = 'Q' + (i + 1) + ' · ' + reason
      if (!flagged) issues.push({ kind: 'answer', question: i, message })
    }
    if (!reopened.size) return s
    if (issues.length > 500)
      throw new Error('Resolve outstanding issues on page ' + s.page + ' before changing these rules.')
    const flagged: Script = { ...s, status: 'pending', issues }
    if (s.review?.checked)
      flagged.review = { ...s.review, checked: s.review.checked.filter((i) => !reopened.has(i)) }
    if (s.manual && unmarked.size) flagged.unmarked = Array.from(unmarked).sort((a, b) => a - b)
    return flagged
  })
}

/** A scoring change must not strand a manual mark above the new maximum.
 * Retain marks for pending, excluded and voided answers so they remain recoverable. */
export function writtenConflict(project: Pick<Project, 'scripts'>, preset: Pick<Preset, 'papers'>): string {
  const written = new Map(
    preset.papers.map((paper) => [
      paper.id,
      paper.questions.flatMap((q, index) =>
        q.mode === 'written' ? [{ index, question: q, code: paper.code }] : []
      ),
    ])
  )
  for (const script of project.scripts) {
    const questions = written.get(script.paperId)
    if (!questions?.length) continue
    for (const { index, question, code } of questions) {
      const award = script.answers[index]
      if (award && Number(award) > question.right)
        return (
          code +
          ' · Q' +
          (index + 1) +
          ' already has a mark of ' +
          award +
          '. Raise the maximum or correct the recorded mark first.'
        )
    }
  }
  return ''
}
