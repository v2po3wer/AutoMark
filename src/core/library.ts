import type { Project } from './types'
import { checkCompactProject } from './archive'
import { dataUrlBytes } from './io'
import { jpegMax } from './portableZip'
import {
  inspectSaved,
  atomic,
  bounds,
  commit,
  editPoints,
  getPoint,
  loadSaved,
  required,
  stores,
  timelineFor,
  value,
  type EditPoint,
} from '../recovery/storage'
import type { CompactProject } from '../recovery/timeline'

/** 2.0 owns a separate database so opening it cannot change a 1.4 library.
 * Each edition substitutes its own pair of names at source level. */
export const legacyDbName = 'automark-community-library'
export const libraryDbName = 'automark-community-library-v23'
export interface Recent {
  id: string
  name: string
  updated: string
  papers: number
  count: number
  pending: number
  sample?: boolean
  confirmed: boolean
}
let opened: Promise<IDBDatabase> | undefined
function database() {
  if (!opened) {
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(libraryDbName, 1)
      req.onupgradeneeded = () => {
        for (const store of stores) req.result.createObjectStore(store)
      }
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        db.onclose = invalidate
        db.onversionchange = () => {
          db.close()
          invalidate()
        }
        resolve(db)
      }
    })
    function invalidate() {
      if (opened === pending) opened = undefined
    }
    opened = pending
    void pending.catch(invalidate)
  }
  return opened
}

async function recentRows(db: IDBDatabase) {
  const items = await value<Recent[]>(db.transaction('recent').objectStore('recent').getAll())
  return items.sort((a, b) => b.updated.localeCompare(a.updated))
}
export async function listRecent() {
  return recentRows(await database())
}
export async function forgetProject(id: string) {
  await atomic(await database(), (tx) => {
    for (const name of ['photos', 'pieces', 'archivedPhotos']) tx.objectStore(name).delete(bounds(id))
    for (const name of ['recent', 'projects', 'recovery']) tx.objectStore(name).delete(id)
  })
}
async function readSavedData(id: string) {
  const db = await database()
  const tx = db.transaction('projects')
  return required(await value<CompactProject | undefined>(tx.objectStore('projects').get(id)))
}
// A new run copies only the preset. The photo store is never opened here.
export async function readSetup(id: string) {
  return (await readSavedData(id)).preset
}
/** For aggregate statistics only. A read-only snapshot has no save token. */
export async function readScoresOnly(id: string): Promise<Project> {
  const data = await readSavedData(id)
  return { ...data, scripts: data.scripts.map((s) => ({ ...s, image: '' })) }
}
export async function readProject(id: string): Promise<Project> {
  return loadSaved(await database(), id)
}
export async function saveProject(p: Project, previous?: Project) {
  return commit(await database(), p, previous)
}
export async function inspectProject(id: string, progress?: (text: string) => void) {
  return inspectSaved(await database(), id, progress)
}
export async function listPoints(id: string) {
  return timelineFor(await database(), id)
}
export async function managePoint(p: Project, op: EditPoint) {
  return editPoints(await database(), p, op)
}
export async function createCheckpoint(p: Project, label: string): Promise<void> {
  await managePoint(p, { action: 'label', label })
}
export async function markMilestone(p: Project, label: string): Promise<void> {
  await managePoint(p, { action: 'milestone', label })
}
export async function previewPoint(id: string, rev: number) {
  return (await getPoint(await database(), id, rev, false)).snapshot
}
export async function loadPoint(id: string, rev: number): Promise<Project> {
  return required((await getPoint(await database(), id, rev, true)).project)
}

/** Never initialise, upgrade, lock or otherwise write a legacy library.
 * An abort on upgradeneeded also closes the race with deletion after listing. */
async function legacy(name = legacyDbName): Promise<IDBDatabase | undefined> {
  if (
    typeof indexedDB.databases === 'function' &&
    !(await indexedDB.databases()).some((row) => row.name === name && row.version === 1)
  )
    return
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name)
    let missing = false
    req.onupgradeneeded = () => {
      missing = true
      req.transaction?.abort()
    }
    req.onerror = () => (missing ? resolve(undefined) : reject(req.error))
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => db.close()
      if (
        db.version !== 1 ||
        ['recent', 'projects', 'photos'].some((name) => !db.objectStoreNames.contains(name))
      ) {
        db.close()
        reject(new Error('Unrecognised earlier library. Export a project from the previous version instead.'))
      } else resolve(db)
    }
  })
}
export async function listLegacy(): Promise<Recent[]> {
  const last = await legacy(legacyDbName + '-v22')
  const prior = await legacy(legacyDbName + '-v21')
  const newer = await legacy(legacyDbName + '-v2')
  try {
    const items = newer ? await recentRows(newer) : []
    return [
      ...(last
        ? (await recentRows(last)).map((r) => ({ ...r, id: '2.2/' + r.id, name: r.name + ' (2.2)' }))
        : []),
      ...(prior
        ? (await recentRows(prior)).map((r) => ({ ...r, id: '2.1/' + r.id, name: r.name + ' (2.1)' }))
        : []),
      ...items.map((r) => ({ ...r, id: '2.0/' + r.id, name: r.name + ' (2.0)' })),
      ...(await listFirst()),
    ]
  } finally {
    last?.close()
    prior?.close()
    newer?.close()
  }
}
async function listFirst(): Promise<Recent[]> {
  const db = await legacy()
  if (!db) return []
  try {
    return await recentRows(db)
  } finally {
    db.close()
  }
}
export async function readLegacy(id: string): Promise<Project> {
  if (id.startsWith('2.0/') || id.startsWith('2.1/') || id.startsWith('2.2/')) {
    const old = required(
      await legacy(legacyDbName + (id.startsWith('2.2/') ? '-v22' : id.startsWith('2.1/') ? '-v21' : '-v2'))
    )
    try {
      return await loadSaved(old, id.slice(4))
    } finally {
      old.close()
    }
  }
  const db = required(await legacy())
  try {
    const tx = db.transaction(['projects', 'photos'], 'readonly')
    const [item, photos] = await Promise.all([
      value<CompactProject | undefined>(tx.objectStore('projects').get(id)),
      value<{ id: string; image: string }[]>(tx.objectStore('photos').getAll(bounds(id))),
    ])
    const record = checkCompactProject(required(item))
    const map = new Map(photos.map((s) => [s.id, s.image]))
    if (record.id !== id || record.scripts.length !== map.size || map.size !== photos.length)
      throw new Error('The earlier project and scan list do not match. Try its exported backup.')
    const scripts = record.scripts.map((s) => {
      const image = map.get(s.id)
      if (s.manual || !image?.startsWith('data:image/jpeg;base64,'))
        throw new Error('An earlier scan is missing. Try an exported backup.')
      const raw = dataUrlBytes(image)
      if (
        raw.length > jpegMax ||
        raw[0] !== 255 ||
        raw[1] !== 216 ||
        raw.at(-2) !== 255 ||
        raw.at(-1) !== 217
      )
        throw new Error('An earlier scan is damaged. Try an exported backup.')
      return { ...s, image }
    })
    return { ...record, scripts }
  } finally {
    db.close()
  }
}

/** Serialize writes to make the latest action win even while importing a batch. */
export class SaveQueue {
  last?: Project
  queue = Promise.resolve()
  put(project: Project) {
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        await saveProject(project, this.last)
        this.last = project
      })
    return this.queue
  }
  release() {
    this.last = undefined
  }
}
