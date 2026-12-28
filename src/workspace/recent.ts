import type { Recent } from '../core/library'

export type RecentFilter = 'all' | 'pending' | 'confirmed' | 'new' | 'sample'
export const cleanName = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim()
export function recentMatches(rows: Recent[], query: string, filter: RecentFilter, order: 'date' | 'name') {
  const tokens = cleanName(query).split(' ')
  const matches = rows.filter((row) => {
    if (filter === 'pending' && !row.pending) return false
    if (filter === 'confirmed' && !row.confirmed) return false
    if (filter === 'new' && row.count) return false
    if (filter === 'sample' && !row.sample) return false
    const name = cleanName(row.name)
    return tokens.every((token) => name.includes(token))
  })
  return order === 'name'
    ? matches.sort((a, b) => a.name.localeCompare(b.name, 'en-GB', { numeric: true, sensitivity: 'base' }))
    : matches.sort((a, b) => b.updated.localeCompare(a.updated))
}
