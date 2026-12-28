import { fmt, mean, norm, topics, type Person, type Stage } from './data'
import { corr } from './models'
export function collect<T>(list: T[], by: (t: T) => string) {
  const groups = new Map<string, T[]>()
  for (const x of list) {
    const key = by(x)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(x)
  }
  return [...groups.entries()]
}
const variance = (a: number[]) => {
  const m = mean(a)
  return mean(a.map((x) => (x - m) ** 2))
}
export function evaluate(group: Stage[], expected: (number | null)[] = []) {
  const active = (group[0]?.items ?? []).filter((q) => !q.q.voided && q.q.right > 0)
  const n = group.length,
    k = active.length
  const totals = group.map((s) => active.reduce((v, q) => v + s.items[q.i].m, 0))
  const v = variance(totals)
  const alpha =
    k >= 2 && n >= 3 && v > 0
      ? (k / (k - 1)) * (1 - active.reduce((s, q) => s + variance(group.map((r) => r.items[q.i].m)), 0) / v)
      : NaN
  const items = active.map((q) => {
    const i = q.i,
      answers = group
        .map((s, j) => ({ a: s.items[i].a, m: s.items[i].m, rest: totals[j] - s.items[i].m }))
        .sort((a, b) => a.rest - b.rest)
    const count = Math.max(1, Math.floor(n * 0.27)),
      lo = answers[count - 1].rest,
      hi = answers[n - count].rest
    const low = hi > lo ? answers.filter((a) => a.rest <= lo) : [],
      high = hi > lo ? answers.filter((a) => a.rest >= hi) : []
    const full = answers.filter((a) => a.m === q.q.right).length
    const rate = (list: typeof answers) => 100 * mean(list.map((a) => Math.max(0, a.m) / q.q.right))
    const discrimination = n >= 8 ? (rate(high) - rate(low)) / 100 : NaN
    const relation = corr(answers.map((a) => [a.m, a.rest]))
    const bands: Record<string, number> = { FOUNDATION: 80, INTERMEDIATE: 55, CHALLENGE: 30 }
    const target = expected[i] ?? bands[norm(q.tag.difficulty)]
    const facility = rate(answers),
      diff = facility - target
    const alerts: string[] = []
    if (n >= 8) {
      if (Math.abs(diff) >= 20) alerts.push(diff < 0 ? 'Harder than expected' : 'Easier than expected')
      if (relation.r < 0 || discrimination < 0) alerts.push('Review key or wording')
      else if (discrimination < 0.15) alerts.push('Weak separation')
      if (answers.filter((a) => !a.a).length / n >= 0.25) alerts.push('Many blanks')
    }
    const choices = collect(answers, (a) => (q.q.mode === 'written' ? fmt(a.m) + ' marks' : a.a || 'Blank'))
      .map(([label, g]) => ({
        label,
        n: g.length,
        full: g.every((a) => a.m === q.q.right),
        low: g.filter((a) => a.rest <= lo && hi > lo).length,
        high: g.filter((a) => a.rest >= hi && hi > lo).length,
        mean: mean(g.map((a) => a.rest)),
      }))
      .sort((a, b) => b.n - a.n)
    return {
      i,
      q,
      target,
      facility,
      diff,
      full,
      blank: answers.filter((a) => !a.a).length,
      relation,
      discrimination,
      alerts,
      choices,
      low: low.length,
      high: high.length,
    }
  })
  const order = [...items].sort((a, b) => b.facility - a.facility || a.i - b.i).map((x) => x.i + 1)
  return { items, order, alpha, n, k }
}
export const paperGroups = (rows: Person[]) => collect(rows, (x) => x.project + '/' + x.result.paper.id)
export const stagesOf = (group: Person[]) =>
  collect(
    group.flatMap((x) => x.stages),
    (s) => s.round?.id ?? 'opening'
  )
export const series = (seq: Person[]) => seq.map((x) => ({ label: x.season, value: x.result.percentile }))
export function trajectory(seq: Person[]) {
  const values = series(seq).map((t) => t.value),
    last = seq.at(-1)!
  const gain = values.at(-1)! - values[0]
  const enough =
    seq.length > 1 &&
    seq.every((p) => p.result.size >= 10) &&
    new Set(seq.map((p) => p.season)).size === seq.length
  const strong = enough && values.every((t) => t >= 90)
  const rising = enough && gain >= 15
  const latent = topics([last.stages[0]])
    .filter((g) => g.n >= 3 && g.full / g.n >= 0.8 && last.result.percentile < 65)
    .map((g) => g.name)
  const proofs = last.stages
    .slice(1)
    .filter((s) => s.max > 0 && s.mark / s.max >= 0.75 && last.result.percentile < 75)
  const flags = [
    ...(strong ? ['Consistent top decile'] : []),
    ...(rising ? ['Rapid progress'] : []),
    ...latent.map((t) => 'Subject strength · ' + t),
    ...proofs.map((s) => 'Later strength · ' + s.title),
  ]
  return { gain, flags, strong, rising, latent, proofs, enough }
}
export function conversion(rows: Person[]) {
  const invited = rows.filter((p) => p.invited),
    sat = invited.filter((p) => p.stages.length > 1)
  const pctScores = sat.flatMap((p) =>
    p.stages
      .slice(1)
      .filter((s) => s.max > 0)
      .map((s) => (100 * s.mark) / s.max)
  )
  return {
    invited: invited.length,
    sat: sat.length,
    rate: invited.length ? (100 * sat.length) / invited.length : NaN,
    score: mean(pctScores),
  }
}
export function trends(rows: Person[]) {
  return paperGroups(rows)
    .flatMap(([, group]) =>
      stagesOf(group).flatMap(([, stages]) =>
        topics(stages).map((t) => ({
          season: group[0].season,
          event: group[0].event,
          paper: group[0].result.paper.title,
          stage: stages[0].round?.title ?? 'Opening',
          topic: t.name,
          n: stages.length,
          items: t.n / stages.length,
          value: t.value,
          full: (t.full * 100) / t.n,
        }))
      )
    )
    .sort((a, b) => a.season.localeCompare(b.season, 'en', { numeric: true }))
}
