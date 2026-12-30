import { pruneReadings } from '../handwriting/saved'
import { provision } from '../learning/matching'
import { fixedRoundProblem } from '../rounds/fixed'
import { StaffReport } from '../analysis/StaffReport'
import { batchPrefix } from '../names/batch'
import { SessionHistory, type Direction } from '../workspace/history'
import { confirmationProblem, projectChanges } from '../core/edits'
import { DraftStatus, ImportHost, importActive } from '../imports/ImportHost'
import { VaultHost, requestOpen } from '../vault/VaultHost'
import { readLegacy } from '../core/library'
import { rollover, type Rollover } from '../library/rollover'
import { fileMax } from '../core/portableZip'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, FileSpreadsheet, Info, LoaderCircle, X } from 'lucide-react'
import type { Project, Result, Paper, Script } from '../core/types'
import { checkPreset, unpackPreset, unpackProject, packPreset, packProject } from '../core/archive'
import { createProject, customPreset, uid } from '../data/presets'
import { startDefault, startSample, edition } from '../data/edition'
import { writePreference } from '../library/preferences'
import { filename, resultsCSV, saveBytes } from '../core/io'
import { rankProject } from '../core/scoring'
import { forgetProject, listRecent, readProject, readSetup, SaveQueue, type Recent } from '../core/library'
import { Welcome, type EntryAction } from './Welcome'
import { Overview } from './Overview'
import { Shell } from './Shell'
import { Guide } from './Guide'
import {
  Busy,
  Desk,
  errorText,
  Header,
  inputFile,
  Modal,
  NoticeBox,
  useDesk,
  type Nav,
  type Notice,
  type Page,
  type Task,
  type Workspace,
} from './common'

const Papers = lazy(() => import('./Papers'))
const Register = lazy(() => import('./Register'))
const Scan = lazy(() => import('./Scan'))
const Review = lazy(() => import('./Review'))
const Analysis = lazy(() => import('../analysis/Analysis').then((m) => ({ default: m.Analysis })))
const Houses = lazy(() => import('../houses/HouseCompetition').then((m) => ({ default: m.HouseCompetition })))
const Similarity = lazy(() => import('../similarity/Similarity').then((m) => ({ default: m.Similarity })))
const Awards = lazy(() => import('./Awards'))
const Delivery = lazy(() => import('./Delivery'))
const DesignEditor = lazy(() => import('../print/DesignEditor').then((m) => ({ default: m.DesignEditor })))

const Setup = lazy(() => import('../setup/Setup'))
const SheetDesigner = lazy(() => import('../sheets/SheetDesigner'))
const Rounds = lazy(() => import('../rounds/Rounds'))
const Growth = lazy(() => import('../learning/Growth'))
const Booklets = lazy(() => import('../learning/Booklets'))
const Insights = lazy(() => import('../insights/Insights'))
const Scenarios = lazy(() => import('../scenarios/Scenarios'))
const Verification = lazy(() => import('../verification/Verification'))
const Studio = lazy(() => import('../studio/Studio'))
const Recovery = lazy(() => import('../recovery/Recovery'))
const Settings = lazy(() => import('../settings/Settings'))
const MarkEntry = lazy(() => import('../marking/MarkEntry'))
const RecoveryFromLibrary = lazy(() =>
  import('../recovery/Recovery').then((m) => ({ default: m.RecoveryFromLibrary }))
)
function Results() {
  const { project, results, pending, go, nav, run, save } = useDesk()
  const [paper, setPaper] = useState(nav.id || '')
  const [tables, chooseTables] = useState(false)
  const [roster, include] = useState(true)
  function exportTables() {
    chooseTables(false)
    void run('Preparing Excel tables', async () => {
      const { staffTables } = await import('../analysis/staffExport')
      return save(
        filename(project.name).slice(0, 83) +
          (project.confirmed ? ' results' : ' provisional results') +
          '.zip',
        staffTables(project, results, roster)
      )
    })
  }
  return (
    <>
      <Header sub="Ranks are calculated within each paper before filters are applied.">
        {!!results.length && (
          <button className="btn" onClick={() => chooseTables(true)}>
            <FileSpreadsheet /> Export results
          </button>
        )}
        <button className="btn" onClick={() => go('growth', paper, 'Reports')}>
          Score reports
        </button>
        <button className="btn" onClick={() => go('insights', paper)}>
          Analysis
        </button>
        <button className="btn" onClick={() => go('scenarios', paper)}>
          Scenarios
        </button>
        <button className="btn primary" onClick={() => go('awards')}>
          Check awards
        </button>
      </Header>
      <DraftStatus />
      {!!pending && (
        <NoticeBox
          type="warn"
          action={
            <button className="link" onClick={() => go('review')}>
              Review now
            </button>
          }
        >
          Provisional results exclude {pending} pending {pending === 1 ? 'script' : 'scripts'}.
        </NoticeBox>
      )}
      {tables && (
        <Modal title="Export results" width={610} onClose={() => chooseTables(false)}>
          <div className="stack tight">
            <h3 className="row gap8">
              <FileSpreadsheet size={18} className="accent" />
              Excel tables
            </h3>
            <p>
              Save score statistics, cut-offs and question data for all papers. To export your filtered
              rankings, use Export CSV below Rankings.
            </p>
            <label className="check">
              <input type="checkbox" checked={roster} onChange={(e) => include(e.target.checked)} />
              Include individual results and score checks for {results.length}{' '}
              {results.length === 1 ? 'pupil' : 'pupils'}
            </label>
            <div className="split gap16">
              <small>
                {project.confirmed ? 'Results confirmed.' : 'Provisional results exclude pending scripts.'}{' '}
                The ZIP includes answer keys{roster ? ' and pupil details' : ''}. Keep it private.
              </small>
              <button className="btn" onClick={exportTables}>
                Save CSVs in ZIP
              </button>
            </div>
          </div>
          <StaffReport close={() => chooseTables(false)} />
        </Modal>
      )}
      <Analysis
        preset={project.preset}
        results={results}
        paperId={paper}
        onPaperChange={setPaper}
        onReview={(id) =>
          go(project.scripts.find((s) => s.id === id)?.manual ? 'marking' : 'review', id, 'results')
        }
        onExport={(rows) =>
          void run('Exporting results', async () =>
            save(filename(project.name) + ' results.csv', resultsCSV(rows))
          )
        }
      />
    </>
  )
}
function example(paper: Paper, p: Project): Result {
  const script: Script = {
    id: 'preview',
    batchId: 'preview',
    studentCode: '1001',
    source: 'Preview',
    page: 1,
    paperId: paper.id,
    image: '',
    answers: paper.questions.map((q, i) =>
      i % 8 === 7 ? '' : q.mode === 'written' ? String(q.right) : q.mode === 'one' ? q.correct[0] : q.correct
    ),
    fields: Object.fromEntries(
      paper.fields.map((f) => [f.id, f.role === 'name' ? 'Alex Morgan' : f.options[0] || ''])
    ),
    status: 'ready',
    email: '',
    issues: [],
  }
  const result = rankProject({ preset: p.preset, scripts: [script] })[0]
  return { ...result, certificate: p.preset.awards[0], invites: p.preset.rounds.slice(0, 1) }
}
function Designs() {
  const { project: p, results, go, update } = useDesk()
  const sample = results[0] || example(p.preset.papers[0], p)
  return (
    <>
      <Header sub="Edit print layouts and event details. Changes save locally.">
        <button className="btn" onClick={() => go('studio')}>
          Design studio
        </button>
        <button className="btn primary" onClick={() => go('delivery')}>
          Print &amp; email
        </button>
      </Header>
      <DesignEditor
        preset={p.preset}
        allResults={results.length ? results : [sample]}
        sample={sample}
        onChange={(designs) => update({ preset: { ...p.preset, designs } }, undefined, false)}
      />
    </>
  )
}
function Panel({ page }: { page: Page }) {
  switch (page) {
    case 'setup':
      return <Setup />
    case 'sheets':
      return <SheetDesigner />
    case 'rounds':
      return <Rounds />
    case 'growth':
      return <Growth />
    case 'booklets':
      return <Booklets />
    case 'insights':
      return <Insights />
    case 'scenarios':
      return <Scenarios />
    case 'verification':
      return <Verification />
    case 'studio':
      return <Studio />
    case 'recovery':
      return <Recovery />
    case 'settings':
      return <Settings />
    case 'marking':
      return <MarkEntry />
    case 'overview':
      return <Overview />
    case 'papers':
      return <Papers />
    case 'register':
      return <Register />
    case 'scan':
      return <Scan />
    case 'review':
      return <Review />
    case 'similarity':
      return <Similarity />
    case 'houses':
      return <Houses />
    case 'results':
      return <Results />
    case 'awards':
      return <Awards />
    case 'designs':
      return <Designs />
    case 'delivery':
      return <Delivery />
  }
}
type ToastState = { message: string; tone: 'error' | 'info' | 'success' }
export function App() {
  const [nav, navigate] = useState<Nav>({ page: 'overview' })
  const [project, setProject] = useState<Project>()
  const latest = useRef<Project | undefined>(undefined)
  const [recents, recent] = useState<Recent[]>()
  const [saveState, status] = useState('ok')
  const [modified, markModified] = useState(false)
  const editors = useRef(new Set<symbol>())
  const dirty = useCallback((on: boolean, editor?: symbol) => {
    if (!editor) {
      editors.current.clear()
      markModified(on)
      return
    }
    if (on) editors.current.add(editor)
    else editors.current.delete(editor)
    markModified(editors.current.size > 0)
  }, [])
  const queue = useRef(new SaveQueue())
  const [history] = useState(() => new SessionHistory())
  const [navigationId, changedPage] = useState(0)
  const [help, setHelp] = useState(false)
  const [notice, setNotice] = useState<ToastState>()
  const [busy, working] = useState<{ title: string; detail?: string }>()
  const [leave, setLeave] = useState<{ next: () => void }>()
  const [recovering, recover] = useState<string>()
  const [deleting, remove] = useState<Recent>()
  const notify: Notice = useCallback((message, tone = 'success') => setNotice({ message, tone }), [])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(undefined), notice.tone === 'error' ? 12500 : 2400)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    if (project || recents) return
    let active = true
    listRecent()
      .then((items) => {
        if (active) recent(items)
      })
      .catch((err) => {
        if (active) notify('Local library unavailable. ' + errorText(err), 'error')
      })
    return () => {
      active = false
    }
  }, [project, recents, notify])
  useEffect(() => {
    function before(e: BeforeUnloadEvent) {
      if (modified || busy || saveState !== 'ok') {
        e.preventDefault()
        e.returnValue = true
      }
    }
    function guard(e: DragEvent) {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', before)
    window.addEventListener('dragover', guard)
    window.addEventListener('drop', guard)
    return () => {
      window.removeEventListener('beforeunload', before)
      window.removeEventListener('dragover', guard)
      window.removeEventListener('drop', guard)
    }
  }, [modified, busy, saveState])
  const run: Task = useCallback(
    async (title, fn) => {
      working({ title })
      await new Promise((resolve) => setTimeout(resolve, 16))
      try {
        await fn((detail) => working({ title, detail }))
      } catch (e) {
        notify(errorText(e), 'error')
      } finally {
        working(undefined)
      }
    },
    [notify]
  )
  const save = useCallback(
    async (name: string, data: Uint8Array) => {
      const ok = await saveBytes(name, data)
      if (ok) notify('Saved ' + name)
      return ok
    },
    [notify]
  )
  const persist = useCallback(
    (p: Project) => {
      p = provision(pruneReadings(p))
      latest.current = p
      setProject(p)
      status('saving')
      void queue.current
        .put(p)
        .then(() => {
          if (latest.current === p) status('ok')
        })
        .catch((e) => {
          if (latest.current !== p) return
          status('error')
          notify('Local save failed. Export a project copy now. ' + errorText(e), 'error')
        })
    },
    [notify]
  )
  const update: Workspace['update'] = useCallback(
    (patch, message, invalidate = true) => {
      const p = latest.current
      if (!p || !project || project.id !== p.id) return
      let changes: Partial<Project>
      try {
        changes = projectChanges(project, p, patch)
      } catch (err) {
        notify(errorText(err), 'error')
        return
      }
      const now = new Date().toISOString()
      const next = {
        ...p,
        ...changes,
        updated: now,
        confirmed: patch.confirmed ?? (invalidate ? false : p.confirmed),
      }
      if (
        next.confirmed &&
        (changes.scripts ||
          'confirmed' in changes ||
          changes.verification ||
          changes.roster ||
          changes.importWarnings)
      ) {
        const reason = confirmationProblem(next)
        if (reason) {
          if (patch.confirmed === true) {
            notify(reason, 'error')
            return
          }
          next.confirmed = false
        }
      }
      const reopened = p.confirmed && !next.confirmed
      if (message || reopened) {
        const detail = (message || 'Project edited.').slice(0, 1960) + (reopened ? ' Results reopened.' : '')
        next.log = [...p.log, { at: now, message: detail }].slice(-20000)
      }
      history.record(p, changes, message, invalidate || reopened, Date.parse(now))
      persist(next)
    },
    [persist, history, project, notify]
  )
  function current() {
    if (!latest.current || latest.current.id !== project?.id)
      throw new Error('The active project has changed.')
    return latest.current
  }
  function restore(direction: Direction) {
    const p = latest.current
    const nameBatch = nav.page === 'scan' && history.peek(direction)?.label.startsWith(batchPrefix)
    const proof = nav.page === 'awards' && !!history.peek(direction)?.proofId
    if (!p || (nav.page !== 'overview' && !nameBatch && !proof) || modified || busy || !switching()) return
    const next = history.restore(p, direction)
    if (!next) return
    try {
      projectChanges(p, p, { preset: next.preset, scripts: next.scripts })
    } catch (err) {
      history.restore(p, direction === 'undo' ? 'redo' : 'undo')
      notify(errorText(err), 'error')
      return
    }
    persist({
      ...next,
      issuedSheets: p.issuedSheets,
      confirmed: next.confirmed && !confirmationProblem(next),
    })
    notify(direction === 'undo' ? 'Edit undone.' : 'Edit restored.')
  }
  function guard(next: () => void) {
    if (modified) setLeave({ next })
    else next()
  }
  function switching() {
    if (latest.current && importActive(latest.current.id)) {
      notify('Pause the import in Scan inbox before switching projects.', 'info')
      return false
    }
    return true
  }
  function home() {
    if (!switching()) return
    guard(
      () =>
        void run('Closing project', async () => {
          await queue.current.queue
          // Keep the editor and its history until the new list is ready.
          // Otherwise the previous project's row can be selected during refresh.
          const items = await listRecent().catch((err) => {
            throw new Error('Could not load projects. Your work is saved and still open. ' + errorText(err))
          })
          queue.current.release()
          history.clear()
          setNotice(undefined)
          latest.current = undefined
          recent(items)
          setProject(undefined)
          dirty(false)
        })
    )
  }
  const go: Workspace['go'] = (page, id, tab, proof) => {
    if (page === 'review' && id && project?.scripts.some((s) => s.id === id && s.manual)) page = 'marking'
    if (page === nav.page && !id && !tab) return
    guard(() => {
      dirty(false)
      changedPage((n) => n + 1)
      navigate({ page, id, tab, proof })
      document.getElementById('canvas')?.scrollTo(0, 0)
    })
  }
  function begin(p: Project, page: Page = 'overview') {
    const issue = fixedRoundProblem(p)
    if (issue) throw new Error(issue)
    queue.current.release()
    history.clear()
    changedPage((n) => n + 1)
    navigate({ page })
    dirty(false)
    persist(p)
  }
  function reuse(id: string, name: string, options?: Rollover) {
    void run('Preparing a new run', async () => {
      const preset = checkPreset(await readSetup(id))
      begin(rollover(preset, name, options), options ? 'setup' : 'overview')
      notify('Project created. Check the paper settings and event dates.')
    })
  }
  function open(id: string) {
    if (!switching()) return
    guard(
      () =>
        void run('Opening project', async () => {
          await queue.current.queue
          const p = await readProject(id)
          const issue = fixedRoundProblem(p)
          if (issue) throw new Error(issue)
          history.clear()
          dirty(false)
          changedPage((n) => n + 1)
          queue.current.last = p
          latest.current = p
          status('ok')
          if (p.confirmed && confirmationProblem(p)) {
            persist({ ...p, confirmed: false })
            notify('Check outstanding items in Verification. Results reopened.', 'info')
          } else {
            const next = provision(p)
            if (next !== p) persist({ ...next, updated: new Date().toISOString() })
            else setProject(p)
          }
          navigate({ page: 'overview' })
        })
    )
  }
  function openCopy(p: Project) {
    if (!switching()) return
    guard(
      () =>
        void run('Opening a new copy', async () => {
          await queue.current.queue
          recover(undefined)
          begin({ ...p, id: uid(), updated: new Date().toISOString() })
        })
    )
  }
  function migrate(id: string) {
    void run('Copying earlier project', async () => {
      const p = await readLegacy(id)
      const now = new Date().toISOString()
      begin({
        ...p,
        id: uid(),
        updated: now,
        log: [
          ...p.log,
          { at: now, message: 'Copied from the earlier local library into AutoMark 2.3.' },
        ].slice(-20000),
      })
    })
  }
  async function choose(action: EntryAction) {
    if (action === 'help') {
      setHelp(true)
      return
    }
    const importPreset = action === 'preset'
    const file =
      importPreset || action === 'project'
        ? (await inputFile(importPreset ? '.ampreset,.json' : '.amproj,.amsecure,.zip'))[0]
        : undefined
    if (!file && (importPreset || action === 'project')) return
    if (action === 'project' && file && /\.amsecure$/i.test(file.name)) {
      requestOpen(file)
      return
    }
    if (file && file.size > fileMax)
      return notify('This file exceeds the portable project limit of 768 MB.', 'error')
    void run(action === 'sample' ? 'Preparing the example' : 'Opening project', async () => {
      if (action === 'guided') return begin(createProject(customPreset()), 'setup')
      if (action === 'custom') return begin(createProject(customPreset()), 'papers')
      if (action === 'default') return begin(await startDefault(), edition.showCustom ? 'overview' : 'setup')
      if (action === 'rounds') {
        const { roundsExample } = await import('../library/example')
        return begin(roundsExample(), 'rounds')
      }
      if (importPreset && file)
        return begin(createProject(unpackPreset(new Uint8Array(await file.arrayBuffer()))))
      const p =
        action === 'sample'
          ? await startSample()
          : file
            ? unpackProject(new Uint8Array(await file.arrayBuffer()))
            : undefined
      if (p) begin({ ...p, id: uid(), updated: new Date().toISOString() })
    })
  }
  function exportFile(preset: boolean) {
    if (!project) return
    if (modified) {
      notify('Apply or discard your pending edits before exporting.', 'info')
      return
    }
    void run(preset ? 'Exporting preset' : 'Exporting project', async () => {
      const name = filename(
        (preset ? project.preset.name + ' ' + project.preset.season : project.name).trim()
      ).slice(0, 100)
      await save(
        name + (preset ? '.ampreset' : '.amproj'),
        preset ? packPreset(project.preset) : packProject(project)
      )
    })
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (busy || document.querySelector('dialog[open]')) return
      if (e.key === '?' && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName)) {
        e.preventDefault()
        setHelp(true)
      }
      if (project && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        exportFile(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const results = useMemo(() => (project ? rankProject(project) : []), [project?.scripts, project?.preset])
  const pending = project?.scripts.filter((s) => s.status === 'pending').length || 0
  return (
    <>
      {project ? (
        <Desk.Provider
          value={{
            project,
            current,
            openProject: open,
            openCopy,
            history,
            restore,
            results,
            pending,
            update,
            nav,
            go,
            dirty,
            notify,
            run,
            save,
            flush: () => queue.current.queue,
            saveFailed: saveState === 'error',
            retrySave: () => {
              if (latest.current) {
                setNotice(undefined)
                persist(latest.current)
              }
            },
            exportProject: () => exportFile(false),
            exportPreset: () => exportFile(true),
            showHelp: () => setHelp(true),
          }}
        >
          <ImportHost key={project.id}>
            <Shell home={home} state={saveState} unsaved={modified}>
              <Suspense
                fallback={
                  <div className="loading">
                    <LoaderCircle className="spin" /> Opening {nav.page}…
                  </div>
                }
              >
                <Panel key={navigationId} page={nav.page} />
              </Suspense>
            </Shell>
          </ImportHost>
        </Desk.Provider>
      ) : (
        <Welcome
          recent={recents ?? []}
          reuse={reuse}
          choose={choose}
          open={open}
          migrate={migrate}
          recover={recover}
          forget={(id) => remove(recents?.find((r) => r.id === id))}
        />
      )}
      <VaultHost
        project={project}
        blocked={
          !!(
            busy ||
            modified ||
            saveState !== 'ok' ||
            recovering ||
            deleting ||
            help ||
            leave ||
            (project && importActive(project.id))
          )
        }
        onOpen={openCopy}
        notify={notify}
      />
      {recovering && (
        <Suspense fallback={<Busy title="Loading backups" />}>
          <RecoveryFromLibrary id={recovering} onRestore={openCopy} onClose={() => recover(undefined)} />
        </Suspense>
      )}
      {help && (
        <Guide
          close={() => setHelp(false)}
          go={project ? go : undefined}
          here={project ? nav.page : undefined}
        />
      )}
      {deleting && (
        <Modal
          title="Remove local copy?"
          onClose={() => remove(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => remove(undefined)}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={() =>
                  void run('Removing local copy', async () => {
                    const backup = await window.vault?.folder(deleting.id)
                    if (backup) await window.vault?.disconnect(deleting.id, backup.binding)
                    await forgetProject(deleting.id)
                    writePreference(deleting.id)
                    remove(undefined)
                    recent(await listRecent())
                  })
                }
              >
                Remove local copy
              </button>
            </>
          }
        >
          <p>
            Remove <b>{deleting.name}</b> including its scans and local recovery points from this computer’s
            library? You can only recover it from an exported copy.
          </p>
        </Modal>
      )}
      {leave && (
        <Modal
          title="Leave with unapplied changes?"
          onClose={() => setLeave(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => setLeave(undefined)}>
                Keep editing
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  setLeave(undefined)
                  leave.next()
                }}
              >
                Discard edits
              </button>
            </>
          }
        >
          <p>Changes in this editor have not been applied to the project.</p>
        </Modal>
      )}
      {busy && <Busy {...busy} />}
      {notice && (
        <div role={notice.tone === 'error' ? 'alert' : 'status'} className={'toast ' + notice.tone}>
          {notice.tone === 'error' ? <AlertCircle /> : notice.tone === 'info' ? <Info /> : <CheckCircle2 />}
          <span>{notice.message}</span>
          <button aria-label="Dismiss" onClick={() => setNotice(undefined)}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
