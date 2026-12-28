import { csv } from '../core/io'
import { flagNames, modeNames, percent, type Cohort, type ItemStats } from './statistics'
import { profileMean, type Profile } from './cohorts'
import { statusLabel } from './format'

export type OverviewData = {
  kind: 'overview'
  stats: Cohort
  bins: { label: string; n: number }[]
}
export type ItemData = {
  kind: 'questions'
  stats: Cohort
  items: ItemStats[]
}
export type GroupData = {
  kind: 'groups'
  stats: Cohort
  by: string
  groups: { name: string; stats: Cohort }[]
  omitted: number
}
export type SeriesData = {
  kind: 'history'
  series: Profile[]
}
/** Builders accept aggregates only. Do not pass Results, raw response bins,
 * filter selections or query strings to the export or print modules. */
export type AnalysisReport = {
  title: string
  season: string
  scope: string
  confirmed: boolean
  data: OverviewData | ItemData | GroupData | SeriesData
}
export const reportNames = {
  overview: 'Score distribution',
  questions: 'Question analysis',
  groups: 'Group comparison',
  history: 'Competition history',
}
export function reportStatus(doc: AnalysisReport) {
  return statusLabel(
    doc.confirmed && (doc.data.kind !== 'history' || doc.data.series.every((s) => s.confirmed))
  )
}
type Cell = string | number
const stat = (value: number | null | undefined): Cell => (value == null ? '' : Number(value.toFixed(6)))
const population = [
  'Scored',
  'Unit',
  'Maximum',
  'Mean',
  'Median',
  'SD',
  'Lowest',
  'Lower quartile',
  'Upper quartile',
  'Highest',
  'Fully answered',
  'Scripts with active questions',
  'Complete (%)',
  'Questions counted',
  'Answered',
  'Full credit',
  'Response (%)',
]
function totals({ counts: c, scores: s, relative, maximum }: Cohort | Profile) {
  return [
    c.scored,
    relative ? 'Percent' : 'Marks',
    stat(maximum),
    ...[s.mean, s.median, s.deviation, s.min, s.lower, s.upper, s.max].map((i) => (s.count ? stat(i) : '')),
    c.complete,
    c.eligible,
    stat(percent(c.complete, c.eligible)),
    c.opportunities,
    c.attempted,
    c.full,
    stat(percent(c.attempted, c.opportunities)),
  ]
}
function questionTable({ items }: ItemData): Cell[][] {
  const header = [
    'Question',
    'Response mode',
    'Status',
    'Scored',
    'Full credit',
    'Partial credit',
    'Other attempted',
    'Blank',
    'Full credit (%)',
    'Blank (%)',
    'Mean item mark',
    'Item SD',
    'Corrected item-total r',
    'Upper group',
    'Upper cutoff (other marks)',
    'Upper full credit (%)',
    'Upper mean marks',
    'Lower group',
    'Lower cutoff (other marks)',
    'Lower full credit (%)',
    'Lower mean marks',
    'Gap (percentage points)',
    'Check',
  ]
  return [
    header,
    ...items.map((i) => {
      const state = i.voided === 'drop' ? 'Dropped' : i.voided === 'credit' ? 'Credit for all' : 'Active'
      const start = [i.index + 1, modeNames[i.mode], state, i.n]
      if (i.voided) return [...start, ...Array<string>(header.length - start.length).fill('')]
      const g = i.comparison
      return [
        ...start,
        i.full,
        i.partial,
        i.n - i.full - i.partial - i.blank,
        i.blank,
        stat(percent(i.full, i.n)),
        stat(percent(i.blank, i.n)),
        stat(i.mean),
        stat(i.deviation),
        stat(i.association),
        ...[g?.high, g?.low].flatMap((t) => [
          stat(t?.n),
          stat(t?.boundary),
          t ? stat(percent(t.full, t.n)) : '',
          stat(t?.mean),
        ]),
        stat(g?.gap),
        i.prompts.map((p) => flagNames[p]).join(' · '),
      ]
    }),
  ]
}
export function analysisTable(report: AnalysisReport): Cell[][] {
  const data = report.data
  if (data.kind === 'history') {
    return [
      [
        'Competition',
        'Season',
        'Paper',
        'Year',
        'Status',
        'Pending',
        'Excluded',
        'Active questions',
        'Question types',
        'Scoring',
        ...population,
        'Mean (% of maximum)',
        'Change from previous (percentage points)',
        'Saved at',
      ],
      ...data.series.map((s, i) => {
        const prev = i ? profileMean(data.series[i - 1]) : null
        const mean = profileMean(s)
        return [
          s.title,
          s.season,
          s.paper,
          s.year,
          statusLabel(s.confirmed),
          s.pending,
          s.excluded,
          s.active,
          s.modes,
          s.rules,
          ...totals(s),
          stat(mean),
          stat(prev !== null && mean !== null ? mean - prev : null),
          s.updated,
        ]
      }),
    ]
  }
  const prefix = [report.title, report.season, report.scope, reportStatus(report)]
  const content: Cell[][] =
    data.kind === 'questions'
      ? questionTable(data)
      : data.kind === 'groups'
        ? [
            ['Grouped by', 'Group', 'Missing field', ...population],
            ...data.groups.map((g) => [data.by, g.name, data.omitted, ...totals(g.stats)]),
          ]
        : [
            ['Band', 'Scripts in band', 'Share (%)', ...population],
            ...data.bins.map((bin) => [
              bin.label,
              bin.n,
              stat(percent(bin.n, data.stats.counts.scored)),
              ...totals(data.stats),
            ]),
          ]
  return content.map((row, i) => [...(i ? prefix : ['Competition', 'Season', 'Scope', 'Results']), ...row])
}
export const analysisCSV = (report: AnalysisReport) => csv(analysisTable(report))
