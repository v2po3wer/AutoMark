import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent as KeyPress,
} from 'react'
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudOff,
  FileDown,
  FolderOpen,
  LoaderCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  TableProperties,
  CircleAlert,
} from 'lucide-react'
import { edition } from '../data/edition'
import { ImportIndicator } from '../imports/ImportHost'
import { LibrarySpaceWarning } from '../recovery/Space'
import { SaveError } from '../workspace/SaveError'
import { ProjectSearch } from '../workspace/ProjectSearch'
import { continuation, rememberPage, nextAction } from '../settings/continuation'
import { navGroups, pageIcons } from '../settings/navigation'
import { initialisePreferences, matchShortcut, shortcut, usePreferences } from '../settings/preferences'
import { useTableView } from '../settings/TableView'
import { Brand, titles, useDesk, type Page } from './common'
import '../settings/shell.css'
import '../settings/legacy.css'

const disposePreferences = initialisePreferences()
if (import.meta.hot && disposePreferences) import.meta.hot.dispose(disposePreferences)

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1030px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1030px)')
    const update = () => setNarrow(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return narrow
}

function arrowNavigation(e: KeyPress<HTMLElement>) {
  if (
    e.defaultPrevented ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    e.nativeEvent.isComposing ||
    !(e.target instanceof HTMLButtonElement)
  )
    return
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const current = buttons.indexOf(e.target)
  if (current < 0) return
  e.preventDefault()
  e.stopPropagation()
  const index =
    e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : current + (e.key === 'ArrowDown' ? 1 : -1)
  buttons[Math.min(buttons.length - 1, Math.max(0, index))]?.focus()
}

/* Short windows and large-control mode can hide entire groups below the
   fold. Provide an explicit route there even on a mouse without a wheel. */
function ScrollTools({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  const [direction, setDirection] = useState<'more' | 'start'>()
  const overflow = direction !== undefined
  useLayoutEffect(() => {
    const el = list.current!
    const frame = el.parentElement!
    const measure = () => {
      const needed = el.scrollHeight > frame.clientHeight + 1
      const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 2
      setDirection(!needed ? undefined : atEnd ? 'start' : 'more')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(el)
    observer.observe(el.firstElementChild!)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [])
  useLayoutEffect(() => {
    list.current
      ?.querySelector<HTMLButtonElement>('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [overflow])
  const title = direction === 'more' ? 'Show more tools' : 'Back to first tool'
  function advance() {
    const el = list.current!
    if (direction === 'start') el.scrollTop = 0
    else el.scrollTop += Math.max(30, el.clientHeight - 50)
  }
  return (
    <div className="am-nav-frame">
      <div className="am-nav-list" id="am-tools" ref={list}>
        <div>{children}</div>
      </div>
      {overflow && (
        <button
          type="button"
          aria-controls="am-tools"
          className="am-more-tools"
          aria-label={title}
          title={title}
          onClick={advance}
        >
          {direction === 'more' ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          <span>{title}</span>
        </button>
      )}
    </div>
  )
}
function SaveStatus({ state, unsaved }: { state: string; unsaved: boolean }) {
  const error = state === 'error'
  const Icon = error ? CloudOff : unsaved ? CircleAlert : state === 'saving' ? LoaderCircle : CheckCircle2
  const text = error
    ? 'Save failed'
    : unsaved
      ? 'Unapplied edits'
      : state === 'saving'
        ? 'Saving…'
        : 'Saved locally'
  return (
    <span
      role="status"
      aria-atomic="true"
      className={
        'save-label ' +
        (error ? 'error' : unsaved ? 'am-changed' : state === 'saving' ? 'am-saving' : 'am-saved')
      }
    >
      <Icon className={Icon === LoaderCircle ? 'spin' : undefined} aria-hidden="true" />
      {text}
    </span>
  )
}

export function Shell({
  children,
  home,
  state,
  unsaved,
}: {
  children: ReactNode
  home: () => void
  state: string
  unsaved: boolean
}) {
  const { project, nav: where, go, pending, results, exportProject, showHelp, notify } = useDesk()
  const label = project.name
  const { rail, keys } = usePreferences()
  const [focus, setFocus] = useState(false)
  const narrow = useNarrow()
  const [override, overrideRail] = useState<boolean>()
  const collapsed = override ?? (rail === 'icons' || (rail === 'auto' && narrow))
  const main = useRef<HTMLElement>(null)
  const nav = useRef<HTMLElement>(null)
  const toggleFocus = useCallback(() => setFocus((value) => !value), [])
  const { available, show, menu, dialog } = useTableView(main, where.page)
  useEffect(() => {
    overrideRail(undefined)
  }, [rail, narrow])
  useEffect(() => {
    rememberPage(project.id, where.page)
  }, [project.id, where.page])
  useLayoutEffect(() => {
    nav.current
      ?.querySelector<HTMLButtonElement>('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [where.page, collapsed, focus])
  const last = useRef(where.page)
  useLayoutEffect(() => {
    if (
      last.current !== where.page &&
      !document.querySelector('dialog[open]') &&
      (document.activeElement === document.body || document.activeElement?.closest('.sidebar, .bar'))
    ) {
      main.current?.focus({ preventScroll: true })
    }
    last.current = where.page
  }, [where.page])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const action = matchShortcut(keys, e)
      if (!action || document.querySelector('dialog[open]')) return
      if (
        (e.target as HTMLElement | null)?.closest?.(
          'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]'
        )
      )
        return
      e.preventDefault()
      if (action === 'focus') return toggleFocus()
      if (action === 'table') {
        if (available) show()
        else notify('Open a read-only table first.', 'info')
        return
      }
      if (action === 'resume') {
        const step = continuation(project) ?? nextAction(project, pending, results.length)
        go(step.page, step.id, step.tab)
        return
      }
      go(action)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [keys, toggleFocus, go, notify, project, pending, results.length, show, available])

  function navButton(page: Page) {
    const Icon = pageIcons[page]
    const selected = where.page === page
    const key =
      page === 'overview' || page === 'marking' || page === 'scan' || page === 'settings'
        ? shortcut(keys, page)
        : undefined
    const hint =
      page === 'review' && pending
        ? pending + ' to review'
        : page === 'awards' && project.confirmed
          ? 'Results confirmed'
          : ''
    return (
      <button
        key={page}
        type="button"
        className={'nav-link ' + (selected ? 'active' : '')}
        title={[titles[page], hint, key].filter(Boolean).join(' · ')}
        aria-label={titles[page]}
        aria-description={hint || undefined}
        aria-keyshortcuts={key}
        aria-current={selected ? 'page' : undefined}
        onClick={() => go(page)}
      >
        <Icon size={17} aria-hidden="true" />
        <span className="grow">{titles[page]}</span>
        {page === 'review' && !!pending && (
          <span className="badge" aria-hidden="true">
            {pending}
          </span>
        )}
        {page === 'awards' && project.confirmed && <CheckCircle2 size={15} aria-hidden="true" />}
      </button>
    )
  }
  const focusText = focus ? 'Leave focus mode' : 'Enter focus mode'
  const railText = collapsed ? 'Expand navigation' : 'Collapse navigation'
  const tableTitle = 'Table view'
  return (
    <div
      className={'shell am-shell' + (collapsed ? ' shell-collapsed' : '') + (focus ? ' shell-focused' : '')}
    >
      <button type="button" className="am-skip" onClick={() => main.current?.focus()}>
        Skip to content
      </button>
      {!focus && (
        <aside className="sidebar" id="am-sidebar">
          <button
            className={'brand-link' + (edition.brand.length > 13 ? ' am-long-brand' : '')}
            onClick={home}
            aria-label="All projects"
            title="All projects"
          >
            <Brand />
          </button>
          <button
            className="switcher"
            onClick={home}
            title={'Open another project · ' + label}
            aria-label={'Open another project · ' + label}
          >
            <span className="fold">
              <FolderOpen size={17} />
            </span>
            <span className="grow">
              <strong>{label}</strong>
              <small>
                {project.sample ? edition.sample + ' project' : project.preset.season || 'Local project'}
              </small>
            </span>
            <ChevronDown size={14} />
          </button>
          <div className="shell-import-slot">
            <ImportIndicator />
          </div>
          <nav aria-label="Project" ref={nav} onKeyDown={arrowNavigation}>
            <ScrollTools>
              {navButton('overview')}
              {navGroups.map((group) => (
                <div role="group" key={group.name} className="am-nav-group" aria-label={group.name}>
                  <div className="nav-heading" aria-hidden="true">
                    {group.name}
                  </div>
                  {group.pages.map(navButton)}
                </div>
              ))}
            </ScrollTools>
            <div className="side-bottom">
              {navButton('recovery')}
              <div className="am-side-tools">
                {navButton('settings')}
                <button
                  type="button"
                  className="nav-link"
                  aria-label="Quick guide"
                  aria-keyshortcuts="?"
                  title="Quick guide (?)"
                  onClick={showHelp}
                >
                  <BookOpen size={17} />
                  <span className="grow">Quick guide</span>
                </button>
              </div>
            </div>
          </nav>
        </aside>
      )}
      <div className="canvas" id="canvas">
        <header className="bar">
          <div className="breadcrumbs">
            {!focus && (
              <button
                type="button"
                className="icon-btn am-toggle-rail"
                onClick={() => overrideRail(!collapsed)}
                aria-label={railText}
                title={railText}
                aria-controls="am-sidebar"
                aria-expanded={!collapsed}
              >
                {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              </button>
            )}
            <button className="am-all" onClick={home}>
              Projects
            </button>
            <ChevronRight className="am-all" />
            <button className="am-project" title={label} onClick={() => go('overview')}>
              {label}
            </button>
            <ChevronRight className="am-divider" />
            <b>{titles[where.page]}</b>
          </div>
          <div className="am-bar-actions">
            {focus && (
              <span className="am-focus-import">
                <ImportIndicator />
              </span>
            )}
            <SaveStatus state={state} unsaved={unsaved} />
            <ProjectSearch
              home={home}
              focus={focus}
              toggleFocus={toggleFocus}
              table={available ? show : undefined}
            />
            {available && (
              <button
                type="button"
                className="icon-btn am-table-open"
                aria-label={tableTitle}
                title={[tableTitle, shortcut(keys, 'table')].filter(Boolean).join(' · ')}
                aria-keyshortcuts={shortcut(keys, 'table')}
                onClick={show}
              >
                <TableProperties />
              </button>
            )}
            <button
              type="button"
              className={'icon-btn am-focus-toggle' + (focus ? ' current' : '')}
              aria-label={focusText}
              aria-pressed={focus}
              onClick={toggleFocus}
              aria-keyshortcuts={shortcut(keys, 'focus')}
              title={[focusText, shortcut(keys, 'focus')].filter(Boolean).join(' · ')}
            >
              {focus ? <Minimize2 /> : <Maximize2 />}
            </button>
            <button
              className="btn small am-export"
              type="button"
              aria-label="Export project"
              onClick={exportProject}
              title="Export a complete copy (Ctrl+S)"
              aria-keyshortcuts="Control+s"
            >
              <FileDown />
              <span>Export project</span>
            </button>
          </div>
        </header>
        <main
          className={'content content-' + where.page}
          key={where.page}
          aria-label={titles[where.page]}
          tabIndex={-1}
          ref={main}
          onContextMenu={menu}
        >
          <SaveError />
          <LibrarySpaceWarning />
          {children}
        </main>
      </div>
      {dialog}
    </div>
  )
}
