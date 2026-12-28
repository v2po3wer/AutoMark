import { z } from 'zod'
import type { Preset, Result } from '../core/types'
import { csv } from '../core/io'
import { total } from '../core/scoring'

const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,90}$/)
  .refine((v) => !['__proto__', 'prototype', 'constructor'].includes(v))
const points = z
  .number()
  .min(-10000)
  .max(10000)
  .refine((n) => Number(n.toFixed(4)) === n)
const distinct = (items: { id: string }[]) => new Set(items.map((item) => item.id)).size === items.length
export const honoursSchema = z.object({
  title: z.string().trim().min(1).max(80),
  places: z.number().int().min(1).max(100),
})
export type Honours = z.infer<typeof honoursSchema>
export const houseSettingsSchema = z.object({
  honours: honoursSchema.optional(),
  method: z.enum(['sum', 'best', 'mean', 'none']),
  topN: z.number().int().min(1).max(20000),
  includeTies: z.boolean(),
  perEntry: points,
  certificates: z.boolean(),
  awards: z.array(z.object({ id, points })).max(200).refine(distinct),
  papers: z
    .array(
      z.object({
        id,
        fieldId: z.union([id, z.literal('')]),
        weight: points.min(0).max(100),
      })
    )
    .max(100)
    .refine(distinct),
})
export type HouseSettings = z.infer<typeof houseSettingsSchema>
export const rounded = (n: number) => Number(n.toFixed(4))

/** Reconcile by stable IDs when paper setups and certificate rules change.
 * Never redirect a removed house field to some other field without asking. */
export function houseSettings(preset: Preset, saved?: HouseSettings): HouseSettings {
  return {
    ...(saved?.honours ? { honours: saved.honours } : {}),
    method: saved?.method ?? 'sum',
    topN: saved?.topN ?? 10,
    includeTies: saved?.includeTies ?? false,
    perEntry: saved?.perEntry ?? 0,
    certificates: saved?.certificates ?? false,
    awards: preset.awards.map(({ id }, index) => ({
      id,
      points: saved?.awards.find((a) => a.id === id)?.points ?? (saved ? 0 : preset.awards.length - index),
    })),
    papers: preset.papers.map((paper) => {
      const current = saved?.papers.find((p) => p.id === paper.id)
      const options = paper.fields.filter((f) => f.role === 'other')
      const field = current
        ? options.find((f) => f.id === current.fieldId)
        : (options.find((f) => /^house$/i.test(f.label.trim())) ??
          options.find((f) => /^team$/i.test(f.label.trim())) ??
          options.find((f) => /^school$/i.test(f.label.trim())))
      return { id: paper.id, fieldId: field?.id ?? '', weight: current?.weight ?? 1 }
    }),
  }
}
/** The same standings engine can compare different types of group. Avoid
 * calling a School a House in reports and keep mixed fields neutral. */
export function groupNoun(preset: Preset, settings: HouseSettings, paperId = '') {
  const config = new Map(settings.papers.map((p) => [p.id, p]))
  const labels = new Set<string>()
  for (const p of preset.papers) {
    const item = config.get(p.id)
    if ((paperId && paperId !== p.id) || !item?.fieldId || !item.weight) continue
    const field = p.fields.find((f) => f.role === 'other' && f.id === item.fieldId)
    if (field) labels.add(field.label.trim().toLowerCase())
  }
  if (labels.size !== 1) return 'Group'
  return labels.has('house')
    ? 'House'
    : labels.has('team')
      ? 'Team'
      : labels.has('school')
        ? 'School'
        : 'Group'
}
export function scoreRule(settings: HouseSettings) {
  switch (settings.method) {
    case 'sum':
      return 'Total score'
    case 'best':
      return 'Top ' + settings.topN + (settings.includeTies ? ' including ties' : '') + ' per paper'
    case 'mean':
      return 'Mean score per paper'
    case 'none':
      return 'Scores excluded'
  }
}

type Totals = {
  entries: number
  counted: number
  marks: number
  certificates: number
  participation: number
  points: number
}
type PaperBreakdown = Totals & {
  paperId: string
  weight: number
  counts: Map<string, number>
  scores: number
}
export type Standing = Totals & {
  rank: number
  house: string
  papers: PaperBreakdown[]
}
type ScoringGroup = { paperId: string; weight: number; rows: Result[] }
// Convert the four-place inputs to integer units before multiplying.
// Half increments round away from zero, including fractional means and penalties.
function weighted(value: number, weight: number, divisor = 1) {
  const product = BigInt(Math.round(Math.abs(value) * 10000)) * BigInt(Math.round(weight * 10000))
  const denominator = 10000n * BigInt(divisor)
  const units = (product + denominator / 2n) / denominator
  return units === 0n ? 0 : (Math.sign(value) * Number(units)) / 10000
}
function scoreGroup(
  { paperId, weight, rows }: ScoringGroup,
  settings: HouseSettings,
  scale: Map<string, number>
): PaperBreakdown {
  const counts = new Map<string, number>()
  for (const { certificate } of rows) {
    if (certificate) counts.set(certificate.id, (counts.get(certificate.id) ?? 0) + 1)
  }

  // Only the score component is capped. Every scored entry keeps its certificate and participation points.
  const values = rows.map((r) => r.score)
  let counted = settings.method === 'none' ? 0 : values.length
  if (settings.method === 'best' && values.length > settings.topN) {
    values.sort((a, b) => b - a)
    counted = settings.topN
    if (settings.includeTies)
      while (counted < values.length && values[counted] === values[counted - 1]) counted++
  }
  const scores = total(values.slice(0, counted))
  const bonus = settings.certificates
    ? total([...counts].map(([id, count]) => (scale.get(id) ?? 0) * count))
    : 0
  // Round each weighted component separately so exported figures add up exactly.
  const marks = weighted(scores, weight, settings.method === 'mean' ? counted : 1)
  const certificates = weighted(bonus, weight)
  const participation = weighted(rows.length * settings.perEntry, weight)
  return {
    paperId,
    weight,
    entries: rows.length,
    counted,
    scores,
    counts,
    marks,
    certificates,
    participation,
    points: total([marks, certificates, participation]),
  }
}

/** One definition for standings, contribution tables and exports. */
export function groupLabel(result: Result, config: HouseSettings['papers'][number] | undefined) {
  const field = result.paper.fields.find((f) => f.role === 'other' && f.id === config?.fieldId)
  if (!field || !config?.weight) return undefined
  const value = Object.hasOwn(result.script.fields, field.id) ? result.script.fields[field.id] : ''
  const label = value.trim().replace(/\s+/g, ' ')
  return field.kind === 'choice' && !field.options.includes(value) ? '' : label
}

export function standings(results: Result[], settings: HouseSettings, paperId = '') {
  const papers = new Map(settings.papers.map((p) => [p.id, p]))
  const scale = new Map(settings.awards.map((a) => [a.id, a.points]))
  const groups = new Map<string, { name: string; parts: Map<string, ScoringGroup> }>()
  let skipped = 0
  const missing: Result[] = []
  for (const result of results) {
    const { paper, script } = result
    if ((paperId && paper.id !== paperId) || !['ready', 'reviewed'].includes(script.status)) continue
    const config = papers.get(paper.id)
    const label = groupLabel(result, config)
    if (!config || label === undefined) {
      skipped++
      continue
    }
    if (!label) {
      missing.push(result)
      continue
    }
    const key = label.normalize('NFC').toLowerCase()
    const group = groups.get(key) ?? { name: label, parts: new Map<string, ScoringGroup>() }
    const part = group.parts.get(paper.id) ?? {
      paperId: paper.id,
      weight: config.weight,
      rows: [] as Result[],
    }
    part.rows.push(result)
    group.parts.set(paper.id, part)
    groups.set(key, group)
  }
  const rows: Standing[] = [...groups.values()].map(({ name, parts }) => {
    const papers = [...parts.values()].map((p) => scoreGroup(p, settings, scale))
    const sum = (field: keyof Totals) => total(papers.map((p) => p[field]))
    return {
      rank: 0,
      house: name,
      papers,
      entries: sum('entries'),
      counted: sum('counted'),
      marks: sum('marks'),
      certificates: sum('certificates'),
      participation: sum('participation'),
      points: sum('points'),
    }
  })
  rows.sort((a, b) => b.points - a.points || a.house.localeCompare(b.house, 'en-GB'))
  rows.forEach((row, i) => {
    row.rank = i && row.points === rows[i - 1].points ? rows[i - 1].rank : i + 1
  })
  return { rows, skipped, missing }
}

export function houseCSV(
  rows: Standing[],
  preset: Preset,
  settings: HouseSettings,
  confirmed: boolean,
  detail: boolean,
  paperId = ''
) {
  const noun = groupNoun(preset, settings, paperId)
  const scope = confirmed ? 'Confirmed' : 'Provisional'
  const headers = ['Mark points', 'Certificate points', 'Entry points', 'Total points']
  const values = (row: Totals) => [row.marks, row.certificates, row.participation, row.points]
  if (!detail)
    return csv([
      ['Results', 'Rank', noun, 'Entries', 'Marks counted', ...headers],
      ...rows.map((h) => [scope, h.rank, h.house, h.entries, h.counted, ...values(h)]),
    ])
  const config = new Map(settings.papers.map((p) => [p.id, p]))
  const scale = new Map(settings.awards.map((a) => [a.id, a.points]))
  const papers = new Map(preset.papers.map((p) => [p.id, p]))
  return csv([
    [
      'Results',
      'Rank',
      noun,
      'Paper',
      'Year',
      noun + ' field',
      'Weight',
      'Entries',
      'Score rule',
      'Marks counted',
      'Score sum',
      'Points per entry',
      ...headers,
      ...preset.awards.map(
        (a, i) =>
          i +
          1 +
          '. ' +
          a.label +
          ' (count at ' +
          (settings.certificates ? (scale.get(a.id) ?? 0) : 0) +
          ' pts)'
      ),
    ],
    ...rows.flatMap((h) =>
      h.papers.map((p) => {
        const paper = papers.get(p.paperId)!
        const field = paper.fields.find((f) => f.id === config.get(p.paperId)?.fieldId)!
        return [
          scope,
          h.rank,
          h.house,
          paper.code,
          paper.year,
          field.label,
          p.weight,
          p.entries,
          scoreRule(settings),
          p.counted,
          p.scores,
          settings.perEntry,
          ...values(p),
          ...preset.awards.map((a) => p.counts.get(a.id) ?? 0),
        ]
      })
    ),
  ])
}
