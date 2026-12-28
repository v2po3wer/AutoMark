import type { Project } from '../core/types'
import type { Notice } from '../ui/common'
import type { Folder, Vault } from './bridge'
import { packCopy } from './jobs'
import { makeUnlockCheck, unlockFolder } from './secure'

type Status = {
  folder?: Folder | null
  task?: string
  error?: string
  savedRevision?: string
  checkedAt?: number
  checkWarning?: string
  next?: number
  locked?: boolean
}

const issue = (error: unknown) =>
  error instanceof Error ? error.message : 'Please check the selected folder.'

/**
 * An encrypted folder must be unlocked for each use of the project. The
 * non-extractable session key is forgotten on lock, disconnect and close.
 * A durable save arriving during a transfer is queued for the next interval.
 */
export class BackupSession {
  private listeners = new Set<() => void>()
  private status: Status = {}
  private project?: Project
  private key?: CryptoKey
  private timer?: ReturnType<typeof setTimeout>
  private notify?: Notice
  private active = false
  constructor(
    readonly id: string,
    private readonly bridge: Vault,
    private readonly pack: typeof packCopy = packCopy,
    private readonly clock: () => number = Date.now
  ) {}

  snapshot = () => this.status
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private update(change: Partial<Status>) {
    if (!this.active) return
    this.status = { ...this.status, ...change }
    for (const callback of this.listeners) callback()
  }

  async start(notify: Notice) {
    this.active = true
    this.notify = notify
    this.update({ task: 'Checking folder settings' })
    try {
      const folder = await this.bridge.folder(this.id)
      if (!this.active) return
      this.update({ folder, locked: !!folder?.check, task: undefined, error: undefined })
      if (folder?.check)
        notify(
          'Automatic copies are locked. Unlock this project in Backups & history, then Portable copies.',
          'info'
        )
      this.schedule()
    } catch (e) {
      this.update({ task: undefined, error: issue(e) })
      this.notify?.('Automatic copies are paused. Check Backups & history.', 'error')
    }
  }

  /** Call only for snapshots already committed to the local library. */
  saved(project: Project) {
    if (!this.active || project.id !== this.id) return
    this.project = project
    if (this.status.savedRevision !== project.updated) this.update({ savedRevision: project.updated })
    this.schedule()
  }

  private clearTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
  }

  private schedule() {
    const { folder, task, error, locked } = this.status
    if (!this.active || !this.project || !folder || task || locked || error) return
    this.clearTimer()
    if (folder.revision === this.project.updated) {
      this.update({ next: undefined })
      return
    }
    const interval = folder.minutes * 60_000
    const now = this.clock()
    const delay = folder.last ? Math.max(0, Math.min(interval, folder.last + interval - now)) : 0
    this.update({ next: now + delay })
    this.timer = setTimeout(() => {
      void this.now()
    }, delay)
  }

  async choose(minutes: number, keep: number, key?: CryptoKey) {
    if (!this.active || this.status.task) return false
    this.clearTimer()
    this.update({ task: 'Choosing backup folder', next: undefined })
    try {
      const check = key ? await makeUnlockCheck(key) : null
      if (!this.active) return false
      const folder = await this.bridge.choose(this.id, minutes, keep, check)
      if (!this.active || !folder) return false
      this.key = key
      this.update({ folder, error: undefined, locked: false, checkedAt: undefined, checkWarning: undefined })
      return true
    } finally {
      this.update({ task: undefined })
      this.schedule()
    }
  }

  async unlock(key: CryptoKey) {
    const { folder, task } = this.status
    if (!this.active || !folder?.check || task) return
    await unlockFolder(folder.check, key)
    if (!this.active || folder !== this.status.folder) return
    this.key = key
    this.update({ locked: false, error: undefined })
    this.schedule()
  }

  lock() {
    if (!this.status.folder?.check || this.status.task) return
    this.clearTimer()
    this.key = undefined
    this.update({ locked: true, next: undefined })
  }

  async check() {
    const { folder, task } = this.status
    if (!this.active || !folder?.count || task) return
    this.clearTimer()
    this.update({
      task: 'Checking the latest file',
      checkedAt: undefined,
      checkWarning: undefined,
      next: undefined,
    })
    try {
      await this.bridge.check(this.id, folder.binding)
      this.update({ checkedAt: this.clock() })
    } catch (e) {
      this.update({ checkWarning: issue(e) })
    } finally {
      this.update({ task: undefined })
      this.schedule()
    }
  }

  async disconnect() {
    const { folder, task } = this.status
    if (!this.active || !folder || task) return
    this.clearTimer()
    this.update({ task: 'Disconnecting', next: undefined })
    try {
      await this.bridge.disconnect(this.id, folder.binding)
      this.key = undefined
      this.update({
        folder: null,
        locked: false,
        error: undefined,
        checkedAt: undefined,
        checkWarning: undefined,
      })
    } finally {
      this.update({ task: undefined })
      this.schedule()
    }
  }

  async now() {
    const { folder, task, locked } = this.status
    const project = this.project
    if (!this.active || !folder || !project || task || locked) return
    this.clearTimer()
    this.update({ task: 'Preparing a backup', error: undefined, next: undefined })
    try {
      if (!!folder.check !== !!this.key) throw new Error('Unlock the backup folder first.')
      const bytes = await this.pack(project, this.key)
      if (!this.active) return
      this.update({ task: 'Writing and verifying the file' })
      const updated = await this.bridge.copy(this.id, folder.binding, project.updated, bytes)
      this.update({ folder: updated, checkedAt: undefined, checkWarning: undefined })
    } catch (e) {
      this.update({ error: issue(e) })
      this.notify?.('Automatic backup failed. Check Portable copies in Backups & history.', 'error')
    } finally {
      this.update({ task: undefined })
      this.schedule()
    }
  }

  end() {
    this.active = false
    this.clearTimer()
    this.key = undefined
    this.project = undefined
    this.notify = undefined
  }
}

const sessions = new Map<string, BackupSession>()
export function sessionFor(projectId?: string) {
  if (!window.vault || !projectId) return
  let session = sessions.get(projectId)
  if (!session) {
    session = new BackupSession(projectId, window.vault)
    sessions.set(projectId, session)
  }
  return session
}
export function closeSession(session: BackupSession) {
  session.end()
  if (sessions.get(session.id) === session) sessions.delete(session.id)
}
