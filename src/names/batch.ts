import type { Project } from '../core/types'
import { nameOptions } from '../handwriting/capitalise'
import { nameField, nameQueue, recordName } from './entry'
import type { Readings } from './readingQueue'

export type BatchMode = 'all' | 'confident'
export const batchPrefix = 'Batch name reading · '

export function nameBatch(project: Project, readings: Readings, mode: BatchMode, smart: boolean) {
  const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
  const candidates = new Map<string, { name: string; uncertain: boolean }>()
  const counts = new Map<string, number>()
  const key = (paper: string, value: string) =>
    paper +
    '|' +
    value
      .normalize()
      .toLowerCase()
      .replace(/[\s.’'\-]/gu, '')
  for (const s of nameQueue(project)) {
    const r = readings.get(s.id)
    if (!r || r.pending) continue
    const [name, alternative] = nameOptions(r.readings, smart)
    if (!name || name.length > 100) continue
    candidates.set(s.id, {
      name,
      uncertain: !!(r.flag || r.borderline || r.incomplete || r.error || r.fallback || alternative),
    })
  }
  // Count both current spellings and proposed ones before applying the first edit.
  for (const s of project.scripts) {
    if (s.status === 'excluded') continue
    const p = papers.get(s.paperId)
    const field = p && nameField(p)
    const value = candidates.get(s.id)?.name || (field && s.fields[field.id]) || s.registerName
    if (!value) continue
    const k = key(s.paperId, value)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const scripts = project.scripts.slice()
  const working = { ...project, scripts }
  let accepted = 0,
    uncertain = 0,
    pending = 0
  scripts.forEach((s, i) => {
    const candidate = candidates.get(s.id)
    if (!candidate) return
    const check = candidate.uncertain || (counts.get(key(s.paperId, candidate.name)) ?? 0) > 1
    if (check && mode === 'confident') return
    // Reuse the normal approval checks against the evolving batch so a repeated
    // code or scan cannot be scored twice even if both started out pending.
    const entered = recordName(working, s, papers.get(s.paperId)!, candidate.name)
    entered.autoName = check ? 'uncertain' : 'clear'
    scripts[i] = entered
    accepted++
    if (check) uncertain++
    if (entered.status === 'pending') pending++
  })
  return { scripts, accepted, uncertain, pending }
}
