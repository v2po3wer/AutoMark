import { assess, ordinaryMatch, ruleCaption, strictPercentile, withAwards } from '../awards/policy'
import type {
  Paper,
  Preset,
  Project,
  Question,
  Result,
  Rule,
  Script,
  TieBreak,
  Scoring,
  Adjustment,
} from './types'

import { normaliseAnswer, normaliseResponse } from './response'
export { normaliseAnswer }
export const letters = (n: number) => 'ABCDEFGHIJ'.slice(0, n).split('')
export const numberText = (n: number) => Number(n.toFixed(4)).toString()
export function outcome(q: Question, answer: string): 'correct' | 'wrong' | 'blank' {
  if (!answer) return 'blank'
  if (q.mode === 'integer' || q.mode === 'written') {
    const value = normaliseResponse(q, answer)
    if (!value) return 'blank'
    // Correctness and correct-count tiebreaks use full credit. Partial marks
    // still contribute their exact value to the score and marks tiebreaks.
    return value === (q.mode === 'written' ? String(q.right) : q.correct) ? 'correct' : 'wrong'
  }
  if (q.mode === 'one') return answer.length === 1 && q.correct.includes(answer) ? 'correct' : 'wrong'
  return normaliseAnswer(answer) === normaliseAnswer(q.correct) ? 'correct' : 'wrong'
}
function partialUnits(q: Question, answer: string) {
  const choices = normaliseAnswer(answer)
  const hits = [...choices].filter((c) => q.correct.includes(c)).length
  const extras = choices.length - hits
  if (!hits || (extras && q.partial === 'subset')) return 0
  // Each extra selection cancels one correct selection under balanced credit.
  return Math.max(0, hits - (q.partial === 'balanced' ? extras : 0))
}
/** The fraction earned on a partly correct answer, independent of the points
 * for an error or blank. Full, zero, skipped and cancelled answers return 0. */
export function partialFraction(q: Question, answer: string) {
  if (!answer || q.voided) return 0
  if (q.mode === 'written') {
    const mark = Number(normaliseResponse(q, answer))
    return mark > 0 && mark < q.right ? mark / q.right : 0
  }
  if (q.mode !== 'all' || !q.partial) return 0
  const units = partialUnits(q, answer)
  return units > 0 && units < q.correct.length ? units / q.correct.length : 0
}
export function questionPoints(q: Question, answer: string) {
  if (q.voided) return q.voided === 'drop' ? 0 : q.right
  if (q.mode === 'written') return Number(normaliseResponse(q, answer) || 0)
  const state = outcome(q, answer)
  if (state === 'blank') return q.blank
  if (state === 'correct') return q.right
  if (q.mode === 'all' && q.partial) {
    const count = partialUnits(q, answer)
    if (count <= 0) return q.wrong
    return Number((q.blank + ((q.right - q.blank) * count) / q.correct.length).toFixed(4))
  }
  return q.wrong
}
export function total(values: number[]) {
  // Scores are stored to at most four places. Avoid 0.1+0.2 changing a rank.
  return values.reduce((n, x) => n + Math.round(x * 10000), 0) / 10000
}
export const standardScoring: Scoring = {
  start: 0,
  floor: null,
  ceiling: null,
  best: null,
  scale: 1,
  rounding: 'none',
  step: 1,
}
function signed(n: number) {
  return (n > 0 ? '+' : '') + numberText(n)
}
export function scoringSummary(paper: Paper) {
  const s = paper.scoring || standardScoring
  return [
    s.start ? 'Start ' + signed(s.start) : '',
    s.best ? 'Best ' + s.best : '',
    s.scale !== 1 ? '×' + s.scale : '',
    s.rounding !== 'none'
      ? ({ nearest: 'Nearest ', up: 'Up to ', down: 'Down to ' } as const)[s.rounding] + s.step
      : '',
    s.floor !== null ? 'Min ' + s.floor : '',
    s.ceiling !== null ? 'Max ' + s.ceiling : '',
    paper.questions.some((q) => q.mode === 'all' && q.partial) ? 'Partial credit' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function finalise(paper: Paper, marks: number[]) {
  const s = paper.scoring || standardScoring
  const adjustments: Adjustment[] = []
  let score = total(marks)
  function apply(label: string, next: number) {
    const points = total([next, -score])
    if (points) adjustments.push({ label, points })
    score = total([next])
  }
  if (s.best !== null) {
    const included = marks
      .filter((_, i) => paper.questions[i].voided !== 'drop')
      .sort((a, b) => b - a)
      .slice(0, s.best)
    apply('Best ' + s.best + ' questions', total(included))
  }
  if (s.start) apply('Starting points', score + s.start)
  if (s.scale !== 1) apply('Scale ×' + numberText(s.scale), score * s.scale)
  if (s.rounding !== 'none') {
    const steps = Number((score / s.step).toFixed(8))
    const units =
      s.rounding === 'up'
        ? Math.ceil(steps)
        : s.rounding === 'down'
          ? Math.floor(steps)
          : Math.sign(steps) * Math.round(Math.abs(steps))
    apply('Rounding', units * s.step)
  }
  if (s.floor !== null && score < s.floor) apply('Minimum total', s.floor)
  if (s.ceiling !== null && score > s.ceiling) apply('Maximum total', s.ceiling)
  return { score, adjustments }
}
export const maxScore = (paper: Paper) =>
  finalise(
    paper,
    paper.questions.map((q) => (q.voided ? questionPoints(q, '') : Math.max(q.right, q.wrong, q.blank)))
  ).score
export function studentName(paper: Paper | undefined, script: Script) {
  const field = paper?.fields.find((f) => f.role === 'name')
  return (
    (field && script.fields[field.id]?.trim()) ||
    script.registerName ||
    (script.studentCode ? 'Pupil ' + script.studentCode : 'Script ' + script.id.slice(0, 6).toUpperCase())
  )
}
/** Pass the complete ranked paper when group scores or local ranks apply. */
export function eligible(rule: Rule, row: Result, cohort?: Result[]) {
  if (!rule.policy) return ordinaryMatch(rule, row)
  if (!cohort) throw new Error('Check this rule against the full ranked paper.')
  return assess(rule, cohort).get(row.script.id)?.matches ?? false
}
export function scoreOne(paper: Paper, script: Script): Result {
  const marks = paper.questions.map((q, i) => questionPoints(q, script.answers[i] || ''))
  const correct = paper.questions.filter(
    (q, i) => !q.voided && outcome(q, script.answers[i] || '') === 'correct'
  ).length
  const blank = paper.questions.filter((q, i) => !q.voided && !script.answers[i]).length
  return {
    paper,
    script,
    student: studentName(paper, script),
    marks,
    ...finalise(paper, marks),
    maximum: maxScore(paper),
    correct,
    blank,
    wrong: paper.questions.filter((q) => !q.voided).length - correct - blank,
    rank: 1,
    size: 1,
    percentile: 100,
    invites: [],
  }
}
export function tieLabel(rule: TieBreak) {
  switch (rule.kind) {
    case 'highest':
      return 'Highest question number solved'
    case 'rarest':
      return 'Fewest solvers of a question solved'
    case 'last':
      return 'Correct in final ' + rule.to
    case 'range':
      return 'Correct in Q' + rule.from + '–' + rule.to
    case 'rangeMarks':
      return 'Marks in Q' + rule.from + '–' + rule.to
    case 'order':
      return 'Question priority'
    case 'correct':
      return 'Most correct answers'
    case 'errors':
      return 'Fewest wrong answers'
    case 'countback':
      return 'Marks from last question to first'
  }
}
function compareVectors(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]
  return 0
}
/** Evaluate within each paper, before any UI filters. Equal vectors share ranks. */
function tieComparator(preset: Preset, rows: Result[]) {
  const rules = preset.tieBreaks?.filter((rule) => !rule.paperId || rule.paperId === rows[0]?.paper.id) ?? []
  if (!rows.length || preset.ties === 'share' || !rules.length)
    return (a: Result, b: Result) => b.score - a.score
  const best = Math.max(...rows.map((r) => r.score))
  const scores = new Map<Result, number[]>()
  const solved = rows.map((r) =>
    r.paper.questions.map((q, i) => !q.voided && outcome(q, r.script.answers[i] || '') === 'correct')
  )
  const frequencies = solved[0].map((_, i) => solved.filter((item) => item[i]).length)
  const totals = new Map<number, number>()
  for (const row of rows) totals.set(row.score, (totals.get(row.score) || 0) + 1)
  for (const [index, row] of rows.entries()) {
    if ((preset.ties === 'first' && row.score !== best) || totals.get(row.score) === 1) continue
    const hits = solved[index]
    const notes: string[] = []
    const vector: number[] = []
    for (const rule of rules) {
      let value: number
      switch (rule.kind) {
        case 'highest':
          value = hits.lastIndexOf(true) + 1
          break
        case 'rarest':
          value = -Math.min(rows.length + 1, ...frequencies.filter((_, i) => hits[i]))
          break
        case 'last':
          value = hits.slice(-rule.to).filter(Boolean).length
          break
        case 'range':
          value = hits.slice(rule.from - 1, rule.to).filter(Boolean).length
          break
        case 'rangeMarks':
          value = total(row.marks.slice(rule.from - 1, rule.to))
          break
        case 'order': {
          const ordered = (rule.order ?? []).filter(
            (n) => n <= hits.length && !row.paper.questions[n - 1].voided
          )
          vector.push(...ordered.map((n) => Number(hits[n - 1])))
          notes.push(
            tieLabel(rule) +
              ' · ' +
              (ordered.map((n) => 'Q' + n + (hits[n - 1] ? ' ✓' : ' –')).join(', ') || 'none on paper')
          )
          continue
        }
        case 'correct':
          value = row.correct
          break
        case 'errors':
          value = -row.wrong
          break
        case 'countback':
          vector.push(...[...row.marks].reverse())
          notes.push(tieLabel(rule) + ' · ' + [...row.marks].reverse().join(' / '))
          continue
      }
      vector.push(value)
      notes.push(
        tieLabel(rule) +
          ' · ' +
          (rule.kind === 'rarest' && -value > rows.length
            ? 'none'
            : rule.kind === 'rangeMarks'
              ? numberText(value)
              : Math.abs(value))
      )
    }
    scores.set(row, vector)
    row.tieNotes = notes
  }
  return (a: Result, b: Result) =>
    b.score - a.score || compareVectors(scores.get(a) ?? [], scores.get(b) ?? [])
}
export function rankProject({ preset, scripts }: Pick<Project, 'preset' | 'scripts'>): Result[] {
  return preset.papers.flatMap((paper) => {
    const rows = scripts
      .filter(
        (s) =>
          s.paperId === paper.id &&
          !s.absent &&
          !s.unmarked?.length &&
          (s.status === 'ready' || s.status === 'reviewed')
      )
      .map((s) => scoreOne(paper, s))
    const compare = tieComparator(preset, rows)
    rows.sort(
      (a, b) =>
        compare(a, b) || a.student.localeCompare(b.student, 'en-GB') || a.script.id.localeCompare(b.script.id)
    )
    for (const [i, row] of rows.entries()) {
      row.rank = i === 0 || compare(row, rows[i - 1]) !== 0 ? i + 1 : rows[i - 1].rank
      row.size = rows.length
      row.percentile = (100 * (row.size - row.rank + 1)) / row.size
    }
    return withAwards(preset, rows)
  })
}
export function describeRule(rule: Rule) {
  const value = (n: number) => numberText(n) + (rule.by === 'percentile' ? '%' : '')
  const noun = rule.by === 'rank' ? 'Rank' : rule.by === 'score' ? 'Score' : 'Percentile'
  if (strictPercentile(rule))
    return (
      (rule.max == null || rule.max === 100
        ? 'Top ' + value(100 - rule.min)
        : 'Percentile > ' + value(rule.min) + ' to ' + value(rule.max)) + ruleCaption(rule)
    )
  return (
    noun +
    ' ' +
    (rule.min === rule.max
      ? value(rule.min)
      : rule.max === null
        ? '≥ ' + value(rule.min)
        : value(rule.min) + '–' + value(rule.max)) +
    ruleCaption(rule)
  )
}

/** A mark out of a maximum is not interchangeable with a letter or integer key.
 * Reject incompatible copies rather than quietly changing manual mark scales. */
export function compatibleMarks(source: Paper, target: Paper) {
  return (
    source.questions.length === target.questions.length &&
    target.questions.every((q, i) => (q.mode === 'written') === (source.questions[i].mode === 'written'))
  )
}

/** Apply one paper's marking values to other papers without changing any
 * accepted values, answer modes, partial-credit policies or cancellations. */
export function copyScoring(source: Paper, target: Paper, marks: boolean, totals: boolean): Paper {
  if (marks && source.questions.length !== target.questions.length)
    throw new Error('To copy question marks, both papers must have the same number of questions.')
  if (marks && !compatibleMarks(source, target))
    throw new Error('Written questions must be at the same positions on both papers to copy their marks.')
  if (totals && source.scoring?.best && source.scoring.best > target.questions.length)
    throw new Error('The best N rule exceeds the length of ' + target.code + '.')
  const questions = marks
    ? target.questions.map((q, i) => {
        const { right, wrong, blank } = source.questions[i]
        return { ...q, right, wrong, blank }
      })
    : target.questions
  return { ...target, questions, scoring: totals ? source.scoring && { ...source.scoring } : target.scoring }
}
