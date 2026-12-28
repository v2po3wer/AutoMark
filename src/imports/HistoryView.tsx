import { useMemo, useState } from 'react'
import { ArrowLeft, ChevronRight, Download, FileWarning, History, ScanSearch } from 'lucide-react'
import { Modal, SearchBox, dateText, useDesk } from '../ui/common'
import { filename } from '../core/io'
import type { ImportJob, ImportSource } from './ledger'
import { summary, unfinished } from './ledger'
import { importReport, label, receipt, unfinishedText, unassigned } from './history'
import { importActive } from './ImportHost'

function Pager({ count, index, next }: { count: number; index: number; next: (n: number) => void }) {
  if (count <= 16) return null
  const start = Math.min(index, Math.floor((count - 1) / 16))
  return (
    <div className="split gap12 imp-pager">
      <small>
        {start * 16 + 1}–{Math.min(count, start * 16 + 16)} of {count}
      </small>
      <div className="row gap8">
        <button className="btn small" disabled={!start} onClick={() => next(start - 1)}>
          Previous
        </button>
        <button className="btn small" disabled={(start + 1) * 16 >= count} onClick={() => next(start + 1)}>
          Next
        </button>
      </div>
    </div>
  )
}
function section<T>(rows: T[], index: number) {
  const i = Math.max(0, Math.min(index, Math.floor((rows.length - 1) / 16)))
  return rows.slice(16 * i, 16 * (i + 1))
}
/** Limit rendered choices and error rows, even in a full 20,000-file folder. */
export function SourceFilter({
  files,
  id,
  choose,
}: {
  files: [string, { name: string; pages: number }][]
  id: string
  choose: (id: string) => void
}) {
  const [open, show] = useState(false)
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const needle = query.toLowerCase().trim()
  const items = useMemo(
    () => (needle ? files.filter(([, f]) => f.name.toLowerCase().includes(needle)) : files),
    [files, needle]
  )
  if (files.length <= 250)
    return (
      <select
        className="input compact"
        aria-label="Filter by source file"
        value={id}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">All files ({files.length})</option>
        {files.map(([key, item], i) => (
          <option key={key} value={key}>
            {i + 1} · {item.name} ({item.pages})
          </option>
        ))}
      </select>
    )
  const selected = id ? files.find(([key]) => key === id)?.[1] : undefined
  const filter = (key: string) => {
    show(false)
    choose(key)
  }
  return (
    <>
      <button
        className="btn small"
        aria-label="Filter by source file"
        title={selected?.name}
        onClick={() => {
          show(true)
          search('')
          move(0)
        }}
      >
        {selected ? 'One file' : 'All files (' + files.length + ')'}
      </button>
      {open && (
        <Modal
          title="Filter by source file"
          onClose={() => show(false)}
          actions={
            <button className="btn" onClick={() => filter('')}>
              Show all files
            </button>
          }
        >
          <div className="stack">
            <SearchBox
              value={query}
              onChange={(v) => {
                search(v)
                move(0)
              }}
              placeholder="Search folders and files"
            />
            <div className="imp-list">
              {section(items, page).map(([key, f]) => (
                <button key={key} className="imp-row imp-wrap" onClick={() => filter(key)}>
                  {f.name} · {f.pages} {f.pages === 1 ? 'page' : 'pages'}
                </button>
              ))}
              {!items.length && <p>No matching files.</p>}
            </div>
            <Pager count={items.length} index={page} next={move} />
          </div>
        </Modal>
      )}
    </>
  )
}

function Skipped({ file: f }: { file: ImportSource }) {
  const [page, move] = useState(0)
  return (
    <details>
      <summary className="imp-caution">
        {f.errors.length} skipped {f.state === 'failed' ? 'file' : f.errors.length === 1 ? 'page' : 'pages'}
      </summary>
      <div className="imp-log" key={page}>
        {section(f.errors, page).map((e) => (
          <p className="imp-wrap" key={e.page}>
            {e.page ? 'Page ' + e.page + ' · ' : ''}
            {e.message}
          </p>
        ))}
      </div>
      <Pager count={f.errors.length} index={page} next={move} />
    </details>
  )
}
function JobDetail({ job, filter }: { job: ImportJob; filter: (id: string) => void }) {
  const { project, save, run } = useDesk()
  const [alerts, only] = useState(false)
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const totals = useMemo(() => receipt(job, project.scripts), [job, project.scripts])
  const files = job.files.filter(
    (f) =>
      (!alerts || f.errors.length || unfinished(f)) &&
      f.path.toLowerCase().includes(query.toLowerCase().trim())
  )
  const { read, flagged, failures } = summary(job)
  const remaining = new Set(project.scripts.map((s) => s.batchId))
  return (
    <div className="stack">
      <div className="split gap12 wrap">
        <div>
          <h3>{dateText(job.started, true)}</h3>
          <small>
            {job.sensitivity} sensitivity ·{' '}
            {job.acceptStrokes ? 'Accepted clear ticks' : 'Flagged ticks for review'} · {job.files.length}{' '}
            files
          </small>
        </div>
        <button
          className="btn small"
          onClick={() =>
            void run('Preparing private scan report', () =>
              save(
                filename(project.name + ' import ' + job.id.slice(0, 8) + '.csv'),
                importReport(job, project.scripts)
              )
            )
          }
        >
          <Download />
          Save import CSV
        </button>
      </div>
      <div>
        <h3>
          {read} pages imported · {flagged} flagged at import · {failures} skipped
        </h3>
        <div className="imp-stats">
          {[...totals].map(([name, value]) => (
            <span className="pill neutral" key={name}>
              {value} {name.toLowerCase()}
            </span>
          ))}
        </div>
        <p className="muted">
          Counts above reflect the current project. The CSV includes file names, issues and any resolution
          note. Keep it private.
        </p>
      </div>
      {job.acknowledged && (
        <p className="imp-wrap">
          Warnings resolved on {dateText(job.acknowledged.at, true)}. {job.acknowledged.note}
        </p>
      )}
      <div className="split gap12 wrap">
        <SearchBox
          value={query}
          onChange={(v) => {
            search(v)
            move(0)
          }}
          placeholder="Search source files"
        />
        <label className="check">
          <input
            type="checkbox"
            checked={alerts}
            onChange={(e) => {
              only(e.target.checked)
              move(0)
            }}
          />
          Skipped or unfinished files only
        </label>
      </div>
      <div className="imp-list">
        {section(files, page).map((f) => (
          <div key={f.id} className="imp-row">
            <div className="split gap12 wrap">
              <div className="grow imp-wrap">
                <b>{f.path}</b>
                <small>
                  {f.read} read · {f.flagged} originally flagged · {f.errors.length} skipped
                </small>
              </div>
              {remaining.has(f.id) && (
                <button className="link" onClick={() => filter(f.id)}>
                  Show pages <ChevronRight size={16} />
                </button>
              )}
            </div>
            {unfinished(f) && <p className="imp-caution">{unfinishedText(f)}</p>}
            {f.errors.length > 0 && <Skipped file={f} />}
          </div>
        ))}
        {!files.length && <p>No matching files.</p>}
      </div>
      <Pager count={files.length} index={page} next={move} />
    </div>
  )
}
function status(job: ImportJob, busy: boolean) {
  if (job.state === 'active') return busy ? 'Reading' : 'Interrupted'
  if (job.state === 'paused') return 'Paused'
  if (job.state === 'stopped') return 'Stopped'
  if (job.acknowledged) return 'Resolved'
  if (job.files.some((f) => f.errors.length)) return 'Check files'
  return 'Complete'
}

export function ImportHistory({ close, filter }: { close: () => void; filter: (id: string) => void }) {
  const { project } = useDesk()
  const [id, set] = useState('')
  const [page, move] = useState(0)
  const jobs = project.imports || []
  const selected = jobs.find((row) => row.id === id)
  return (
    <Modal
      width={790}
      title={selected ? 'Batch details' : 'Import history'}
      onClose={close}
      actions={
        <>
          {selected && (
            <button className="link" onClick={() => set('')}>
              <ArrowLeft size={16} />
              All imports
            </button>
          )}
          <button className="btn" onClick={close}>
            Done
          </button>
        </>
      }
    >
      {selected ? (
        <JobDetail job={selected} filter={filter} />
      ) : (
        <div className="stack">
          <p>
            Each import records the original file names and any skipped or unfinished pages. The source files
            stay on your device.
          </p>
          <div className="imp-list">
            {section(jobs, page).map((row) => {
              const { read, failures } = summary(row)
              return (
                <button className="imp-row row gap12" key={row.id} onClick={() => set(row.id)}>
                  <History size={18} />
                  <span className="grow truncate">
                    <b>{row.files[0].path}</b>
                    <small>
                      {dateText(row.started, true)} · {row.files.length} files · {read} read · {failures}{' '}
                      skipped
                    </small>
                  </span>
                  <span className={'pill ' + (failures && !row.acknowledged ? 'pending' : 'neutral')}>
                    {status(row, importActive(project.id))}
                  </span>
                  <ChevronRight size={16} />
                </button>
              )
            })}
          </div>
          <Pager count={jobs.length} index={page} next={move} />
        </div>
      )}
    </Modal>
  )
}

export function Quarantine({ close }: { close: () => void }) {
  const { project, go } = useDesk()
  const [page, move] = useState(0)
  const [query, search] = useState('')
  const rows = useMemo(() => {
    const items: { name: string; detail: string; reason: string; script?: string }[] = []
    for (const s of project.scripts)
      if (unassigned(s)) {
        items.push({
          script: s.id,
          name: s.source + ' · page ' + s.page,
          reason: label(s),
          detail: s.issues[0]?.message || 'Check the original sheet.',
        })
      }
    for (const job of project.imports || []) {
      if (job.acknowledged) continue
      for (const f of job.files) {
        for (const issue of f.errors) {
          items.push({
            name: f.path + (issue.page ? ' · page ' + issue.page : ''),
            reason:
              issue.kind === 'test'
                ? 'Test sheet'
                : issue.kind === 'unsupported'
                  ? 'Unsupported'
                  : 'Unreadable',
            detail: issue.message,
          })
        }
        if (job.state === 'stopped' && unfinished(f))
          items.push({ name: f.path, reason: 'Stopped', detail: unfinishedText(f) })
      }
    }
    return items
  }, [project.scripts, project.imports])
  const needle = query.toLowerCase().trim()
  const shown = useMemo(
    () =>
      needle
        ? rows.filter((r) => [r.name, r.reason, r.detail].join(' ').toLowerCase().includes(needle))
        : rows,
    [rows, needle]
  )
  return (
    <Modal
      width={765}
      title="Quarantine"
      onClose={close}
      actions={
        <button className="btn" onClick={close}>
          Done
        </button>
      }
    >
      <div className="stack">
        <p>
          These items are outside scoring. Open retained scans to assign a paper or exclude them. For skipped
          files or pages, check the original and import any missing work before resolving the warnings.
        </p>
        <SearchBox
          value={query}
          onChange={(v) => {
            search(v)
            move(0)
          }}
          placeholder="Search quarantine"
        />
        <div className="imp-list">
          {section(shown, page).map((r, i) => (
            <div className="imp-row row gap12" key={i}>
              <FileWarning size={18} />
              <div className="grow imp-wrap">
                <b>{r.name}</b>
                <small>
                  {r.reason} · {r.detail}
                </small>
              </div>
              {r.script && (
                <button className="link" onClick={() => go('review', r.script, 'scan')}>
                  <ScanSearch size={16} />
                  Open scan
                </button>
              )}
            </div>
          ))}
          {!shown.length && (
            <p>{rows.length ? 'No matching items.' : 'No unresolved files or unassigned pages.'}</p>
          )}
        </div>
        <Pager count={shown.length} index={page} next={move} />
      </div>
    </Modal>
  )
}
