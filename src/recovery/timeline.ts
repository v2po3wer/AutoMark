/**
 * Local restore points are independent manifests. A page, class list or log page
 * that has not changed is referenced by all of its snapshots. Deleting an old
 * restore point therefore never requires replaying or rewriting later points.
 * Only the live photos table holds the open version of each scan. A replaced
 * image is moved to the archive if a retained manifest can still reach it.
 */
import type { Project, Script } from '../core/types'
import type { compact } from '../core/archive'

export type CompactProject = ReturnType<typeof compact>
export type PhotoRef = { since: number; check: string }
export type Photo = { id: string; image: string; stamp: PhotoRef }
export type PhotoIndex = Map<string, PhotoRef>
export type Retention = { automatic: number; minutes: number }
export const defaultRetention: Retention = { automatic: 30, minutes: 10 }
export const manualLimit = 20
export const allowedKeep = [10, 20, 30, 50, 100] as const
export const allowedMinutes = [1, 5, 10, 15, 30, 60] as const
export type Reason = 'latest' | 'label' | 'important' | 'interval' | 'edit'
export type Point = {
  rev: number
  updated: string
  at: number
  title: string
  kind: Reason
  count: number
  scans: number
  pending: number
  confirmed: boolean
  chunks: Record<string, string[]>
}
export type RemovedPhoto = { id: string; since: number; until: number; size: number }
export type Timeline = {
  format: 1
  // Write tokens are private to this library and never exported or restored.
  token: string
  policy: Retention
  head: Point
  points: Point[]
  previous: RemovedPhoto[]
  lastTimed: number
  lastDraft: number
}
type SnapshotScript = CompactProject['scripts'][number] & { photoStamp?: PhotoRef }
type State = { project: Project; index: PhotoIndex; timeline: Timeline }

export function checkedRetention(input: Retention): Retention {
  if (
    !(allowedKeep as readonly number[]).includes(input.automatic) ||
    !(allowedMinutes as readonly number[]).includes(input.minutes)
  )
    throw new Error('Choose one of the listed backup intervals and retention limits.')
  return { automatic: input.automatic, minutes: input.minutes }
}
// Accidental damage check only. Never used to authenticate a backup or to
// decide whether two records are equal. Equality is by immutable references.
export function contentCheck(text: string) {
  let v = 0x811c9dc5
  for (let i = 0; i < text.length; i++) v = Math.imul(v ^ text.charCodeAt(i), 0x01000193)
  return text.length.toString(36) + '-' + (v >>> 0).toString(36)
}
const own = (x: object, k: string) => Object.prototype.hasOwnProperty.call(x, k)
const pages = ['bookletScans', 'scripts', 'roster', 'log']
const pageSize = 128
function samePage(a: unknown[], b: unknown[], start: number) {
  const stop = Math.min(a.length, start + pageSize)
  if (stop !== Math.min(b.length, start + pageSize)) return false
  for (let i = start; i < stop; i++) if (a[i] !== b[i]) return false
  return true
}
export const archivedKey = ({ id, since }: Pick<RemovedPhoto, 'id' | 'since'>) => since + '/' + id
const scriptData = ({ image, rawImage, ...s }: Script, index: PhotoIndex): SnapshotScript =>
  s.manual ? s : { ...s, photoStamp: index.get(s.id) }
function makePoint(
  p: Project,
  data: CompactProject,
  index: PhotoIndex,
  revision: number,
  now: number,
  writes: Map<string, string>,
  prior?: State
): Point {
  const chunks: Point['chunks'] = {}
  const known = prior?.timeline.head.chunks
  const old = prior?.project
  for (const field of Object.keys(data) as (keyof CompactProject)[]) {
    if (!/^[A-Za-z][\w]*$/.test(field) || ['constructor', 'prototype'].includes(field))
      throw new Error('Unexpected project property.')
    if (data[field] === undefined) continue
    const oldKeys = known && own(known, field) ? known[field] : undefined
    if (old && oldKeys && p[field] === old[field]) {
      chunks[field] = oldKeys
      continue
    }
    const keys: string[] = []
    function stage(part: unknown) {
      const value = JSON.stringify(part)
      if (typeof value !== 'string')
        throw new Error('A project record cannot be saved. Export a backup and check the last edit.')
      const key = revision + '/' + field + '/' + keys.length + '/' + contentCheck(value)
      writes.set(key, value)
      keys.push(key)
    }
    const list = p[field]
    if (pages.includes(field) && Array.isArray(list)) {
      const before = old?.[field]
      const step = field === 'bookletScans' ? 1 : pageSize
      for (let i = 0; i < list.length; i += step) {
        const key = oldKeys?.[i / step]
        if (key && Array.isArray(before) && (step === 1 ? before[i] === list[i] : samePage(list, before, i)))
          keys.push(key)
        else if (field === 'scripts') stage(p.scripts.slice(i, i + pageSize).map((s) => scriptData(s, index)))
        else stage(list.slice(i, i + step))
      }
    } else stage(data[field])
    chunks[field] = keys
  }
  return {
    rev: revision,
    updated: p.updated,
    at: now,
    kind: 'latest',
    title: 'Latest saved version',
    count: p.scripts.length,
    scans: index.size,
    pending: p.scripts.reduce((sum, s) => sum + Number(s.status === 'pending'), 0),
    confirmed: p.confirmed,
    chunks,
  }
}
export function chunksOf(point: Point) {
  return Object.values(point.chunks).flat()
}
export function recoverParts(
  point: Point,
  pieces: Map<string, string>
): { data: unknown; index: PhotoIndex } {
  const fields = new Map<string, unknown>()
  const failed = new Error(
    'A recovery point is incomplete or damaged. Choose another point or a portable backup.'
  )
  for (const [field, keys] of Object.entries(point.chunks)) {
    if (!/^[A-Za-z][\w]*$/.test(field) || ['constructor', 'prototype'].includes(field)) throw failed
    const values = keys.map((key, i) => {
      const raw = pieces.get(key)
      const [, name, offset, hash] = key.split('/')
      if (name !== field || offset !== String(i) || typeof raw !== 'string' || contentCheck(raw) !== hash)
        throw failed
      try {
        return JSON.parse(raw) as unknown
      } catch {
        throw failed
      }
    })
    if (pages.includes(field)) {
      if (!values.every(Array.isArray)) throw failed
      fields.set(field, values.flat())
    } else {
      if (values.length !== 1) throw failed
      fields.set(field, values[0])
    }
  }
  const entries = fields.get('scripts')
  if (!Array.isArray(entries) || entries.length !== point.count) throw failed
  const index: PhotoIndex = new Map()
  fields.set(
    'scripts',
    entries.map(({ photoStamp, ...script }: SnapshotScript) => {
      if (!script.manual) {
        if (
          !photoStamp ||
          !Number.isSafeInteger(photoStamp.since) ||
          photoStamp.since < 1 ||
          photoStamp.since > point.rev ||
          typeof photoStamp.check !== 'string' ||
          index.has(script.id)
        )
          throw failed
        index.set(script.id, photoStamp)
      } else if (photoStamp) throw failed
      return script
    })
  )
  if (index.size !== point.scans) throw failed
  return { data: Object.fromEntries(fields), index }
}

// Prefer retaining the most recent important edits and timed milestones over a
// run of individual marking corrections. Labelled points are never aged out.
export function trim(points: Point[], policy: Retention) {
  const limit = checkedRetention(policy).automatic
  const keep = new Set<number>()
  for (const kind of ['important', 'interval'] as const) {
    for (const p of points.filter((p) => p.kind === kind).slice(0, Math.floor(limit / 4))) keep.add(p.rev)
  }
  for (const p of points) if (p.kind !== 'label' && keep.size < limit) keep.add(p.rev)
  return points.filter((p) => p.kind === 'label' || keep.has(p.rev))
}
export function labelPoint(timeline: Timeline, rev: number, title: string, now: number): Timeline {
  const current = timeline.points.find((p) => p.rev === rev)
  const target = current ?? (timeline.head.rev === rev ? timeline.head : undefined)
  if (!target) throw new Error('That recovery point is no longer available.')
  const name = title.trim()
  if (!name || name.length > 120) throw new Error('Use a label of 1 to 120 characters.')
  const others = timeline.points.filter((p) => p.rev !== rev)
  if (others.filter((p) => p.kind === 'label').length >= manualLimit)
    throw new Error('Keep up to ' + manualLimit + ' labelled points. Remove an older label first.')
  const point: Point = { ...target, title: name, kind: 'label', at: now }
  const points = [point, ...others].sort((a, b) => b.rev - a.rev)
  return { ...timeline, points }
}
export function removePoint(timeline: Timeline, rev: number): Timeline {
  return { ...timeline, points: timeline.points.filter((p) => p.rev !== rev) }
}
export function changeRetention(timeline: Timeline, input: Retention): Timeline {
  const policy = checkedRetention(input)
  return { ...timeline, policy, points: trim(timeline.points, policy) }
}

function reason(
  before: Project,
  next: Project,
  ledger: Timeline,
  now: number
): { kind: Reason; title: string } | undefined {
  const last = next.log.at(-1)
  const old = before.log.at(-1)
  const action =
    last && (last.at !== old?.at || last.message !== old.message || before.log.length !== next.log.length)
      ? last.message.trim().slice(0, 250)
      : ''
  const notable = (title: string) => ({ kind: 'important' as const, title })
  const importing = next.imports?.[0]
  const was = before.imports?.[0]
  if (before.imports !== next.imports && importing) {
    if (!was || was.id !== importing.id) return notable('Before importing scans')
    if (importing.state === 'active' && was.state === 'active') return
    if (importing.state === 'complete') return notable('Before finishing the import')
  }
  if (before.confirmed !== next.confirmed)
    return notable(next.confirmed ? 'Before confirming results' : 'Before reopening results')
  if (before.roster !== next.roster || before.retiredCodes !== next.retiredCodes)
    return notable('Before changing the register')
  if (before.scripts.length > next.scripts.length) return notable('Before removing scripts')
  if (before.scripts.length < next.scripts.length) return notable('Before adding scripts')
  if (before.preset !== next.preset) {
    if (before.preset.papers !== next.preset.papers) return notable('Before editing papers, keys or scoring')
    if (
      before.preset.awards !== next.preset.awards ||
      before.preset.rounds !== next.preset.rounds ||
      before.preset.tieBreaks !== next.preset.tieBreaks ||
      before.preset.ties !== next.preset.ties
    )
      return notable('Before changing awards or qualification rules')
  }
  if (before.progression !== next.progression) {
    const rounds = before.progression?.rounds ?? []
    const changed = next.progression?.rounds ?? []
    if (
      rounds.length !== changed.length ||
      rounds.some(
        (r, i) =>
          r.id !== changed[i].id ||
          r.confirmedAt !== changed[i].confirmedAt ||
          r.questions !== changed[i].questions
      )
    )
      return notable('Before changing a follow-on round')
    if (!action) return { kind: 'edit', title: 'Follow-on mark entry' }
  }
  if (before.issuedSheets !== next.issuedSheets) return notable('Before issuing answer sheets')
  if (now - ledger.lastTimed >= ledger.policy.minutes * 60000 || now < ledger.lastTimed)
    return { kind: 'interval', title: 'Timed recovery point' }
  if (action) return { kind: 'edit', title: action }
  // Continuous unlabelled drag operations should not evict all useful points.
  if (before.preset !== next.preset && (now - ledger.lastDraft >= 5000 || now < ledger.lastDraft))
    return { kind: 'edit', title: 'Document design edit' }
  if (before.scripts !== next.scripts) return { kind: 'edit', title: 'Edited script details' }
}
export function releaseUnused(before: Timeline, after: Timeline) {
  const available = new Set([before.head, ...before.points].flatMap(chunksOf))
  const live = [after.head, ...after.points]
  for (const key of live.flatMap(chunksOf)) available.delete(key)
  const expired: RemovedPhoto[] = []
  const retained = after.previous.filter((p) => {
    if (live.some((s) => s.rev >= p.since && s.rev <= p.until)) return true
    expired.push(p)
    return false
  })
  return { ledger: { ...after, previous: retained }, expired, unreferenced: [...available] }
}

export function planSave(p: Project, data: CompactProject, now: number, token: string, prior?: State) {
  const previous = prior?.timeline
  const rev = (previous?.head.rev ?? 0) + 1
  const index: PhotoIndex = new Map()
  const parts = new Map<string, string>()
  const put: Photo[] = []
  const changed: Photo[] = []
  const remove: string[] = []
  const earlier = new Map(prior?.project.scripts.filter((s) => !s.manual).map((s) => [s.id, s]))
  const scripts = new Set<string>()
  for (const s of p.scripts) {
    if (scripts.has(s.id))
      throw new Error('Two scripts have the same identifier. Resolve the duplicate before saving.')
    scripts.add(s.id)
    if (s.manual) {
      if (s.image !== '')
        throw new Error('Manual entries cannot replace a scan. Export a copy and check the latest edit.')
      continue
    }
    if (!s.image) throw new Error('Missing scan. Keep the project open and check the last import.')
    const old = earlier.get(s.id)
    const ref = prior?.index.get(s.id)
    if (ref && old?.image === s.image) {
      index.set(s.id, ref)
      earlier.delete(s.id)
    } else {
      const stamp = { since: rev, check: contentCheck(s.image) }
      index.set(s.id, stamp)
      put.push({ id: s.id, stamp, image: s.image })
    }
  }
  const head = makePoint(p, data, index, rev, now, parts, prior)
  let points = previous?.points ?? []
  let lastTimed = previous?.lastTimed ?? now
  let lastDraft = previous?.lastDraft ?? 0
  const policy = previous?.policy ?? { ...defaultRetention }
  let removed = previous?.previous ?? []
  if (prior && previous) {
    const next = reason(prior.project, p, previous, now)
    if (next?.kind === 'interval') lastTimed = now
    if (next?.title === 'Document design edit') lastDraft = now
    if (next && !points.some((point) => point.rev === previous.head.rev)) {
      points = trim([{ ...previous.head, ...next, at: now }, ...points], policy)
    }
    if (earlier.size) {
      removed = [...removed]
      for (const [id, s] of earlier) {
        if (!index.has(id)) remove.push(id)
        const stamp = prior.index.get(id)
        if (!stamp)
          throw new Error('Previous scan information is missing. Reopen the saved copy before trying again.')
        if (points.some((point) => point.rev >= stamp.since)) {
          changed.push({ id, image: s.image, stamp })
          removed.push({ id, since: stamp.since, until: previous.head.rev, size: s.image.length })
        }
      }
    }
  }
  const ledger: Timeline = { format: 1, head, points, lastTimed, lastDraft, policy, token, previous: removed }
  const outcome = previous ? releaseUnused(previous, ledger) : { ledger, expired: [], unreferenced: [] }
  return { ...outcome, index, parts, put, changed, remove }
}
