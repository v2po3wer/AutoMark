import type { Paper, Script } from '../core/types'
import { repeatKey } from './proof'
export type CandidateScan = { script: Script; paper: Paper; name: string; proposed?: boolean }
export function repeatedGroups(rows: CandidateScan[]) {
  const groups = new Map<string, CandidateScan[]>()
  for (const row of rows) {
    const key = repeatKey(row.name)
    if (!key || row.script.status === 'excluded') continue
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}
