import { projectReadings } from '../handwriting/saved'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownToLine,
  CirclePause,
  Folders,
  Images,
  LoaderCircle,
  Pause,
  Play,
  Square,
  Upload,
} from 'lucide-react'
import { Modal, errorText, inputFile, useDesk } from '../ui/common'
import { getPreferences } from '../settings/preferences'
import type { Policy, ScanProgress } from './runner'
import { ongoing, summary, withCheckpoint, type ImportJob } from './ledger'
import { chooseFolder, reconnect, selectFiles, type Selected } from './sources'
import { ImportNames, type NameProgress } from '../names/importNames'
import type { ReadingCache } from '../handwriting/reader'
import { batchPrefix, nameBatch, type BatchMode } from '../names/batch'
import { confirmationProblem } from '../core/edits'
import './progress.css'

const locks = new Set<string>()
export const importActive = (projectId: string) => locks.has(projectId)
type Task = { controller: AbortController; stop: boolean; detached: boolean }
type Queue = {
  names?: NameProgress
  preRead: boolean
  toggleRead: (v: boolean) => void
  nameCache: ReadingCache
  stopNames: () => void
  marking: boolean
  progress?: ScanProgress
  busy: boolean
  background: boolean
  waiting?: 'pause' | 'stop'
  local: boolean
  lowMemory: boolean
  start: (selection: Promise<Selected[]>, policy: Policy) => void
  resume: (job: ImportJob, selection?: Promise<Selected[]>) => void
  stopPaused: (job: ImportJob) => void
  halt: (stop: boolean) => void
  minimise: (background: boolean) => void
}
const Imports = createContext<Queue | null>(null)
export function useImports() {
  const queue = useContext(Imports)
  if (!queue) throw new Error('Scan service is unavailable. Reopen the project.')
  return queue
}

/** A job belongs to this open project, not to the route. Leaving the inbox
 * does not terminate readers or discard the current file handles. */
export function ImportHost({ children }: { children: ReactNode }) {
  const desk = useDesk()
  const latest = useRef(desk)
  latest.current = desk
  const id = desk.project.id
  const [progress, report] = useState<ScanProgress>()
  const [busy, setBusy] = useState(false)
  const [background, minimise] = useState(false)
  const [lowMemory, setLow] = useState(false)
  const [waiting, wait] = useState<'pause' | 'stop'>()
  const [preRead, toggleRead] = useState(true)
  const [nameCache] = useState<ReadingCache>(() =>
    projectReadings(
      () => {
        try {
          const p = latest.current.current()
          return p.id === id ? p : undefined
        } catch {
          return
        }
      },
      (nameReadings) => latest.current.update({ nameReadings }, undefined, false)
    )
  )
  const [names, reading] = useState<NameProgress>()
  const [marking, mark] = useState(false)
  const backgroundReader = useRef<ImportNames | null>(null)
  function stopNames() {
    backgroundReader.current?.stop()
    backgroundReader.current = null
  }
  const task = useRef<Task | null>(null)
  const kept = useRef<{ id: string; files: Map<string, File> } | null>(null)
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (!task.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', before)
    return () => {
      window.removeEventListener('beforeunload', before)
      if (task.current) {
        task.current.detached = true
        task.current.controller.abort()
        locks.delete(id)
        task.current = null
      }
      stopNames()
      kept.current = null
    }
  }, [id])

  async function run(selection: Promise<Selected[]> | undefined, policy: Policy, resume?: ImportJob) {
    if (locks.has(id) || desk.saveFailed) {
      desk.notify('Finish the current import or retry saving before starting.', 'info')
      if (selection) void selection.catch(() => {})
      return
    }
    locks.add(id)
    const self: Task = { controller: new AbortController(), detached: false, stop: false }
    task.current = self
    setBusy(true)
    minimise(false)
    report(undefined)
    wait(undefined)
    const low = getPreferences().lowMemory
    setLow(low)
    const current = () => {
      if (self.detached || task.current !== self) throw new Error('Project closed.')
      const p = desk.current()
      if (p.id !== id) throw new Error('The active project changed.')
      return p
    }
    let reader: ImportNames | undefined
    let detachedReading = false
    try {
      const selected = selection ? await selection : []
      if (selection && !selected.length) {
        if (!self.detached) desk.notify('No files selected.', 'info')
        return
      }
      if (self.detached || self.controller.signal.aborted) return
      if (!resume && ongoing(current().imports?.[0]))
        throw new Error('Resume or stop the unfinished import first.')
      const files = !resume
        ? undefined
        : selection
          ? reconnect(resume, selected)
          : !summary(resume).remaining
            ? new Map<string, File>()
            : kept.current?.id === resume.id
              ? kept.current.files
              : undefined
      if (resume && !files) throw new Error('Reselect the unfinished source files to resume.')
      const { runImport } = await import('./runner')
      await desk.flush()
      if (self.detached || self.controller.signal.aborted) return
      stopNames()
      reading(undefined)
      mark(!!policy.draftNames)
      if (!policy.skipReading || policy.draftNames) {
        reader = new ImportNames(nameCache, (p) => {
          if (!self.detached && backgroundReader.current === reader) reading(p)
        })
        backgroundReader.current = reader
        self.controller.signal.addEventListener('abort', () => reader?.stop(), { once: true })
        if (resume && !low) {
          const ids = new Set(resume.files.map((f) => f.id))
          reader.add(
            current(),
            current().scripts.filter((s) => ids.has(s.batchId))
          )
        }
      }
      const { row, files: used } = await runImport(
        {
          current,
          committed: low ? undefined : (p, scripts) => reader?.add(p, scripts),
          update: (patch, message) => latest.current.update(patch, message),
          flush: () => latest.current.flush(),
          progress: (value) => {
            if (!self.detached) report(value)
          },
        },
        { signal: self.controller.signal, stopping: () => self.stop, lowMemory: low },
        resume && files ? { resume, files } : { selected, policy }
      )
      if (self.detached) return
      kept.current = row.state === 'paused' ? { id: row.id, files: used } : null
      const { read, flagged, failures } = summary(row)
      if (reader && row.state === 'complete' && !self.controller.signal.aborted) {
        if (low) {
          const ids = new Set(row.files.map((f) => f.id))
          reader.add(
            current(),
            current().scripts.filter((s) => ids.has(s.batchId))
          )
        }
        const active = reader
        const complete = active.finish().finally(() => {
          if (backgroundReader.current === active) backgroundReader.current = null
        })
        if (policy.draftNames) {
          const ok = await complete
          if (self.detached || self.controller.signal.aborted) return
          if (!ok) {
            desk.notify('Saved the scans. Name reading stopped. No names were applied.', 'info')
            return
          }
          const p = current()
          if (p.imports?.[0] !== row || latest.current.saveFailed)
            throw new Error('Review the saved scans before continuing.')
          const batch = nameBatch(p, active.results(p), policy.draftNames, true)
          if (batch.accepted) {
            latest.current.update(
              { scripts: batch.scripts },
              batchPrefix + batch.accepted + ' accepted during import, ' + batch.uncertain + ' uncertain.'
            )
            if (current().scripts !== batch.scripts)
              throw new Error('Check the latest scripts before applying the names.')
            await latest.current.flush()
          }
          if (!batch.accepted) await latest.current.flush()
          const saved = current()
          const problem = confirmationProblem(saved)
          const count = saved.scripts.filter((s) => s.status === 'reviewed' || s.status === 'ready').length
          const blocked = !!problem || !count || !!failures
          desk.notify(
            read +
              ' imported · ' +
              batch.accepted +
              ' names accepted · ' +
              count +
              ' scored. ' +
              (blocked ? 'Check outstanding items in Scan inbox.' : 'Draft results ready.'),
            blocked ? 'info' : 'success'
          )
          if (!blocked && latest.current.nav.page === 'scan') latest.current.go('results')
          return
        }
        // Ordinary imports can be used immediately. Opening a name dialog
        // takes over from pre-reading and reuses the finished entries.
        detachedReading = true
        void complete.catch(() => active.stop('failed'))
      }
      const label = row.state === 'paused' ? 'Paused. ' : row.state === 'stopped' ? 'Stopped. ' : ''
      desk.notify(
        label +
          read +
          ' scripts imported · ' +
          flagged +
          ' flagged.' +
          (failures ? ' Check the import warnings.' : ''),
        label || failures ? 'info' : 'success'
      )
    } catch (e) {
      if (!self.detached) desk.notify(errorText(e), 'error')
    } finally {
      if (!detachedReading && reader && backgroundReader.current === reader) stopNames()
      if (task.current === self) {
        mark(false)
        task.current = null
        locks.delete(id)
        setBusy(false)
        report(undefined)
        wait(undefined)
      }
    }
  }
  function halt(stop: boolean) {
    const active = task.current
    if (active && !active.controller.signal.aborted) {
      active.stop = stop
      wait(stop ? 'stop' : 'pause')
      active.controller.abort()
    }
  }
  function stopPaused(job: ImportJob) {
    const project = desk.current()
    if (importActive(id) || project.id !== id || project.imports?.[0] !== job || !ongoing(job)) return
    const completed = { ...job, state: 'stopped' as const, updated: new Date().toISOString() }
    desk.update(withCheckpoint(project, completed), 'Stopped a paused import. Kept all saved pages.')
    kept.current = null
  }
  const queue: Queue = {
    preRead,
    toggleRead,
    names,
    nameCache,
    stopNames,
    marking,
    busy,
    waiting,
    progress,
    background,
    minimise,
    lowMemory,
    local: !!kept.current && kept.current.id === desk.project.imports?.[0]?.id,
    start: (selection, policy) => void run(selection, policy),
    resume: (job, selection) => void run(selection, job, job),
    stopPaused,
    halt,
  }
  return (
    <Imports.Provider value={queue}>
      {children}
      {busy && !background && (
        <Modal title="Reading answer sheets" width={555} onClose={() => minimise(true)}>
          <ScanProgressPanel />
        </Modal>
      )}
    </Imports.Provider>
  )
}

export function ImportIndicator() {
  const { project, go } = useDesk()
  const { busy, progress, minimise, names, marking } = useImports()
  if (names?.state === 'reading' && (!busy || marking))
    return (
      <button
        className="imp-indicator"
        onClick={() => (busy ? minimise(false) : go('scan'))}
        aria-label="Show name reading progress"
      >
        <LoaderCircle className="spin" size={16} />
        <span>
          Names {names.done}/{names.total}
        </span>
      </button>
    )
  if (!busy && !ongoing(project.imports?.[0])) return null
  const label = busy ? (progress ? progress.done + ' pages read' : 'Starting import') : 'Resume scans'
  return (
    <button
      className="imp-indicator"
      title={label}
      aria-label={busy ? 'Show scan progress' : 'Resume import in Scan inbox'}
      onClick={() => (busy ? minimise(false) : go('scan'))}
    >
      {busy ? <LoaderCircle className="spin" size={16} /> : <CirclePause size={16} />}
      <span>{label}</span>
    </button>
  )
}

export const imageTypes = '.jpg,.jpeg,.png,.bmp,.webp'
export function ScanProgressPanel() {
  const { project: activeProject } = useDesk()
  const { progress: p, background, minimise, waiting, halt, lowMemory, names, marking } = useImports()
  return (
    <div className="stack imp-progress">
      {marking && <b>Import &amp; mark · Preparing draft results</b>}
      {names && (
        <div role="status">
          Handwritten names · {names.done} of {names.total} read locally
          {names.state === 'failed' ? ' · Reader unavailable' : ''}
        </div>
      )}
      <div className="split gap12">
        <b className="truncate" title={p?.source}>
          {p?.source || 'Preparing local files…'}
        </b>
        {p && (
          <small className="nowrap">
            File {p.file} of {p.count}
          </small>
        )}
      </div>
      <progress
        aria-label={p && p.count > 1 ? 'Overall file progress' : 'Pages read from current file'}
        className="scan-progress"
        value={
          p && p.count > 1 ? p.file - 1 + (p.total ? p.page / p.total : 0) : p?.total ? p.page : undefined
        }
        max={p && p.count > 1 ? p.count : p?.total || 1}
      />
      <div className="split wrap gap8">
        <span className="muted">{p?.total ? 'Page ' + p.page + ' of ' + p.total : 'Opening file…'}</span>
        {p?.seconds !== undefined && (
          <small>
            About {p.seconds < 60 ? p.seconds + ' s' : Math.ceil(p.seconds / 60) + ' min'} left in this file
          </small>
        )}
        <b>
          {p?.done || 0} read · {p?.saved || 0} saved{p?.flagged ? ' · ' + p.flagged + ' flagged' : ''}
          {p?.failures ? ' · ' + p.failures + ' skipped' : ''}
        </b>
      </div>
      <p>
        {waiting
          ? 'Finishing the current group and saving the checkpoint…'
          : 'You can review saved pages while reading continues. Pause to save your place before closing the project.'}{' '}
        {lowMemory ? 'Low memory mode is on.' : ''}
      </p>
      <div className="row gap8 wrap">
        {!(marking && names && !ongoing(activeProject.imports?.[0])) && (
          <button className="btn small" disabled={!!waiting} onClick={() => halt(false)}>
            <Pause />
            {waiting === 'pause' ? 'Pausing…' : 'Pause'}
          </button>
        )}
        <button className="btn small" disabled={!!waiting} onClick={() => halt(true)}>
          <Square />
          {waiting === 'stop' ? 'Stopping…' : 'Stop and keep pages read'}
        </button>
        {!background ? (
          <button className="btn small primary" onClick={() => minimise(true)}>
            <ArrowDownToLine />
            Continue in background
          </button>
        ) : (
          <button className="link" onClick={() => minimise(false)}>
            Details
          </button>
        )}
      </div>
    </div>
  )
}

export function PausedImport({ job }: { job: ImportJob }) {
  const { local, resume, stopPaused } = useImports()
  const [ending, confirm] = useState(false)
  const { remaining, read } = summary(job)
  const next = job.files.find((f) => f.state === 'waiting' || f.state === 'reading')
  return (
    <div className="card padded imp-pause">
      <h2 className="row gap8">
        <CirclePause size={18} />
        {job.state === 'active' ? 'Import interrupted' : 'Import paused'}
      </h2>
      <p>
        {read} pages saved · {remaining} files unfinished
        {next && (
          <>
            {' '}
            · Next up <strong>{next.path}</strong> page {next.through + 1}
          </>
        )}
      </p>
      {remaining > 0 && (
        <p>
          After reopening, reselect the original folder or all unfinished files. AutoMark checks each partly
          read file before skipping saved pages.
        </p>
      )}
      <div className="row gap8 wrap">
        {(local || !remaining) && (
          <button className="btn primary" onClick={() => resume(job)}>
            <Play />
            {remaining ? 'Resume' : 'Complete import'}
          </button>
        )}
        {remaining > 0 && (
          <>
            <button
              className={'btn ' + (local ? '' : 'primary')}
              onClick={() => resume(job, inputFile('.pdf,' + imageTypes, true).then(selectFiles))}
            >
              <Upload />
              Reselect files
            </button>
            <button className="btn" onClick={() => resume(job, chooseFolder())}>
              <Folders />
              Reselect folder
            </button>
          </>
        )}
        <button className="link" onClick={() => confirm(true)}>
          Stop import
        </button>
      </div>
      {ending && (
        <Modal
          title="Stop this import?"
          onClose={() => confirm(false)}
          actions={
            <>
              <button className="btn" onClick={() => confirm(false)}>
                Keep paused
              </button>
              <button className="btn danger" onClick={() => stopPaused(job)}>
                Stop and keep pages read
              </button>
            </>
          }
        >
          <p>
            Stopping ends this batch. You can check its unfinished pages in import history. Starting the same
            files again will also read the pages already saved.
          </p>
        </Modal>
      )}
    </div>
  )
}

export function DraftStatus() {
  const { project, results, pending, go, nav } = useDesk()
  const { busy } = useImports()
  const last = project.imports?.[0]
  if (busy || !last?.draftNames || last.state !== 'complete' || project.confirmed) return null
  const files = new Set(last.files.map((f) => f.id))
  const pages = project.scripts.filter((s) => files.has(s.batchId) && s.status !== 'excluded')
  const accepted = pages.filter((s) => s.autoName)
  const uncertain = accepted.filter((s) => s.autoName === 'uncertain').length
  const problem = confirmationProblem(project)
  const outstanding = project.scripts.find((s) => s.absent || s.unmarked?.length)
  const warnings = !!project.importWarnings?.length
  return (
    <section className="card padded split wrap gap12 draft-status">
      <div className="stack tight">
        <h3>
          {problem
            ? 'Draft results · Checks remaining'
            : results.length
              ? 'Draft results ready'
              : 'No scored scripts'}
        </h3>
        <span>
          Last import · {pages.length} active {pages.length === 1 ? 'sheet' : 'sheets'} · {accepted.length}{' '}
          {accepted.length === 1 ? 'name' : 'names'} auto-accepted
          {uncertain ? ' (' + uncertain + ' uncertain)' : ''}
        </span>
        <small>
          Whole project · {results.length} scored · {pending} pending.{' '}
          {problem || 'Results remain provisional.'}
        </small>
      </div>
      <div className="actions wrap">
        {nav.page !== 'scan' && (
          <button className="btn small" onClick={() => go('scan')}>
            Scan inbox
          </button>
        )}
        {!!pending && (
          <button className="btn small primary" onClick={() => go('review')}>
            Resolve checks
          </button>
        )}
        {!pending && outstanding && (
          <button className="btn small" onClick={() => go('marking', outstanding.id)}>
            Check marks
          </button>
        )}
        {!pending && !outstanding && problem && !warnings && (
          <button className="btn small" onClick={() => go('verification')}>
            Check verification
          </button>
        )}
        {!!results.length && nav.page !== 'results' && (
          <button className="btn small" onClick={() => go('results')}>
            View draft results
          </button>
        )}
        {!!results.length && (
          <button className="btn small" onClick={() => go('awards', undefined, 'proof')}>
            Proofread names
          </button>
        )}
      </div>
    </section>
  )
}

export function BatchBar({
  policy,
  preRead,
  toggle,
}: {
  policy: Policy
  preRead: boolean
  toggle: (v: boolean) => void
}) {
  const { busy, names, start, stopNames } = useImports()
  const { project } = useDesk()
  const [mode, choose] = useState<BatchMode>('confident')
  const blocked = busy || ongoing(project.imports?.[0])
  const handwriting = project.preset.papers.some((p) =>
    p.fields.some((f) => f.kind === 'text' && f.role === 'name')
  )
  return (
    <>
      {!blocked && (
        <section className="card padded stack tight import-fast">
          <div className="split wrap gap12">
            <div className="stack tight">
              <h3>One-click batch</h3>
              <small>Read names offline and mark answers. Saved suggestions stay in this project.</small>
            </div>
            <div className="actions wrap">
              {handwriting && (
                <select
                  className="input compact"
                  aria-label="Names to accept during marking"
                  value={mode}
                  onChange={(e) => choose(e.target.value as BatchMode)}
                >
                  <option value="confident">Accept confident readings</option>
                  <option value="all">Accept all readable names</option>
                </select>
              )}
              <button
                type="button"
                className="btn primary"
                onClick={() =>
                  start(inputFile('.pdf,application/pdf,' + imageTypes, true).then(selectFiles), {
                    ...policy,
                    draftNames: mode,
                    skipReading: false,
                  })
                }
              >
                <Upload />
                Import &amp; mark
              </button>
            </div>
          </div>
          {handwriting && mode === 'all' && (
            <small>Includes uncertain and repeated spellings. Check these under Proofread names.</small>
          )}
          {handwriting && (
            <label className="check">
              <input type="checkbox" checked={preRead} onChange={(e) => toggle(e.target.checked)} />
              Read names on ordinary imports · Save suggestions in this project
            </label>
          )}
        </section>
      )}
      {!busy && names && (
        <div role="status" className="split wrap gap8 imp-names">
          <span>
            {names.state === 'failed'
              ? 'Offline reader unavailable. Retry from the name queue.'
              : names.state === 'stopped'
                ? 'Background reading stopped'
                : names.state === 'complete'
                  ? 'Background name reading complete'
                  : 'Reading names in the background'}{' '}
            · {names.done} of {names.total} read
          </span>
          {names.state === 'reading' && (
            <button className="link" onClick={stopNames}>
              Stop reading names
            </button>
          )}
        </div>
      )}
    </>
  )
}

export function ImportChoices({ policy }: { policy: Policy }) {
  const { start, busy } = useImports()
  return (
    <div className="actions imp-choices wrap">
      <button
        className="btn primary"
        disabled={busy}
        onClick={() => start(inputFile('.pdf,application/pdf,' + imageTypes, true).then(selectFiles), policy)}
      >
        <Upload />
        Choose PDFs
      </button>
      <button
        className="btn"
        disabled={busy}
        onClick={() => start(inputFile(imageTypes, true).then(selectFiles), policy)}
      >
        <Images />
        Images
      </button>
      <button className="btn" disabled={busy} onClick={() => start(chooseFolder(), policy)}>
        <Folders />
        Folder
      </button>
    </div>
  )
}
