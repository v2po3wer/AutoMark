import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  CornerDownLeft,
  FileDown,
  FileText,
  Search,
  SearchX,
  UserRound,
  Rows3,
  Contact,
  ArrowRightCircle,
  Files,
  FolderOpen,
  Maximize2,
  Moon,
  RotateCcw,
  Sun,
  TableProperties,
} from 'lucide-react'
import { Modal, titles, useDesk } from '../ui/common'
import { changePreferences, shortcut, usePreferences } from '../settings/preferences'
import { pageIcons } from '../settings/navigation'
import { continuation, nextAction } from '../settings/continuation'
import {
  actionItem,
  buildIndex,
  largeRoster,
  paletteSearch,
  registerIndex,
  words,
  type SearchItem,
  type SearchScope,
} from './find'
import './find.css'

const icons = {
  script: UserRound,
  paper: FileText,
  guide: BookOpen,
  export: FileDown,
  manual: Rows3,
  roster: Contact,
}
const actionIcons = {
  next: ArrowRightCircle,
  continue: RotateCcw,
  resumeReview: RotateCcw,
  resumeMarking: RotateCcw,
  focus: Maximize2,
  table: TableProperties,
  theme: Moon,
  home: FolderOpen,
  preset: Files,
}
const states = { pending: 'To review', reviewed: 'Reviewed', ready: 'Auto-read', excluded: 'Excluded' }
const scopes = [
  ['all', 'All'],
  ['tools', 'Tools'],
  ['people', 'Candidates'],
  ['papers', 'Papers'],
] as const
function itemKey(item: SearchItem, keys: ReturnType<typeof usePreferences>['keys']) {
  const d = item.destination
  if (d.kind === 'export') return 'Ctrl+S'
  if (d.kind === 'guide') return '?'
  if (
    d.kind === 'page' &&
    (d.page === 'overview' || d.page === 'marking' || d.page === 'scan' || d.page === 'settings')
  )
    return shortcut(keys, d.page)
  if (d.kind !== 'action') return
  if (d.action === 'continue') return shortcut(keys, 'resume')
  if (d.action === 'focus' || d.action === 'table') return shortcut(keys, d.action)
}

type Actions = {
  home: () => void
  focus: boolean
  toggleFocus: () => void
  table?: () => void
}

function SearchDialog({ close, home, focus, toggleFocus, table }: Actions & { close: () => void }) {
  const { project, pending, results, go, showHelp, exportProject, exportPreset, nav, notify } = useDesk()
  const [value, setValue] = useState('')
  const [scope, choose] = useState<SearchScope>('all')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const { keys } = usePreferences()
  const last = useMemo(() => continuation(project), [project])
  const review = useMemo(() => continuation(project, 'review'), [project])
  const marking = useMemo(() => continuation(project, 'marking'), [project])
  const next = useMemo(() => nextAction(project, pending, results.length), [project, pending, results.length])
  const dark = document.documentElement.dataset.theme === 'dark'
  const options = useMemo(() => {
    const items: SearchItem[] = []
    if (last && last.page !== nav.page)
      items.push(actionItem('continue', last.label, last.detail, 'continue resume return where left off'))
    if (
      next.page !== nav.page &&
      (!last || next.page !== last.page || next.id !== last.id || next.tab !== last.tab)
    )
      items.push(actionItem('next', next.label, next.detail, 'next step recommended'))
    if (last?.page !== 'review' && nav.page !== 'review' && review?.id)
      items.push(actionItem('resumeReview', review.label, review.detail, 'return to last script'))
    if (last?.page !== 'marking' && nav.page !== 'marking' && marking?.id)
      items.push(actionItem('resumeMarking', marking.label, marking.detail, 'return to manual entry'))
    if (table)
      items.push(
        actionItem(
          'table',
          'Open table view',
          'Filter and copy displayed rows',
          'excel clipboard sort columns csv'
        )
      )
    items.push(
      actionItem(
        'focus',
        focus ? 'Leave focus mode' : 'Enter focus mode',
        focus ? 'Show project navigation' : 'Hide the sidebar to make more room',
        'distraction free'
      ),
      actionItem(
        'theme',
        dark ? 'Switch to light theme' : 'Switch to dark theme',
        'Change the appearance on this device',
        'brightness colours'
      ),
      actionItem('home', 'All projects', 'Return to your library', 'open another project switch'),
      actionItem(
        'preset',
        'Export preset',
        'Save the competition settings as a template',
        'reusable configuration amPreset'
      )
    )
    return items
  }, [last, next, review, marking, table, focus, dark, nav.page])
  // Opening the palette, filtering tools or switching between papers should
  // cost the same with an empty competition or thousands of scanned scripts.
  const folded = words(value)
  const people = (scope === 'people' || scope === 'all') && (folded.length >= 2 || /^\d$/.test(folded))
  const exactCode = people ? /(?:^|\s)#(\d+)(?=\s|$)/.exec(value)?.[1] : undefined
  const index = useMemo(() => {
    const scripts = !people
      ? []
      : exactCode
        ? project.scripts.filter((s) => s.studentCode === exactCode)
        : project.scripts
    return buildIndex({ preset: project.preset, scripts }, titles)
  }, [project.scripts, project.preset, people, exactCode])
  const large = project.roster.length > largeRoster
  const all = useMemo(
    () => (people && (!large || exactCode) ? [...index, ...registerIndex(project, exactCode)] : index),
    [index, people, project.roster, exactCode, large]
  )
  const { hits, count } = useMemo(
    () => paletteSearch(all, options, value, scope),
    [all, options, value, scope]
  )
  const highlight = active < hits.length ? active : 0
  const current = hits[highlight]
  useEffect(() => {
    input.current?.focus()
  }, [])
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [highlight, value, scope])
  function open({ destination: d }: SearchItem) {
    close()
    if (d.kind === 'page') go(d.page)
    if (d.kind === 'paper') go('papers', d.id)
    if (d.kind === 'script') go('review', d.id, ['results', 'scan'].includes(nav.page) ? nav.page : undefined)
    if (d.kind === 'manual' || d.kind === 'roster') go('marking', d.id)
    if (d.kind === 'guide') showHelp()
    if (d.kind === 'export') exportProject()
    if (d.kind === 'action') {
      switch (d.action) {
        case 'continue':
          if (last) go(last.page, last.id, last.tab)
          break
        case 'resumeReview':
          if (review?.id) go(review.page, review.id, review.tab)
          break
        case 'resumeMarking':
          if (marking?.id) go(marking.page, marking.id, marking.tab)
          break
        case 'next':
          go(next.page, next.id, next.tab)
          break
        case 'theme':
          if (!changePreferences({ appearance: dark ? 'light' : 'dark' }))
            notify('Theme changed for this session only.', 'info')
          break
        case 'focus':
          toggleFocus()
          break
        case 'home':
          home()
          break
        case 'preset':
          exportPreset()
          break
        case 'table':
          table?.()
          break
      }
    }
  }
  function changeScope(s: SearchScope) {
    choose(s)
    setActive(0)
    input.current?.focus()
  }
  return (
    <Modal title="Search this project" width={664} onClose={close}>
      <div className="finder">
        <div className="find-box">
          <Search size={19} />
          <input
            ref={input}
            type="text"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            maxLength={150}
            role="combobox"
            aria-label="Search tools, papers and scripts"
            aria-expanded="true"
            aria-controls="find-list"
            aria-autocomplete="list"
            aria-activedescendant={current ? 'find-' + highlight : undefined}
            placeholder="Search tools, candidates, #code or a file and page…"
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                if (!hits.length) return
                e.preventDefault()
                setActive((highlight + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
              }
              if (e.key === 'Enter' && current && !e.repeat) {
                e.preventDefault()
                open(current)
              }
            }}
          />
          {!!value && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setValue('')
                setActive(0)
                input.current?.focus()
              }}
            >
              Clear
            </button>
          )}
        </div>
        <div className="split find-meta">
          <div className="find-scopes" role="group" aria-label="Search in">
            {scopes.map(([id, text]) => (
              <button type="button" key={id} aria-pressed={id === scope} onClick={() => changeScope(id)}>
                {text}
              </button>
            ))}
          </div>
          <small aria-live="polite">
            {!value.trim() && scope === 'people'
              ? 'On this device'
              : !value.trim()
                ? count + ' available'
                : count > hits.length
                  ? 'Showing ' + hits.length + ' of ' + count + ' matches'
                  : count + ' ' + (count === 1 ? 'match' : 'matches')}
          </small>
        </div>
        {large && (scope === 'all' || scope === 'people') && (
          <p className="find-tip">
            Use # followed by the full code to include unmarked candidates in this large register.
          </p>
        )}
        <div role="listbox" aria-label="Search results" className="find-list" id="find-list">
          {hits.map((item, i) => {
            const d = item.destination
            const Icon =
              d.kind === 'page'
                ? pageIcons[d.page]
                : d.kind === 'action'
                  ? d.action === 'theme' && dark
                    ? Sun
                    : actionIcons[d.action]
                  : icons[d.kind]
            const key = itemKey(item, keys)
            const chosen = i === highlight
            return (
              <button
                key={i}
                id={'find-' + i}
                type="button"
                className="find-item"
                role="option"
                ref={chosen ? selected : undefined}
                aria-selected={chosen}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => open(item)}
              >
                <span className="find-ico">
                  <Icon size={18} />
                </span>
                <span className="grow">
                  <b className="truncate">{item.title}</b>
                  <small className="truncate" title={item.detail}>
                    {item.detail}
                  </small>
                </span>
                {key && <kbd aria-hidden="true">{key}</kbd>}
                {item.state && (
                  <span className={'pill ' + (item.state === 'pending' ? 'pending' : 'neutral')}>
                    {states[item.state]}
                  </span>
                )}
                {chosen ? <CornerDownLeft size={16} /> : <ArrowUpRight size={16} />}
              </button>
            )
          })}
        </div>
        {!count && (
          <div className="find-empty">
            <SearchX size={26} />
            <b>{!value.trim() && scope === 'people' ? 'Find a candidate' : 'No matches in this project'}</b>
            <small>
              {scope === 'people'
                ? 'Enter a saved name or # followed by a candidate code.'
                : 'Try a tool, a shorter name or a file name followed by page 2.'}
            </small>
          </div>
        )}
        <div className="find-keys">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> Move
          </span>
          <span>
            <kbd>Enter</kbd> Open
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </div>
      </div>
    </Modal>
  )
}

export function ProjectSearch(props: Actions) {
  const [open, show] = useState(false)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.shiftKey ||
        e.altKey ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== 'k'
      )
        return
      e.preventDefault()
      if (e.repeat || document.querySelector('dialog[open]')) return
      show(true)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <>
      <button
        className="find-launcher"
        type="button"
        title="Search this project (Ctrl+K)"
        aria-label="Search this project"
        aria-keyshortcuts="Control+k"
        onClick={() => show(true)}
      >
        <Search size={16} />
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      {open && <SearchDialog close={() => show(false)} {...props} />}
    </>
  )
}
