import { groupsFor, summary, tickStep, valueFor } from '../../analysis/metrics'
import type { Project, Result } from '../../core/types'
import { sourceChanges, sourcePool } from '../link'
import { standings, type Round, type RoundEntry } from '../model'

/** A blank answer, a recorded zero and an unentered mark are three different
 * observations. Only the round's official complete standings are scored. */
export type Score = {
  score: number
  maximum: number
  marks: number[]
  rank: number
  size: number
}
export type Stage = {
  id: string
  title: string
  round?: Round
  confirmed: boolean
  scores: Map<string, Score>
  entries: Map<string, RoundEntry>
}
export type RoundIndex = {
  opening: Map<string, Result>
  stages: Map<string, Stage>
  groups: Group[]
}
export type Group = {
  key: string
  label: string
  get: (row: Result) => string | null
}
export type Status = 'scored' | 'unfinished' | 'pending' | 'absent' | 'withdrawn'
export type Change = 'higher' | 'equal' | 'lower' | 'unpaired'
export type Candidate = {
  id: string
  entry: RoundEntry
  name: string
  opening?: Result
  earlier?: Score
  later?: Score
  before: number | null
  after: number | null
  delta: number | null
  status: Status
  change: Change
}
export const statusNames: Record<Status, string> = {
  scored: 'Scored',
  unfinished: 'Present, unfinished',
  pending: 'Pending',
  absent: 'Absent',
  withdrawn: 'Withdrawn',
}
export const changeNames: Record<Change, string> = {
  higher: 'Higher',
  equal: 'Unchanged',
  lower: 'Lower',
  unpaired: 'No comparison',
}
export const natural = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' })
export const openingId = ''
export const cautionN = 10

export function buildIndex(project: Project, results: Result[]): RoundIndex {
  const opening = new Map(results.map((r) => [r.script.id, r]))
  const stages = new Map<string, Stage>([
    [
      openingId,
      {
        id: openingId,
        title: 'Opening papers',
        confirmed: project.confirmed,
        scores: opening,
        entries: new Map(),
      },
    ],
  ])
  const rounds = project.progression?.rounds ?? []
  // A locked descendant is still provisional if an ancestor has changed.
  // Check each link once. Branches share their parent’s indexed source pool.
  const pools = new Map<string, ReturnType<typeof sourcePool>>()
  for (const round of rounds) {
    const prior = round.sourceId || openingId
    const confirmed = !!round.confirmedAt && !!stages.get(prior)?.confirmed
    if (confirmed && !pools.has(prior)) pools.set(prior, sourcePool(round.sourceId, rounds, results))

    stages.set(round.id, {
      id: round.id,
      title: round.title,
      round,
      confirmed: confirmed && !sourceChanges(round, pools.get(prior)!).stale,
      entries: new Map(round.entries.map((e) => [e.scriptId, e])),
      scores: new Map(standings(round).map((r) => [r.entry.scriptId, r])),
    })
  }
  const groups: Group[] = [{ key: 'paper', label: 'Opening paper', get: (r) => r.paper.code }]
  if (project.preset.papers.some((p) => p.year))
    groups.push({ key: 'year', label: 'Year group', get: (r) => r.paper.year })
  for (const g of groupsFor(project.preset.papers)) {
    groups.push({ key: 'choice-' + g.key, label: g.label, get: (r) => valueFor(r, g) })
  }
  return { opening, stages, groups }
}

/** Restrict comparisons to the selected track, even when candidates share
 * parallel competitions. Most recent parent is offered first. */
export function baselines(index: RoundIndex, target: Stage) {
  const seen = new Set([target.id])
  const list: Stage[] = []
  let stage: Stage | undefined = target
  while (stage?.round?.sourceId && !seen.has(stage.round.sourceId)) {
    stage = index.stages.get(stage.round.sourceId)
    if (stage) {
      list.push(stage)
      seen.add(stage.id)
    }
  }
  list.push(index.stages.get(openingId)!)
  return list
}

export function percentage(result?: Score) {
  return result && result.maximum > 0 ? (result.score / result.maximum) * 100 : null
}
function difference(before: number | null, after: number | null) {
  if (before === null || after === null) return null
  const delta = after - before
  return Math.abs(delta) <= Number.EPSILON * 4 * Math.max(Math.abs(before), Math.abs(after)) ? 0 : delta
}

export function statusOf(entry: RoundEntry, mark?: Score): Status {
  if (mark) return 'scored'
  return entry.status === 'present' ? 'unfinished' : entry.status
}

/** Join on the durable opening script, never a provisional name or local code. */
export function entrants(index: RoundIndex, target: Stage, baseline: Stage): Candidate[] {
  return [...target.entries].map(([id, entry]) => {
    const opening = index.opening.get(id)
    const earlier = baseline.scores.get(id),
      later = target.scores.get(id)
    const before = percentage(earlier),
      after = percentage(later)
    const delta = difference(before, after)
    return {
      id,
      entry,
      name: opening?.student || entry.name,
      opening,
      earlier,
      later,
      before,
      after,
      delta,
      status: statusOf(entry, later),
      change: delta === null ? 'unpaired' : delta > 0 ? 'higher' : delta < 0 ? 'lower' : 'equal',
    }
  })
}

export function history(index: RoundIndex, id: string) {
  return [...index.stages.values()].flatMap((stage) => {
    const entry = stage.entries.get(id)
    if (stage.round && !entry) return []
    const score = stage.scores.get(id)
    const prior = index.stages.get(stage.round?.sourceId || openingId)
    return [
      {
        stage,
        entry,
        score,
        pct: percentage(score),
        prior,
        delta: stage.round ? difference(percentage(prior?.scores.get(id)), percentage(score)) : null,
        status: entry ? statusNames[statusOf(entry, score)] : score ? 'Scored' : 'Unavailable',
      },
    ]
  })
}

function values(data: number[]) {
  if (!data.length) return null
  const stats = summary(data)
  // Summing repeated decimal marks can introduce a tiny spurious spread.
  return difference(stats.min, stats.max) === 0 ? { ...stats, mean: stats.median, deviation: 0 } : stats
}

/** Use identical membership throughout a track. Comparing adjacent pairs
 * independently can create a misleading trend when attendance changes. */
export function matchedTrack(earlier: Stage[], target: Stage, rows: Candidate[]) {
  const route = [...earlier].reverse().concat(target)
  const matched = rows.filter(({ id }) => route.every((s) => percentage(s.scores.get(id)) !== null))
  let previous: number | null = null
  const stages = route.map(({ title, scores }) => {
    const stats = values(matched.map(({ id }) => percentage(scores.get(id))!))
    const mean = stats?.mean ?? null
    const change = difference(previous, mean)
    previous = mean
    return { title, count: matched.length, mean, median: stats?.median ?? null, change }
  })
  return { matched, stages }
}
/** Pearson r on matched percentage pairs only. With few pairs or a
 * constant input the value has little meaning and is withheld. */
export function pairedCorrelation(x: number[], y: number[]) {
  if (x.length < cautionN || x.length !== y.length) return null
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
  const mx = avg(x),
    my = avg(y)
  let xx = 0,
    yy = 0,
    xy = 0
  let varyingX = false,
    varyingY = false
  x.forEach((v, i) => {
    const dx = v - mx,
      dy = y[i] - my
    xx += dx * dx
    yy += dy * dy
    xy += dx * dy
    varyingX ||= difference(v, x[0]) !== 0
    varyingY ||= difference(y[i], y[0]) !== 0
  })
  return varyingX && varyingY && xx > 0 && yy > 0 ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : null
}

export function roundSummary(rows: Candidate[], sourceCount: number) {
  const statuses: Record<Status, number> = { scored: 0, unfinished: 0, pending: 0, absent: 0, withdrawn: 0 }
  const changes: Record<Change, number> = { higher: 0, equal: 0, lower: 0, unpaired: 0 }
  const scores: number[] = [],
    rates: number[] = [],
    from: number[] = [],
    to: number[] = [],
    shifts: number[] = []
  let sourceMembers = 0
  for (const row of rows) {
    statuses[row.status]++
    changes[row.change]++
    if (row.earlier) sourceMembers++
    if (row.later) scores.push(row.later.score)
    if (row.after !== null) rates.push(row.after)
    if (row.before !== null && row.after !== null && row.delta !== null) {
      from.push(row.before)
      to.push(row.after)
      shifts.push(row.delta)
    }
  }
  const present = statuses.scored + statuses.unfinished
  return {
    entered: rows.length,
    active: rows.length - statuses.withdrawn,
    present,
    statuses,
    sourceCount,
    sourceMembers,
    marks: values(scores),
    bands: distribution(rows).map(({ low, high, exclusive, rows }) => ({
      low,
      high,
      exclusive,
      n: rows.length,
    })),
    percentages: values(rates),
    pairs: shifts.length,
    changes,
    before: values(from),
    after: values(to),
    change: values(shifts),
    correlation: pairedCorrelation(from, to),
  }
}
export type RoundSummary = ReturnType<typeof roundSummary>

function membership(group: Group, opening?: Result) {
  const raw = opening ? group.get(opening)?.trim() : null
  return {
    key: raw ? 'value-' + raw : opening ? 'empty' : 'unavailable',
    label: raw || (opening ? 'Unrecorded' : 'Opening result unavailable'),
  }
}
/** Eligibility belongs to the reviewed register. Keep the denominator
 * independent of the earlier stage currently selected for mark comparisons. */
export function eligibility(
  index: RoundIndex,
  round: Round,
  rows: Candidate[],
  filter?: { group: Group; key: string }
) {
  const { kind } = round.selection
  if (!['invite', 'rank', 'minimum'].includes(kind)) return undefined
  const ids = new Set(
    round.eligibleIds.filter(
      (id) => !filter || membership(filter.group, index.opening.get(id)).key === filter.key
    )
  )
  const entered = rows.filter((r) => ids.has(r.id))
  return {
    invited: kind === 'invite',
    eligible: ids.size,
    entered: entered.length,
    present: entered.filter((r) => r.entry.status === 'present').length,
    scored: entered.filter((r) => r.later).length,
    extra: rows.length - entered.length,
  }
}
export type Eligibility = ReturnType<typeof eligibility>

export function compareGroups(index: RoundIndex, rows: Candidate[], baseline: Stage, group: Group) {
  const groups = new Map<string, { key: string; label: string; rows: Candidate[]; sourceCount: number }>()
  function bucket(opening?: Result) {
    const { key, label } = membership(group, opening)
    let g = groups.get(key)
    if (!g) {
      g = {
        key,
        label,
        rows: [],
        sourceCount: 0,
      }
      groups.set(key, g)
    }
    return g
  }
  for (const id of baseline.scores.keys()) bucket(index.opening.get(id)).sourceCount++
  for (const row of rows) bucket(row.opening).rows.push(row)
  return [...groups.values()]
    .map((g) => ({ ...g, stats: roundSummary(g.rows, g.sourceCount) }))
    .sort((a, b) => natural.compare(a.label, b.label))
}

/** Mark intervals partition the entire observed score range, including
 * negative marks. Interior lower bounds are inclusive. */
export function distribution(rows: Candidate[]) {
  const scores = rows.flatMap((row) => (row.later ? [row.later.score] : []))
  if (!scores.length) return []
  const lo = Math.min(...scores),
    hi = Math.max(...scores)
  const integer = scores.every(Number.isInteger)
  const labels =
    lo === hi ? 1 : Math.min(integer ? hi - lo + 1 : 10, Math.max(2, Math.ceil(Math.sqrt(scores.length))), 10)
  const span = +(hi - lo).toFixed(4)
  const step = integer ? Math.ceil((hi - lo + 1) / labels) : tickStep(span, labels)
  const count = integer ? Math.floor((hi - lo) / step) + 1 : Math.max(1, Math.ceil(span / step - 1e-10))
  const bins = Array.from({ length: count }, (_, i) => ({
    low: +(lo + i * step).toFixed(6),
    high: i === count - 1 ? hi : +(lo + (i + 1) * step - (integer ? 1 : 0)).toFixed(6),
    exclusive: !integer && i !== count - 1,
    rows: [] as Candidate[],
  }))
  for (const row of rows) {
    if (!row.later) continue
    const key = Math.max(
      0,
      Math.min(count - 1, Math.floor(+(row.later.score - lo).toFixed(4) / step + 1e-10))
    )
    bins[key].rows.push(row)
  }
  return bins
}

export type ScoreBand = ReturnType<typeof distribution>[number]
