import type { Project } from '../core/types'
import { paperTag } from '../scan/routing'
import type { ImportJob, ImportSource } from './ledger'
import { unfinished } from './ledger'

export type Selected = { file: File; path: string }
export const maxFiles = 20000
const byName = new Intl.Collator('en-GB', { numeric: true })
export function displayName(path: string) {
  const parts = path
    .replaceAll('\\', '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
  const name = parts.join('/').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_') || 'Unnamed file'
  return name.length > 500 ? '…' + name.slice(-499) : name
}
export function selectFiles(files: File[]): Selected[] {
  if (files.length > maxFiles) throw new Error('Select at most 20,000 files at a time.')
  const selected = files.map((file) => ({ file, path: displayName(file.webkitRelativePath || file.name) }))
  if (files.some((f) => f.webkitRelativePath)) selected.sort((a, b) => byName.compare(a.path, b.path))
  return selected
}

export function chooseFolder() {
  return new Promise<Selected[]>((resolve, reject) => {
    const f = document.createElement('input')
    f.type = 'file'
    f.multiple = true
    f.webkitdirectory = true
    f.onchange = () => {
      try {
        resolve(selectFiles(Array.from(f.files || [])))
      } catch (error) {
        reject(error)
      }
    }
    f.oncancel = () => resolve([])
    f.click()
  })
}
async function entries(dir: FileSystemDirectoryEntry) {
  // Chromium can return only part of a folder per read.
  const reader = dir.createReader()
  const results: FileSystemEntry[] = []
  for (;;) {
    const block = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    )
    if (!block.length) break
    results.push(...block)
    if (results.length > maxFiles)
      throw new Error('Select a smaller folder. A batch can hold up to 20,000 files.')
  }
  return results.sort((a, b) => byName.compare(a.name, b.name))
}
async function walk(entry: FileSystemEntry, base: string, depth: number, selected: Selected[]) {
  const path = base + entry.name
  if (depth > 64) throw new Error('This folder is nested too deeply. Select its subfolders separately.')
  if (entry.isDirectory) {
    for (const next of await entries(entry as FileSystemDirectoryEntry))
      await walk(next, path + '/', depth + 1, selected)
  } else if (entry.isFile) {
    if (selected.length >= maxFiles) throw new Error('Select at most 20,000 files at a time.')
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject)
    )
    selected.push({ file, path: displayName(path) })
  } else throw new Error('Unable to open ' + displayName(path) + '. Choose files directly.')
}

export async function droppedFiles(transfer: DataTransfer) {
  // File system entries are only accessible during the original drop event.
  const items = Array.from(transfer.items || []).filter((it) => it.kind === 'file')
  const roots = items.map((it) => it.webkitGetAsEntry?.() || it.getAsFile())
  if (!roots.length || roots.every((e) => e instanceof File)) return selectFiles(Array.from(transfer.files))
  const selected: Selected[] = []
  for (const e of roots) {
    if (!e) throw new Error('AutoMark could not open all dropped files. Choose them directly.')
    if (e instanceof File) selected.push({ file: e, path: displayName(e.name) })
    else await walk(e, '', 0, selected)
    if (selected.length > maxFiles) throw new Error('Select at most 20,000 files at a time.')
  }
  return selected
}
export function mediaKind(file: string) {
  const ext = file.toLowerCase().split('.').pop()
  if (ext === 'pdf') return 'pdf'
  if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext || '')) return 'image'
  return 'unsupported'
}
export async function sha(bytes: Uint8Array<ArrayBuffer>) {
  const result = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(result), (v) => v.toString(16).padStart(2, '0')).join('')
}
/** Changes in layout, answer interpretation, candidate fields or register
 * must never result in a single batch with differing recognition settings.
 * Key-only corrections, scoring changes and reviewed scripts are independent. */
export function configuration(p: Project) {
  const papers = p.preset.papers.map((paper) => [
    paperTag(paper),
    paper.questions.map((q) => [q.mode, q.integerDigits, q.integerSigned, q.integerGrid]),
    paper.fields.map((f) => [f.id, f.required, f.role]),
  ])
  const people = p.roster.map((r) => [
    r.code,
    r.name,
    r.email,
    r.paperId,
    Object.keys(r.fields)
      .sort()
      .map((k) => [k, r.fields[k]]),
  ])
  return sha(new TextEncoder().encode(JSON.stringify([papers, people, p.retiredCodes || []])))
}
export function sourceMetadata(item: Selected): ImportSource {
  return {
    id: crypto.randomUUID(),
    path: item.path,
    size: item.file.size,
    total: 0,
    through: 0,
    read: 0,
    flagged: 0,
    state: 'waiting',
    errors: [],
  }
}

/** Do not reprocess completed files when an entire folder is reselected.
 * Duplicate filenames must be disambiguated by their relative folder.
 * The reader also verifies the entire digest before skipping saved pages. */
export function reconnect(job: ImportJob, selected: Selected[]) {
  const key = (path: string, size: number) => JSON.stringify([path, size])
  const matches = new Map<string, Selected[]>()
  for (const entry of selected) {
    const k = key(entry.path, entry.file.size)
    const group = matches.get(k) || []
    group.push(entry)
    matches.set(k, group)
  }
  const files = new Map<string, File>()
  for (const record of job.files) {
    if (!unfinished(record)) continue
    const k = key(record.path, record.size)
    const group = matches.get(k)
    if (!group?.length)
      throw new Error(
        'Missing or changed source. Reselect ' + record.path + ' with its original folder if applicable.'
      )
    if (group.length > 1)
      throw new Error(
        'Multiple files match ' +
          record.path +
          '. Reselect only the unfinished files or import the original folder.'
      )
    matches.delete(k)
    files.set(record.id, group[0].file)
  }
  return files
}
