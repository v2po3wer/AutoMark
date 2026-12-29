import { z } from 'zod'
import type { Project } from '../core/types'

/** A checkpoint contains file identifiers and outcomes, never the source PDFs.
 * Broken pages keep a reference to their original filename and page number.
 * Resume requires the same bytes before skipping any part of a file. */
const uid = z.string().regex(/^[A-Za-z0-9_-]{1,90}$/)
const counter = z.number().int().min(0).max(1_000_000)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const scanMatchSchema = z.object({
  sourceDigest: digest.optional(),
  // 96 columns × 12 rows of ink occupancy, stored only when sufficiently distinctive.
  shape: z
    .string()
    .regex(/^[A-Za-z0-9+/]{192}$/)
    .optional(),
  blank: z.literal(true).optional(),
  pair: z
    .object({
      id: uid,
      reason: z.enum(['copy', 'source', 'code', 'similar']),
      agreement: z.number().int().min(0).max(100).optional(),
    })
    .optional(),
})
export type ScanMatch = z.infer<typeof scanMatchSchema>

const failure = z.object({
  page: counter, // zero identifies a file-level problem
  kind: z.enum(['unreadable', 'test', 'unsupported']),
  message: z.string().min(1).max(400),
})
const source = z
  .object({
    id: uid,
    path: z.string().min(1).max(500),
    size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    sha: digest.optional(),
    total: counter,
    through: counter,
    flagged: counter,
    read: counter,
    errors: z.array(failure).max(20000),
    state: z.enum(['waiting', 'reading', 'done', 'failed']),
  })
  .refine((f) => {
    if (f.total > 20000 || f.through > f.total || f.read > f.through || f.flagged > f.read) return false
    const pages = f.errors.filter((e) => e.page)
    if (
      f.through !== f.read + pages.length ||
      new Set(pages.map((e) => e.page)).size !== pages.length ||
      pages.some((e) => e.page > f.through)
    )
      return false
    if (f.errors.length - pages.length !== Number(f.state === 'failed')) return false
    if (f.errors.some((e) => (e.kind === 'unsupported' && e.page) || (e.kind === 'test' && !e.page)))
      return false
    if (f.state === 'waiting') return !f.total && !f.sha
    if (f.state === 'failed') return !f.through && !f.total && !f.sha
    if (!f.sha || !f.total) return false
    return f.state === 'done' ? f.total === f.through : f.through < f.total
  }, 'Inconsistent file checkpoint.')
const job = z
  .object({
    id: uid,
    started: z.iso.datetime(),
    updated: z.iso.datetime(),
    configuration: digest,
    state: z.enum(['active', 'paused', 'stopped', 'complete']),
    sensitivity: z.enum(['standard', 'cautious', 'relaxed']),
    acceptStrokes: z.boolean(),
    draftNames: z.enum(['confident', 'all']).optional(),
    skipReading: z.boolean().optional(),
    files: z.array(source).min(1).max(20000),
    acknowledged: z.object({ at: z.iso.datetime(), note: z.string().max(400) }).optional(),
  })
  .refine((j) => {
    const next = j.files.findIndex(unfinished)
    if (j.state === 'complete' && next >= 0) return false
    if (j.files.reduce((n, f) => n + f.read, 0) > 20000) return false
    if (next >= 0 && j.files.slice(next + 1).some((f) => f.state !== 'waiting')) return false
    return !ongoing(j) || !j.acknowledged
  }, 'Inconsistent import checkpoint.')
export const importLedgerSchema = z
  .array(job)
  .max(5000)
  .refine((records) => {
    const ids = new Set<string>()
    let files = 0,
      errors = 0
    for (const [index, record] of records.entries()) {
      if (index > 0 && ongoing(record)) return false
      if (ids.has(record.id)) return false
      ids.add(record.id)
      files += record.files.length
      for (const f of record.files) {
        if (ids.has(f.id)) return false
        ids.add(f.id)
        errors += f.errors.length
      }
    }
    return files <= 50000 && errors <= 100000
  }, 'Duplicate or oversized import ledger.')
export type ImportLedger = z.infer<typeof importLedgerSchema>
export type ImportJob = ImportLedger[number]
export type ImportSource = ImportJob['files'][number]
export type FailedPage = ImportSource['errors'][number]
export type MatchPair = NonNullable<ScanMatch['pair']>

export function unfinished(file: { state: string }) {
  return file.state === 'waiting' || file.state === 'reading'
}
export function ongoing(row?: { state: string }) {
  return row?.state === 'active' || row?.state === 'paused'
}
export function summary(job: ImportJob) {
  let read = 0,
    flagged = 0,
    failures = 0,
    remaining = 0,
    through = 0
  for (const f of job.files) {
    read += f.read
    flagged += f.flagged
    failures += f.errors.length
    remaining += Number(unfinished(f))
    through += f.through
  }
  return { read, flagged, failures, remaining, through }
}
export function errorTextFor(file: ImportSource, e: FailedPage) {
  return file.path + (e.page ? ' · page ' + e.page : '') + ' · ' + e.message
}
export function marker(job: ImportJob) {
  return 'Scan queue ' + job.id + ' · Import unfinished. Resume it or stop and check the remaining files.'
}
/** One warning per job keeps the awards gate responsive even when a folder
 * contains thousands of unsupported files. Every individual failure remains
 * available in the ledger after the warning is resolved. */
export function warning(job: ImportJob) {
  if (ongoing(job)) return marker(job)
  if (job.acknowledged) return
  const { failures, remaining } = summary(job)
  if (!failures && !remaining) return
  const first = job.files.find((f) => f.errors.length)
  const messages: string[] = []
  if (remaining)
    messages.push('Stopped with ' + remaining + ' unfinished ' + (remaining === 1 ? 'file.' : 'files.'))
  if (first) messages.push(errorTextFor(first, first.errors[0]))
  if (failures > 1) messages.push('Plus ' + (failures - 1) + ' more in import history.')
  return messages.join(' ').slice(0, 1200)
}
export function withCheckpoint(project: Pick<Project, 'imports' | 'importWarnings'>, job: ImportJob) {
  const head = project.imports?.[0]
  const previous = project.imports || []
  const resumed = head?.id === job.id
  if (ongoing(head) && !resumed) throw new Error('Resume or stop the unfinished import first.')
  if (resumed && !ongoing(head)) throw new Error('This import has already finished.')
  const warnings = (project.importWarnings || []).filter((v) => v !== marker(job))
  const note = warning(job)
  if (note) warnings.push(note)
  if (warnings.length > 50000) throw new Error('Resolve the existing import warnings first.')
  return { imports: [job, ...(resumed ? previous.slice(1) : previous)], importWarnings: warnings }
}
export function acknowledge(project: Pick<Project, 'imports'>, note: string) {
  if (project.imports?.some(ongoing)) throw new Error('Resume or stop the unfinished import first.')
  const at = new Date().toISOString()
  return {
    importWarnings: [] as string[],
    imports: project.imports?.map((row) =>
      warning(row) ? { ...row, acknowledged: { at, note: note.trim().slice(0, 400) } } : row
    ),
  }
}
