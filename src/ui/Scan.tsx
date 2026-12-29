import { useMemo, useState, useEffect, useRef } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileStack,
  FileWarning,
  History,
  ScanLine,
  Trash2,
  Upload,
  UsersRound,
} from 'lucide-react'
import { ScannerTest } from '../workspace/ScannerTest'
import { ScriptCounts } from '../workspace/ScriptCounts'
import type { Sensitivity } from '../scan/read'
import { Header, Modal, NoticeBox, SearchBox, Status, nameOf, useDesk } from './common'
import { RapidNames } from '../names/RapidNames'
import { nameField } from '../names/entry'
import {
  useImports,
  ScanProgressPanel,
  PausedImport,
  ImportChoices,
  BatchBar,
  DraftStatus,
} from '../imports/ImportHost'
import { droppedFiles } from '../imports/sources'
import { acknowledge, marker, ongoing, unfinished } from '../imports/ledger'
import { duplicate, unassigned } from '../imports/history'
import { ImportHistory, Quarantine, SourceFilter } from '../imports/HistoryView'
import Compare from '../imports/Compare'
import './scan.css'

function ImportWarnings({ inspect }: { inspect: () => void }) {
  const { project, current, update } = useDesk()
  const { busy } = useImports()
  const [resolving, resolve] = useState(false)
  const [note, explain] = useState('')
  const [confirmed, check] = useState(false)
  const [warningsPage, showPage] = useState(0)
  const job = project.imports?.[0]
  const errors = (project.importWarnings || []).filter((e) => !job || e !== marker(job))
  const locked = busy || ongoing(job)
  if (!errors.length) return null
  const offset = Math.min(warningsPage, Math.floor((errors.length - 1) / 20))
  const list = (
    <>
      <ul className="import-errors">
        {errors.slice(offset * 20, offset * 20 + 20).map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
      {errors.length > 20 && (
        <div className="row gap8 wrap">
          <button className="link" disabled={!offset} onClick={() => showPage(offset - 1)}>
            Previous warnings
          </button>
          <span>
            {offset * 20 + 1}–{Math.min(errors.length, offset * 20 + 20)} of {errors.length}
          </span>
          <button
            className="link"
            disabled={(offset + 1) * 20 >= errors.length}
            onClick={() => showPage(offset + 1)}
          >
            Next warnings
          </button>
        </div>
      )}
    </>
  )
  return (
    <>
      <NoticeBox
        type="warn"
        action={
          <button
            className="link"
            disabled={locked}
            onClick={() => {
              resolve(true)
              check(false)
              explain('')
            }}
          >
            Resolve warnings
          </button>
        }
      >
        <b>
          {errors.length} import {errors.length === 1 ? 'warning' : 'warnings'}
        </b>
        {list}
        Reimport missing pages or account for them before confirming results.{' '}
        <button className="link" onClick={inspect}>
          Check skipped items
        </button>
      </NoticeBox>
      {resolving && (
        <Modal
          title="Resolve import warnings"
          onClose={() => resolve(false)}
          actions={
            <>
              <button className="btn" onClick={() => resolve(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={locked || !confirmed}
                onClick={() => {
                  const p = current()
                  if (ongoing(p.imports?.[0]) || p.importWarnings !== project.importWarnings) {
                    resolve(false)
                    return
                  }
                  update(
                    acknowledge(p, note),
                    (
                      'Checked ' +
                      errors.length +
                      ' import warning(s). ' +
                      note.trim() +
                      ' ' +
                      errors.join(' / ')
                    ).slice(0, 1950)
                  )
                  resolve(false)
                }}
              >
                Mark resolved
              </button>
            </>
          }
        >
          <div className="stack">
            <p>
              This acknowledges all remaining import warnings. It will not add any scans. The file and page
              details stay in import history.
            </p>
            {list}
            <label className="field">
              <span>Resolution note (optional)</span>
              <input
                className="input"
                placeholder="How did you account for these pages?"
                maxLength={400}
                value={note}
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <label className="check">
              <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} />I checked
              the files and page counts. All intended scripts are present.
            </label>
          </div>
        </Modal>
      )}
    </>
  )
}

export default function Scan() {
  const { project, current, update, pending, results, go, nav, notify } = useDesk()
  const [sensitivity, setSensitivity] = useState<Sensitivity>('standard')
  const [ticks, accept] = useState(false)
  const { busy, start: begin, background, preRead, toggleRead } = useImports()
  const policy = { sensitivity, acceptStrokes: ticks, skipReading: !preRead }
  const [drag, over] = useState(false)
  const [history, showHistory] = useState(false)
  const [quarantine, inspect] = useState(false)
  const [comparison, compare] = useState(nav.tab === 'compare' ? nav.id || '' : '')
  const [filter, setFilter] = useState('')
  const [query, search] = useState('')
  const [paper, select] = useState('')
  const [batch, setBatch] = useState('')
  const [remove, setRemove] = useState('')
  const [page, setPage] = useState(0)
  const { preset, roster } = project
  const scripts = useMemo(() => project.scripts.filter((s) => !s.manual), [project.scripts])
  const latest = project.imports?.[0]
  const lastImport = useRef(latest?.id)
  useEffect(() => {
    if (latest?.id && latest.id !== lastImport.current && latest.state === 'active') reset()
    lastImport.current = latest?.id
  }, [latest?.id, latest?.state])
  const locked = busy || ongoing(latest)
  const files = useMemo(() => {
    const map = new Map<string, { name: string; pages: number; issues: number }>()
    for (const s of scripts) {
      const item = map.get(s.batchId) || { name: s.source, pages: 0, issues: 0 }
      item.pages++
      if (s.status === 'pending') item.issues++
      map.set(s.batchId, item)
    }
    return [...map.entries()]
  }, [scripts])
  const scores = useMemo(() => new Map(results.map((row) => [row.script.id, row.score])), [results])
  const summary = useMemo(() => {
    let unresolved = 0
    for (const row of project.imports || [])
      if (!row.acknowledged) {
        for (const f of row.files)
          unresolved += f.errors.length + Number(row.state === 'stopped' && unfinished(f))
      }
    return {
      unknown: scripts.filter(unassigned).length + unresolved,
      duplicates: scripts.filter(duplicate).length,
      pending: scripts.filter((s) => s.status === 'pending').length,
    }
  }, [scripts, project.imports])
  const filtered = useMemo(() => {
    const term = query.toLowerCase().trim()
    return scripts.filter(
      (s) =>
        (!filter ||
          s.status === filter ||
          (filter === 'duplicate' && duplicate(s)) ||
          (filter === 'rescan' && s.review?.hold === 'rescan' && s.status === 'pending')) &&
        (!paper || s.paperId === paper || (paper === '?' && !s.paperId)) &&
        (!batch || batch === s.batchId) &&
        (!term ||
          [nameOf(project, s), s.studentCode, s.source, s.page, ...Object.values(s.fields)]
            .join(' ')
            .toLowerCase()
            .includes(term))
    )
  }, [scripts, query, batch, filter, paper, project])
  const start = Math.min(page, Math.max(0, Math.ceil(filtered.length / 30) - 1))
  const visible = filtered.slice(start * 30, (start + 1) * 30)
  const hasNames = preset.papers.some(nameField)
  const target = files.find(([id]) => id === remove)?.[1]
  function removeBatch() {
    const p = current()
    const items = p.scripts.filter((s) => s.batchId === remove && !s.manual)
    if (!items.length || busy || ongoing(p.imports?.[0])) return
    update(
      { scripts: p.scripts.filter((s) => s.batchId !== remove || s.manual) },
      'Removed ' + items.length + ' pages of ' + items[0].source + '.'
    )
    if (batch === remove) setBatch('')
    setRemove('')
  }
  function reset(next = '', source = '') {
    search('')
    setFilter(next)
    select('')
    setBatch(source)
    setPage(0)
  }
  function openQuarantine() {
    inspect(true)
  }
  return (
    <div className="scan-page">
      <Header
        sub={
          hasNames && roster.length
            ? 'Printed codes match your register. Check the remaining names against the scan.'
            : hasNames
              ? 'Scan with or without a register. Read names locally or type them from the sheet.'
              : 'Import scanned answer sheets from any paper in this project.'
        }
      >
        {!!project.imports?.length && (
          <button className="btn" onClick={() => showHistory(true)}>
            <History />
            Import history
          </button>
        )}
        {!!scripts.length && (
          <button className="btn primary" onClick={() => go(pending ? 'review' : 'results')}>
            {pending ? 'Review ' + pending + (pending === 1 ? ' script' : ' scripts') : 'View results'}
            <ArrowRight />
          </button>
        )}
      </Header>
      {busy ? (
        <div className="card padded imp-running">
          {background ? <ScanProgressPanel /> : <p>Reading answer sheets…</p>}
        </div>
      ) : latest && ongoing(latest) ? (
        <PausedImport job={latest} />
      ) : (
        <div
          className={'drop-box ' + (drag ? 'drag ' : '') + (!scripts.length ? 'first' : '')}
          onDragOver={(e) => {
            e.preventDefault()
            over(true)
          }}
          onDragLeave={(e) => {
            if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) over(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            over(false)
            if (!e.dataTransfer.files.length && !e.dataTransfer.items.length) {
              notify('Drop a file or folder to import scans.', 'info')
              return
            }
            reset()
            begin(droppedFiles(e.dataTransfer), policy)
          }}
        >
          <span className="big-ico">
            <Upload />
          </span>
          <div className="grow">
            <h2>{drag ? 'Drop to start reading' : 'Drop scans or a folder here'}</h2>
            <p>PDF, JPEG, PNG, BMP or still WebP. Files stay on this computer.</p>
          </div>
          <ImportChoices policy={policy} />
        </div>
      )}
      <BatchBar policy={policy} preRead={preRead} toggle={toggleRead} />
      <DraftStatus />
      <div className="scan-options split wrap">
        <div className="row gap12 wrap">
          <button className="link" onClick={() => go('register')}>
            <UsersRound />
            {roster.length ? roster.length + ' pupils in register' : 'Import register (optional)'}
          </button>
          <ScriptCounts compact />
          <ScannerTest sensitivity={sensitivity} />
        </div>
        <div className="row gap12 wrap">
          <label className="row gap8">
            Review sensitivity
            <select
              className="input compact"
              disabled={locked}
              value={locked && latest ? latest.sensitivity : sensitivity}
              onChange={(e) => setSensitivity(e.target.value as Sensitivity)}
              title="Changes which marks get flagged on the next import."
            >
              <option value="standard">Standard</option>
              <option value="cautious">Cautious · more checks</option>
              <option value="relaxed">Relaxed · fewer checks</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              disabled={locked}
              checked={locked && latest ? latest.acceptStrokes : ticks}
              onChange={(e) => accept(e.target.checked)}
            />
            Accept clear ticks
          </label>
        </div>
      </div>
      {(locked && latest ? latest.acceptStrokes : ticks) && (
        <NoticeBox>
          Only clean ticks inside an otherwise empty answer circle can count automatically. Crosses,
          overwritten or ambiguous marks still need review. This setting applies to multiple-choice answers
          only.
        </NoticeBox>
      )}
      <ImportWarnings inspect={openQuarantine} />
      <RapidNames inbox disabled={busy} />
      {!!(scripts.length || summary.unknown) && (
        <div className="imp-summary row gap8 wrap">
          <button
            className="btn small"
            aria-pressed={!filter && !batch && !paper && !query}
            onClick={() => reset()}
          >
            {scripts.length} scanned
          </button>
          <button className="btn small" aria-pressed={filter === 'pending'} onClick={() => reset('pending')}>
            {summary.pending} need review
          </button>
          <button
            className="btn small"
            aria-pressed={filter === 'duplicate'}
            disabled={!summary.duplicates}
            onClick={() => reset('duplicate')}
          >
            <Columns2 />
            {summary.duplicates} possible duplicates
          </button>
          <button className="btn small" onClick={openQuarantine}>
            <FileWarning />
            Quarantine ({summary.unknown})
          </button>
        </div>
      )}
      {scripts.length ? (
        <div className="stack">
          <div className="card">
            <div className="card-top wrap">
              <h2>
                Scripts <small>({filtered.length})</small>
              </h2>
              <div className="scan-filters actions wrap">
                <SearchBox
                  value={query}
                  onChange={(q) => {
                    search(q)
                    setPage(0)
                  }}
                  placeholder="Name, code or page"
                />
                <select
                  className="input compact"
                  aria-label="Filter by paper"
                  value={paper}
                  onChange={(e) => {
                    select(e.target.value)
                    setPage(0)
                  }}
                >
                  <option value="">All papers</option>
                  {preset.papers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.code}
                    </option>
                  ))}
                  <option value="?">Unassigned</option>
                </select>
                <select
                  className="input compact"
                  aria-label="Filter by status"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value)
                    setPage(0)
                  }}
                >
                  <option value="">All statuses</option>
                  <option value="pending">Needs review</option>
                  <option value="duplicate">Possible duplicate</option>
                  <option value="rescan">Awaiting rescan</option>
                  <option value="ready">Read</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="excluded">Excluded</option>
                </select>
                <SourceFilter
                  files={files}
                  id={batch}
                  choose={(id) => {
                    setBatch(id)
                    setPage(0)
                  }}
                />
                <button
                  className="icon-btn delete"
                  disabled={!batch || locked}
                  onClick={() => setRemove(batch)}
                  title={
                    locked
                      ? 'Finish the import first'
                      : batch
                        ? 'Remove selected file'
                        : 'Choose a file to remove'
                  }
                  aria-label="Remove selected batch"
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="table scripts-table">
                <thead>
                  <tr>
                    <th>Pupil</th>
                    <th>Paper</th>
                    <th>Source file</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th>Compare</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id} className="clickable" onClick={() => go('review', s.id, 'scan')}>
                      <td>
                        <button className="truncate">{nameOf(project, s)}</button>
                        {s.studentCode && <small>#{s.studentCode}</small>}
                      </td>
                      <td>{preset.papers.find((v) => v.id === s.paperId)?.code || 'Unknown'}</td>
                      <td>
                        <div className="truncate" title={s.source}>
                          {s.source}
                        </div>
                        <small>Page {s.page}</small>
                      </td>
                      <td>
                        <Status s={s} />
                        {unassigned(s) && <small>{s.scanMatch?.blank ? 'Likely blank' : 'Unassigned'}</small>}
                        {s.status === 'pending' && s.review?.hold === 'rescan' && (
                          <small>Rescan requested</small>
                        )}
                      </td>
                      <td>
                        <b>{scores.get(s.id) ?? '—'}</b>
                      </td>
                      <td>
                        <button
                          className={'btn small ' + (duplicate(s) ? '' : 'quiet')}
                          aria-label={'Compare ' + s.source + ' page ' + s.page}
                          onClick={(e) => {
                            e.stopPropagation()
                            compare(s.id)
                          }}
                        >
                          <Columns2 />
                          {duplicate(s) ? 'Check pair' : 'Compare'}
                        </button>
                      </td>
                      <td>
                        <ChevronRight size={15} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visible.length && (
                <div className="empty">
                  <h3>No matching scripts</h3>
                  <button className="link" onClick={() => reset()}>
                    Reset filters
                  </button>
                </div>
              )}
            </div>
            {filtered.length > 30 && (
              <div className="card-bottom">
                <span className="muted">
                  {start * 30 + 1}–{Math.min(filtered.length, (start + 1) * 30)} of {filtered.length}
                </span>
                <div className="actions">
                  <button className="btn small" disabled={!start} onClick={() => setPage(start - 1)}>
                    <ChevronLeft />
                    Previous
                  </button>
                  <button
                    className="btn small"
                    disabled={(start + 1) * 30 >= filtered.length}
                    onClick={() => setPage(start + 1)}
                  >
                    Next
                    <ChevronRight />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="card padded scan-tips">
          <div>
            <FileStack />
            <h3>Use the project’s sheets</h3>
            <p>Print from Papers &amp; keys. Keep the four corner squares and both code strips clear.</p>
          </div>
          <div>
            <ScanLine />
            <h3>Scan the whole page</h3>
            <p>
              Use 150–300 dpi. Include all edges and flatten any folds through the circles before scanning.
            </p>
          </div>
          <div>
            <UsersRound />
            <h3>{hasNames ? 'Check names on screen' : 'Optional register'}</h3>
            <p>
              {hasNames
                ? 'Check each name against the scan. Printed codes can fill names from a matching register.'
                : 'Use a register for personalised sheets or add a name field before printing.'}
            </p>
          </div>
        </div>
      )}
      {quarantine && <Quarantine close={() => inspect(false)} />}
      {history && (
        <ImportHistory
          close={() => showHistory(false)}
          filter={(source) => {
            reset('', source)
            showHistory(false)
          }}
        />
      )}
      {comparison && <Compare id={comparison} close={() => compare('')} />}
      {remove && target && (
        <Modal
          title="Remove this batch?"
          onClose={() => setRemove('')}
          actions={
            <>
              <button className="btn" onClick={() => setRemove('')}>
                Cancel
              </button>
              <button className="btn danger" disabled={locked} onClick={removeBatch}>
                Remove batch
              </button>
            </>
          }
        >
          {scripts.some((s) => s.batchId === remove && project.sent[s.id]) && (
            <NoticeBox type="warn">
              This batch has accepted emails. Removing scans cannot recall them. Reimported pages will be
              treated as new scripts.
            </NoticeBox>
          )}
          <p className="imp-wrap">
            All {target.pages} scripts and corrections for <b>{target.name}</b> will be removed. The source
            file is unchanged.
          </p>
        </Modal>
      )}
    </div>
  )
}
