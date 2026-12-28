import { houseSettings } from '../houses/standings'
import { scoreOne, scoringSummary, standardScoring } from '../core/scoring'
import { cohortSummary, relativeScores, scored, readyForAnalysis, type Cohort } from './statistics'
import type { Paper, Project, Result } from '../core/types'

const labelSort = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' })
const clean = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ')
const code = (value: string) => clean(value).toLocaleLowerCase('en-GB')
const labelledText =
  /^(?:(?:maths? |mathematics )?set|year(?: group)?|house|school|class|form|team|club|group|tutor group|division|age group|centre)$/i

export type Dimension = {
  key: string
  label: string
  value: (row: Result) => string | null
  text: boolean
}
export type Slice = { key: string; value: string }
export type Bucket = { key: string; label: string; rows: Result[] }

/** Never expose name/email fields in comparison selectors or attempt to group
 * pupils by arbitrary notes. An absent field differs from a field left blank. */
export function dimensionsFor(project: Project): Dimension[] {
  const { papers } = project.preset
  const result: Dimension[] = [
    { key: 'paper', label: 'Paper', value: (r) => r.paper.code, text: false },
    { key: 'year', label: 'Year', value: (r) => clean(r.paper.year), text: false },
  ]
  const shared = new Map<string, { label: string; byId: Map<string, string>; text: boolean }>()
  const house = houseSettings(project.preset, project.houseSettings)
  const config = new Map(house.papers.map(({ id, fieldId }) => [id, fieldId]))
  for (const paper of papers) {
    for (const f of paper.fields) {
      if (f.role !== 'other') continue
      const label = clean(f.label)
      const text = f.kind === 'text'
      const isHouse = config.get(paper.id) === f.id
      if (!isHouse && text && !labelledText.test(label)) continue
      const key = isHouse ? 'house' : 'field-' + code(label)
      const info = shared.get(key) ?? {
        label: isHouse ? 'House' : label,
        byId: new Map<string, string>(),
        text: false,
      }
      info.byId.set(paper.id, f.id)
      info.text ||= text
      shared.set(key, info)
    }
  }
  const entries = [...shared].sort(([a], [b]) => (a === 'house' ? -1 : b === 'house' ? 1 : 0))
  const seen = new Set(result.map((r) => code(r.label)))
  for (const [key, { label, byId, text }] of entries) {
    let title = label
    if (seen.has(code(title))) title = label + ' field'
    let suffix = 1
    while (seen.has(code(title))) title = label + ' field ' + ++suffix
    seen.add(code(title))
    result.push({
      key,
      label: title,
      text,
      value: (r) => {
        const id = byId.get(r.paper.id)
        if (!id) return null
        return clean(Object.hasOwn(r.script.fields, id) ? r.script.fields[id] : '')
      },
    })
  }
  return result
}
export function byDimension(rows: Result[], dim: Dimension) {
  const groups = new Map<string, Bucket>()
  let missing = 0
  for (const row of rows) {
    if (!scored(row)) continue
    const label = dim.value(row)
    if (label === null) {
      missing++
      continue
    }
    const key = code(label)
    let bucket = groups.get(key)
    if (!bucket) {
      bucket = { key, label: label || 'Unrecorded', rows: [] }
      groups.set(key, bucket)
    }
    bucket.rows.push(row)
  }
  const buckets = [...groups.values()].sort((a, b) =>
    a.key === '' ? 1 : b.key === '' ? -1 : labelSort.compare(a.label, b.label)
  )
  return { buckets, missing }
}
export function filterRows(rows: Result[], dims: Dimension[], filters: Slice[]) {
  const byKey = new Map(dims.map((d) => [d.key, d]))
  return rows.filter(
    (r) =>
      scored(r) &&
      filters.every((f) => {
        const value = byKey.get(f.key)?.value(r)
        return value != null && code(value) === code(f.value)
      })
  )
}
export function compareGroups(rows: Result[], dim: Dimension) {
  const relative = relativeScores(rows)
  const { buckets, missing } = byDimension(rows, dim)
  return {
    missing,
    relative,
    groups: buckets.map(({ key, label, rows }, i) => ({
      key,
      label,
      rows,
      number: i + 1,
      stats: cohortSummary(rows, relative),
    })),
  }
}
export type GroupResult = ReturnType<typeof compareGroups>['groups'][number]

/** Profile comparisons intentionally retain no names, responses, scans or key
 * values. The project ID and paper ID are used only for local de-duplication. */
export type Profile = {
  ref: string
  title: string
  season: string
  paper: string
  year: string
  confirmed: boolean
  updated: string
  active: number
  pending: number
  excluded: number
  counts: Omit<Cohort['counts'], 'certified' | 'invited'>
  scores: Cohort['scores']
  maximum: number | null
  relative: boolean
  modes: string
  rules: string
  signature: string
}
function markingRules(p: Paper) {
  const s = p.scoring ?? standardScoring
  const total = [s.start, s.floor, s.ceiling, s.best, s.scale, s.rounding, s.step]
  return JSON.stringify([
    total,
    p.questions.map((q) => [q.mode, q.voided, q.right, q.wrong, q.blank, q.partial]),
  ])
}
export function profileFor(project: Project, paperId: string, results?: Result[]): Profile {
  const selected = project.preset.papers.filter((p) => !paperId || p.id === paperId)
  if (!selected.length) throw new Error('Choose a paper in this competition.')
  const lookup = new Map(selected.map((p) => [p.id, p]))
  let pending = 0,
    excluded = 0
  const rows: Result[] = results ? results.filter((r) => lookup.has(r.paper.id) && scored(r)) : []
  for (const script of project.scripts) {
    if (paperId && script.paperId !== paperId) continue
    if (script.status === 'excluded' || script.absent) excluded++
    else if (!readyForAnalysis(script)) pending++
    else {
      const paper = lookup.get(script.paperId)
      if (!results && paper) rows.push(scoreOne(paper, script))
    }
  }
  // If invitations and certificates are not available in a historical
  // score-only snapshot, do not treat those counts as a valid comparison.
  const stats = cohortSummary(rows)
  const { scored: n, opportunities, attempted, full, complete, eligible } = stats.counts
  const rules = [...new Set(selected.map((p) => scoringSummary(p) || 'Sum of marks'))]
  const q = selected.flatMap((p) => p.questions.filter((q) => !q.voided))
  const modes = [
    ['Choice', q.filter((item) => item.mode === 'one' || item.mode === 'all').length],
    ['Integer', q.filter((item) => item.mode === 'integer').length],
    ['Written', q.filter((item) => item.mode === 'written').length],
  ] as const
  return {
    ...stats,
    counts: { scored: n, opportunities, attempted, full, complete, eligible },
    ref: JSON.stringify([project.id, selected.length === 1 ? selected[0].id : paperId]),
    title: project.preset.name,
    season: project.preset.season,
    confirmed: project.confirmed,
    updated: project.updated,
    paper: selected.length === 1 ? selected[0].code : 'All papers',
    year: selected.length === 1 ? selected[0].year : '',
    pending,
    excluded,
    active: q.length,
    modes:
      modes
        .filter(([, n]) => n)
        .map(([name, n]) => n + ' ' + name.toLowerCase())
        .join(' · ') || 'All questions cancelled',
    rules: rules.length > 1 ? 'Mixed total rules' : rules[0],
    signature: JSON.stringify(selected.map(markingRules).sort()),
  }
}
export function profileMean(p: Profile) {
  return p.counts.scored && p.maximum !== null && p.maximum > 0 ? (100 * p.scores.mean) / p.maximum : null
}
export function compareWarnings(series: Profile[]) {
  const warnings: string[] = []
  const mixed = (fn: (p: Profile) => unknown) => new Set(series.map(fn)).size > 1
  if (mixed((p) => p.counts.scored)) warnings.push('Participation differs across these entries.')
  if (mixed((p) => p.year)) warnings.push('Year groups differ.')
  if (mixed((p) => p.signature))
    warnings.push('The question types, marking rules or numbers of questions differ.')
  if (mixed((p) => p.maximum) || series.some((p) => p.relative))
    warnings.push('Some maximum scores differ. Compare percentages with care.')
  if (series.some((p) => (p.counts.scored && !p.maximum) || (p.maximum !== null && p.maximum < 0)))
    warnings.push('A maximum of zero or less prevents percentage comparison.')
  if (series.some((p) => !p.confirmed || p.pending)) warnings.push('Some results are provisional.')
  return warnings
}
