import type { Candidate } from './cohort'

/** Adjacent, non-overlapping percentage intervals with explicit tails for
 * penalty and bonus scores. Keep real rows local for candidate drill-down. */
export function transitions(rows: Candidate[]) {
  const pairs = rows.filter((r) => r.before !== null && r.after !== null)
  const below = pairs.some((r) => r.before! < 0 || r.after! < 0)
  const above = pairs.some((r) => r.before! > 100 || r.after! > 100)
  const labels = ['0–<20%', '20–<40%', '40–<60%', '60–<80%', '80–100%']
  if (below) labels.unshift('Below 0%')
  if (above) labels.push('Over 100%')
  function band(value: number) {
    if (value < 0) return 0
    if (value > 100) return labels.length - 1
    // Remove only binary noise at exact fifths (e.g. 0.6 / 1.5).
    return Number(below) + Math.min(4, Math.floor(value / 20 + Number.EPSILON * 8))
  }
  const cells = labels.map(() => labels.map(() => [] as Candidate[]))
  for (const r of pairs) cells[band(r.before!)][band(r.after!)].push(r)
  const totals = cells.map((row) => row.reduce((n, cell) => n + cell.length, 0))
  return { labels, cells, totals }
}
