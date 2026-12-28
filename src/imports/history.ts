import { csv } from '../core/io'
import type { Script } from '../core/types'
import { type ImportJob, type ImportSource, unfinished } from './ledger'

export function unassigned(s: Script) {
  return s.status === 'pending' && !s.paperId && !s.manual
}
export function duplicate(s: Script) {
  return s.status === 'pending' && s.issues.some((i) => i.kind === 'duplicate')
}
export function label(s: Script) {
  if (s.status === 'excluded') return 'Excluded'
  if (unassigned(s)) return s.scanMatch?.blank ? 'Likely blank' : 'Unrecognised'
  if (duplicate(s)) return 'Check duplicate'
  if (s.status === 'reviewed') return 'Reviewed'
  if (s.status === 'ready') return 'Auto-read'
  return 'Needs review'
}
export function receipt(job: ImportJob, scripts: Script[]) {
  const batches = new Set(job.files.map((f) => f.id))
  const counts = new Map<string, number>()
  let present = 0
  for (const s of scripts) {
    if (!batches.has(s.batchId)) continue
    present++
    counts.set(label(s), (counts.get(label(s)) || 0) + 1)
  }
  const read = job.files.reduce((n, f) => n + f.read, 0)
  if (read > present) counts.set('Removed', read - present)
  return counts
}
export function unfinishedText(f: ImportSource) {
  if (!unfinished(f)) return ''
  if (!f.total) return 'File not yet read'
  if (f.total === f.through + 1) return 'Page ' + f.total + ' not yet read'
  return 'Pages ' + (f.through + 1) + '–' + f.total + ' not yet read'
}
/** One row per processed page or file-level error, followed by unread
 * ranges for interrupted imports. Preserve removed batches in the ledger. */
export function importReport(job: ImportJob, scripts: Script[]) {
  const records = new Map(scripts.map((s) => [s.batchId + '/' + s.page, s]))
  const rows: (string | number)[][] = [
    [
      'Import ID',
      'Started',
      'State',
      'Sensitivity',
      'Accept clear ticks',
      'File',
      'Page',
      'Outcome',
      'Reason',
      'Quality / 100',
      'Warnings acknowledged',
      'Resolution note',
    ],
  ]
  for (const f of job.files) {
    const errors = new Map(f.errors.map((e) => [e.page, e]))
    const push = (page: number | string, outcome: string, reason = '', quality: number | string = '') => {
      rows.push([
        job.id,
        job.started,
        job.state,
        job.sensitivity,
        job.acceptStrokes ? 'Yes' : 'No',
        f.path,
        page,
        outcome,
        reason,
        quality,
        job.acknowledged?.at || '',
        job.acknowledged?.note || '',
      ])
    }
    if (f.state === 'failed') push('', 'Skipped', errors.get(0)?.message)
    for (let page = 1; page <= f.through; page++) {
      const e = errors.get(page)
      const s = records.get(f.id + '/' + page)
      if (e) push(page, 'Skipped', e.message)
      else if (s)
        push(
          page,
          label(s),
          s.status === 'pending' ? s.issues.map((i) => i.kind).join(', ') : '',
          s.optical?.quality
        )
      else push(page, 'Removed')
    }
    if (unfinished(f)) push('', 'Unfinished', unfinishedText(f))
  }
  return csv(rows)
}
