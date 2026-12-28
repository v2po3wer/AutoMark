import { useEffect, useMemo, useState } from 'react'
import {
  ArchiveRestore,
  Bookmark,
  BookOpenCheck,
  Check,
  Clock3,
  Database,
  Files,
  HardDrive,
  History,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { checkCompactProject, compact } from '../core/archive'
import {
  inspectProject,
  listPoints,
  loadPoint,
  managePoint,
  previewPoint,
  readProject,
} from '../core/library'
import type { Project } from '../core/types'
import {
  dateText,
  errorText,
  Header,
  Labeled,
  Modal,
  NoticeBox,
  SearchBox,
  Tabs,
  useDesk,
} from '../ui/common'
import { BackupPanel } from '../vault/BackupPanel'
import { differences } from './difference'
import { restoredCopy, restorePlan } from './restore'
import { readableBytes, useSpace } from './Space'
import type { EditPoint, HealthReport } from './storage'
import {
  allowedKeep,
  allowedMinutes,
  manualLimit,
  trim,
  type Point,
  type Retention,
  type Timeline,
} from './timeline'
import './recovery.css'

const tabs = [
  ['points', 'Recovery points'],
  ['portable', 'Portable copies'],
  ['health', 'Project health'],
  ['retention', 'Retention'],
] as const
type Tab = (typeof tabs)[number][0]
const uk = (n: number) => n.toLocaleString('en-GB')
const time = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
const names: Record<Point['kind'], string> = {
  latest: 'Current',
  interval: 'Timed',
  important: 'Milestone',
  label: 'Labelled',
  edit: 'Before edit',
}
function Stamp({ point: p }: { point: Point }) {
  const Icon = p.kind === 'label' ? Bookmark : p.kind === 'important' ? ShieldCheck : Clock3
  return (
    <span className={'rv-stamp rv-stamp-' + p.kind}>
      <Icon size={13} aria-hidden="true" />
      {names[p.kind]}
    </span>
  )
}
function VersionStats({ point: p }: { point: Point }) {
  return (
    <dl className="rv-numbers">
      <div>
        <dt>Scans</dt>
        <dd>{uk(p.scans)}</dd>
      </div>
      <div>
        <dt>Manual entries</dt>
        <dd>{uk(p.count - p.scans)}</dd>
      </div>
      <div>
        <dt>To review</dt>
        <dd>{uk(p.pending)}</dd>
      </div>
      <div>
        <dt>Results</dt>
        <dd>{p.confirmed ? 'Confirmed' : 'Open'}</dd>
      </div>
    </dl>
  )
}

type Snapshot = Awaited<ReturnType<typeof previewPoint>>
type Preview = { point: Snapshot; current?: Snapshot; action?: Snapshot }
type BrowserProps = {
  id: string
  ledger: Timeline
  onRestore: (p: Project) => void
  edit?: (op: EditPoint) => Promise<Timeline>
  live?: () => Project
  refresh: () => void
}
type Confirm = 'restore' | 'remove' | 'pin' | 'create'
function PreviewTable({ data, version }: { data: Preview; version: Point }) {
  const [focus, change] = useState<'event' | 'today'>(data.action ? 'event' : 'today')
  const [limit, expand] = useState(8)
  const second = focus === 'event' ? data.action : data.current
  const diff = useMemo(() => (second ? differences(data.point, second) : undefined), [second, data])
  if (!diff)
    return (
      <NoticeBox type="warn">
        The latest data could not be compared with this point. Keep a private copy of the original files.
      </NoticeBox>
    )
  const numbers = [
    diff.answers ? uk(diff.answers) + ' answers or marks changed' : '',
    diff.roundMarks ? uk(diff.roundMarks) + ' follow-on marks changed' : '',
    diff.added ? uk(diff.added) + ' scripts added' : '',
    diff.removed ? uk(diff.removed) + ' scripts removed' : '',
    diff.modified ? uk(diff.modified) + ' scripts edited' : '',
  ].filter(Boolean)
  return (
    <section className="rv-diff">
      <div className="split wrap">
        <h3>{data.action ? 'Compare versions' : 'Changes since this point'}</h3>
        {data.action && (
          <Tabs
            label="Compare versions"
            list={[
              ['event', 'Next edit'],
              ['today', 'Current version'],
            ]}
            value={focus}
            onChange={(v) => {
              change(v)
              expand(8)
            }}
          />
        )}
      </div>
      {numbers.length > 0 && <p>{numbers.join(' · ')}</p>}
      {!diff.total ? (
        <p>
          {version.kind === 'latest'
            ? 'This is the latest saved copy.'
            : 'No differences in the compared marking and setup fields.'}
        </p>
      ) : (
        <>
          <div className="rv-diff-list">
            <table aria-label="Project differences">
              <thead>
                <tr>
                  <th>Change</th>
                  <th>At this point</th>
                  <th>{data.action && focus === 'event' ? 'After edit' : 'Current'}</th>
                </tr>
              </thead>
              <tbody>
                {diff.rows.slice(0, limit).map((item, i) => (
                  <tr key={i}>
                    <th scope="row">
                      <small>{item.area}</small>
                      {item.field}
                    </th>
                    <td>{item.before}</td>
                    <td>{item.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="split">
            <small>
              Showing {uk(Math.min(limit, diff.rows.length))} of {uk(diff.total)} changes
              {diff.total > diff.rows.length ? ' · Preview limited to ' + uk(diff.rows.length) : ''}
            </small>
            {limit < diff.rows.length && (
              <button className="link" onClick={() => expand((n) => n + 50)}>
                Show more
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function Browser({ id, ledger, onRestore, live, edit, refresh }: BrowserProps) {
  const [chosen, pick] = useState<number>()
  const [query, search] = useState('')
  const [confirm, ask] = useState<Confirm>()
  const [label, name] = useState('')
  const [working, work] = useState(false)
  const [err, fail] = useState('')
  const [description, report] = useState('')
  const [loaded, load] = useState<{ rev: number; token: string; data?: Preview; error?: string }>()
  const standalone = !edit
  const points = useMemo(
    () =>
      standalone ? [ledger.head, ...ledger.points.filter((p) => p.rev !== ledger.head.rev)] : ledger.points,
    [ledger, standalone]
  )
  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    return q
      ? points.filter((p) =>
          (p.title + ' ' + p.updated + ' ' + time(p.updated) + ' ' + names[p.kind])
            .toLocaleLowerCase()
            .includes(q)
        )
      : points
  }, [query, points])
  const selected = matches.find((p) => p.rev === chosen) ?? matches[0]
  const complete =
    loaded && loaded.token === ledger.token && loaded.rev === selected?.rev ? loaded : undefined
  const data = complete?.data
  const current = ledger.points.find((p) => p.rev === ledger.head.rev)
  const labelled = ledger.points.filter((p) => p.kind === 'label').length
  useEffect(() => {
    if (!selected) return
    let alive = true
    async function compare() {
      const point = await previewPoint(id, selected.rev)
      let latest: Snapshot | undefined
      if (selected.rev === ledger.head.rev) latest = point
      else
        try {
          latest = await previewPoint(id, ledger.head.rev)
        } catch {
          try {
            latest = { record: checkCompactProject(compact(await readProject(id))), index: new Map() }
          } catch {
            /* Offer a separate mail-disabled copy if the last records cannot be verified. */
          }
        }
      const next = ledger.points.find((p) => p.rev === selected.rev + 1 && p.rev !== ledger.head.rev)
      const action = next && latest ? await previewPoint(id, next.rev).catch(() => undefined) : undefined
      return { point, current: latest, action }
    }
    void compare()
      .then((data) => {
        if (alive) load({ rev: selected.rev, token: ledger.token, data })
      })
      .catch((e) => {
        if (alive) load({ rev: selected.rev, token: ledger.token, error: errorText(e) })
      })
    return () => {
      alive = false
    }
  }, [selected, id, ledger])
  useEffect(() => {
    ask(undefined)
    fail('')
    report('')
  }, [ledger.token])
  const plan = useMemo(() => data && restorePlan(data.point.record, data.current?.record), [data])
  const start = (action: Confirm) => {
    fail('')
    report('')
    ask(action)
    name(
      action === 'pin'
        ? selected.kind === 'label'
          ? selected.title
          : ''
        : action === 'create' && current?.kind === 'label'
          ? current.title
          : ''
    )
  }
  const pinned = confirm === 'create' ? current : selected
  const limitReached =
    (confirm === 'pin' || confirm === 'create') && labelled >= manualLimit && pinned?.kind !== 'label'
  async function perform() {
    if (working || !confirm) return
    work(true)
    fail('')
    try {
      if (confirm === 'restore') {
        if (!selected || !data) throw new Error('Select a readable recovery point first.')
        const original = live?.()
        const past = await loadPoint(id, selected.rev)
        const latest = await listPoints(id)
        if (latest.token !== ledger.token || original !== live?.())
          throw new Error('The project changed. Refresh the points before restoring.')
        const copy = restoredCopy(past, data.current?.record)
        checkCompactProject(compact(copy))
        ask(undefined)
        onRestore(copy)
        return
      }
      if (!edit) throw new Error('Use the open project to manage recovery points.')
      if (confirm === 'remove') {
        await edit({ action: 'remove', rev: selected.rev })
        report('Recovery point removed. The working project is unchanged.')
      } else {
        const rev = confirm === 'create' ? ledger.head.rev : selected.rev
        await edit({ action: 'label', label, rev })
        pick(rev)
        search('')
        report('Labelled point saved. Automatic retention will keep it.')
      }
      ask(undefined)
    } catch (e) {
      fail(errorText(e))
    } finally {
      work(false)
    }
  }
  return (
    <div className="stack tight rv-browser">
      {edit && (
        <div className="split wrap">
          <div>
            <h2>On this computer</h2>
            <small>
              {uk(ledger.points.length - labelled)} of {ledger.policy.automatic} automatic points · {labelled}{' '}
              of {manualLimit} labelled
            </small>
          </div>
          <div className="actions">
            <button className="btn" onClick={refresh}>
              <RefreshCw /> Refresh
            </button>
            <button className="btn primary" onClick={() => start('create')}>
              <Plus /> {current?.kind === 'label' ? 'Rename current point' : 'Create recovery point'}
            </button>
          </div>
        </div>
      )}
      {description && (
        <div role="status">
          <NoticeBox type="ok">{description}</NoticeBox>
        </div>
      )}
      {points.length === 0 ? (
        <section className="rv-empty card padded">
          <div className="rv-large-icon">
            <History aria-hidden="true" />
          </div>
          <div className="stack tight">
            <h3>Your latest version is saved</h3>
            <p>
              Create a point with a label now or make an edit. AutoMark keeps earlier versions here so that
              you can compare marks, settings and scripts.
            </p>
            <VersionStats point={ledger.head} />
          </div>
        </section>
      ) : (
        <div className="rv-grid">
          <section className="card rv-list">
            <div className="rv-find">
              <SearchBox value={query} onChange={search} placeholder="Find a point or date…" />
            </div>
            <div className="rv-scroll" aria-label="Recovery point list">
              {matches.map((p) => (
                <button
                  className="rv-row"
                  key={p.rev}
                  aria-pressed={p === selected}
                  onClick={() => {
                    pick(p.rev)
                    report('')
                  }}
                >
                  <span className="split">
                    <Stamp point={p} />
                    <small>{time(p.updated)}</small>
                  </span>
                  <b>{p.title}</b>
                  <small>
                    Revision {p.rev} · {uk(p.count)} {p.count === 1 ? 'script' : 'scripts'}
                  </small>
                </button>
              ))}
              {!matches.length && <p className="padded">No points match your search.</p>}
            </div>
          </section>
          {selected ? (
            <section className="card rv-preview stack">
              <div>
                <div className="split wrap">
                  <Stamp point={selected} />
                  <small>
                    Saved {dateText(selected.updated, true)} · Revision {selected.rev}
                  </small>
                </div>
                <h2>{selected.title}</h2>
                {data && <p>{data.point.record.name}</p>}
              </div>
              <VersionStats point={selected} />
              <div className="split wrap">
                <button className="btn primary" disabled={!data || working} onClick={() => start('restore')}>
                  <ArchiveRestore /> Restore as a copy
                </button>
                {edit && (
                  <div className="actions">
                    <button className="btn small" onClick={() => start('pin')}>
                      <Bookmark /> {selected.kind === 'label' ? 'Rename' : 'Keep point'}
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="Remove point"
                      title="Remove point"
                      onClick={() => start('remove')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
              {complete?.error ? (
                <NoticeBox
                  type="warn"
                  action={
                    <button className="link" onClick={refresh}>
                      Refresh
                    </button>
                  }
                >
                  {complete.error}
                </NoticeBox>
              ) : data ? (
                <PreviewTable key={selected.rev} data={data} version={selected} />
              ) : (
                <small role="status">Comparing saved versions…</small>
              )}
            </section>
          ) : (
            <div className="card padded">
              <h3>Choose a recovery point</h3>
            </div>
          )}
        </div>
      )}
      {confirm && (
        <Modal
          title={
            confirm === 'restore'
              ? 'Restore as a separate project?'
              : confirm === 'remove'
                ? 'Remove this recovery point?'
                : pinned?.kind === 'label'
                  ? 'Rename recovery point'
                  : 'Label a recovery point'
          }
          onClose={working ? undefined : () => ask(undefined)}
          width={560}
          actions={
            <>
              <button className="btn" disabled={working} onClick={() => ask(undefined)}>
                Cancel
              </button>
              <button
                className={'btn ' + (confirm === 'remove' ? 'danger' : 'primary')}
                disabled={
                  working || limitReached || ((confirm === 'create' || confirm === 'pin') && !label.trim())
                }
                onClick={() => void perform()}
              >
                {working ? (
                  <>
                    <LoaderCircle className="spin" /> Checking…
                  </>
                ) : confirm === 'restore' ? (
                  'Open recovered copy'
                ) : confirm === 'remove' ? (
                  'Remove point'
                ) : (
                  'Save point'
                )}
              </button>
            </>
          }
        >
          <div className="stack tight rv-confirm">
            {confirm === 'restore' && data && plan ? (
              <div className="stack tight">
                <p>
                  <b>{data.point.record.name}</b> · {dateText(selected.updated, true)} · {uk(selected.count)}{' '}
                  scripts
                </p>
                <p>
                  A new project opens with these marks and settings. The original and its full history stay in
                  the library. Results must be confirmed again.
                </p>
                <p>
                  Later edits to follow-on rounds are kept in the original only. Review any earlier
                  qualifications before using this copy.
                </p>
                {data.current ? (
                  <small>
                    Sent mail stays recorded. Current communication preferences and protected register codes
                    carry over. Check recipients again after re-importing scripts.
                  </small>
                ) : (
                  <NoticeBox type="warn">
                    The latest status could not be read. Direct sending is disabled in this copy. Check any
                    mail history and printed codes against your records.
                  </NoticeBox>
                )}
                {!!plan.verify && (
                  <NoticeBox type="warn">
                    {uk(plan.verify)} scripts will return to review because contact details differ.
                  </NoticeBox>
                )}
                {!!plan.changedLayouts && (
                  <NoticeBox type="warn">
                    Some printed layouts differ. Keep later sheets separate and check the paper version before
                    scanning or printing.
                  </NoticeBox>
                )}
              </div>
            ) : confirm === 'remove' ? (
              <>
                <b>{selected.title}</b>
                <p>
                  This removes the selected point and any replaced scans used only by that point. Your working
                  project stays intact. Removing a point cannot be undone.
                </p>
              </>
            ) : (
              <>
                <p>
                  {confirm === 'create'
                    ? 'Save the current project version.'
                    : 'Keep this version even when automatic points expire.'}{' '}
                  Only one label is stored per revision.
                </p>
                <Labeled label="Point label">
                  <input
                    className="input"
                    autoFocus
                    maxLength={120}
                    value={label}
                    onChange={(e) => name(e.target.value)}
                    placeholder="Before the awards meeting"
                    disabled={working}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && label.trim() && !limitReached) void perform()
                    }}
                  />
                </Labeled>
                {limitReached ? (
                  <NoticeBox type="warn">
                    You already have {manualLimit} labelled points. Remove an older one first.
                  </NoticeBox>
                ) : (
                  <small>Labelled points stay local until you remove them or the project.</small>
                )}
              </>
            )}
            {err && (
              <div role="alert">
                <NoticeBox type="warn">{err}</NoticeBox>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

function Health({ ledger }: { ledger: Timeline }) {
  const { project, flush, run } = useDesk()
  const [result, show] = useState<HealthReport>()
  const [failure, failed] = useState('')
  const info = useSpace()
  const reserved = ledger.previous.reduce((sum, c) => sum + c.size, 0)
  const current = result?.revision === ledger.head.rev ? result : undefined
  function inspect() {
    failed('')
    show(undefined)
    void run('Inspecting the local library', async (progress) => {
      try {
        await flush()
        show(await inspectProject(project.id, progress))
      } catch (e) {
        failed(errorText(e))
      }
    })
  }
  return (
    <div className="stack">
      <section className="card padded rv-health">
        <div className="rv-large-icon">
          <ShieldCheck size={28} />
        </div>
        <div className="stack tight">
          <h2>Check this project</h2>
          <p>
            Verify the library entry, current marks, scan checksums and stored pieces of earlier versions.
            Files stay on this device.
          </p>
          <div>
            <button className="btn primary" onClick={inspect}>
              <BookOpenCheck /> Run health check
            </button>
          </div>
          {failure && (
            <div role="alert">
              <NoticeBox type="warn">{failure}</NoticeBox>
            </div>
          )}
          {current && (
            <div role="status" className="stack tight">
              <NoticeBox type="ok">
                Checks passed at {new Date(current.at).toLocaleTimeString('en-GB')} for revision{' '}
                {current.revision}.
              </NoticeBox>
              <ul>
                <li>
                  {uk(current.photos)} current scans and {uk(current.archive)} archived scans matched the
                  stored checksums.
                </li>
                <li>{uk(current.manual)} manual entries have no attached scans.</li>
                <li>
                  {uk(current.pieces)} shared records checked across {uk(current.versions)} versions.
                </li>
              </ul>
              <small>
                This checks stored records for damage. It does not verify your answer key or the accuracy of
                the marks.
              </small>
            </div>
          )}
        </div>
      </section>
      <section className="card padded rv-health">
        <div className="rv-large-icon">
          <HardDrive size={28} />
        </div>
        <div className="stack tight">
          <h2>Storage on this computer</h2>
          <div className="rv-space">
            <div>
              <small>Library drive free</small>
              <b>{info?.drive != null ? readableBytes(info.drive) : 'Unavailable'}</b>
            </div>
            <div>
              <small>Estimated app space left</small>
              <b>{info?.storage != null ? readableBytes(info.storage) : 'Unavailable'}</b>
            </div>
            <div>
              <small>Older scan data</small>
              <b>{readableBytes(reserved)}</b>
            </div>
          </div>
          <p>
            Unchanged scans are shared. Replaced or removed scans stay available while a point needs them.
            Older scan data is the size of the encoded images before storage overhead and compression.
          </p>
          <small>
            Deleting a project also deletes its local recovery points. Keep a verified private backup on
            another drive.
          </small>
        </div>
      </section>
    </div>
  )
}
function RetentionOptions({
  ledger,
  edit,
}: {
  ledger: Timeline
  edit: (op: EditPoint) => Promise<Timeline>
}) {
  const [policy, set] = useState<Retention>(ledger.policy)
  const [confirm, ask] = useState(false)
  const [saving, busy] = useState(false)
  const [status, show] = useState('')
  const [failed, warn] = useState('')
  const removed = ledger.points.length - trim(ledger.points, policy).length
  const changed = policy.automatic !== ledger.policy.automatic || policy.minutes !== ledger.policy.minutes
  async function apply() {
    busy(true)
    warn('')
    try {
      await edit({ action: 'policy', policy })
      show('Retention updated for this project.')
      ask(false)
    } catch (e) {
      warn(errorText(e))
      ask(false)
    } finally {
      busy(false)
    }
  }
  return (
    <section className="card padded rv-health">
      <div className="rv-large-icon">
        <Database size={26} />
      </div>
      <div className="stack">
        <div>
          <h2>Local recovery settings</h2>
          <p>
            Each save commits the new version and the recovery records together. AutoMark keeps additional
            points before imports, changes to scoring and approval of results.
          </p>
        </div>
        <div className="two">
          <Labeled label="Keep automatic points" hint="Per project, including recent edits and milestones">
            <select
              className="input"
              value={policy.automatic}
              onChange={(e) => {
                set({ ...policy, automatic: Number(e.target.value) })
                show('')
              }}
            >
              {allowedKeep.map((n) => (
                <option value={n} key={n}>
                  {n} points
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Timed points while editing" hint="At the next saved edit after this interval">
            <select
              className="input"
              value={policy.minutes}
              onChange={(e) => {
                set({ ...policy, minutes: Number(e.target.value) })
                show('')
              }}
            >
              {allowedMinutes.map((n) => (
                <option value={n} key={n}>
                  {n === 1 ? 'Every minute' : 'Every ' + n + ' minutes'}
                </option>
              ))}
            </select>
          </Labeled>
        </div>
        <p>
          When space in the list runs out, recent milestones and timed points take priority over routine
          corrections. Up to {manualLimit} labelled points stay separate. These settings do not affect backups
          on other drives.
        </p>
        <div className="row gap12 wrap">
          <button
            className="btn primary"
            disabled={!changed || saving}
            onClick={() => (removed ? ask(true) : void apply())}
          >
            <Check /> Save retention settings
          </button>
          {removed > 0 && <small>{removed} older automatic points would be removed.</small>}
          {status && !changed && <small role="status">{status}</small>}
        </div>
        {failed && <NoticeBox type="warn">{failed}</NoticeBox>}
      </div>
      {confirm && (
        <Modal
          title="Reduce automatic history?"
          onClose={saving ? undefined : () => ask(false)}
          actions={
            <>
              <button className="btn" disabled={saving} onClick={() => ask(false)}>
                Cancel
              </button>
              <button className="btn danger" disabled={saving} onClick={() => void apply()}>
                Remove {removed} {removed === 1 ? 'point' : 'points'}
              </button>
            </>
          }
        >
          <p>
            The new limit permanently removes {removed} automatic {removed === 1 ? 'point' : 'points'} now.
            Your current work and labelled points are kept. To preserve an older point, cancel and give it a
            label first.
          </p>
        </Modal>
      )}
    </section>
  )
}

type LibraryProps = { id: string; onRestore: (p: Project) => void; onClose: () => void }
export function RecoveryFromLibrary({ id, onClose, onRestore }: LibraryProps) {
  const [view, set] = useState<Timeline>()
  const [issue, warn] = useState('')
  const [tick, refresh] = useState(0)
  useEffect(() => {
    let alive = true
    set(undefined)
    warn('')
    void listPoints(id)
      .then((r) => {
        if (alive) set(r)
      })
      .catch((e) => {
        if (alive) warn(errorText(e))
      })
    return () => {
      alive = false
    }
  }, [id, tick])
  return (
    <Modal
      width={972}
      title="Recover a project"
      onClose={onClose}
      actions={
        <button className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="stack rv-library">
        <p>
          Choose a saved version to open as a separate project. Your current library entry will stay in place.
        </p>
        {issue ? (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={() => refresh((n) => n + 1)}>
                Retry
              </button>
            }
          >
            {issue}
          </NoticeBox>
        ) : view ? (
          <Browser id={id} ledger={view} onRestore={onRestore} refresh={() => refresh((n) => n + 1)} />
        ) : (
          <small role="status">Opening recovery points…</small>
        )}
      </div>
    </Modal>
  )
}

export default function Recovery() {
  const { project, current, flush, openCopy, nav, notify, saveFailed } = useDesk()
  const [tab, choose] = useState<Tab>(tabs.find(([key]) => key === nav.tab)?.[0] ?? 'points')
  const [ledger, set] = useState<Timeline>()
  const [error, report] = useState('')
  const [tick, refresh] = useState(0)
  useEffect(() => {
    let alive = true
    report('')
    void flush()
      .then(() => listPoints(project.id))
      .then((l) => {
        if (alive) set(l)
      })
      .catch((e) => {
        if (alive) report(errorText(e))
      })
    return () => {
      alive = false
    }
  }, [project.id, project.updated, tick, saveFailed])
  async function edit(op: EditPoint) {
    await flush()
    const latest = current()
    if (latest !== project || !ledger || ledger.head.updated !== project.updated)
      throw new Error('The project changed. Refresh the points before continuing.')
    const result = await managePoint(latest, op)
    set(result)
    return result
  }
  function reload() {
    refresh((n) => n + 1)
  }
  return (
    <>
      <Header sub="Compare saved versions, restore a separate copy or back up privately.">
        {tab !== 'portable' && (
          <button className="btn" onClick={() => choose('portable')}>
            <Files /> Portable backup
          </button>
        )}
      </Header>
      <div className="rv-page stack">
        <Tabs label="Backups and history" list={tabs} value={tab} onChange={choose} />
        {tab === 'portable' ? (
          <BackupPanel />
        ) : error ? (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={reload}>
                Retry
              </button>
            }
          >
            {error}
          </NoticeBox>
        ) : !ledger ? (
          <div className="row gap8" role="status">
            <LoaderCircle className="spin" /> Opening recovery points…
          </div>
        ) : tab === 'health' ? (
          <Health ledger={ledger} />
        ) : tab === 'retention' ? (
          <RetentionOptions ledger={ledger} edit={edit} />
        ) : (
          <>
            <Browser
              ledger={ledger}
              edit={edit}
              live={current}
              id={project.id}
              onRestore={(copy) => {
                openCopy(copy)
                notify('Opening the recovered copy with results unconfirmed.', 'info')
              }}
              refresh={reload}
            />
            <NoticeBox
              type="info"
              action={
                <button className="link" onClick={() => choose('portable')}>
                  Portable copies
                </button>
              }
            >
              Recovery points stay with this local project. To protect against device loss or a failed drive,
              keep a separate private backup.
            </NoticeBox>
          </>
        )}
      </div>
    </>
  )
}
