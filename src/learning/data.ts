import type { Project, Result, Paper, Question } from '../core/types'
import { fixedRound } from '../data/follow'
import { suggested } from '../data/topics'
import { rankProject } from '../core/scoring'
import { roundWarnings } from '../rounds/link'
import { standings, type Round, type RoundResult } from '../rounds/model'
import { award, solved, valueOf } from './proof'
import { initialProof, emptyTag, type Tag, type Learning } from './schema'
export const fmt = (x: number | undefined) =>
  x === undefined || !Number.isFinite(x) ? '—' : Number(x.toFixed(1)).toString()
export const pct = (x: number | undefined) => fmt(x) + (x !== undefined && Number.isFinite(x) ? '%' : '')
export const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
export const norm = (s: string) => s.normalize('NFKC').trim().toUpperCase()
export const names = (s: string) => norm(s).replace(/[^\p{L}\p{N}]/gu, '')
export const fresh = (): Learning => ({ ids: {}, tags: {}, peers: [] })
export const tagKey = (paper: Paper, r?: Round) =>
  r ? 'r_' + r.id + (fixedRound ? '_' + paper.id : '') : 'p_' + paper.id
export function getTags(p: Project, paper: Paper, r?: Round) {
  const tags = p.learning?.tags[tagKey(paper, r)],
    qs = r?.questions ?? paper.questions
  const seeds =
    p.preset.season === '2027'
      ? suggested(paper.code, !!r, paper.questions.map((q) => q.correct).join(''))
      : []
  return qs.map((_, i) => {
    const [topic, sub] = (seeds[i] ?? '|').split('|')
    return (
      tags?.[i] ?? {
        ...emptyTag,
        topic,
        sub,
        difficulty: topic
          ? r
            ? 'Proof'
            : i < 10
              ? 'Foundation'
              : i < 20
                ? 'Intermediate'
                : 'Challenge'
          : '',
      }
    )
  })
}
export type Item = { q: Question; a: string; m: number; tag: Tag; i: number; comment: string }
export type Stage = {
  title: string
  items: Item[]
  mark: number
  max: number
  rank: number
  size: number
  award: string
  summary: string
  round?: Round
  solves?: number
}
export type Person = {
  targets?: string[]
  automatic?: boolean
  id: string
  name: string
  result: Result
  stages: Stage[]
  season: string
  event: string
  project: string
  invited: boolean
}
export function eventRows(p: Project, results = rankProject(p)): Person[] {
  const rounds = p.progression?.rounds ?? []
  const valid = rounds.filter((r) => r.confirmedAt && !roundWarnings(r, rounds, results, p.confirmed).length)
  const scores = new Map(valid.map((r) => [r, new Map(standings(r).map((x) => [x.entry.scriptId, x]))]))
  const cache = new Map<string, Tag[]>()
  function stage(a: Result, r?: Round, row?: RoundResult): Stage {
    const key = tagKey(a.paper, r)
    if (!cache.has(key)) cache.set(key, getTags(p, a.paper, r))
    const tags = cache.get(key)!,
      data = row ?? a
    const proof = r?.proof ?? initialProof(),
      book = proof.books[a.script.id]
    const items = (r?.questions ?? a.paper.questions).map((q, i) => {
      const d = book?.marks[i]
      return {
        q,
        i,
        m: data.marks[i],
        a: row ? (row.entry.answers[i] ?? '') : (a.script.answers[i] ?? ''),
        tag: tags[i],
        comment: d && valueOf(d) === data.marks[i] ? d.comment : '',
      }
    })
    const n = r && fixedRound ? solved(data.marks, proof) : undefined
    return {
      title: r?.title ?? a.paper.title,
      items,
      mark: data.score,
      max: data.maximum,
      rank: data.rank,
      size: data.size,
      award: r ? (n !== undefined ? award(n, proof) : '') : (a.certificate?.label ?? ''),
      summary: book?.summary ?? '',
      round: r,
      solves: n,
    }
  }
  return results.map((a) => {
    const stages = [stage(a)]
    for (const r of valid) {
      const rr = scores.get(r)?.get(a.script.id)
      if (rr) stages.push(stage(a, r, rr))
    }
    return {
      name: a.student,
      targets: p.learning?.targets?.[a.script.id],
      automatic:
        !p.learning?.ids[a.script.id] || p.learning.generated?.[a.script.id] === p.learning.ids[a.script.id],
      id: norm(p.learning?.ids[a.script.id] ?? ''),
      season: p.learning?.year || p.preset.season || p.created.slice(0, 4),
      project: p.id,
      event: p.name,
      result: a,
      stages,
      invited: a.invites.length > 0,
    }
  })
}
export function timeline(rows: Person[]) {
  const index = new Map<string, Person[]>(),
    seen = new Set<string>(),
    dupes = new Set<string>()
  for (const x of rows)
    if (x.id) {
      const k = x.project + '/' + x.id
      if (seen.has(k)) dupes.add(x.id)
      seen.add(k)
      const items = index.get(x.id) ?? []
      items.push(x)
      index.set(x.id, items)
    }
  for (const [id, list] of index) {
    if (dupes.has(id)) index.delete(id)
    else
      list.sort(
        (a, b) => a.season.localeCompare(b.season, 'en', { numeric: true }) || a.event.localeCompare(b.event)
      )
  }
  return index
}
export const topics = (stages: Stage[], field: 'topic' | 'sub' | 'technique' = 'topic') => {
  const groups = new Map<string, { n: number; points: number; max: number; full: number; missed: number }>()
  for (const s of stages)
    for (const { tag, q, m, a } of s.items) {
      const name = tag[field].trim()
      if (!name || q.voided || q.right <= 0) continue
      const g = groups.get(name) ?? { n: 0, points: 0, max: 0, full: 0, missed: 0 }
      g.n++
      g.points += m
      g.max += q.right
      if (m === q.right) g.full++
      if (!a) g.missed++
      groups.set(name, g)
    }
  return Array.from(groups, ([name, g]) => ({ ...g, name, value: (100 * g.points) / g.max })).sort(
    (a, b) => b.value - a.value
  )
}
export function advice(s: Stage) {
  const tools: Record<string, string> = {
    Geometry: 'Redraw the diagram, mark equal lengths and angles, then justify each relationship.',
    Arithmetic: 'Estimate first and check units before doing the exact calculation.',
    Algebra: 'Define the unknown, write one equation and substitute your result back into it.',
    Combinatorics: 'List a small example, then separate cases and check for double counting.',
    Probability: 'List equally likely outcomes before counting favourable cases.',
    'Number theory': 'Test a short run of integers, then explain the pattern using factors or remainders.',
    Logic: 'Write a table of cases. Give a reason for each case you exclude.',
  }
  const distinct = new Set<string>(),
    list: string[] = []
  for (const x of [...s.items]
    .filter((x) => !x.q.voided && x.m < x.q.right)
    .sort((a, b) => a.m / a.q.right - b.m / b.q.right)) {
    const t = x.tag,
      topic = t.topic || (x.q.mode === 'written' ? 'Proof writing' : 'Problem solving')
    if (distinct.has(topic)) continue
    distinct.add(topic)
    const hint =
      t.practice.trim() ||
      (t.technique
        ? 'Use ' + t.technique + '.'
        : tools[t.topic] ||
          (x.q.mode === 'written'
            ? x.m >= x.q.right * 0.7
              ? 'Rewrite the least clear step so another pupil can follow the argument.'
              : x.m > 0
                ? 'State your strongest intermediate result and identify the remaining gap.'
                : 'Try one small case and write down a fact you can prove.'
            : x.a
              ? 'Explain which step led to your answer and check it against the question.'
              : 'Start with a smaller example, then return to the original numbers.'))
    list.push(topic + ' · ' + hint)
    if (list.length === 3) break
  }
  return list
}
export function feedback(x: Item) {
  if (!x.a || x.q.voided || x.m === x.q.right) return ''
  return x.tag.misconceptions
    .split('\n')
    .map((line) => line.split('='))
    .filter(([a]) => norm(a) === norm(x.a))
    .map((parts) => parts.slice(1).join('=').trim())
    .filter(Boolean)
    .join(' ')
}
export function peers(all: Person[], person: Person, s: Stage) {
  return all
    .filter((x) => x.project === person.project && x.result.paper.id === person.result.paper.id)
    .flatMap((x) => x.stages.filter((y) => y.round === s.round))
}
export function progress(seq: Person[]) {
  const start = seq[0],
    end = seq.at(-1)!
  return {
    gain: end.result.percentile - start.result.percentile,
    qual: seq.filter((x) => x.invited).length,
    high: seq.filter((x) => x.result.percentile >= 90).length,
  }
}
