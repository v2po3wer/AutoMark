import type { Round, RoundEntry } from '../rounds/model'
import { fixedRound } from '../data/follow'
import { initialProof, type Proof, type Decision } from './schema'

export function solved(values: number[], p: Proof) {
  return values.filter((x) => x >= p.threshold).length
}
export function award(n: number, p: Proof) {
  if (!fixedRound) return ''
  return n === 6
    ? p.six.trim() || 'Decision required'
    : n >= 4
      ? 'Special Prize'
      : n === 3
        ? 'Distinction'
        : n === 2
          ? 'Merit'
          : ''
}
export function scheme(text: string, max: number) {
  const rows = text
    .split('\n')
    .filter((x) => x.trim())
    .map((x) => {
      const m = x.match(/^\s*(\d+(?:\.\d{1,4})?)\s+(.+)$/)
      if (!m || !Number(m[1]))
        throw Error('Use one criterion per line, starting with its positive mark value.')
      return { points: Number(m[1]), label: m[2].trim() }
    })
  if (rows.length > 25 || (rows.length && Math.abs(rows.reduce((s, r) => s + r.points, 0) - max) > 1e-7))
    throw Error('Use at most 25 criteria adding up to ' + max + '.')
  return rows
}
export const valueOf = (d: Decision) => d.final ?? d.first
export function flags(r: Round, e: RoundEntry) {
  const p = r.proof ?? initialProof(),
    b = p.books[e.scriptId],
    flags: string[] = []
  if (['absent', 'withdrawn'].includes(e.status)) return flags
  const complete = e.answers.every((v) => v !== null),
    values = e.answers.map(Number),
    sum = values.reduce((a, x) => a + x, 0)
  if (fixedRound && complete && solved(values, p) === 6 && !p.six.trim())
    flags.push('Decide the six-solve award')
  if (!p.enabled) return flags
  const n = solved(values, p)
  const totalNear =
    complete &&
    p.boundaries
      .split(/[, ]+/)
      .filter(Boolean)
      .some((t) => Math.abs(sum - Number(t)) <= p.margin)
  r.questions.forEach((q, i) => {
    if (q.mode !== 'written' || q.voided) return
    const d = b?.marks[i],
      label = 'Q' + (i + 1) + ' · '
    if (e.answers[i] === null) {
      if (b?.scan) flags.push(label + 'unmarked')
      return
    }
    if (d && valueOf(d) !== values[i]) {
      flags.push(label + 'mark changed outside review')
      return
    }
    const higher = values[i] >= p.threshold
    const near =
      fixedRound &&
      complete &&
      p.margin > 0 &&
      Math.abs(values[i] - p.threshold) <= p.margin &&
      award(n, p) !== award(n + (higher ? -1 : 1), p)
    if (p.double && d?.second === undefined) {
      flags.push(label + 'second mark needed')
      return
    }
    if (d?.final !== undefined) return
    if (d?.second !== undefined && d.second !== d.first) flags.push(label + 'markers disagree')
    else if (d?.review) flags.push(label + 'requested check')
    else if (near || totalNear) flags.push(label + (near ? 'solve boundary' : 'total boundary'))
  })
  return flags
}
export function checkProof(r: Round) {
  if (!r.proof) return ''
  const pending = r.entries.filter((e) => flags(r, e).length)
  return pending.length ? pending.length + ' booklet(s) need attention in Booklet marking.' : ''
}
export function proofKey(_r: Round, e: RoundEntry, i: number) {
  return (fixedRound ? e.source.paperId : 'all') + '_' + i
}
