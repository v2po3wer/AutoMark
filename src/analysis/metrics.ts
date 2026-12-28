import { letters, normaliseAnswer, outcome } from '../core/scoring'
import { isNumeric, normaliseResponse } from '../core/response'
import type { Field, Paper, Question, Result } from '../core/types'

const whole = new Intl.NumberFormat('en-GB')
const one = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 })
const exact = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 })
const natural = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' })

export const count = (n: number) => whole.format(n)
export const number = (n: number) => one.format(n)
export const marks = (n: number) => exact.format(n)
export const percent = (n: number, d: number) => (d ? Math.round((100 * n) / d) + '%' : '–')

/** Ranks always come from the scoring engine. Only the chart scale changes for unlike maxima. */
export function scaleFor(rows: Result[]) {
  const max = new Set(rows.map((r) => r.maximum))
  const relative = max.size > 1 && rows.every((r) => r.maximum > 0)
  return {
    relative,
    label: relative ? 'Score (%)' : 'Score (marks)',
    unit: relative ? '%' : '',
    maximum: max.size === 1 ? rows[0].maximum : undefined,
    score: relative ? (r: Result) => (100 * r.score) / r.maximum : (r: Result) => r.score,
  }
}
export type Scale = ReturnType<typeof scaleFor>

export function quantile(sorted: number[], fraction: number) {
  if (!sorted.length) return 0
  const idx = (sorted.length - 1) * fraction
  const below = Math.floor(idx)
  return sorted[below] + (sorted[Math.ceil(idx)] - sorted[below]) * (idx - below)
}

export function summary(scores: number[]) {
  const sorted = [...scores].sort((a, b) => a - b)
  const mean = scores.reduce((s, n) => s + n, 0) / (scores.length || 1)
  const deviation = Math.sqrt(scores.reduce((s, n) => s + (n - mean) ** 2, 0) / (scores.length || 1))
  return {
    count: scores.length,
    min: sorted[0] ?? 0,
    max: sorted.at(-1) ?? 0,
    mean,
    deviation,
    lower: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    upper: quantile(sorted, 0.75),
  }
}
export type Summary = ReturnType<typeof summary>

/** Decimal-friendly "nice" chart ticks, rounded up to bound the number of grid lines. */
export function tickStep(span: number, target: number) {
  if (!span || !Number.isFinite(span)) return 1
  const raw = Math.abs(span) / Math.max(1, target)
  const scale = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find((x) => x * scale >= raw - raw * 1e-10) ?? 10
  return step * scale
}
export function axis(min: number, max: number, idealTicks = 5, integers = false) {
  const step = tickStep(max - min, idealTicks)
  const width = integers ? Math.max(1, Math.ceil(step)) : step
  const first = Math.floor(min / width + 1e-10)
  const last = Math.max(first + 1, Math.ceil(max / width - 1e-10))
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => +(width * (first + i)).toPrecision(12))
  return { ticks, lo: ticks[0], hi: ticks[ticks.length - 1] }
}

/** Half-open bins prevent a script on a boundary from being counted twice. */
export function histogram(rows: Result[], scale: Scale, target = 15) {
  const scores = rows.map(scale.score)
  const { min, max } = summary(scores)
  const integer = scores.every(Number.isInteger)
  const raw = tickStep(max - min, target)
  const width = integer ? Math.max(1, Math.ceil(raw)) : raw
  // Correct floating-point artefacts exactly at the boundaries of decimal bins.
  const key = (value: number) => Math.floor(value / width + 1e-10)
  const first = key(min)
  const bins = Array.from({ length: key(max) - first + 1 }, (_, i) => {
    const lo = +(width * (first + i)).toPrecision(12)
    const hi = +(width * (first + i + 1)).toPrecision(12)
    const label = integer
      ? width === 1
        ? marks(lo)
        : marks(lo) + '–' + marks(hi - 1)
      : marks(lo) + ' to <' + marks(hi)
    return { lo, hi, label: label + scale.unit, rows: [] as Result[] }
  })
  rows.forEach((row, i) => bins[key(scores[i]) - first].rows.push(row))
  return { bins, integer, width }
}

/** For choosing score boundaries. Each point includes all pupils on the threshold. */
export function cutoffs(rows: Result[], scale: Scale) {
  const counts = new Map<number, number>()
  for (const row of rows) {
    const score = scale.score(row)
    counts.set(score, (counts.get(score) ?? 0) + 1)
  }
  let remaining = rows.length
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([score, tied]) => {
      const point = { score, tied, qualify: remaining }
      remaining -= tied
      return point
    })
}

/** Fields are stored by ID within a paper. Like-named choices can span papers with different IDs. */
export type Group = { key: string; label: string; fields: Map<string, Field> }
export function groupsFor(papers: Paper[]) {
  const groups = new Map<string, Group>()
  for (const paper of papers) {
    const used = new Set<string>()
    for (const f of paper.fields) {
      if (f.role !== 'other' || f.kind !== 'choice') continue
      const label = f.label.trim() || f.id
      const base = label.toLocaleLowerCase('en-GB')
      let key = base,
        i = 1
      while (used.has(key)) key = base + ' ' + ++i
      used.add(key)
      const group = groups.get(key) ?? {
        key,
        label: i === 1 ? label : label + ' ' + i,
        fields: new Map<string, Field>(),
      }
      group.fields.set(paper.id, f)
      groups.set(key, group)
    }
  }
  return [...groups.values()]
}
export function valueFor(row: Result, group: Group): string | null {
  const field = group.fields.get(row.paper.id)
  return field ? (row.script.fields[field.id] ?? '').trim() : null
}
export type Filters = Map<string, string>
export function matches(row: Result, groups: Group[], filters: Filters) {
  if (!filters.size) return true
  return groups.every((group) => !filters.has(group.key) || valueFor(row, group) === filters.get(group.key))
}
export type Comparator = { label: string; value: (r: Result) => string | null }
export function compareGroups(rows: Result[], scale: Scale, by: Comparator) {
  const map = new Map<string, Result[]>()
  for (const row of rows) {
    const key = by.value(row)
    if (key === null) continue
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(row)
  }
  return [...map.entries()]
    .map(([key, rows]) => ({
      key,
      label: key || 'Unrecorded',
      rows,
      ...summary(rows.map(scale.score)),
    }))
    .sort((a, b) => natural.compare(a.label, b.label))
}

/** Question numbers are only meaningful inside one paper, even if another has the same number. */
export function questionsFor(paper: Paper, cohort: Result[]) {
  const rows = cohort.filter((r) => r.paper.id === paper.id)
  return paper.questions.map((q, index) => {
    const split = { correct: 0, wrong: 0, blank: 0 }
    let total = 0
    for (const r of rows) {
      split[outcome(q, r.script.answers[index] ?? '')]++
      total += r.marks[index]
    }
    return { index, q, ...split, mean: rows.length ? total / rows.length : 0, n: rows.length }
  })
}
export type Item = ReturnType<typeof questionsFor>[number]

/** A teacher can analyse distractors in a spreadsheet without exporting any names or addresses.
 * Selection columns count every letter shaded. In an all-that-apply question these overlap.
 */
export function itemTable(paper: Paper, cohort: Result[], items = questionsFor(paper, cohort)) {
  const rows = cohort.filter((r) => r.paper.id === paper.id)
  const options = letters(paper.options)
  return [
    [
      'Paper',
      'Question',
      'Mode',
      'Key',
      'Voided',
      'Partial credit',
      'Pupils',
      'Correct',
      'Wrong',
      'Blank',
      'Correct (%)',
      'Mean marks',
      'Correct marks',
      'Wrong marks',
      'Blank marks',
      ...options.map((s) => 'Selected ' + s),
    ],
    ...items.map(({ q, index, n, correct, wrong, blank, mean }) => {
      const selected = new Map<string, number>()
      if (!isNumeric(q))
        for (const row of rows)
          for (const letter of row.script.answers[index] ?? '')
            selected.set(letter, (selected.get(letter) ?? 0) + 1)
      return [
        paper.code,
        index + 1,
        q.mode,
        q.mode === 'integer' ? Number(q.correct) : q.correct,
        q.voided ?? '',
        q.partial ?? '',
        n,
        correct,
        wrong,
        blank,
        n ? +((100 * correct) / n).toFixed(4) : '',
        n ? +mean.toFixed(4) : '',
        q.right,
        q.wrong,
        q.blank,
        ...options.map((letter) => (isNumeric(q) ? '' : (selected.get(letter) ?? 0))),
      ]
    }),
  ]
}

export function expectedLabel(q: Question) {
  if (q.mode === 'written') return marks(q.right) + ' max'
  if (q.mode === 'integer') return q.correct
  return q.correct.split('').join(q.mode === 'one' ? ' or ' : ' + ')
}

export function answerBreakdown(paper: Paper, cohort: Result[], index: number, byLetter = false) {
  const q = paper.questions[index]
  const bins = new Map<string, Result[]>()
  const numeric = isNumeric(q)
  const each = byLetter && !numeric
  if (numeric) {
    bins.set(q.mode === 'written' ? String(q.right) : q.correct, [])
  } else if (q.mode === 'one' || each) {
    for (let i = 0; i < paper.options; i++) bins.set(String.fromCharCode(65 + i), [])
  } else {
    bins.set(normaliseAnswer(q.correct), [])
  }
  for (const r of cohort) {
    if (r.paper.id !== paper.id) continue
    const raw = r.script.answers[index] ?? ''
    const answer = numeric ? normaliseResponse(q, raw) : normaliseAnswer(raw)
    const selections = each && answer ? [...new Set(answer)] : [answer]
    for (const selection of selections) {
      if (!bins.has(selection)) bins.set(selection, [])
      bins.get(selection)!.push(r)
    }
  }
  if (!bins.has('')) bins.set('', [])
  return [...bins]
    .map(([value, rows]) => ({
      value,
      rows,
      correct: each ? !!value && normaliseAnswer(q.correct).includes(value) : outcome(q, value) === 'correct',
    }))
    .sort((a, b) =>
      a.value === ''
        ? 1
        : b.value === ''
          ? -1
          : numeric
            ? Number(a.value) - Number(b.value)
            : q.mode === 'all' && !each
              ? +b.correct - +a.correct || b.rows.length - a.rows.length || natural.compare(a.value, b.value)
              : natural.compare(a.value, b.value)
    )
}

export type SortKey = 'rank' | 'student' | 'score' | 'correct' | 'paper' | 'award' | 'group'
export type Sort = { key: SortKey; desc: boolean; group?: Group }
export function rankRows(rows: Result[], search: string, sort: Sort) {
  const needle = search.trim().toLocaleLowerCase('en-GB')
  const filtered = needle
    ? rows.filter((r) =>
        [
          r.student,
          r.script.studentCode,
          r.paper.code,
          r.certificate?.label ?? '',
          ...r.invites.map((inv) => inv.label),
          ...Object.values(r.script.fields),
        ].some((value) => value.toLocaleLowerCase('en-GB').includes(needle))
      )
    : [...rows]
  function compare(a: Result, b: Result) {
    switch (sort.key) {
      case 'rank':
        return a.rank - b.rank
      case 'score':
        return a.score - b.score
      case 'correct':
        return a.correct - b.correct
      case 'student':
        return natural.compare(a.student, b.student)
      case 'paper':
        return natural.compare(a.paper.code, b.paper.code)
      case 'award':
        return natural.compare(a.certificate?.label ?? '', b.certificate?.label ?? '')
      case 'group':
        return sort.group ? natural.compare(valueFor(a, sort.group) ?? '', valueFor(b, sort.group) ?? '') : 0
    }
  }
  return filtered.sort(
    (a, b) =>
      (sort.desc ? -1 : 1) * compare(a, b) ||
      a.rank - b.rank ||
      natural.compare(a.paper.code, b.paper.code) ||
      natural.compare(a.student, b.student) ||
      natural.compare(a.script.id, b.script.id)
  )
}
