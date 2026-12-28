import type { Project } from '../core/types'
import { compact, checkCompactProject } from '../core/archive'
import {
  archivedKey,
  changeRetention,
  chunksOf,
  contentCheck,
  labelPoint,
  planSave,
  recoverParts,
  releaseUnused,
  removePoint,
  trim,
  type CompactProject,
  type PhotoRef,
  type Photo,
  type PhotoIndex,
  type Point,
  type Retention,
  type Timeline,
} from './timeline'

export const stores = ['projects', 'photos', 'recent', 'recovery', 'pieces', 'archivedPhotos']
export const bounds = (id: string) => IDBKeyRange.bound([id, ''], [id, '\uffff'])
export function value<T>(q: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  })
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () =>
      reject(tx.error || new Error('Local save interrupted. Retry saving or export a separate backup.'))
  })
}
/** Keep every live edit, its scan changes and the recovery index atomic.
 * Only IndexedDB request promises may be awaited while the transaction is open.
 * If a request throws synchronously, the earlier requests still need aborting. */
export async function atomic<T>(db: IDBDatabase, work: (tx: IDBTransaction) => T | Promise<T>): Promise<T> {
  const tx = db.transaction(stores, 'readwrite', { durability: 'strict' })
  const completion = done(tx)
  try {
    const result = await work(tx)
    await completion
    return result
  } catch (err) {
    try {
      tx.abort()
    } catch {
      /* Already aborted. */
    }
    await completion.catch(() => {})
    if (err instanceof DOMException && err.name === 'QuotaExceededError')
      throw new Error('The local library is out of storage. Export a copy now, free space and retry saving.')
    throw err
  }
}
export function required<T>(record: T | undefined): T {
  if (!record) throw new Error('This project is no longer available on this computer.')
  return record
}
function checkBook(ledger: Timeline | undefined) {
  if (
    !ledger ||
    ledger.format !== 1 ||
    !ledger.head ||
    !Array.isArray(ledger.points) ||
    !Array.isArray(ledger.previous)
  )
    throw new Error('Recovery information is unavailable. Export this project before closing.')
  return ledger
}
function readBook(tx: IDBTransaction, id: string) {
  return value<Timeline | undefined>(tx.objectStore('recovery').get(id)).then(checkBook)
}
export async function timelineFor(db: IDBDatabase, id: string) {
  return readBook(db.transaction('recovery'), id)
}
function validatePhoto(row: Photo | undefined, id: string, expected: PhotoRef, verify: boolean) {
  if (
    !row ||
    row.id !== id ||
    typeof row.image !== 'string' ||
    !row.image ||
    row.stamp?.since !== expected.since ||
    row.stamp.check !== expected.check ||
    (verify && contentCheck(row.image) !== expected.check)
  )
    throw new Error(
      'A stored scan is missing or damaged. Choose a different recovery point or a portable copy.'
    )
  return row.image
}
type Saved = { db: IDBDatabase; token: string; index: PhotoIndex }
const saved = new WeakMap<Project, Saved>()
function guard(before: Project, ledger: Timeline) {
  const proof = saved.get(before)
  if (!proof || proof.token !== ledger.token)
    throw new Error(
      'The saved project changed in another window. Export this version separately and reopen the library before continuing.'
    )
  return proof
}
export async function loadSaved(db: IDBDatabase, id: string) {
  const tx = db.transaction(['projects', 'photos', 'recovery', 'pieces'])
  const [raw, pictures, ledger] = await Promise.all([
    value<CompactProject | undefined>(tx.objectStore('projects').get(id)),
    value<Photo[]>(tx.objectStore('photos').getAll(bounds(id))),
    readBook(tx, id),
  ])
  const data = required(raw)
  if (data.id !== id)
    throw new Error('The local project identifier is damaged. Open its recovery points or a portable backup.')
  const images = new Map(pictures.map((p) => [p.id, p]))
  const index: PhotoIndex = new Map()
  const scripts = data.scripts.map((s) => {
    if (s.manual) return { ...s, image: '' }
    const picture = images.get(s.id)
    if (!picture?.stamp) throw new Error('A saved scan could not be restored. Try a portable project backup.')
    const image = validatePhoto(picture, s.id, picture.stamp, true)
    index.set(s.id, picture.stamp)
    return { ...s, image }
  })
  if (
    index.size !== pictures.length ||
    ledger.head.count !== scripts.length ||
    ledger.head.scans !== index.size
  )
    throw new Error('The saved scan count has changed. Open recovery points or a portable backup.')
  if (ledger.head.chunks.bookletScans)
    data.bookletScans = (await metadata(tx, id, ledger.head)).record.bookletScans
  const p: Project = { ...data, scripts }
  saved.set(p, { db, token: ledger.token, index })
  return p
}
function prune(
  tx: IDBTransaction,
  id: string,
  expired: ReturnType<typeof releaseUnused>['expired'],
  unreferenced: string[]
) {
  const archive = tx.objectStore('archivedPhotos')
  for (const photo of expired) archive.delete([id, archivedKey(photo)])
  const pieces = tx.objectStore('pieces')
  for (const key of unreferenced) pieces.delete([id, key])
}
export async function commit(db: IDBDatabase, p: Project, previous?: Project) {
  const data = compact(p)
  const token = crypto.randomUUID()
  const id = p.id
  const index = await atomic(db, async (tx) => {
    const books = tx.objectStore('recovery')
    const projects = tx.objectStore('projects')
    const [ledger, key] = await Promise.all([
      value<Timeline | undefined>(books.get(id)),
      value(projects.getKey(id)),
    ])
    const before = previous?.id === id ? previous : undefined
    if ((key === undefined) !== (ledger === undefined))
      throw new Error('The local project is incomplete. Use the recovery screen to create a separate copy.')
    if (ledger && !before)
      throw new Error(
        'A project already has that identifier. Open it from the library or create a separate copy.'
      )
    if (!ledger && before && saved.get(before)?.db === db)
      throw new Error('This project was removed from the library. Export a copy to keep your changes.')
    const prior =
      ledger && before
        ? { project: before, timeline: checkBook(ledger), index: guard(before, ledger).index }
        : undefined
    const result = planSave(p, data, Date.now(), token, prior)
    const photos = tx.objectStore('photos')
    const archive = tx.objectStore('archivedPhotos')
    for (const photo of result.changed)
      archive.put(photo, [id, archivedKey({ id: photo.id, since: photo.stamp.since })])
    for (const script of result.remove) photos.delete([id, script])
    for (const picture of result.put) photos.put(picture, [id, picture.id])
    const pieces = tx.objectStore('pieces')
    for (const [part, text] of result.parts) pieces.put(text, [id, part])
    prune(tx, id, result.expired, result.unreferenced)
    books.put(result.ledger, id)
    projects.put({ ...data, bookletScans: undefined }, id)
    tx.objectStore('recent').put(
      {
        id,
        name: p.name,
        updated: p.updated,
        papers: p.preset.papers.length,
        count: p.scripts.length,
        pending: result.ledger.head.pending,
        sample: p.sample,
        confirmed: p.confirmed,
      },
      id
    )
    return result.index
  })
  saved.set(p, { db, token, index })
}
export type EditPoint =
  | { action: 'remove'; rev: number }
  | { action: 'label'; label: string; rev?: number }
  | { action: 'milestone'; label: string }
  | { action: 'policy'; policy: Retention }
export async function editPoints(db: IDBDatabase, p: Project, op: EditPoint) {
  return atomic(db, async (tx) => {
    const ledger = await readBook(tx, p.id)
    guard(p, ledger)
    const now = Date.now()
    let next: Timeline
    switch (op.action) {
      case 'remove':
        next = removePoint(ledger, op.rev)
        break
      case 'policy':
        next = changeRetention(ledger, op.policy)
        break
      case 'label':
        next = labelPoint(ledger, op.rev ?? ledger.head.rev, op.label, now)
        break
      case 'milestone': {
        const title = op.label.trim()
        if (!title || title.length > 120) throw new Error('Use 1 to 120 characters for the recovery point.')
        if (ledger.points.some((point) => point.rev === ledger.head.rev)) return ledger
        const point: Point = { ...ledger.head, title, kind: 'important', at: now }
        next = { ...ledger, points: trim([point, ...ledger.points], ledger.policy) }
      }
    }
    const result = releaseUnused(ledger, next)
    prune(tx, p.id, result.expired, result.unreferenced)
    tx.objectStore('recovery').put(result.ledger, p.id)
    return result.ledger
  })
}
function selected(ledger: Timeline, rev: number) {
  const point =
    ledger.points.find((entry) => entry.rev === rev) ?? (ledger.head.rev === rev ? ledger.head : undefined)
  if (!point) throw new Error('This recovery point has expired. Refresh the list.')
  return point
}
type Snapshot = { record: CompactProject; index: PhotoIndex }
async function metadata(tx: IDBTransaction, id: string, point: Point): Promise<Snapshot> {
  const table = tx.objectStore('pieces')
  const keys = chunksOf(point)
  const values = await Promise.all(keys.map((key) => value<string>(table.get([id, key]))))
  const pieces = new Map(keys.map((key, i) => [key, values[i]]))
  const { data, index } = recoverParts(point, pieces)
  const record: CompactProject = checkCompactProject(data)
  if (record.id !== id || record.updated !== point.updated)
    throw new Error('The recovery point belongs to a different project or version.')
  return { record, index }
}
function photoLookup(ledger: Timeline, id: string, stamp: PhotoRef, old: Set<string>) {
  const target = archivedKey({ id, since: stamp.since })
  if (stamp.since > ledger.head.rev) throw new Error('Invalid scan reference.')
  return old.has(target) ? { store: 'archivedPhotos', key: target } : { store: 'photos', key: id }
}
function hydrate(record: CompactProject, images: Map<string, string>): Project {
  return {
    ...record,
    scripts: record.scripts.map((row) => ({ ...row, image: row.manual ? '' : required(images.get(row.id)) })),
  }
}
export async function getPoint(db: IDBDatabase, id: string, rev: number, includeImages: boolean) {
  const tx = db.transaction(['recovery', 'pieces', 'archivedPhotos', 'photos'])
  const ledger = await readBook(tx, id)
  const snapshot = await metadata(tx, id, selected(ledger, rev))
  if (!includeImages) return { snapshot, ledger }
  const old = new Set(ledger.previous.map(archivedKey))
  const pictures = new Map<string, string>()
  // Read only the scans actually referenced by this version.
  const keys = [...snapshot.index.entries()]
  for (let i = 0; i < keys.length; i += 64)
    await Promise.all(
      keys.slice(i, i + 64).map(async ([script, stamp]) => {
        const { store, key } = photoLookup(ledger, script, stamp, old)
        const picture = await value<Photo>(tx.objectStore(store).get([id, key]))
        pictures.set(script, validatePhoto(picture, script, stamp, true))
      })
    )
  return { snapshot, ledger, project: hydrate(snapshot.record, pictures) }
}

export type HealthReport = {
  at: number
  photos: number
  manual: number
  archive: number
  pieces: number
  versions: number
  characters: number
  revision: number
}

/** Read every unique recovery record once. This checks stored bytes and references,
 * not handwriting accuracy or trustworthiness of a third-party archive. A single
 * read transaction gives one consistent view even if another task is saving. */
export async function inspectSaved(
  db: IDBDatabase,
  id: string,
  progress?: (text: string) => void
): Promise<HealthReport> {
  const tx = db.transaction(stores, 'readonly')
  const [ledger, live, recent] = await Promise.all([
    readBook(tx, id),
    value<CompactProject | undefined>(tx.objectStore('projects').get(id)),
    value<{ id: string; name: string; count: number; updated: string } | undefined>(
      tx.objectStore('recent').get(id)
    ),
  ])
  if (
    !live ||
    !recent ||
    live.id !== id ||
    recent.id !== id ||
    recent.name !== live.name ||
    recent.count !== live.scripts.length ||
    recent.updated !== live.updated
  )
    throw new Error(
      'The local project and its library entry differ. Export a copy and check recovery points.'
    )
  progress?.('Checking the saved project and recovery index')
  const head = await metadata(tx, id, ledger.head)
  if (
    JSON.stringify(checkCompactProject({ ...live, bookletScans: head.record.bookletScans })) !==
    JSON.stringify(head.record)
  )
    throw new Error(
      'The latest saved project differs from its recovery point. Inspect that point before making further changes.'
    )
  const positions = new Set(ledger.previous.map(archivedKey))
  const points = [ledger.head, ...ledger.points]
  const chunks = [...new Set(points.flatMap(chunksOf))]
  const actual = new Map<string, PhotoRef>()
  const liveIds = new Set<string>()
  let characters = 0
  for (let i = 0; i < chunks.length; i += 40) {
    const part = chunks.slice(i, i + 40)
    const texts = await Promise.all(part.map((k) => value<string>(tx.objectStore('pieces').get([id, k]))))
    for (const [j, raw] of texts.entries()) {
      const [, field, , hash] = part[j].split('/')
      if (typeof raw !== 'string' || contentCheck(raw) !== hash)
        throw new Error(
          'A saved recovery record is missing or damaged. Keep a portable copy before restoring.'
        )
      characters += raw.length
      if (field === 'scripts') {
        const scripts = JSON.parse(raw) as { id: string; manual?: boolean; photoStamp?: PhotoRef }[]
        for (const s of scripts) {
          if (s.manual) continue
          const stamp = required(s.photoStamp)
          const key = archivedKey({ id: s.id, since: stamp.since })
          if (actual.has(key) && actual.get(key)?.check !== stamp.check)
            throw new Error('Two recovery points disagree about a saved scan.')
          actual.set(key, stamp)
          if (!positions.has(key)) liveIds.add(s.id)
        }
      }
    }
  }
  const photoEntries = [...actual]
  if (
    liveIds.size !== head.index.size ||
    actual.size !== head.index.size + ledger.previous.length ||
    positions.size !== ledger.previous.length
  )
    throw new Error(
      'The recovery index has unexpected scan references. Preserve a portable copy before restoring.'
    )
  const [sheets, archive, pieces] = await Promise.all(
    ['photos', 'archivedPhotos', 'pieces'].map((name) => value(tx.objectStore(name).count(bounds(id))))
  )
  if (sheets !== liveIds.size || archive !== ledger.previous.length || pieces !== chunks.length)
    throw new Error('The saved scan or recovery record count does not match the index.')
  for (let start = 0; start < photoEntries.length; start += 32) {
    const group = photoEntries.slice(start, start + 32)
    await Promise.all(
      group.map(async ([ref, stamp]) => {
        const script = ref.slice(ref.indexOf('/') + 1)
        const { store, key } = photoLookup(ledger, script, stamp, positions)
        const photo = await value<Photo>(tx.objectStore(store).get([id, key]))
        const image = validatePhoto(photo, script, stamp, true)
        if (!image.startsWith('data:image/jpeg;base64,/9j') || !atob(image.slice(-8)).endsWith('\xff\xd9'))
          throw new Error(
            'A stored scan is not a complete JPEG. Retain the original PDF and inspect the affected import.'
          )
        characters += image.length
      })
    )
    progress?.(
      'Checked ' +
        (start + group.length).toLocaleString('en-GB') +
        ' of ' +
        photoEntries.length.toLocaleString('en-GB') +
        ' stored scans'
    )
  }
  return {
    at: Date.now(),
    photos: sheets,
    manual: live.scripts.length - sheets,
    archive,
    pieces,
    versions: points.length,
    characters,
    revision: ledger.head.rev,
  }
}
