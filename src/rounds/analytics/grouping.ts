import { natural, type Candidate, type Change, type Status } from './cohort'

export type Selection = 'all' | 'present' | Status | Change
export type Slice = { label: string; ids: Set<string> }
export type Order = 'rank' | 'name' | 'code' | 'gain' | 'loss' | 'earlier' | 'status'
export function slice(label: string, rows: Candidate[]): Slice {
  return { label, ids: new Set(rows.map((r) => r.id)) }
}

export function visibleRows(
  rows: Candidate[],
  scope: Selection,
  query: string,
  order: Order,
  subset?: Slice
) {
  const needle = query.trim().normalize('NFC').toLocaleLowerCase('en-GB')
  const filtered = rows.filter((r) => {
    if (subset && !subset.ids.has(r.id)) return false
    if (scope === 'present') {
      if (r.entry.status !== 'present') return false
    } else if (scope !== 'all' && r.status !== scope && r.change !== scope) return false
    return (
      !needle ||
      [r.name, r.entry.code, r.opening?.script.studentCode ?? '', r.opening?.paper.code ?? ''].some((v) =>
        v.normalize('NFC').toLocaleLowerCase('en-GB').includes(needle)
      )
    )
  })
  function compare(a: Candidate, b: Candidate) {
    switch (order) {
      case 'name':
        return natural.compare(a.name, b.name)
      case 'code':
        return Number(a.entry.code) - Number(b.entry.code)
      case 'rank':
        return (a.later?.rank ?? Infinity) - (b.later?.rank ?? Infinity)
      case 'gain':
        return (b.delta ?? -Infinity) - (a.delta ?? -Infinity)
      case 'loss':
        return (a.delta ?? Infinity) - (b.delta ?? Infinity)
      case 'earlier':
        return (b.before ?? -Infinity) - (a.before ?? -Infinity)
      case 'status':
        return natural.compare(a.status, b.status)
    }
  }
  return filtered.sort(
    (a, b) => compare(a, b) || natural.compare(a.name, b.name) || Number(a.entry.code) - Number(b.entry.code)
  )
}
