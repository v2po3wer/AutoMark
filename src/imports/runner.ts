import { ScanPool, makeScript, type FileEvent, type Progress } from '../core/batch'
import type { Project, Script } from '../core/types'
import { MatchIndex } from './matches'
import { configuration, sourceMetadata, type Selected } from './sources'
import { ongoing, summary, unfinished, withCheckpoint, type ImportJob } from './ledger'

export type Policy = Pick<ImportJob, 'sensitivity' | 'acceptStrokes' | 'draftNames' | 'skipReading'>
export type ScanProgress = Progress & { failures: number; saved: number; seconds?: number }
type Port = {
  committed?: (project: Project, scripts: Script[]) => void
  current: () => Project
  update: (patch: Partial<Project>, message: string) => void
  flush: () => Promise<void>
  progress: (next: ScanProgress) => void
}
export type Running = { signal: AbortSignal; stopping: () => boolean; lowMemory: boolean }
type Change = { index: number; event: FileEvent }
const now = () => new Date().toISOString()
const settingsChanged = (a: Project, b: Project) =>
  a.preset.papers !== b.preset.papers || a.roster !== b.roster || a.retiredCodes !== b.retiredCodes

function verifyRetained(job: ImportJob, project: Project) {
  const touched = new Map(job.files.map((f) => [f.id, { file: f, pages: new Set<number>() }]))
  for (const s of project.scripts) {
    const row = touched.get(s.batchId)
    if (!row) continue
    if (
      s.manual ||
      row.pages.has(s.page) ||
      s.page < 1 ||
      s.source !== row.file.path ||
      !row.file.sha ||
      s.scanMatch?.sourceDigest !== row.file.sha
    ) {
      throw new Error(
        'A saved page does not match the import checkpoint. Check this batch before continuing.'
      )
    }
    row.pages.add(s.page)
  }
  for (const { file, pages } of touched.values()) {
    if (
      pages.size !== file.read ||
      file.errors.some((e) => e.page && pages.has(e.page)) ||
      [...pages].some((n) => n > file.through)
    ) {
      throw new Error(
        'An imported page is missing or has changed. Restore the import checkpoint or stop and check the batch.'
      )
    }
  }
}

/** Runs entirely on local files. Persist a checkpoint and its pages together.
 * Await the save queue before rendering the next group. Every write re-reads
 * the live project so concurrent reviews and corrections are preserved. */
export async function runImport(
  port: Port,
  request: Running,
  source: { selected: Selected[]; policy: Policy } | { resume: ImportJob; files: Map<string, File> },
  pool = new ScanPool(undefined, request.lowMemory)
) {
  const { signal } = request
  let setup = port.current()
  const current = () => {
    const p = port.current()
    if (p.id !== setup.id) throw new Error('The open project changed. The import was interrupted.')
    return p
  }
  const fingerprint = await configuration(setup)
  const start = now()
  const resume = 'resume' in source
  const first = resume ? source.resume : undefined
  let row: ImportJob = resume
    ? source.resume
    : {
        ...source.policy,
        id: crypto.randomUUID(),
        configuration: fingerprint,
        started: start,
        updated: start,
        state: 'active',
        files: source.selected.map(sourceMetadata),
      }
  const prior = setup.imports || []
  const older = resume ? prior.slice(1) : prior
  const count = older.reduce((n, r) => n + r.files.length, row.files.length)
  if (!row.files.length || row.files.length > 20000 || count > 50000 || older.length >= 5000)
    throw new Error(
      'Check the import size. A batch holds up to 20,000 files and a project holds 50,000 import records.'
    )
  if (!resume && ongoing(prior[0]))
    throw new Error('Resume or stop the current batch before importing other files.')
  if (resume) {
    if (!ongoing(first) || first !== setup.imports?.[0])
      throw new Error('That checkpoint is no longer current.')
    verifyRetained(row, setup)
  }
  const files = resume
    ? source.files
    : new Map(row.files.map((file, i) => [file.id, source.selected[i].file]))
  if (row.files.some((f) => unfinished(f) && !files.has(f.id)))
    throw new Error('Reselect all unfinished source files before resuming.')
  if (fingerprint !== row.configuration)
    throw new Error(
      'The paper layout or register changed. Restore the original settings before resuming, or stop and check this batch.'
    )
  const initial = summary(row)
  const counts = { ...initial }
  let saved = initial.read
  let boundary = resume ? first : prior[0]
  let previous: Script[] | undefined
  let matches: MatchIndex
  let changes: Change[] = []
  let pending = 0
  let committedAt = performance.now()
  const oldFailures = older.reduce((n, r) => n + summary(r).failures, 0)
  async function commit(state: ImportJob['state'], opening = false) {
    const check = current()
    if (settingsChanged(setup, check)) {
      if ((await configuration(check)) !== row.configuration)
        throw new Error('The paper layout or register changed. Check the last saved page before continuing.')
      setup = check
    }
    const p = current()
    if (settingsChanged(setup, p) || p.imports?.[0] !== boundary)
      throw new Error('The import checkpoint has changed. Check the last saved page before continuing.')
    if (!previous || p.scripts !== previous) {
      if (previous) verifyRetained(row, p)
      matches = new MatchIndex(p.scripts)
    }
    const appended: Script[] = []
    const sources = row.files.slice()
    for (const { index, event } of changes) {
      let f = sources[index]
      if (f === row.files[index]) {
        f = { ...f, errors: f.errors.slice() }
        sources[index] = f
      }
      if (event.type === 'open') {
        f.total = event.total
        f.sha = event.digest
        f.state = 'reading'
      } else if (event.type === 'error') {
        f.state = 'failed'
        f.errors.push(event.failure)
      } else {
        for (const item of event.pages) {
          if (item.page !== f.through + 1 || item.page > f.total)
            throw new Error('A page arrived out of sequence. Check this import.')
          if ('failure' in item) f.errors.push(item.failure)
          else {
            const script = makeScript(item.read, f.path, item.page, f.id, p, matches)
            matches.add(script)
            appended.push(script)
            f.read++
            if (script.status === 'pending') f.flagged++
          }
          f.through = item.page
        }
        if (f.through === f.total) f.state = 'done'
      }
    }
    if (p.scripts.length + appended.length > 20000)
      throw new Error(
        'The project limit is 20,000 scripts. Only pages through the last checkpoint were saved.'
      )
    if (state !== 'active' && !sources.some(unfinished)) state = 'complete'
    row = { ...row, updated: now(), files: sources, state }
    const result = summary(row)
    if (oldFailures + result.failures > 100000)
      throw new Error('The import history is full. Check the files through the last saved page.')
    const recorded = withCheckpoint(p, row)
    const scripts = appended.length ? [...p.scripts, ...appended] : p.scripts
    const progress =
      result.read +
      ' pages read, ' +
      result.flagged +
      ' flagged at import and ' +
      result.failures +
      ' skipped.'
    const log = opening
      ? (resume ? 'Resumed' : 'Started') +
        ' scan import of ' +
        row.files.length +
        ' files. ' +
        row.sensitivity +
        ' sensitivity. ' +
        (row.acceptStrokes ? 'Accept clear ticks.' : 'Review ticks.')
      : state === 'active'
        ? 'Saved scan checkpoint. ' + progress
        : (state === 'paused' ? 'Paused' : state === 'stopped' ? 'Stopped' : 'Completed') +
          ' scan import. ' +
          progress
    port.update({ ...recorded, scripts }, log)
    boundary = row
    previous = scripts
    await port.flush()
    if (current().imports?.[0] !== row)
      throw new Error('This batch was changed during a save. Check the last saved page.')
    if (appended.length && !signal.aborted) port.committed?.(current(), appended)
    changes = []
    pending = 0
    saved = result.read
    counts.flagged = result.flagged
    committedAt = performance.now()
  }
  try {
    await commit('active', true)
    const from = performance.now()
    for (const [index, f] of row.files.entries()) {
      if (!unfinished(f)) continue
      if (signal.aborted) break
      const progress = (page: number, total: number) => {
        const rate = counts.through - initial.through
        const seconds =
          rate >= 3 && total > page
            ? Math.ceil(((performance.now() - from) * (total - page)) / rate / 1000)
            : undefined
        port.progress({
          source: f.path,
          file: index + 1,
          count: row.files.length,
          page,
          total,
          done: counts.read,
          flagged: counts.flagged,
          failures: counts.failures,
          saved,
          seconds,
        })
      }
      progress(f.through, f.total)
      let total = f.total
      for await (const event of pool.readFile(
        files.get(f.id)!,
        f,
        setup.preset.papers,
        row.sensitivity,
        row.acceptStrokes,
        signal
      )) {
        changes.push({ index, event })
        if (event.type === 'open') {
          total = event.total
          progress(f.through, total)
        } else if (event.type === 'error') {
          counts.failures++
          pending++
          progress(0, 0)
        } else {
          for (const item of event.pages) {
            counts.through++
            if ('failure' in item) counts.failures++
            else counts.read++
            pending++
          }
          progress(event.pages.at(-1)!.page, total)
        }
        if (signal.aborted) break
        if (
          pending >= (request.lowMemory ? 5 : 18) ||
          (pending && performance.now() - committedAt > 2200) ||
          (pending && saved === 0 && counts.read > 0)
        ) {
          await commit('active')
        }
      }
    }
    const state = signal.aborted ? (request.stopping() ? 'stopped' : 'paused') : 'complete'
    await commit(state)
    return { row, files }
  } finally {
    pool.close()
  }
}
