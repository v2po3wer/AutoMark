import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  FileDown,
  RotateCcw,
  Save,
  TableProperties,
} from 'lucide-react'
import { csv, filename } from '../core/io'
import { Modal, titles, useDesk, type Page, errorText } from '../ui/common'
import { getPreferences } from './preferences'
import {
  initialLayout,
  layoutKey,
  readLayout,
  saveLayout,
  rowsForView,
  moveColumn,
  toggleColumn,
  visibleColumns,
  cleanText,
  tabText,
  excelCell,
  maximumColumns,
  type TableData,
  type TableLayout,
} from './table'
import './table.css'

const excludedPages: Page[] = ['review', 'verification', 'marking']
const columnBlock =
  '[hidden], [aria-hidden="true"], dialog, [data-private], [data-no-copy], [inert], .sr-only, .visually-hidden, .ar-sr, .vfy-sr'
const editing =
  'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=spinbutton],table,[data-private],[data-no-copy]'

function visible(node: HTMLElement) {
  if (!node.getClientRects().length) return false
  const style = getComputedStyle(node)
  return style.visibility === 'visible' && style.opacity !== '0'
}
function candidates(main: HTMLElement | null, page: Page) {
  if (!main || excludedPages.includes(page)) return []
  return Array.from(main.querySelectorAll('table')).filter((t) => {
    const heads = t.tHead?.rows
    return (
      heads?.length === 1 &&
      heads[0].cells.length > 0 &&
      heads[0].cells.length <= maximumColumns &&
      t.tBodies[0]?.rows.length &&
      !t.closest(columnBlock) &&
      !t.querySelector(editing) &&
      visible(t) &&
      !t.querySelector('tbody [rowspan],tbody [colspan],thead [colspan],thead [rowspan]')
    )
  })
}
function cellText(cell: HTMLTableCellElement) {
  if (!visible(cell) || cell.matches(columnBlock)) return ''
  // Include only rendered cell text. Never copy hidden detail rows, form
  // values, aria labels, data attributes or tooltips.
  if (cell.childElementCount) {
    const parts: string[] = []
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      const parent = node.parentElement
      if (!parent || parent.closest(columnBlock + ',svg,script,style,template')) continue
      let element: HTMLElement | null = parent
      while (element && element !== cell && visible(element)) element = element.parentElement
      if (element === cell) parts.push(node.textContent ?? '')
    }
    return cleanText(parts.join(' '))
  }
  return cleanText(cell.innerText)
}
function tableSnapshot(t: HTMLTableElement): TableData {
  const first = t.tHead!.rows[0]
  const indexes = Array.from(first.cells).flatMap((cell, i) =>
    visible(cell) && !cell.matches(columnBlock) ? [i] : []
  )
  const labels = indexes.map((i) => cellText(first.cells[i]))
  const headers = labels.map((text, i) => text || 'Column ' + (indexes[i] + 1))
  const rows: string[][] = []
  const empty = 'Use a table with simple headings and visible text rows.'
  if (!headers.length || first.closest(columnBlock) || !visible(first)) throw new Error(empty)
  const lowMemory = getPreferences().lowMemory
  const maxCells = lowMemory ? 50000 : 150000
  if (t.rows.length * indexes.length > maxCells)
    throw new Error(
      'Filter this table first. The current limit is ' + maxCells.toLocaleString('en-GB') + ' cells.'
    )
  let remaining = lowMemory ? 2_000_000 : 8_000_000
  for (const body of Array.from(t.tBodies)) {
    if (body.closest(columnBlock) || !visible(body)) continue
    for (const row of Array.from(body.rows)) {
      if (row.cells.length !== first.cells.length) throw new Error(empty)
      if (!visible(row) || row.matches(columnBlock)) continue
      const line = indexes.map((i) => cellText(row.cells[i]))
      for (const cell of line) remaining -= cell.length
      if (remaining < 0) throw new Error('Too much text for a snapshot. Filter this table first.')
      if (line.some(Boolean)) rows.push(line)
    }
  }
  if (!rows.length) throw new Error(empty)
  // A trailing indicator or action icon with no visible label and no
  // rendered text does not represent a column of data.
  const columns = labels.flatMap((label, i) => (label || rows.some((row) => row[i]) ? [i] : []))
  if (columns.length !== headers.length)
    return { headers: columns.map((i) => headers[i]), rows: rows.map((row) => columns.map((i) => row[i])) }
  return { headers, rows }
}
type Snapshot = TableData & { label: string; index: number }
function TableDialog({ data, close }: { data: Snapshot; close: () => void }) {
  const { project, nav, save } = useDesk()
  const [layout, change] = useState<TableLayout>(() => initialLayout(data.headers.length))
  const [key, stored] = useState<string>()
  const [ready, setReady] = useState(false)
  const [query, search] = useState('')
  const [start, from] = useState(0)
  const [columns, toggle] = useState(false)
  const [message, tell] = useState('')
  const [manual, copyManually] = useState('')
  const page = nav.page
  const view = useMemo(() => rowsForView(data, layout, query), [data, layout, query])
  const shown = visibleColumns(layout)
  const full = data.headers.length
  const size = Math.min(100, Math.max(10, Math.floor(1800 / shown.length)))
  const custom = layout.hidden.length > 0 || layout.sort !== null || layout.filter !== 'all' || !!query
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    layoutKey(project.id, page, data.index, data.headers)
      .then((k) => {
        if (!live) return
        stored(k)
        change(readLayout(k, data.headers.length))
      })
      .catch(() => {})
      .finally(() => {
        if (live) setReady(true)
      })
    return () => {
      live = false
    }
  }, [data, page, project.id])
  function apply(next: TableLayout) {
    from(0)
    change(next)
    tell('')
    copyManually('')
    scroller.current?.scrollTo(0, 0)
  }
  function order(index: number) {
    apply({ ...layout, sort: index, descending: layout.sort === index && !layout.descending })
  }
  function layoutAction(reset = false) {
    if (reset) {
      apply(initialLayout(full))
      search('')
    }
    if (!key || !saveLayout(key, reset ? null : layout)) {
      tell(
        key
          ? 'Could not save. Check local storage or clear unused layouts in Settings.'
          : 'Saving layouts is unavailable in this session.'
      )
      return
    }
    tell(reset ? 'Default layout restored.' : 'Layout saved here. Search terms stay in this window only.')
  }
  async function copy() {
    const value = tabText(view)
    copyManually('')
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value)
      else throw new Error('Use selection')
      tell('Copied ' + view.rows.length + ' rows to the clipboard.')
    } catch {
      // The Windows app can disable clipboard permissions. A deliberate
      // copy command in the selected native text box still works offline.
      copyManually(value)
      tell('Press Ctrl+C to copy the selected text.')
    }
  }
  async function exportCsv() {
    try {
      const cells = [view.headers, ...view.rows].map((row) =>
        row.map((s) => {
          if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s) && s.length <= 15) return Number(s)
          return excelCell(s)
        })
      )
      if (await save(filename(titles[page] + ' table.csv'), csv(cells)))
        tell('Saved ' + view.rows.length + ' rows.')
    } catch (e) {
      tell(errorText(e))
    }
  }
  const visibleCount = view.rows.length
  return (
    <Modal
      title="Table view"
      width={1130}
      onClose={close}
      actions={
        <>
          <span className="am-table-feedback grow" role="status">
            {message}
          </span>
          <button className="btn" onClick={exportCsv} disabled={!ready || !visibleCount}>
            <FileDown /> Save CSV
          </button>
          <button className="btn primary" onClick={copy} disabled={!ready || !visibleCount}>
            <Copy /> Copy for Excel
          </button>
        </>
      }
    >
      <div className="am-table-tool">
        <div className="split wrap">
          <div className="row gap8">
            <TableProperties className="accent" size={17} />
            <strong>{data.label}</strong>
          </div>
          <small aria-live="polite">
            {visibleCount} of {data.rows.length} rows · {shown.length} of {full} columns
          </small>
        </div>
        <p>
          Snapshot of table rows rendered on this page only. Changes here affect this view and its exports.
          Check for personal details before copying or saving.
        </p>
        {!ready ? (
          <p>Loading layout…</p>
        ) : (
          <>
            <div className="row wrap gap8 am-table-toolbar">
              <input
                type="search"
                className="input"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                placeholder="Filter displayed rows…"
                aria-label="Filter displayed rows"
                maxLength={150}
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  apply(layout)
                }}
              />
              <select
                className="input compact"
                aria-label="Column to filter"
                value={layout.column ?? ''}
                onChange={(e) =>
                  apply({
                    ...layout,
                    column: e.target.value === '' ? null : Number(e.target.value),
                    filter: 'all',
                  })
                }
              >
                <option value="">All visible columns</option>
                {shown.map((i) => (
                  <option key={i} value={i}>
                    {data.headers[i]}
                  </option>
                ))}
              </select>
              {layout.column != null && (
                <select
                  className="input compact"
                  aria-label="Filter by content"
                  value={layout.filter}
                  onChange={(e) => apply({ ...layout, filter: e.target.value as TableLayout['filter'] })}
                >
                  <option value="all">Any value</option>
                  <option value="filled">Has text</option>
                  <option value="blank">Blank</option>
                </select>
              )}
              <button className="btn" aria-expanded={columns} onClick={() => toggle(!columns)}>
                <Columns3 />
                Columns
              </button>
              <button
                className="btn"
                title="Remember the columns, order, sort and blank filter on this device"
                disabled={!key}
                onClick={() => layoutAction()}
              >
                <Save /> Save layout
              </button>
              <button
                className="btn"
                onClick={() => layoutAction(true)}
                title="Remove the saved layout and clear filters"
              >
                <RotateCcw />
                Reset
              </button>
            </div>
            {columns && (
              <div className="am-table-chooser">
                <div className="split wrap">
                  <b>Include and arrange columns</b>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={layout.pinFirst}
                      onChange={(e) => apply({ ...layout, pinFirst: e.target.checked })}
                    />
                    Pin first column
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={layout.fit === 'wrap'}
                      onChange={(e) => apply({ ...layout, fit: e.target.checked ? 'wrap' : 'natural' })}
                    />
                    Wrap long entries
                  </label>
                </div>
                <div className="am-table-order">
                  {layout.order.map((index, i) => (
                    <div className="row gap4" key={index}>
                      <label className="check grow">
                        <input
                          type="checkbox"
                          checked={shown.includes(index)}
                          disabled={shown.length === 1 && shown[0] === index}
                          onChange={() => apply(toggleColumn(layout, index))}
                        />
                        <span className="truncate" title={data.headers[index]}>
                          {i + 1}. {data.headers[index]}
                        </span>
                      </label>
                      <button
                        className="icon-btn"
                        aria-label={'Move ' + data.headers[index] + ' earlier'}
                        disabled={i === 0}
                        onClick={() => apply(moveColumn(layout, i, -1))}
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        className="icon-btn"
                        aria-label={'Move ' + data.headers[index] + ' later'}
                        disabled={i === full - 1}
                        onClick={() => apply(moveColumn(layout, i, 1))}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div
              className={'am-table-preview ' + layout.fit + (layout.pinFirst ? ' am-table-pinned' : '')}
              ref={scroller}
              tabIndex={0}
              role="region"
              aria-label="Preview of the table export"
            >
              <table className="table" aria-label={data.label}>
                <thead>
                  <tr>
                    {view.headers.map((h, i) => {
                      const selected = layout.sort === shown[i]
                      const Icon = selected ? (layout.descending ? ArrowDown : ArrowUp) : ArrowUpDown
                      return (
                        <th
                          scope="col"
                          key={shown[i]}
                          aria-sort={!selected ? undefined : layout.descending ? 'descending' : 'ascending'}
                        >
                          <button onClick={() => order(shown[i])} title={'Sort by ' + h}>
                            {h}
                            <Icon size={14} />
                          </button>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {view.rows.slice(start, start + size).map((r, i) => (
                    <tr key={i}>
                      {r.map((s, j) => (
                        <td key={shown[j]} dir="auto">
                          {s}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visibleCount && <p className="padded">No matching rows. Change the filter or search term.</p>}
            </div>
            <div className="split wrap">
              <small>
                {custom ? 'Filtered or sorted view. ' : ''}Copy and CSV include all {visibleCount} matching
                rows in this snapshot.
              </small>
              {visibleCount > size && (
                <div className="row gap8">
                  <button
                    className="btn small"
                    aria-label="Previous preview page"
                    disabled={!start}
                    onClick={() => {
                      from(start - size)
                      scroller.current?.scrollTo(0, 0)
                    }}
                  >
                    <ChevronLeft />
                  </button>
                  <small>
                    {start + 1}–{Math.min(start + size, visibleCount)}
                  </small>
                  <button
                    className="btn small"
                    aria-label="Next preview page"
                    disabled={start + size >= visibleCount}
                    onClick={() => {
                      from(start + size)
                      scroller.current?.scrollTo(0, 0)
                    }}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
            </div>
            {manual && (
              <label className="field">
                <span>
                  <Check size={15} /> Press Ctrl+C, then paste into Excel.
                </span>
                <textarea
                  className="input"
                  aria-label="Text to copy"
                  spellCheck={false}
                  value={manual}
                  readOnly
                  rows={3}
                  ref={(el) => {
                    if (el) {
                      el.focus()
                      el.select()
                    }
                  }}
                />
              </label>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

/** Observe structural changes only. Cell text is read on an explicit request
 * and never tracked or indexed by a background observer. */
export function useTableView(main: RefObject<HTMLElement | null>, page: Page) {
  const { notify } = useDesk()
  const [available, enable] = useState(false)
  const [current, display] = useState<Snapshot>()
  const [options, choose] = useState<HTMLTableElement[]>()
  useLayoutEffect(() => {
    display(undefined)
    choose(undefined)
    const body = main.current
    if (!body || excludedPages.includes(page)) {
      enable(false)
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      enable(candidates(body, page).length > 0)
    }
    const defer = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new MutationObserver(defer)
    observer.observe(body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden'],
    })
    window.addEventListener('resize', defer)
    defer()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', defer)
    }
  }, [page, main])
  function label(t: HTMLTableElement, i: number) {
    return cleanText(
      t.caption?.innerText || t.getAttribute('aria-label') || titles[page] + ' · Table ' + (i + 1)
    ).slice(0, 95)
  }
  const open = useCallback(
    (t: HTMLTableElement) => {
      choose(undefined)
      const index = candidates(main.current, page).indexOf(t)
      if (index < 0) {
        notify('The table changed. Open the table view again.', 'info')
        return
      }
      try {
        display({ ...tableSnapshot(t), label: label(t, index), index })
      } catch (e) {
        notify(errorText(e), 'info')
      }
    },
    [main, page, notify]
  )
  const show = useCallback(() => {
    const tables = candidates(main.current, page)
    if (tables.length > 1) choose(tables)
    else if (tables.length) open(tables[0])
    else notify('Open a read-only table first.', 'info')
  }, [main, page, open, notify])
  function menu(e: MouseEvent<HTMLElement>) {
    if (
      e.defaultPrevented ||
      e.shiftKey ||
      !(e.target instanceof Element) ||
      window.getSelection()?.toString() ||
      e.target.closest('a,button,input,textarea,select,[contenteditable],dialog')
    )
      return
    const t = e.target.closest('table')
    if (t && candidates(main.current, page).includes(t)) {
      e.preventDefault()
      open(t)
    }
  }
  const dialog = current ? (
    <TableDialog data={current} close={() => display(undefined)} />
  ) : options ? (
    <Modal title="Choose a table" onClose={() => choose(undefined)}>
      <div className="stack tight">
        <p>Choose a read-only table on this page.</p>
        {options.map((t, i) => (
          <button key={i} className="btn" onClick={() => open(t)}>
            {label(t, i)} · {t.tBodies[0]?.rows.length} rows
          </button>
        ))}
      </div>
    </Modal>
  ) : null
  return { available, show, menu, dialog }
}
