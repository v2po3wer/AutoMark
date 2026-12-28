import { normaliseAnswer, outcome } from '../core/scoring'
import { validResponse } from '../core/response'
import type { Paper, Project, Question } from '../core/types'

export const rarityLevels = [10, 20, 30, 100] as const
export const displayLimit = 200

/** A repeated scan or same-paper pupil code can look like an exceptional match.
 * Omit every implicated copy until staff have resolved the duplication. */
export function cohorts(project: Pick<Project, 'scripts' | 'preset'>) {
  const papers = project.preset.papers.map((paper) => ({ paper, indices: [] as number[] }))
  const byPaper = new Map(papers.map((group) => [group.paper.id, group]))
  const repeated = new Set<number>()
  const seen = new Map<string, number>()
  function record(key: string, index: number) {
    const earlier = seen.get(key)
    if (earlier === undefined) seen.set(key, index)
    else {
      repeated.add(earlier)
      repeated.add(index)
    }
  }
  project.scripts.forEach((script, i) => {
    if (script.status !== 'ready' && script.status !== 'reviewed') return
    if (script.fingerprint) record('scan|' + script.fingerprint, i)
    if (script.studentCode) record('pupil|' + script.paperId + '|' + script.studentCode, i)
    byPaper.get(script.paperId)?.indices.push(i)
  })
  let comparisons = 0
  for (const group of papers) {
    group.indices = group.indices.filter((i) => !repeated.has(i))
    const n = group.indices.length
    comparisons += (n * (n - 1)) / 2
  }
  return { papers, comparisons, duplicates: repeated.size }
}

export function eligible(q: Question) {
  // An awarded mark identifies a human judgement, never the pupil's response.
  return q.mode !== 'written' && !q.voided && !(q.mode === 'all' && q.partial)
}

/** A response is usable only if the entire selection is valid and incorrect. */
export function wrongChoice(q: Question, options: number, response: string) {
  if (!eligible(q) || !response) return ''
  if (q.mode === 'integer')
    return validResponse(q, response, options) && response !== q.correct ? response : ''
  const answer = normaliseAnswer(response)
  if (q.mode === 'one' && answer.length !== 1) return ''
  if ([...answer].some((c) => c < 'A' || c.charCodeAt(0) >= 65 + options)) return ''
  return outcome(q, answer) === 'wrong' ? answer : ''
}

// P(X >= k) for independent Bernoulli trials with unequal probabilities.
// The final cell accumulates the tail directly to preserve tiny probabilities.
export function matchTail(probabilities: number[], k: number) {
  if (k <= 0) return 1
  if (k > probabilities.length) return 0
  if (k === probabilities.length) return probabilities.reduce((v, p) => v * p, 1)
  const distribution = new Float64Array(k + 1)
  distribution[0] = 1
  let used = 0
  for (const p of probabilities) {
    if (!p) continue
    distribution[k] += p * distribution[k - 1]
    for (let j = Math.min(++used, k - 1); j > 0; j--) {
      distribution[j] = (1 - p) * distribution[j] + p * distribution[j - 1]
    }
    distribution[0] *= 1 - p
  }
  return Math.min(1, distribution[k])
}

// Only anonymous responses, question definitions and numerical settings travel
// to the worker. Pair indexes refer to the current paper's input order.
export type CheckInput = Pick<Paper, 'questions' | 'options'> & {
  answers: string[][]
  rarity: (typeof rarityLevels)[number]
  minimum: number
  comparisons: number
}
export type Pair = {
  a: number
  b: number
  matches: number
  bothWrong: number
  expected: number
  raw: number
  adjusted: number
}
export type CheckReport = {
  pairs: Pair[]
  found: number
  atFive: number
  atOne: number
  frequencies: Record<string, number>[]
  multiplier: number
}
export type CheckMessage = { progress: number } | { report: CheckReport } | { error: string }

function order(a: Pair, b: Pair) {
  return a.raw - b.raw || b.matches - a.matches || a.a - b.a || a.b - b.b
}
function keepBest(pairs: Pair[], pair: Pair) {
  if (pairs.length === displayLimit && order(pair, pairs[pairs.length - 1]) >= 0) return
  let lo = 0
  let hi = pairs.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (order(pair, pairs[mid]) < 0) hi = mid
    else lo = mid + 1
  }
  pairs.splice(lo, 0, pair)
  if (pairs.length > displayLimit) pairs.pop()
}

/**
 * Conditional randomisation model: keep each script's error locations fixed.
 * Independently permute the observed wrong selections within each question.
 * For a pair who both missed it, the chance of any qualifying match is
 * sum(c * (c - 1)) / (w * (w - 1)), drawing without replacement among w
 * errors, where c runs over qualifying wrong-option frequencies. Thus common
 * mistakes on hard questions and questions everyone misses in the same way
 * do not look exceptional simply because many people answer incorrectly.
 */
export function checkPaper(input: CheckInput, progress?: (percent: number) => void): CheckReport {
  const { questions, options, answers, rarity, minimum } = input
  const n = answers.length
  if (!Number.isInteger(minimum) || minimum < 1 || !rarityLevels.includes(rarity))
    throw new Error('Choose a valid minimum match count and response frequency.')
  const indices = answers.map(() => [] as number[])
  const errors = answers.map(() => new Uint8Array(questions.length))
  const partners = answers.map(() => [] as number[][])
  const chances = new Float64Array(questions.length)
  const frequencies = questions.map((q, j) => {
    const buckets = new Map<string, number[]>()
    let w = 0
    if (eligible(q)) {
      for (let i = 0; i < n; i++) {
        const letter = wrongChoice(q, options, answers[i][j])
        if (!letter) continue
        errors[i][j] = 1
        indices[i].push(j)
        w++
        let list = buckets.get(letter)
        if (!list) buckets.set(letter, (list = []))
        list.push(i)
      }
    }
    const counts: Record<string, number> = {}
    let numerator = 0
    for (const [letter, list] of buckets) {
      const c = list.length
      counts[letter] = c
      if (c < 2 || c * 100 > rarity * n) continue
      numerator += c * (c - 1)
      for (const i of list) partners[i].push(list)
    }
    chances[j] = w < 2 ? 0 : numerator / (w * (w - 1))
    return counts
  })
  // Count every within-paper pair in the project, even pairs skipped below.
  // Protect against trying several rarity cutoffs, too. The minimum match
  // count only filters the output of one fixed test at each cutoff.
  const multiplier = Math.max(input.comparisons, (n * (n - 1)) / 2) * rarityLevels.length
  const report: CheckReport = { pairs: [], found: 0, atFive: 0, atOne: 0, frequencies, multiplier }
  // Inverted lists avoid a dense N x N matrix and skip pairs with no shared
  // choices. Reuse an O(N) row of counters. Papers have at most 100 questions.
  const counts = new Uint8Array(n)
  const touched: number[] = []
  const probabilities: number[] = []
  let previous = -1
  for (let a = 0; a < n; a++) {
    const pct = Math.floor((100 * a * (2 * n - a)) / (n * n))
    if (previous !== pct) progress?.((previous = pct))
    if (partners[a].length < minimum) continue
    for (const list of partners[a]) {
      for (let j = list.length - 1; j >= 0 && list[j] > a; j--) {
        const b = list[j]
        if (counts[b]++ === 0) touched.push(b)
      }
    }
    for (const b of touched) {
      const matches = counts[b]
      counts[b] = 0
      if (matches < minimum) continue
      probabilities.length = 0
      let expected = 0
      for (const j of indices[a]) {
        if (!errors[b][j]) continue
        probabilities.push(chances[j])
        expected += chances[j]
      }
      const raw = matchTail(probabilities, matches)
      const adjusted = Math.min(1, raw * multiplier)
      report.found++
      if (adjusted <= 0.05) report.atFive++
      if (adjusted <= 0.01) report.atOne++
      keepBest(report.pairs, { a, b, matches, bothWrong: probabilities.length, expected, raw, adjusted })
    }
    touched.length = 0
  }
  return report
}
