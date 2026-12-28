import { csv } from '../core/io'
import { normaliseResponse, validKey, updateConflicts } from '../core/response'
import { rankProject, standardScoring, tieLabel, total } from '../core/scoring'
import type { Paper, Preset, Result, Rule } from '../core/types'

export type Trial = {
  start: number
  floor: number | null
  ties: 'current' | 'share' | 'last' | 'highest' | 'rarest' | 'correct' | 'errors' | 'countback'
  firstOnly: boolean
  question?: { index: number; action: 'drop' | 'credit' | 'key'; answer: string }
}

export function initialTrial(paper: Paper): Trial {
  const { start, floor } = paper.scoring ?? standardScoring
  return { start, floor, ties: 'current', firstOnly: false }
}

export type Change = {
  before: Result
  after: Result
  score: boolean
  rank: boolean
  certificate: boolean
  rounds: boolean
  marks: boolean
  maximum: boolean
  changed: boolean
}

export function compareRows(cohort: Result[], next: Result[]): Change[] {
  if (cohort.length !== next.length) throw new Error('The scored cohort has changed. Refresh the preview.')
  const byId = new Map(next.map((row) => [row.script.id, row]))
  return cohort.map((before) => {
    const after = byId.get(before.script.id)
    if (!after || before.paper.id !== after.paper.id)
      throw new Error('The scored cohort has changed. Refresh the preview.')
    const marks = before.marks.some((m, index) => m !== after.marks[index])
    const maximum = before.maximum !== after.maximum
    const score = before.score !== after.score
    const rank = before.rank !== after.rank
    const certificate = before.certificate?.id !== after.certificate?.id
    const rounds =
      before.invites.length !== after.invites.length ||
      before.invites.some((invite, i) => invite.id !== after.invites[i]?.id)
    return {
      before,
      after,
      score,
      rank,
      certificate,
      rounds,
      marks,
      maximum,
      changed: score || rank || certificate || rounds || marks || maximum,
    }
  })
}

function boundary(rule: Rule, type: 'Certificate' | 'Round', rows: Change[]) {
  // Use actual assignments, including precedence for overlapping certificates.
  const earned = (row: Result) =>
    type === 'Certificate' ? row.certificate?.id === rule.id : row.invites.some((r) => r.id === rule.id)
  const before = { count: 0, lowest: null as number | null }
  const after = { ...before }
  let joined = 0,
    left = 0
  for (const pair of rows) {
    const was = earned(pair.before),
      now = earned(pair.after)
    if (was) {
      before.count++
      before.lowest = Math.min(before.lowest ?? Infinity, pair.before.score)
    }
    if (now) {
      after.count++
      after.lowest = Math.min(after.lowest ?? Infinity, pair.after.score)
    }
    if (was && !now) left++
    if (!was && now) joined++
  }
  return { rule, type, before, after, joined, left }
}

function validPoints(value: number) {
  return (
    Number.isFinite(value) &&
    Math.abs(value) <= 10000 &&
    Math.abs(value * 10000 - Math.round(value * 10000)) < 1e-6
  )
}

export function trialError(paper: Paper, trial: Trial) {
  const ceiling = paper.scoring?.ceiling
  if (!validPoints(trial.start))
    return 'Use starting points from −10,000 to 10,000 with up to four decimal places.'
  if (trial.floor !== null && !validPoints(trial.floor))
    return 'Use a minimum from −10,000 to 10,000 with up to four decimal places.'
  if (ceiling != null && trial.floor !== null && trial.floor > ceiling)
    return 'The minimum would exceed this paper’s maximum total of ' + ceiling + '.'
  const q = trial.question
  if (q && !paper.questions[q.index]) return 'Select an existing question.'
  if (q?.action === 'key') {
    const original = paper.questions[q.index]
    if (original.mode === 'written') return 'A written mark has no answer key.'
    try {
      const correct = normaliseResponse(original, q.answer)
      if (!validKey({ ...original, correct }, paper.options))
        return original.mode === 'integer'
          ? 'Enter a valid whole number.'
          : 'Select at least one valid answer for the new key.'
    } catch (error) {
      return error instanceof Error ? error.message : 'Check the proposed key.'
    }
  }
}

/** Always re-rank the entire scored paper, even if a Results filter or a
 * search limits the displayed pupils. No script, answer or preset is edited. */
export function compareTrial(preset: Preset, paper: Paper, results: Result[], trial: Trial) {
  const error = trialError(paper, trial)
  if (error) throw new Error(error)
  const { start, floor, question, ties, firstOnly } = trial
  const proposed: Paper = {
    ...paper,
    scoring: { ...(paper.scoring ?? standardScoring), start, floor },
    questions: paper.questions.map((q, index) => {
      if (question?.index !== index) return q
      return question.action === 'key'
        ? { ...q, voided: undefined, correct: normaliseResponse(q, question.answer) }
        : { ...q, voided: question.action }
    }),
  }
  const scenario: Preset = { ...preset, papers: [proposed] }
  if (ties === 'share') scenario.ties = 'share'
  else if (ties !== 'current') {
    scenario.ties = firstOnly ? 'first' : 'all'
    scenario.tieBreaks = [{ kind: ties, from: 1, to: Math.min(5, paper.questions.length) }]
  }
  const cohort = results.filter(
    (row) => row.paper.id === paper.id && (row.script.status === 'ready' || row.script.status === 'reviewed')
  )
  const scripts = cohort.map((row) => row.script)
  if (
    question?.action === 'key' &&
    paper.questions[question.index].voided &&
    updateConflicts({ preset, scripts }, scenario).some((s, index) => s !== scripts[index])
  )
    throw new Error(
      'Reinstating this question requires a fresh marking decision. Restore it in Papers & keys and review the affected scripts first.'
    )
  const next = rankProject({ preset: scenario, scripts })
  const rows = compareRows(cohort, next)
  const applies = (rule: Rule) => !rule.paperIds.length || rule.paperIds.includes(paper.id)
  const boundaries = [
    ...preset.awards.filter(applies).map((rule) => boundary(rule, 'Certificate', rows)),
    ...preset.rounds.filter(applies).map((rule) => boundary(rule, 'Round', rows)),
  ]
  const rules = scenario.tieBreaks?.filter((t) => !t.paperId || t.paperId === paper.id) || []
  const tieLabels = rules.map((rule) => {
    if (rule.kind !== 'order') return tieLabel(rule)
    // Only list the questions the scoring engine compared for this paper.
    const active = (rule.order ?? []).filter(
      (n) => n <= proposed.questions.length && !proposed.questions[n - 1].voided
    )
    return tieLabel(rule) + ' ' + (active.map((n) => 'Q' + n).join(', ') || '(none on paper)')
  })
  const tieSummary =
    scenario.ties === 'share' || !rules.length
      ? 'Shared ranks'
      : (scenario.ties === 'first' ? 'First place only' : 'All ties') + ' · ' + tieLabels.join(', ')
  let questionSummary = 'Unchanged'
  if (question) {
    const { correct, mode } = proposed.questions[question.index]
    const keyMode =
      mode === 'integer' || correct.length === 1 ? '' : mode === 'one' ? ' (any one)' : ' (all required)'
    const change =
      question.action === 'key'
        ? 'key ' + correct + keyMode
        : question.action === 'credit'
          ? 'full credit'
          : 'dropped'
    questionSummary = 'Q' + (question.index + 1) + ' ' + change
  }
  return { rows, boundaries, start, floor, tieSummary, questionSummary }
}

export type Comparison = ReturnType<typeof compareTrial>

export function comparisonCSV(comparison: Comparison, rows: Change[]) {
  const invites = (r: Result) => r.invites.map((rule) => rule.label).join(' / ')
  return csv([
    [
      'Preview only',
      'Paper',
      'Candidate code',
      'Pupil',
      'Current score',
      'Trial score',
      'Change',
      'Current maximum',
      'Trial maximum',
      'Current rank',
      'Trial rank',
      'Current certificate',
      'Trial certificate',
      'Current rounds',
      'Trial rounds',
      'Trial starting points',
      'Trial minimum',
      'Trial question',
      'Trial tiebreak',
      'Source',
      'Page',
    ],
    ...rows.map(({ before, after }) => [
      'What-if scoring',
      before.paper.code,
      before.script.studentCode,
      before.student,
      before.score,
      after.score,
      total([after.score, -before.score]),
      before.maximum,
      after.maximum,
      before.rank,
      after.rank,
      before.certificate?.label ?? '',
      after.certificate?.label ?? '',
      invites(before),
      invites(after),
      comparison.start,
      comparison.floor ?? 'None',
      comparison.questionSummary,
      comparison.tieSummary,
      before.script.source,
      before.script.page,
    ]),
  ])
}
