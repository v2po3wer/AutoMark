import { summary, type Summary } from '../analysis/metrics'
import { isNumeric, normaliseResponse } from '../core/response'
import { letters, normaliseAnswer, outcome, partialFraction } from '../core/scoring'
import type { Paper, Question, Result, Script } from '../core/types'

export const smallCohort = 20
export const flagNames = {
  inverse: 'Negative correlation',
  omissions: 'Frequent blanks',
  alternative: 'Unexpected response',
  batch: 'Blanks in a scan batch',
}
export type Prompt = keyof typeof flagNames
export const modeNames: Record<Question['mode'], string> = {
  written: 'Written',
  integer: 'Integer',
  one: 'Single choice',
  all: 'Multiple choice',
}

export type Participation = {
  scored: number
  /** Questions that were in play, times the scripts on which they appeared. */
  opportunities: number
  attempted: number
  full: number
  complete: number
  eligible: number
  certified: number
  invited: number
}
export type Cohort = {
  scores: Summary
  counts: Participation
  maximum: number | null
  /** A score as % of available marks, only when all maxima are positive. */
  relative: boolean
}

export function readyForAnalysis(script: Script) {
  return (
    !script.absent && !script.unmarked?.length && (script.status === 'ready' || script.status === 'reviewed')
  )
}
export function scored(row: Result) {
  return readyForAnalysis(row.script)
}

export function percent(n: number, d: number): number | null {
  return d > 0 ? (n * 100) / d : null
}
export function relativeScores(rows: Result[]) {
  const maxima = new Set<number>()
  for (const row of rows) {
    if (!scored(row)) continue
    if (row.maximum <= 0) return false
    maxima.add(row.maximum)
  }
  return maxima.size > 1
}
export function scoreValue(row: Result, relative: boolean) {
  return relative ? (row.score * 100) / row.maximum : row.score
}

export function cohortSummary(rows: Result[], relative = relativeScores(rows)): Cohort {
  const counts: Participation = {
    scored: 0,
    opportunities: 0,
    attempted: 0,
    full: 0,
    complete: 0,
    eligible: 0,
    certified: 0,
    invited: 0,
  }
  const scores: number[] = []
  const maxima = new Set<number>()
  for (const r of rows) {
    if (!scored(r)) continue
    counts.scored++
    const slots = r.correct + r.wrong + r.blank
    if (slots) {
      counts.eligible++
      counts.opportunities += slots
      counts.attempted += slots - r.blank
      counts.full += r.correct
      if (!r.blank) counts.complete++
    }
    if (r.certificate) counts.certified++
    if (r.invites.length) counts.invited++
    maxima.add(r.maximum)
    scores.push(r.score)
  }
  if (relative && counts.scored && Math.min(...maxima) > 0) {
    const ratios = rows.filter(scored).map((row) => scoreValue(row, true))
    return { scores: summary(ratios), counts, maximum: 100, relative: true }
  }
  return {
    scores: summary(scores),
    counts,
    maximum: maxima.size === 1 ? [...maxima][0] : null,
    relative: false,
  }
}

// All scored points have four decimals at most. Integer units ensure two
// mathematically equal rest scores always land in the same band.
const units = (value: number) => Math.round(value * 10000)
type Band = { n: number; full: number; blank: number; mean: number; boundary: number }
type Comparison = { high: Band; low: Band; gap: number }
export type ItemStats = {
  index: number
  mode: Question['mode']
  voided?: Question['voided']
  n: number
  full: number
  partial: number
  blank: number
  mean: number
  deviation: number
  association: number | null
  comparison: Comparison | null
  prompts: Prompt[]
}
type PaperStats = {
  items: ItemStats[]
  /** Keep rest totals only in the active view. No individual values are exported. */
  rows: Result[]
  totals: Float64Array
  batchNumbers: Map<string, number>
}
type ItemVariant = 'full' | 'partial' | 'other' | 'blank'

export function responseCategory(q: Question, answer: string): ItemVariant {
  const status = outcome(q, answer)
  if (status === 'correct') return 'full'
  if (status === 'blank') return 'blank'
  if (q.mode === 'written' && Number(answer) > 0) return 'partial'
  if (q.mode === 'all' && partialFraction(q, answer) > 0) return 'partial'
  return 'other'
}

/** A diagnostic item analysis, independent of rankings, starting credits,
 * best-N and caps. Each comparison uses only the other active questions. */
export function paperStatistics(paper: Paper, cohort: Result[]): PaperStats {
  const rows = cohort.filter((r) => scored(r) && r.paper.id === paper.id)
  const n = rows.length
  const totals = new Float64Array(n)
  const batchNumbers = new Map<string, number>()
  const batchSizes: number[] = []
  const rowBatch = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const row = rows[i]
    for (let j = 0; j < paper.questions.length; j++) {
      if (!paper.questions[j].voided) totals[i] += units(row.marks[j])
    }
    if (row.script.manual || !row.script.batchId) continue
    const id = row.script.batchId
    if (!batchNumbers.has(id)) {
      batchNumbers.set(id, batchNumbers.size)
      batchSizes.push(0)
    }
    rowBatch[i] = batchNumbers.get(id)!
    batchSizes[rowBatch[i]]++
  }
  const scanned = batchSizes.reduce((s, x) => s + x, 0)
  const rest = new Float64Array(n)
  const sorted = new Float64Array(n)
  const hits = new Uint8Array(n)
  const items = paper.questions.map((q, index): ItemStats => {
    const prompts: Prompt[] = []
    const item: ItemStats = {
      index,
      mode: q.mode,
      voided: q.voided,
      n,
      full: 0,
      partial: 0,
      blank: 0,
      mean: 0,
      deviation: 0,
      association: null,
      comparison: null,
      prompts,
    }
    if (!n || q.voided) return item
    const blanks = new Uint32Array(batchSizes.length)
    let scannedBlanks = 0
    let scoreMean = 0,
      restMean = 0,
      scoreVar = 0,
      restVar = 0,
      comoment = 0
    // Online centred moments avoid subtracting almost equal sums of squares.
    for (let i = 0; i < n; i++) {
      const points = rows[i].marks[index]
      const category = responseCategory(q, rows[i].script.answers[index] ?? '')
      hits[i] = Number(category === 'full')
      if (category !== 'other') item[category]++
      if (category === 'blank' && rowBatch[i] >= 0) {
        blanks[rowBatch[i]]++
        scannedBlanks++
      }
      const x = units(points)
      const y = (rest[i] = totals[i] - x)
      const dx = x - scoreMean,
        dy = y - restMean
      scoreMean += dx / (i + 1)
      restMean += dy / (i + 1)
      scoreVar += dx * (x - scoreMean)
      restVar += dy * (y - restMean)
      comoment += dx * (y - restMean)
    }
    item.mean = scoreMean / 10000
    item.deviation = Math.sqrt(Math.max(0, scoreVar / n)) / 10000
    if (n >= 3 && scoreVar > 0 && restVar > 0) {
      item.association = Math.max(-1, Math.min(1, comoment / Math.sqrt(scoreVar * restVar)))
    }
    if (n >= smallCohort) {
      if (item.association !== null && item.association <= -0.1) prompts.push('inverse')
      if (item.blank / n >= 0.3) prompts.push('omissions')
      if (batchSizes.some((size, b) => batchConcern(size, blanks[b], scanned, scannedBlanks)))
        prompts.push('batch')
    }
    if (n < 8 || restVar <= 0) return item
    sorted.set(rest)
    sorted.sort()
    const target = Math.ceil(n / 4)
    const lo = sorted[target - 1],
      hi = sorted[n - target]
    // Include all ties at either threshold. Never count the same participant
    // in both groups or divide a tie using arbitrary script order.
    if (lo >= hi) return item
    const low: Band = { n: 0, full: 0, blank: 0, mean: 0, boundary: lo / 10000 }
    const high: Band = { n: 0, full: 0, blank: 0, mean: 0, boundary: hi / 10000 }
    const alternatives = new Map<string, number>()
    let mostCommonOther = 0
    for (let i = 0; i < n; i++) {
      const group = rest[i] <= lo ? low : rest[i] >= hi ? high : null
      if (!group) continue
      const answer = rows[i].script.answers[index]
      group.n++
      group.mean += units(rows[i].marks[index])
      group.full += hits[i]
      if (!answer) group.blank++
      else if (group === high && !hits[i] && q.mode !== 'written' && n >= smallCohort) {
        const value = (alternatives.get(answer) ?? 0) + 1
        alternatives.set(answer, value)
        if (value > mostCommonOther) mostCommonOther = value
      }
    }
    high.mean /= 10000 * high.n
    low.mean /= 10000 * low.n
    item.comparison = { high, low, gap: 100 * (high.full / high.n - low.full / low.n) }
    if (mostCommonOther >= 5 && mostCommonOther >= high.n * 0.25 && mostCommonOther > high.full)
      prompts.push('alternative')
    return item
  })
  return { items, rows, totals, batchNumbers }
}
function batchConcern(n: number, blank: number, scanned: number, scannedBlanks: number) {
  const other = scanned - n
  // Difference at least 20 percentage points. Integer comparison is exact.
  return n >= 10 && other >= 10 && 5 * (blank * other - (scannedBlanks - blank) * n) >= n * other
}

export function suspectBatches(data: PaperStats, item: ItemStats) {
  if (!item.prompts.includes('batch')) return []
  const batches = Array.from(data.batchNumbers.entries(), ([id, idx]) => ({
    id,
    number: idx + 1,
    n: 0,
    blank: 0,
  }))
  let scanned = 0,
    scannedBlanks = 0
  for (const { script } of data.rows) {
    if (script.manual) continue
    const idx = data.batchNumbers.get(script.batchId)
    if (idx === undefined) continue
    const batch = batches[idx]
    scanned++
    batch.n++
    if (!script.answers[item.index]) {
      batch.blank++
      scannedBlanks++
    }
  }
  return batches
    .filter((b) => batchConcern(b.n, b.blank, scanned, scannedBlanks))
    .map((b) => ({ ...b, other: scanned - b.n, otherBlank: scannedBlanks - b.blank }))
}

type ResponseBin = {
  value: string
  category: ItemVariant
  all: number
  high: number
  low: number
}
export function inBand(data: PaperStats, item: ItemStats, i: number): 'high' | 'low' | null {
  if (!item.comparison) return null
  const rest = data.totals[i] - units(data.rows[i].marks[item.index])
  if (rest >= units(item.comparison.high.boundary)) return 'high'
  if (rest <= units(item.comparison.low.boundary)) return 'low'
  return null
}

/** Numeric strings are indivisible. Splitting digits, deduplicating letters in
 * a number, or treating zero as blank would lose the staff member's decision. */
export function responsesFor(data: PaperStats, item: ItemStats, individual = false) {
  if (item.voided || !data.rows.length) return []
  const { index } = item
  const paper = data.rows[0].paper
  const q = paper.questions[index]
  const each = individual && q.mode === 'all'
  const bins = new Map<string, ResponseBin>()
  const bucket = (value: string, category: ItemVariant) => {
    let bin = bins.get(value)
    if (!bin) {
      bin = { value, category, all: 0, high: 0, low: 0 }
      bins.set(value, bin)
    }
    return bin
  }
  if (q.mode === 'one' || each) {
    for (const letter of letters(paper.options)) bucket(letter, q.correct.includes(letter) ? 'full' : 'other')
  } else bucket(q.mode === 'written' ? String(q.right) : q.correct, 'full')
  for (let i = 0; i < data.rows.length; i++) {
    const row = data.rows[i]
    const raw = row.script.answers[index] ?? ''
    const answer = isNumeric(q) ? normaliseResponse(q, raw) : normaliseAnswer(raw)
    const group = inBand(data, item, i)
    const selections = each && answer ? [...answer] : [answer]
    for (const value of selections) {
      const bin = bins.get(value) ?? bucket(value, responseCategory(q, answer))
      bin.all++
      if (group) bin[group]++
    }
  }
  bucket('', 'blank')
  return [...bins.values()].sort((a, b) => {
    if (a.value === b.value) return 0
    if (a.value === '' || b.value === '') return a.value === '' ? 1 : -1
    if (q.mode === 'written') return Number(b.value) - Number(a.value)
    if (q.mode === 'one' || each) return a.value.localeCompare(b.value, 'en')
    return (
      b.all - a.all ||
      Number(b.category === 'full') - Number(a.category === 'full') ||
      (q.mode === 'integer' ? Number(a.value) - Number(b.value) : a.value.localeCompare(b.value, 'en'))
    )
  })
}
export type { PaperStats, ResponseBin }
