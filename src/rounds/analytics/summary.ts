import { csv } from '../../core/io'
import { roundFormat, roundMaximum } from '../model'
import {
  history,
  statusNames,
  type Candidate,
  type Eligibility,
  type RoundIndex,
  type RoundSummary,
  type Stage,
  type matchedTrack,
} from './cohort'
import { bandLabel } from './format'
import { type Item, modes } from './items'

/** Aggregate export boundary. No scripts, entries, question keys, raw
 * responses, school details, user-written notes or candidate/group fields. */
export function staffSummary(
  target: Stage,
  baseline: Stage,
  totals: RoundSummary,
  items: Item[],
  provisional: boolean,
  track: ReturnType<typeof matchedTrack>['stages'] = [],
  register?: Eligibility
) {
  const round = target.round!
  return {
    title: target.title,
    baseline: baseline.title,
    date: round.date,
    mode: roundFormat(round),
    maximum: roundMaximum(round),
    state: provisional ? 'Provisional' : 'Confirmed',
    totals,
    items,
    track,
    register,
  }
}
export type StaffSummary = ReturnType<typeof staffSummary>
const precise = (n: number | null | undefined) => (n == null ? '' : Number(n.toFixed(8)))

export function summaryCSV(report: StaffSummary) {
  const { totals: t } = report
  const rows: (number | string)[][] = [
    ['Round', 'Date', 'Type', 'Compared with', 'Status', 'Section', 'Metric', 'Value', 'Unit', 'Base count'],
  ]
  function add(area: string, metric: string, value: number | null | undefined, unit: string, n?: number) {
    rows.push([
      report.title,
      report.date,
      report.mode,
      report.baseline,
      report.state,
      area,
      metric,
      precise(value),
      unit,
      n ?? '',
    ])
  }
  const headcount = (name: string, count: number) => add('Attendance', name, count, 'entries', t.entered)
  headcount('Entries', t.entered)
  headcount('Present', t.present)
  for (const key of Object.keys(t.statuses) as (keyof typeof t.statuses)[]) {
    headcount(statusNames[key], t.statuses[key])
  }
  add(
    'Attendance',
    'Present among active entries',
    t.active ? (100 * t.present) / t.active : null,
    '%',
    t.active
  )
  add('Entry', 'Entered from comparison stage', t.sourceMembers, 'entries', t.sourceCount)
  const e = report.register
  if (e) {
    const label = e.invited ? 'Invitation list' : 'Eligibility list'
    add(label, 'Listed at register review', e.eligible, 'candidates')
    add(label, 'Entered', e.entered, 'candidates', e.eligible)
    add(label, 'Present', e.present, 'candidates', e.eligible)
    add(label, 'Scored', e.scored, 'candidates', e.eligible)
    add(label, 'Entries outside list', e.extra, 'entries', t.entered)
  }
  add(
    'Entry',
    'Entry rate among scored candidates',
    t.sourceCount ? (100 * t.sourceMembers) / t.sourceCount : null,
    '%',
    t.sourceCount
  )
  add('Scores', 'Maximum available', report.maximum, 'marks')
  for (const [key, label] of [
    ['mean', 'Mean'],
    ['median', 'Median'],
    ['lower', 'Lower quartile'],
    ['upper', 'Upper quartile'],
    ['deviation', 'Population standard deviation'],
    ['min', 'Lowest'],
    ['max', 'Highest'],
  ] as const) {
    add('Scores', label, t.marks?.[key], 'marks', t.statuses.scored)
  }
  add('Scores', 'Mean', t.percentages?.mean, '%', t.percentages?.count ?? 0)
  for (const band of t.bands) add('Mark ranges', bandLabel(band), band.n, 'entries', t.statuses.scored)
  add('Paired scores', 'Completed both with a positive maximum', t.pairs, 'entries', t.entered)
  add('Paired scores', 'Earlier mean', t.before?.mean, '%', t.pairs)
  add('Paired scores', 'This round mean', t.after?.mean, '%', t.pairs)
  add('Paired scores', 'Mean change', t.change?.mean, 'percentage points', t.pairs)
  add('Paired scores', 'Median change', t.change?.median, 'percentage points', t.pairs)
  add('Paired scores', 'Higher', t.changes.higher, 'entries', t.pairs)
  add('Paired scores', 'Unchanged', t.changes.equal, 'entries', t.pairs)
  add('Paired scores', 'Lower', t.changes.lower, 'entries', t.pairs)
  add('Paired scores', 'No comparison', t.changes.unpaired, 'entries', t.entered)
  add('Paired scores', 'Pearson correlation', t.correlation, 'r', t.pairs)
  report.track.forEach((s, i) => {
    const area = 'Matched across all stages · ' + (i + 1) + ' · ' + s.title
    add(area, 'Mean', s.mean, '%', s.count)
    add(area, 'Median', s.median, '%', s.count)
    if (i) add(area, 'Mean change from previous stage', s.change, 'percentage points', s.count)
  })
  for (const q of report.items) {
    const item = 'Q' + q.number + ' · ' + modes[q.mode]
    if (q.voided) {
      add(item, q.voided === 'drop' ? 'Dropped' : 'Full credit for all', q.maximum, 'marks')
      continue
    }
    add(item, 'Maximum available', q.maximum, 'marks')
    add(item, 'Mean mark', q.mean, 'marks', q.count)
    add(item, q.mode === 'written' ? 'Full mark' : 'Correct', q.full, 'entries', q.count)
    if (q.mode === 'written' || q.mode === 'all') add(item, 'Partial credit', q.partial, 'entries', q.count)
    if (q.mode === 'written') add(item, 'Recorded zero', q.writtenZeros, 'entries', q.count)
    add(item, 'Blank', q.blanks, 'entries', q.count)
    add(item, 'Item-rest correlation', q.discrimination, 'r', q.count)
  }
  return csv(rows)
}

/** Private download, always requested separately and explicitly confirmed.
 * Include previous ranks with their actual denominators. Avoid exporting
 * email addresses, notes, source files, answer keys or internal identities. */
export function comparisonCSV(rows: Candidate[], target: Stage, baseline: Stage, provisional: boolean) {
  return csv([
    [
      'Candidate',
      'Round code',
      'Opening paper',
      'Earlier stage',
      'Earlier score',
      'Earlier maximum',
      'Earlier %',
      'Earlier rank',
      'Earlier cohort',
      'This round',
      'Status',
      'Score',
      'Maximum',
      'Score %',
      'Rank',
      'Cohort',
      'Change (percentage points)',
      'Results',
    ],
    ...rows.map((row) => [
      row.name,
      row.entry.code,
      row.opening?.paper.code ?? '',
      baseline.title,
      row.earlier?.score ?? '',
      row.earlier?.maximum ?? '',
      precise(row.before),
      row.earlier?.rank ?? '',
      row.earlier?.size ?? '',
      target.title,
      statusNames[row.status],
      row.later?.score ?? '',
      row.later?.maximum ?? '',
      precise(row.after),
      row.later?.rank ?? '',
      row.later?.size ?? '',
      precise(row.delta),
      provisional ? 'Provisional' : 'Confirmed',
    ]),
  ])
}
export function historyCSV(index: RoundIndex, row: Candidate) {
  return csv([
    [
      'Candidate',
      'Round',
      'Date',
      'Status',
      'Score',
      'Maximum',
      'Score %',
      'Rank',
      'Cohort',
      'Compared with',
      'Change (percentage points)',
      'Results',
      'Code at stage',
    ],
    ...history(index, row.id).map(({ stage, status, score, pct, prior, delta, entry }) => [
      row.name,
      stage.title,
      stage.round?.date ?? '',
      status,
      score?.score ?? '',
      score?.maximum ?? '',
      precise(pct),
      score?.rank ?? '',
      score?.size ?? '',
      stage.round ? (prior?.title ?? '') : '',
      precise(delta),
      stage.confirmed ? 'Confirmed' : 'Provisional',
      entry?.code ?? row.opening?.script.studentCode ?? '',
    ]),
  ])
}
