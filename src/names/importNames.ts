import type { Paper, Project, Script } from '../core/types'
import { NameReader, type Reading, type ReadingCache } from '../handwriting/reader'
import { nameQueue } from './entry'
import { nameOptions } from '../handwriting/capitalise'

export type NameProgress = {
  total: number
  done: number
  state: 'reading' | 'complete' | 'failed' | 'stopped'
}
const settings = { model: 'enhanced', multiple: true } as const
type Job = { script: Script; paper: Paper }

// One worker per import. Only committed pages are queued. A weak cache shared
// with rapid entry is scoped to the open project and never written to disk.
export class ImportNames {
  private reader: Pick<NameReader, 'read' | 'clear'>
  private work: Job[] = []
  private seen = new Set<string>()
  private finished = new Map<string, Job & { result: Reading }>()
  private running?: Promise<void>
  private stopped?: 'failed' | 'stopped'
  private sealed = false
  constructor(
    cache: ReadingCache,
    private report: (p: NameProgress) => void,
    reader?: Pick<NameReader, 'read' | 'clear'>
  ) {
    this.reader = reader ?? new NameReader(cache)
  }
  add(project: Project, scripts: Script[]) {
    if (this.stopped || this.sealed || !scripts.length) return
    const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
    for (const script of nameQueue({ ...project, scripts })) {
      if (this.seen.has(script.id)) continue
      this.seen.add(script.id)
      this.work.push({ script, paper: papers.get(script.paperId)! })
    }
    if (!this.work.length) return
    this.emit()
    if (!this.running) this.running = this.drain()
  }
  private emit() {
    if (this.seen.size)
      this.report({
        done: this.finished.size,
        total: this.seen.size,
        state:
          this.stopped ?? (this.sealed && this.finished.size === this.seen.size ? 'complete' : 'reading'),
      })
  }
  private async drain() {
    try {
      while (this.work.length && !this.stopped) {
        const job = this.work.shift()!
        const result = await this.reader.read(job.script, job.paper, settings)
        if (this.stopped) return
        if (!result || result.pending || (result.error && !nameOptions(result.readings, false).length)) {
          this.stop('failed')
          return
        }
        this.finished.set(job.script.id, { ...job, result })
        this.emit()
      }
    } catch {
      this.stop('failed')
    } finally {
      this.running = undefined
    }
  }
  stop(reason: 'stopped' | 'failed' = 'stopped') {
    if (this.stopped) return
    this.stopped = reason
    this.work = []
    this.reader.clear()
    this.emit()
  }
  async finish() {
    this.sealed = true
    await this.running
    this.reader.clear()
    this.emit()
    return !this.stopped
  }
  // A review, crop replacement or paper change during inference invalidates
  // that proposal. nameBatch rechecks eligibility and duplicate names live.
  results(project: Project) {
    const out = new Map<string, Reading>()
    if (this.stopped || !this.sealed || this.running) return out
    const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
    for (const s of project.scripts) {
      const item = this.finished.get(s.id)
      if (item && item.script === s && item.paper === papers.get(s.paperId)) out.set(s.id, item.result)
    }
    return out
  }
}
