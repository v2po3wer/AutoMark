import type { Result } from '../core/types'
import { csv } from '../core/io'
import { groupLabel, type HouseSettings, type Standing } from './standings'

export type Contribution = {
  row: Result
  weight: number
  markShare: string
  award: number
  entry: number
}

/** Do not imply that alphabetical order decided whose score counted. Show
 * members of any tied group straddling a cap the same number of places. */
export function contributions(results: Result[], settings: HouseSettings, house: Standing) {
  const key = house.house.normalize('NFC').toLowerCase()
  const configs = new Map(settings.papers.map((p) => [p.id, p]))
  const included = new Set(house.papers.map((p) => p.paperId))
  const bonuses = new Map(settings.awards.map((a) => [a.id, a.points]))
  const batches = new Map<string, Result[]>()
  for (const row of results) {
    if (!['reviewed', 'ready'].includes(row.script.status) || !included.has(row.paper.id)) continue
    const group = groupLabel(row, configs.get(row.paper.id))
    if (!group || group.normalize('NFC').toLowerCase() !== key) continue
    const bucket = batches.get(row.paper.id)
    if (bucket) bucket.push(row)
    else batches.set(row.paper.id, [row])
  }
  const all: Contribution[] = []
  for (const paper of house.papers) {
    const rows = batches.get(paper.paperId) ?? []
    rows.sort((a, b) => b.score - a.score || a.rank - b.rank)
    for (let first = 0; first < rows.length;) {
      let next = first + 1
      while (next < rows.length && rows[next].score === rows[first].score) next++
      const slots = Math.max(0, Math.min(next, paper.counted) - first)
      const markShare =
        settings.method === 'none'
          ? 'Scores off'
          : slots === 0
            ? 'Outside cap'
            : slots < next - first
              ? 'Tied · ' + slots + ' of ' + (next - first) + ' included'
              : settings.method === 'mean'
                ? 'In mean'
                : 'Included'
      for (let i = first; i < next; i++) {
        const row = rows[i]
        const award = row.certificate && settings.certificates ? (bonuses.get(row.certificate.id) ?? 0) : 0
        all.push({ row, weight: paper.weight, markShare, award, entry: settings.perEntry })
      }
      first = next
    }
  }
  return all
}

export function contributionCSV(house: Standing, rows: Contribution[], confirmed: boolean) {
  return csv([
    [
      'Results',
      'Group',
      'Paper',
      'Candidate code',
      'Name',
      'Score',
      'Mark contribution',
      'Certificate',
      'Award points before weight',
      'Entry points before weight',
      'Paper weight',
    ],
    ...rows.map(({ row: r, markShare, award, entry, weight }) => [
      confirmed ? 'Confirmed' : 'Provisional',
      house.house,
      r.paper.code,
      r.script.studentCode,
      r.student,
      r.score,
      markShare,
      r.certificate?.label ?? '',
      award,
      entry,
      weight,
    ]),
  ])
}
