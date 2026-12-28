import type { ScanRead } from '../src/scan'
import type { Trial } from './optical-lab-pages'

function measures() {
  return {
    pages: 0,
    routed: 0,
    codeCorrect: 0,
    automatic: 0,
    exactPages: 0,
    silentPages: 0,
    misrouted: 0,
    clearAnswers: 0,
    exactAnswers: 0,
    flaggedAnswers: 0,
    flaggedErrors: 0,
    unflaggedErrors: 0,
    automaticAnswers: 0,
    silentAnswers: 0,
    blanks: 0,
    blankErrors: 0,
    gridAnswers: 0,
    gridErrors: 0,
    withheldGrids: 0,
    filledReviewOnly: 0,
    choices: 0,
    choiceErrors: 0,
    unflaggedChoiceErrors: 0,
    reviewItems: 0,
    reviewFlags: 0,
    missedReviewItems: 0,
    automaticReviewMisses: 0,
    independent: 0,
    independentErrors: 0,
    localRealignments: 0,
  }
}
type Measures = ReturnType<typeof measures>
function ratio(n: number, total: number) {
  return total ? Number((n / total).toFixed(8)) : null
}
export function stats(m: Measures) {
  const answered = m.clearAnswers - m.blanks
  return {
    ...m,
    automaticPageRate: ratio(m.automatic, m.pages),
    silentPageRate: ratio(m.silentPages, m.automatic),
    exactGivenRoute: ratio(m.exactAnswers, m.clearAnswers),
    exactNonblankGivenRoute: ratio(m.exactAnswers - (m.blanks - m.blankErrors), answered),
    silentAnswerRate: ratio(m.silentAnswers, m.automaticAnswers),
    unflaggedAnswerErrorRate: ratio(m.unflaggedErrors, m.clearAnswers - m.flaggedAnswers),
    requestedItemRecall: ratio(m.reviewFlags, m.reviewItems),
  }
}

function controls(trial: Trial, r: ScanRead) {
  const { truth: t } = trial
  switch (t.fault) {
    case 'single':
      return r.paperId === t.paperId && r.studentCode === t.code && r.issues.some((i) => i.kind === 'quality')
    case 'empty':
      return (
        r.paperId === t.paperId &&
        r.answers.length === t.answers.length &&
        !r.answers.some(Boolean) &&
        r.issues.some((i) => i.kind === 'quality')
      )
    case 'test':
      return r.scannerTest === 'A' && !r.studentCode
    case 'blank':
    case 'corner':
      return (
        !r.paperId && !r.studentCode && !r.answers.length && r.issues.some((i) => i.kind === 'registration')
      )
    case 'foreign':
    case 'missing':
    case 'mixed':
      return !r.paperId && !r.studentCode && !r.answers.length && r.issues.some((i) => i.kind === 'paper')
    default:
      throw new Error('Unknown routing control')
  }
}

class Timings {
  readonly bins = new Uint32Array(10001)
  sum = 0
  peak = 0
  count = 0
  add(ms: number) {
    this.bins[Math.min(this.bins.length - 1, Math.ceil(ms))]++
    this.count++
    this.sum += ms
    this.peak = Math.max(this.peak, ms)
  }
  percentile(p: number) {
    let target = Math.ceil(this.count * p)
    for (let i = 0; i < this.bins.length; i++) {
      target -= this.bins[i]
      if (target <= 0) return i
    }
    return this.bins.length - 1
  }
  summary() {
    return {
      count: this.count,
      totalMs: Math.round(this.sum),
      meanMs: ratio(this.sum, this.count),
      p50CeilingMs: this.percentile(0.5),
      p95CeilingMs: this.percentile(0.95),
      maxMs: Math.ceil(this.peak),
    }
  }
}

function counter() {
  return { attempts: 0, passes: 0 }
}
function sample() {
  return { count: 0, examples: [] as number[] }
}
type Tallies = Record<string, ReturnType<typeof counter>>

export class Report {
  readonly total = measures()
  readonly byCohort: Record<string, Measures> = {}
  readonly byTemplate: Record<string, Measures> = {}
  readonly treatments: Record<string, Measures> = {}
  readonly byStyle: Tallies = {}
  readonly byControl: Tallies = {}
  readonly diagnostics: Record<string, ReturnType<typeof sample>> = {}
  readonly timings = new Timings()
  readonly conditions = new Set<string>()
  controlPages = 0
  failedControls = 0
  private flag(key: string, index: number) {
    const row = (this.diagnostics[key] ??= sample())
    row.count++
    if (row.examples.length < 8) row.examples.push(index)
  }
  accept(trial: Trial, r: ScanRead, ms: number) {
    const { index, cohort, truth: t } = trial
    this.timings.add(ms)
    if (t.fault) {
      if (cohort !== 'routing') throw new Error('Routing control in assessment cohort')
      this.controlPages++
      const row = (this.byControl[t.fault] ??= counter())
      row.attempts++
      if (controls(trial, r)) row.passes++
      else {
        this.failedControls++
        this.flag('failedControl.' + t.fault, index)
      }
      return
    }
    if (trial.profile !== undefined)
      this.conditions.add((cohort === 'stress' ? 'stress' : 'ordinary') + '-' + trial.profile)
    const m = measures()
    const route = !!r.paperId && r.paperId === t.paperId && r.answers.length === t.answers.length
    const identity = route && r.studentCode === t.code
    const auto = r.issues.length === 0 && !r.scannerTest
    m.pages = 1
    m.routed = Number(route)
    m.codeCorrect = Number(identity)
    m.automatic = Number(auto)
    m.misrouted = Number(!!r.paperId && r.paperId !== t.paperId)
    if (m.misrouted) this.flag(cohort + '.wrongPaper', index)
    if (!route) this.flag(cohort + '.notRead', index)
    if (route && !identity) this.flag(cohort + '.codeMismatch', index)
    if (route) {
      const paper = trial.papers.find((p) => p.id === t.paperId)!
      const flagged = new Set(r.issues.filter((i) => i.kind === 'answer').map((i) => i.question))
      const fieldFlags = new Set(r.issues.filter((i) => i.kind === 'field').map((i) => i.fieldId))
      for (const [field, expected] of Object.entries(t.choices)) {
        const mismatch = r.fields[field] !== expected
        m.choices++
        if (mismatch) {
          m.choiceErrors++
          if (!fieldFlags.has(field)) m.unflaggedChoiceErrors++
        }
      }
      for (const [i, expected] of t.answers.entries()) {
        const review = t.review.get(i)
        if (review) {
          const row = (this.byStyle[review] ??= counter())
          row.attempts++
          m.reviewItems++
          if ((review === 'manual' || review === 'gridGap' || review === 'gridDouble') && r.answers[i]) {
            m.filledReviewOnly++
            this.flag(cohort + '.unexpectedValue.' + review, index)
          }
          if (flagged.has(i)) {
            row.passes++
            m.reviewFlags++
          } else {
            m.missedReviewItems++
            m.automaticReviewMisses += Number(auto)
            this.flag(cohort + '.missed.' + review, index)
          }
          continue
        }
        const mismatch = r.answers[i] !== expected
        m.clearAnswers++
        m.exactAnswers += Number(!mismatch)
        m.flaggedAnswers += Number(flagged.has(i))
        m.automaticAnswers += Number(auto)
        if (mismatch) {
          if (flagged.has(i)) m.flaggedErrors++
          else m.unflaggedErrors++
          if (auto) m.silentAnswers++
        }
        if (!expected) {
          m.blanks++
          m.blankErrors += Number(mismatch)
        }
        if (paper.questions[i].integerGrid) {
          m.gridAnswers++
          m.gridErrors += Number(mismatch)
          if (mismatch && !r.answers[i]) m.withheldGrids++
        }
        if (r.optical && r.optical.answers[i] !== undefined) {
          m.independent++
          m.independentErrors += Number(r.optical.answers[i] !== expected)
        }
      }
      m.localRealignments = r.optical?.aligned ?? 0
    }
    if (m.withheldGrids) this.flag(cohort + '.withheldGrid', index)
    if (m.gridErrors > m.withheldGrids) this.flag(cohort + '.wrongGridValue', index)
    if (m.unflaggedErrors) this.flag(cohort + '.unflaggedAnswer', index)
    if (m.unflaggedChoiceErrors) this.flag(cohort + '.unflaggedChoice', index)
    // On deliberate uncertainty, "exact page" means every clear item
    // correct AND every item requiring human input specifically identified.
    m.exactPages = Number(
      identity &&
        m.clearAnswers === m.exactAnswers &&
        !m.choiceErrors &&
        !m.missedReviewItems &&
        !m.filledReviewOnly
    )
    m.silentPages = Number(auto && !m.exactPages)
    if (m.silentPages) this.flag(cohort + '.silentPage', index)
    for (const group of [
      this.total,
      (this.byCohort[cohort] ??= measures()),
      (this.byTemplate[t.paperId] ??= measures()),
      ...(trial.treatment ? [(this.treatments[cohort + '.' + trial.treatment] ??= measures())] : []),
    ]) {
      for (const field of Object.keys(m) as (keyof Measures)[]) group[field] += m[field]
    }
  }
  finish() {
    if (this.timings.count !== this.total.pages + this.controlPages) throw new Error('Missing measurement')
    const summarise = (tables: Record<string, Measures>) =>
      Object.fromEntries(
        Object.entries(tables).map(([k, v]) => {
          if (
            v.clearAnswers !== v.exactAnswers + v.flaggedErrors + v.unflaggedErrors ||
            v.reviewItems !== v.reviewFlags + v.missedReviewItems
          )
            throw new Error('Inconsistent denominator')
          return [k, stats(v)]
        })
      )
    return {
      pages: this.timings.count,
      conditions: this.conditions.size,
      readTime: this.timings.summary(),
      controls: { pages: this.controlPages, failures: this.failedControls, byFault: this.byControl },
      assessments: stats(this.total),
      byCohort: summarise(this.byCohort),
      byTemplate: summarise(this.byTemplate),
      treatments: summarise(this.treatments),
      reviewByType: this.byStyle,
      diagnostics: this.diagnostics,
    }
  }
}
