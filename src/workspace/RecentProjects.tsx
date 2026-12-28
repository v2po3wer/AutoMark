import { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Award,
  BookOpen,
  Calculator,
  Check,
  Clock3,
  CopyPlus,
  Ellipsis,
  FlaskConical,
  FolderOpen,
  History,
  Music2,
  Palette,
  Search,
  Star,
  Trash2,
} from 'lucide-react'
import type { Recent } from '../core/library'
import { dateText, Modal, Labeled, NoticeBox } from '../ui/common'
import { recentMatches, type RecentFilter } from './recent'
import type { Rollover } from '../library/rollover'
import { labels, symbols, readPreference, writePreference, type ProjectStyle } from '../library/preferences'
import './projects.css'

type Props = {
  recent: Recent[]
  open: (id: string) => void
  forget: (id: string) => void
  recover: (id: string) => void
  reuse: (id: string, name: string, options?: Rollover) => void
  example: string
}
const libraryIcons = {
  folder: FolderOpen,
  award: Award,
  book: BookOpen,
  science: FlaskConical,
  maths: Calculator,
  music: Music2,
}

function UseSetup({ item, close, reuse }: { item: Recent; close: () => void; reuse: Props['reuse'] }) {
  const [name, edit] = useState((item.name.slice(0, 104) + ' · New run').trim())
  const [annual, roll] = useState(false)
  const [season, year] = useState(
    String(Number(item.name.match(/\b(?:19|20)\d{2}\b/)?.[0] || new Date().getFullYear()) + 1)
  )
  const [refreshCodes, refresh] = useState(true)
  const ready = !!name.trim() && (!annual || !!season.trim())
  function submit() {
    if (!ready) return
    close()
    reuse(item.id, name.trim(), annual ? { season, refreshCodes } : undefined)
  }
  return (
    <Modal
      title="Start a new run"
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ready} onClick={submit}>
            <CopyPlus />
            Create project
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="setup-name">
          Reuse papers, keys, scoring rules, awards and designs from <b>{item.name}</b>. The new project
          starts with an empty register and no marks.
        </p>
        <Labeled label="New project name">
          <input
            className="input"
            autoFocus
            maxLength={120}
            value={name}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) submit()
            }}
            onChange={(e) => edit(e.target.value)}
          />
        </Labeled>
        <label className="check">
          <input type="checkbox" checked={annual} onChange={(e) => roll(e.target.checked)} /> Start a new
          season
        </label>
        {annual && (
          <>
            <Labeled label="New season">
              <input className="input" maxLength={32} value={season} onChange={(e) => year(e.target.value)} />
            </Labeled>
            <label className="check">
              <input type="checkbox" checked={refreshCodes} onChange={(e) => refresh(e.target.checked)} />{' '}
              Generate fresh paper codes to keep previous scans separate
            </label>
            <p>
              Print a new set of sheets if you change codes. The setup assistant will open with certificate
              and invitation dates cleared.
            </p>
          </>
        )}
        <small>
          Review answer keys, dates, signers and any text in artwork before printing. To keep tracking the
          same candidates, use Follow-on rounds in the original event.
        </small>
      </div>
    </Modal>
  )
}
function Customise({
  item,
  style,
  close,
  save,
}: {
  item: Recent
  style: ProjectStyle
  close: () => void
  save: (v: ProjectStyle) => void
}) {
  const [value, choose] = useState(style)
  return (
    <Modal
      title="Project appearance"
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => save(value)}>
            Save appearance
          </button>
        </>
      }
    >
      <div className="stack">
        <h3>{item.name}</h3>
        <div className="stack tight">
          <b>Symbol</b>
          <div className="row gap8">
            {symbols.map((k) => {
              const Icon = libraryIcons[k]
              return (
                <button
                  className="btn"
                  title={k}
                  aria-label={k}
                  aria-pressed={value.icon === k}
                  key={k}
                  onClick={() => choose({ ...value, icon: k })}
                >
                  <Icon />
                </button>
              )
            })}
          </div>
          <b>Colour</b>
          <div className="row gap8">
            {labels.map((k) => (
              <button
                type="button"
                className={'file-mark marker-' + k}
                key={k}
                title={k}
                aria-label={k}
                aria-pressed={value.colour === k}
                onClick={() => choose({ ...value, colour: k })}
              >
                {value.colour === k ? <Check size={18} /> : <i className="colour-dot" />}
              </button>
            ))}
          </div>
        </div>
        <small>These preferences stay in this Windows profile.</small>
      </div>
    </Modal>
  )
}

export function RecentProjects({ recent, open, forget, reuse, recover, example }: Props) {
  const [query, filter] = useState('')
  const [choice, choose] = useState<RecentFilter>('all')
  const [scope, show] = useState<'recent' | 'pinned' | 'archived'>('recent')
  const [order, sort] = useState<'date' | 'name'>('date')
  const [copy, setCopy] = useState<Recent>()
  const [selected, select] = useState<Recent>()
  const [editing, edit] = useState<Recent>()
  const [failed, fail] = useState(false)
  const [changes, change] = useState(0)
  const styles = useMemo(
    () => new Map(recent.map((item) => [item.id, readPreference(item.id)])),
    [recent, changes]
  )
  const [limit, expand] = useState(18)
  const matches = useMemo(() => {
    const filtered = recent.filter(({ id }) => {
      const style = styles.get(id)!
      return scope === 'archived' ? style.archived : !style.archived && (scope === 'recent' || style.pinned)
    })
    const items = recentMatches(filtered, query, choice, order)
    if (order === 'date')
      items.sort((a, b) => Number(styles.get(b.id)!.pinned) - Number(styles.get(a.id)!.pinned))
    return items
  }, [recent, query, choice, order, scope, styles])
  function adjust(item: Recent, patch: Partial<ProjectStyle>) {
    fail(!writePreference(item.id, { ...styles.get(item.id)!, ...patch }))
    change((n) => n + 1)
    select(undefined)
    edit(undefined)
  }
  const style = selected && styles.get(selected.id)
  const filtering = !!query || choice !== 'all' || scope !== 'recent'
  const hasArchived = [...styles.values()].some((v) => v.archived)
  return (
    <>
      <div className="group-heading projects-heading">
        <Clock3 size={17} />
        <h2>Recent projects</h2>
        <span>{filtering ? matches.length + ' / ' + recent.length : recent.length}</span>
        <div className="recent-controls">
          {(recent.length > 2 || filtering) && (
            <label>
              <Search size={16} />
              <input
                aria-label="Find a project"
                type="search"
                value={query}
                onChange={(e) => filter(e.target.value)}
                placeholder="Find a project…"
              />
            </label>
          )}
          {(hasArchived || scope !== 'recent' || [...styles.values()].some((s) => s.pinned)) && (
            <select
              className="input compact"
              aria-label="Library view"
              value={scope}
              onChange={(e) => show(e.target.value as typeof scope)}
            >
              <option value="recent">Active</option>
              <option value="pinned">Favourites</option>
              <option value="archived">Archived</option>
            </select>
          )}
          {(recent.length > 2 || filtering) && (
            <>
              <select
                className="input compact"
                aria-label="Filter projects"
                value={choice}
                onChange={(e) => choose(e.target.value as RecentFilter)}
              >
                <option value="all">All projects</option>
                <option value="new">No scripts</option>
                <option value="pending">To review</option>
                <option value="confirmed">Confirmed</option>
                <option value="sample">{example}</option>
              </select>
              <select
                className="input compact"
                aria-label="Order projects"
                value={order}
                onChange={(e) => sort(e.target.value as typeof order)}
              >
                <option value="date">Latest first</option>
                <option value="name">Name A–Z</option>
              </select>
            </>
          )}
        </div>
      </div>
      {failed && (
        <NoticeBox type="warn">
          This profile could not save your display preference. Project data is unchanged.
        </NoticeBox>
      )}
      <div className="card recent-list">
        {matches.slice(0, limit).map((item) => {
          const pref = styles.get(item.id)!
          const Icon = libraryIcons[pref.icon]
          return (
            <div className="recent-row" key={item.id}>
              <button onClick={() => open(item.id)} className="grow">
                <span className={'file-mark marker-' + pref.colour}>
                  <Icon size={20} />
                </span>
                <span className="grow">
                  <b title={item.name}>{item.name}</b>
                  <small>
                    {item.papers} {item.papers === 1 ? 'paper' : 'papers'} &nbsp;·&nbsp; {item.count}{' '}
                    {item.count === 1 ? 'script' : 'scripts'}
                  </small>
                </span>
                {item.sample && <span className="pill practice">{example}</span>}
                {!!item.pending && <span className="pill pending">{item.pending} to review</span>}
                {item.confirmed && <span className="pill ready">Confirmed</span>}
                <span className="muted recent-date">{dateText(item.updated, true)}</span>
              </button>
              <button
                onClick={() => setCopy(item)}
                className="link reuse-setup"
                title="Start a new project with this setup and an empty register"
                aria-label={'Reuse setup from ' + item.name}
              >
                <CopyPlus size={16} />
                Reuse setup
              </button>
              <button
                onClick={() => adjust(item, { pinned: !pref.pinned })}
                className="icon-btn pin-project"
                aria-label={'Favourite ' + item.name}
                aria-pressed={pref.pinned}
                title={pref.pinned ? 'Remove favourite' : 'Add favourite'}
              >
                <Star fill={pref.pinned ? 'currentColor' : 'none'} />
              </button>
              <button
                onClick={() => select(item)}
                className="icon-btn"
                title="Project options"
                aria-label={'Project options for ' + item.name}
              >
                <Ellipsis />
              </button>
            </div>
          )
        })}
        {matches.length > limit && (
          <button className="link more-recent" onClick={() => expand((n) => n + 30)}>
            Show more projects ({matches.length - limit})
          </button>
        )}
        {!matches.length && (
          <div className="project-empty">
            {!filtering && hasArchived ? 'All projects are archived.' : 'No projects match your search.'}
            {!filtering && hasArchived ? (
              <button className="link" onClick={() => show('archived')}>
                Show archived
              </button>
            ) : (
              <button
                className="link"
                onClick={() => {
                  filter('')
                  choose('all')
                  show('recent')
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>
      {copy && <UseSetup item={copy} close={() => setCopy(undefined)} reuse={reuse} />}
      {selected && style && (
        <Modal title="Project options" onClose={() => select(undefined)}>
          <div className="stack library-options">
            <h3>{selected.name}</h3>
            <button
              className="btn"
              onClick={() => {
                select(undefined)
                edit(selected)
              }}
            >
              <Palette />
              Change icon and colour
            </button>
            <button className="btn" onClick={() => adjust(selected, { archived: !style.archived })}>
              {style.archived ? (
                <>
                  <ArchiveRestore />
                  Return to active projects
                </>
              ) : (
                <>
                  <Archive />
                  Archive project
                </>
              )}
            </button>
            <button
              className="btn"
              onClick={() => {
                select(undefined)
                recover(selected.id)
              }}
            >
              <History />
              Browse recovery points
            </button>
            <small>
              Archiving hides the project from the active list. Its local files and backups stay on this
              device.
            </small>
            <button
              className="link library-remove"
              onClick={() => {
                select(undefined)
                forget(selected.id)
              }}
            >
              <Trash2 size={16} />
              Remove local copy…
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <Customise
          item={editing}
          style={styles.get(editing.id)!}
          close={() => edit(undefined)}
          save={(v) => adjust(editing, v)}
        />
      )}
    </>
  )
}
