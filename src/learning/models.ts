import { finalise } from '../core/scoring'
import type { Person } from './data'
import { fmt, mean } from './data'
export function corr(pairs: number[][]) {
  const clean = pairs.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b))
  const n = clean.length
  if (n < 3) return { n, r: NaN, range: '—' }
  const x = mean(clean.map((a) => a[0])),
    y = mean(clean.map((a) => a[1]))
  let xx = 0,
    yy = 0,
    xy = 0
  for (const [a, b] of clean) {
    xx += (a - x) ** 2
    yy += (b - y) ** 2
    xy += (a - x) * (b - y)
  }
  const r = xx && yy ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : NaN
  const h = 1.96 / Math.sqrt(n - 3)
  const ci = (sign: number) => Math.tanh(Math.atanh(r) + sign * h).toFixed(2)
  return {
    n,
    r,
    range: n < 5 || !Number.isFinite(r) || Math.abs(r) === 1 ? 'Insufficient data' : ci(-1) + ' to ' + ci(1),
  }
}
function ranks(x: number[]) {
  const sorted = [...x].sort((a, b) => a - b),
    m = new Map<number, number>()
  for (let i = 0; i < x.length;) {
    let j = i + 1
    while (sorted[j] === sorted[i]) j++
    m.set(sorted[i], (i + 1 + j) / 2)
    i = j
  }
  return x.map((a) => m.get(a)!)
}
export function spearman(pairs: number[][]) {
  const a = ranks(pairs.map((v) => v[0])),
    b = ranks(pairs.map((v) => v[1]))
  return corr(a.map((v, i) => [v, b[i]])).r
}
export function groups(rows: Person[]) {
  const buckets = new Map<string, Person[]>()
  for (const row of rows) {
    const key = row.project + '|' + row.result.paper.id
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(row)
  }
  return [...buckets.values()]
}
export type Settings = {
  places: number
  penalty: number
  drop: number
  topic: string
  weight: number
  minimum: string
  near: number
  stage: string
}
export function simulate(group: Person[], cfg: Settings) {
  const first = group[0],
    paper = first.result.paper,
    inv = group.filter((x) => x.invited)
  const realCut = inv.length ? Math.min(...inv.map((x) => x.result.score)) : NaN
  const count = cfg.places || inv.length || Math.min(20, group.length)
  function recalc(x: Person, drop = -1, change = true) {
    const marks = x.stages[0].items.map(({ m, tag, q, i }) => {
      if (i === drop || (change && i === cfg.drop)) return 0
      if (!change || q.voided) return m
      return m * (m < 0 ? cfg.penalty : 1) * (cfg.topic && tag.topic === cfg.topic ? cfg.weight : 1)
    })
    return finalise(paper, marks).score
  }
  const cut = (scores: number[], places: number) =>
    scores.sort((a, b) => b - a)[Math.min(places, scores.length) - 1]
  const scores = group.map((x) => recalc(x))
  const line = cfg.minimum.trim() ? Number(cfg.minimum) : cut([...scores], count)
  const cases = group.map((x, i) => ({
    x,
    score: scores[i],
    selected: scores[i] >= line,
    stage: cfg.stage ? x.stages.slice(1).find((s) => s.title === cfg.stage) : x.stages[1],
  }))
  const matched = cases.flatMap(({ x, stage }) =>
    stage && stage.max > 0 && x.result.maximum > 0 ? [{ x, y: (100 * stage.mark) / stage.max }] : []
  )
  const pairs = matched.map(({ x, y }) => [(100 * x.result.score) / x.result.maximum, y])
  const awards = [...new Set(group.map((x) => x.result.certificate?.label).filter(Boolean))].map((label) => {
    const set = group.filter((x) => x.result.certificate?.label === label)
    return {
      label,
      n: set.length,
      low: Math.min(...set.map((x) => x.result.score)),
      place: Math.max(...set.map((x) => x.result.rank)),
    }
  })
  const items = first.stages[0].items
    .filter((item) => !item.q.voided)
    .map((item) => {
      const j = item.i
      const without = group.map(
        (x) =>
          finalise(
            paper,
            x.result.marks.map((v, i) => (i === j ? 0 : v))
          ).score
      )
      const sorted = [...without].sort((a, b) => b - a)
      const boundary = sorted[Math.min(count, sorted.length) - 1]
      const swaps = group.filter((x, i) => x.invited !== without[i] >= boundary).length
      return {
        item,
        swaps,
        boundary,
        relation: corr(matched.map(({ x, y }) => [x.result.marks[j], y])),
        awards: awards.map((a) => ({ label: a.label, delta: sorted[a.place - 1] - a.low })),
      }
    })
  const near = group.filter(
    (x) => !x.invited && realCut - x.result.score >= 0 && realCut - x.result.score <= cfg.near
  )
  return {
    label: first.season + ' · ' + first.event + ' · ' + paper.title,
    items,
    awards,
    group,
    inv,
    near,
    realCut,
    line,
    cases,
    pairs,
    matched,
    relation: corr(pairs),
    rho: spearman(pairs),
  }
}
export function matrix(g: ReturnType<typeof simulate>) {
  const labels = [...new Set(g.items.map((x) => x.item.tag.topic).filter(Boolean))].slice(0, 20)
  const columns = ['Opening %', 'Later %', ...labels]
  const values = g.matched.map(({ x, y }) => [
    (x.result.score / x.result.maximum) * 100,
    y,
    ...labels.map((t) => {
      const a = x.stages[0].items.filter((item) => item.tag.topic === t && !item.q.voided)
      return (100 * a.reduce((s, i) => s + i.m, 0)) / a.reduce((s, i) => s + i.q.right, 0)
    }),
  ])
  return {
    columns,
    rows: columns.map((name, i) => [
      name,
      ...columns.map((_, j) => {
        const r = corr(values.map((x) => [x[i], x[j]])).r
        return Number.isFinite(r) ? r.toFixed(2) : fmt(r)
      }),
    ]),
  }
}
