import { z } from 'zod'
import type { Paper, Project, Script } from '../core/types'
import { contentCheck } from '../recovery/timeline'
import { divided, paperTag } from '../scan/routing'
import type { Reading, Settings, ReadingCache } from './reader'
import { cleanPart, cleanSuggestion } from './prepare'
import { combine } from './parts'

// Only finished, usable readings are portable. No duplicate pictures, file
// paths or model tensors are kept. Keep the two suggestions for each box.
const part = z.object({
  readings: z
    .array(
      z
        .string()
        .max(100)
        .refine((v) => !!v && cleanPart(v) === v)
    )
    .max(2),
  stage: z.enum(['quick', 'enhanced', 'extended']).optional(),
  flag: z.string().min(1).max(80).optional(),
  borderline: z.boolean().optional(),
  fallback: z.boolean().optional(),
  incomplete: z.boolean().optional(),
})
export const savedReadingSchema = z.object({
  stamp: z.string().max(140),
  model: z.enum(['adaptive', 'enhanced', 'fast', 'classic']),
  multiple: z.boolean(),
  result: part.extend({
    readings: z
      .array(
        z
          .string()
          .max(100)
          .refine((v) => !!v && cleanSuggestion(v) === v)
      )
      .max(2),
    parts: z.tuple([part, part]).optional(),
  }),
})
export type StoredReadings = Record<string, z.infer<typeof savedReadingSchema>>

// The script is immutable. Re-read the full image when a scan is replaced,
// including when its old source file fingerprint happens to be the same.
const measured = new WeakMap<Script, { image: string; check: string }>()
function stamp(script: Script, paper: Paper) {
  let entry = measured.get(script)
  if (!entry || entry.image !== script.image) {
    entry = { image: script.image, check: contentCheck(script.image) }
    measured.set(script, entry)
  }
  return ['r23.2', paperTag(paper), script.nameLayout ?? 'original', entry.check].join('/')
}
function valid(s: Script, p: Paper) {
  const name = p.fields.find((f) => f.role === 'name' && f.kind === 'text')
  return (
    name &&
    s.paperId === p.id &&
    !s.manual &&
    !s.review?.hold &&
    s.status !== 'excluded' &&
    !s.registerName &&
    !s.issues.some((i) => i.kind === 'registration' || i.kind === 'paper') &&
    !!s.image &&
    (!s.fields[name.id]?.trim() || !!s.autoName)
  )
}

export function savedReading(
  records: StoredReadings | undefined,
  s: Script,
  paper: Paper,
  settings?: Settings
): Reading | undefined {
  const item = records?.[s.id]
  if (
    !item ||
    !valid(s, paper) ||
    (settings && (item.model !== settings.model || item.multiple !== settings.multiple)) ||
    item.stamp !== stamp(s, paper)
  )
    return
  const parts = item.result.parts
  if (!!parts !== (paper.fields.some(divided) && s.nameLayout !== 'single')) return
  // Rebuild whole-name alternatives from their original boxes on load.
  return parts ? combine(...parts) : item.result
}

/** Remove stale suggestions from a live project and future exports. Undoing
 * acceptance leaves a readable blank sheet, so its proposals are retained. */
export function pruneReadings(project: Project): Project {
  const entries = project.nameReadings
  if (!entries) return project
  const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
  const byId = new Map(project.scripts.map((s) => [s.id, s]))
  let next: StoredReadings | undefined
  for (const key of Object.keys(entries)) {
    const s = byId.get(key)
    const p = s && papers.get(s.paperId)
    if (!s || !p || !valid(s, p) || entries[key].stamp !== stamp(s, p)) {
      next ??= { ...entries }
      delete next[key]
    }
  }
  return next ? { ...project, nameReadings: Object.keys(next).length ? next : undefined } : project
}

/** Batch metadata writes during imports. The project keeps its original
 * script references, so saving a suggestion cannot conflict with a human edit
 * to a different field, change scores or take the place of a batch undo. */
export function projectReadings(
  current: () => Project | undefined,
  write: (next: StoredReadings) => void
): ReadingCache {
  const cache: ReadingCache = new WeakMap()
  const pending = new Map<string, { script: Script; paper: Paper; settings: Settings; result: Reading }>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    const project = current()
    if (!project || !pending.size) {
      pending.clear()
      return
    }
    const next = { ...project.nameReadings }
    let changed = false
    const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
    for (const s of project.scripts) {
      const job = pending.get(s.id)
      if (!job || job.script !== s || papers.get(s.paperId) !== job.paper || !valid(s, job.paper)) continue
      const { model, multiple } = job.settings
      next[s.id] = { stamp: stamp(s, job.paper), model, multiple, result: job.result }
      changed = true
    }
    pending.clear()
    if (changed) write(next)
  }
  cache.flush = flush
  cache.recall = (s, p, settings) => savedReading(current()?.nameReadings, s, p, settings)
  cache.remember = (script, paper, settings, result) => {
    if (
      !result ||
      result.pending ||
      result.error ||
      result.incomplete ||
      result.fallback ||
      (!result.readings.length && !result.parts?.some((part) => part.readings.length))
    )
      return
    pending.set(script.id, { script, paper, settings, result })
    if (pending.size >= 25) flush()
    else timer ??= setTimeout(flush, 2500)
  }
  return cache
}
