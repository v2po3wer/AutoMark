import type { Project } from '../core/types'
import { csv } from '../core/io'

export type Counts = Record<string, number>
export function activeCounts(preset: Project['preset'], counts?: Counts) {
  if (!counts) return
  const pairs = preset.papers
    .filter((p) => Object.hasOwn(counts, p.id))
    .map((p) => [p.id, counts[p.id]] as const)
  return pairs.length ? Object.fromEntries(pairs) : undefined
}

export function parseCounts(values: Record<string, string>) {
  const entries = Object.entries(values).filter(([, n]) => n.trim() !== '')
  if (entries.some(([, n]) => !/^\d{1,5}$/.test(n.trim()) || +n > 20000))
    return { error: 'Enter whole numbers between 0 and 20,000, or leave a paper blank.' }
  if (entries.reduce((n, [, v]) => n + Number(v), 0) > 20000)
    return { error: 'The expected total exceeds the 20,000 scripts a project can hold.' }
  return { counts: Object.fromEntries(entries.map(([k, n]) => [k, Number(n)])) }
}

type Source = Pick<Project, 'scripts' | 'preset' | 'roster' | 'expectedScripts'>
export function reconcile(p: Source, targets = p.expectedScripts) {
  const papers = p.preset.papers.map((q) => ({
    id: q.id,
    code: q.code,
    title: q.title,
    expected: targets && Object.hasOwn(targets, q.id) ? targets[q.id] : undefined,
    received: 0,
    excluded: 0,
    pending: 0,
    scored: 0,
    registered: 0,
  }))
  const byPaper = new Map(papers.map((row) => [row.id, row]))
  let unknown = 0,
    excluded = 0,
    uncertain = 0,
    duplicates = 0
  for (const entry of p.roster) {
    const row = byPaper.get(entry.paperId)
    if (row) row.registered++
  }
  for (const scan of p.scripts) {
    const row = byPaper.get(scan.paperId)
    if (scan.status === 'excluded') {
      excluded++
      if (row) row.excluded++
      continue
    }
    if (!row) {
      unknown++
      continue
    }
    row.received++
    if (scan.status === 'pending') {
      row.pending++
      if (scan.issues.some((f) => f.kind === 'paper' || f.kind === 'registration')) uncertain++
      if (scan.issues.some((f) => f.kind === 'duplicate')) duplicates++
    } else row.scored++
  }
  const tracked = papers.filter((row) => row.expected !== undefined)
  const missing = tracked.reduce((n, r) => n + Math.max(0, r.expected! - r.received), 0)
  const extra = tracked.reduce((n, r) => n + Math.max(0, r.received - r.expected!), 0)
  const mismatch = tracked.filter((row) => row.received !== row.expected)
  const totals = tracked.reduce(
    (sum, row) => ({ received: sum.received + row.received, expected: sum.expected + row.expected! }),
    { received: 0, expected: 0 }
  )
  return {
    papers,
    unknown,
    excluded,
    uncertain,
    duplicates,
    missing,
    extra,
    mismatch,
    totals,
    tracked: tracked.length,
  }
}

export type Reconciliation = ReturnType<typeof reconcile>
export function difference(row: Reconciliation['papers'][number]) {
  if (row.expected === undefined) return 'No target'
  const gap = row.received - row.expected
  return gap === 0 ? 'Matches' : Math.abs(gap) + (gap > 0 ? ' extra' : ' short')
}
export function countSummary(r: Reconciliation) {
  if (!r.tracked) return 'Set a headcount for each paper'
  const alerts = [
    r.missing && r.missing + ' short',
    r.extra && r.extra + ' extra',
    r.unknown && r.unknown + ' unassigned',
  ].filter(Boolean)
  if (alerts.length) return alerts.join(' · ')
  if (r.duplicates || r.uncertain) return 'Check flagged scans'
  return r.tracked === r.papers.length
    ? 'All paper counts match'
    : r.tracked + ' of ' + r.papers.length + ' papers have a target'
}
export function countsCsv(r: Reconciliation) {
  const excludedUnknown = r.excluded - r.papers.reduce((s, row) => s + row.excluded, 0)
  return csv([
    ['Paper code', 'Paper', 'Expected', 'Included scans', 'To review', 'Scored', 'Excluded', 'Count check'],
    ...r.papers.map((row) => [
      row.code,
      row.title,
      row.expected ?? '',
      row.received,
      row.pending,
      row.scored,
      row.excluded,
      difference(row),
    ]),
    ...(r.unknown || excludedUnknown
      ? [
          [
            '',
            'Unassigned',
            '',
            r.unknown,
            r.unknown,
            0,
            excludedUnknown,
            r.unknown ? 'Check paper' : 'Excluded',
          ],
        ]
      : []),
  ])
}
