import { useState, useMemo, useEffect, useRef } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, ZoomIn, UsersRound } from 'lucide-react'
import { amendName, editableName } from './proofEdit'
import { layout } from '../scan/layout'
import { SearchBox, useDesk } from '../ui/common'
import { ScanInspector } from '../review/ScanInspector'
import { Crop } from './Crop'
import {
  nameProof,
  proofList,
  returningView,
  type ProofFilter,
  type ProofOrder,
  type ProofRow,
} from './proof'
import './proof.css'

const size = 8

export function ProofreadNames() {
  const { project, results, pending, go, nav, current, update, notify, saveFailed } = useDesk()
  const rows = useMemo(() => nameProof(results, project.roster), [results, project.roster])
  const [initial] = useState(() => returningView(rows, nav.id, nav.proof))
  const [query, search] = useState(initial.query)
  const [paperId, choose] = useState(initial.paper)
  const [filter, show] = useState<ProofFilter>(initial.filter)
  const [order, sort] = useState<ProofOrder>(initial.order)
  const [inspect, enlarge] = useState<ProofRow>()
  const [focus, highlight] = useState(nav.tab === 'proof' ? nav.id : undefined)
  const top = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLElement>(null)
  // Keep the selected order fixed while typing, even when a spelling
  // correction would move a row or remove it from the active filter.
  const [grid, freeze] = useState<string[]>()
  const [target, focusCell] = useState<string>()
  const [message, tell] = useState('')
  const cells = useRef(new Map<string, HTMLInputElement>())
  const filtered = useMemo(
    () => proofList(rows, filter, paperId, query, order),
    [rows, filter, paperId, query, order]
  )
  const list = useMemo(() => {
    if (!grid) return filtered
    const byId = new Map(rows.map((row) => [row.result.script.id, row]))
    return grid.flatMap((id) => byId.get(id) ?? [])
  }, [rows, grid, filtered])
  const [page, turn] = useState(() => {
    const index = list.findIndex((r) => r.result.script.id === focus)
    return index < 0 ? (initial.page ?? 0) : Math.floor(index / size)
  })
  const position = Math.min(page, Math.max(0, Math.ceil(list.length / size) - 1))
  const offset = position * size
  const visible = list.slice(offset, offset + size)
  const areas = useMemo(
    () => new Map(project.preset.papers.map((p) => [p.id, layout(p).fields])),
    [project.preset.papers]
  )
  const repeats = rows.filter((r) => r.repeat).length
  const missing = rows.filter((r) => !r.saved).length
  const recipients = rows.filter((r) => r.recipient).length
  const differences = rows.filter((r) => r.different).length
  const manual = rows.filter((r) => !r.registered).length
  function areaFor(row?: ProofRow) {
    // When the corner markers could not be located, the image may still
    // be rotated or cropped. A fixed rectangle could show unrelated marks.
    if (!row?.field || row.result.script.issues.some((issue) => issue.kind === 'registration')) return
    return areas.get(row.result.paper.id)?.[row.field.id]
  }
  const inspectedArea = areaFor(inspect)
  const editable = useMemo(() => list.filter(editableName), [list])
  function jump(row: ProofRow) {
    const i = list.indexOf(row)
    turn(Math.floor(i / size))
    focusCell(row.result.script.id)
  }
  useEffect(() => {
    if (!target) return
    const input = cells.current.get(target)
    input?.focus({ preventScroll: true })
    input?.select()
    input?.scrollIntoView({ block: 'nearest' })
    focusCell(undefined)
  }, [target, position])
  function commit(row: ProofRow, input: HTMLInputElement, blur = false) {
    if (input.value === input.defaultValue) return true
    try {
      if (saveFailed) throw new Error('Retry the local save before changing names.')
      const script = row.result.script
      const scripts = amendName(current(), script, input.value)
      const value = input.value.trim().replace(/\s+/gu, ' ')
      if (value !== row.saved) {
        update({ scripts }, 'Corrected name on ' + script.source + ', page ' + script.page + '.')
        if (current().scripts !== scripts) throw new Error('The script changed. Check the latest spelling.')
        tell('Updated page ' + script.page + ' · ' + script.source)
      }
      input.value = input.defaultValue = value
      return true
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Check this spelling.'
      tell(reason)
      if (blur) {
        input.value = input.defaultValue
        notify('Name unchanged. ' + reason, 'error')
      } else input.select()
      return false
    }
  }
  useEffect(() => {
    if (!focus || !active.current) return
    const frame = requestAnimationFrame(() => {
      active.current?.focus({ preventScroll: true })
      active.current?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [focus])
  function first() {
    highlight(undefined)
    turn(0)
  }
  function move(by: number) {
    highlight(undefined)
    turn(position + by)
    top.current?.scrollIntoView({ block: 'start' })
  }
  function pager() {
    return (
      <div className="row gap8">
        <small aria-live="polite">
          {!list.length ? 'No matches' : offset + 1 + '–' + (offset + visible.length) + ' of ' + list.length}
        </small>
        {list.length > size && (
          <>
            <button
              className="icon-btn"
              type="button"
              aria-label="Previous names"
              title="Previous names"
              disabled={!position}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon-btn"
              type="button"
              aria-label="Next names"
              title="Next names"
              disabled={offset + size >= list.length}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
      </div>
    )
  }
  return (
    <div className="card name-proof" ref={top}>
      <div className="card-top split wrap">
        <h2>Check names before printing</h2>
        <div className="actions wrap">
          {grid ? (
            <button
              className="btn small primary"
              onClick={() => {
                freeze(undefined)
                tell('')
                first()
              }}
            >
              Done editing
            </button>
          ) : (
            <button
              type="button"
              className="btn small primary"
              disabled={!editable.length || saveFailed}
              onClick={() => {
                highlight(undefined)
                freeze(list.map((row) => row.result.script.id))
                jump(list.slice(offset).find(editableName) ?? editable[0])
              }}
            >
              Edit names
            </button>
          )}
          {pager()}
        </div>
      </div>
      <div className="proof-tools stack tight">
        <p>
          {grid
            ? 'Enter or Tab saves and advances. Hold Shift to go back. Escape cancels the current change. Leaving a cell saves its spelling.'
            : 'Choose Edit names to correct spellings beside the scans. Use Review for linked names and contact details.'}{' '}
          {pending > 0 && 'Only scored scripts appear here.'}{' '}
          {project.confirmed && 'Editing a script will reopen the results.'}
        </p>
        {grid ? (
          <small role="status">
            {message || 'Order fixed while editing · ' + editable.length + ' editable names'}
          </small>
        ) : (
          <div className="actions wrap">
            <SearchBox
              value={query}
              onChange={(v) => {
                search(v)
                first()
              }}
              placeholder="Name, code or PDF"
            />
            <select
              className="input compact"
              aria-label="Choose names to check"
              value={filter}
              onChange={(e) => {
                show(e.target.value as ProofFilter)
                first()
              }}
            >
              <option value="all">All results ({rows.length})</option>
              <option value="recipients">Awards or invites ({recipients})</option>
              <option value="repeat">Repeated names ({repeats})</option>
              <option value="missing">Missing names ({missing})</option>
              <option value="auto">
                Auto-accepted ({rows.filter((r) => r.result.script.autoName).length})
              </option>
              <option value="uncertain">
                Uncertain readings ({rows.filter((r) => r.result.script.autoName === 'uncertain').length})
              </option>
              <option value="typed">Without a register name ({manual})</option>
              <option value="different">Differs from register ({differences})</option>
            </select>
            <select
              className="input compact"
              aria-label="Choose paper for names"
              value={paperId}
              onChange={(e) => {
                choose(e.target.value)
                first()
              }}
            >
              <option value="">All papers</option>
              {project.preset.papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code}
                </option>
              ))}
            </select>
            <select
              className="input compact"
              aria-label="Sort names"
              value={order}
              onChange={(e) => {
                sort(e.target.value as ProofOrder)
                first()
              }}
            >
              <option value="name">Name A–Z</option>
              <option value="paper">Paper, then name</option>
              <option value="source">PDF, then page</option>
            </select>
          </div>
        )}
        {repeats > 0 && (
          <small className="row gap8">
            <UsersRound size={15} />
            Names may repeat across papers or belong to different pupils. Check the scans and printed codes.
          </small>
        )}
      </div>
      {!visible.length && (
        <div className="empty">
          <h3>{!rows.length ? 'No scored scripts yet' : 'No names match these filters'}</h3>
          {!rows.length ? (
            <button className="link" onClick={() => go(pending ? 'review' : 'scan')}>
              {pending ? 'Review scripts' : 'Open scan inbox'}
            </button>
          ) : (
            <button
              className="link"
              onClick={() => {
                show('all')
                choose('')
                search('')
                first()
              }}
            >
              Reset filters
            </button>
          )}
        </div>
      )}
      {visible.map((row) => {
        const {
          result: { script, paper, student, certificate, invites },
          registered,
          saved,
          repeat,
          different,
        } = row
        const area = areaFor(row)
        const identity = student + ', ' + paper.code + ', ' + script.source + ', page ' + script.page
        const selected = focus === script.id
        const awards = [certificate?.label, ...invites.map((i) => i.label)].filter(Boolean).join(' · ')
        return (
          <article
            className={'proof-row' + (selected ? ' proof-focus' : '')}
            key={script.id}
            ref={selected ? active : undefined}
            tabIndex={selected ? -1 : undefined}
          >
            <div className="stack tight">
              <small className="row gap8 wrap">
                <b>{paper.code}</b>
                {script.studentCode && <span>#{script.studentCode}</span>}
                {script.autoName && (
                  <span className={'pill ' + (script.autoName === 'uncertain' ? 'pending' : 'neutral')}>
                    {script.autoName === 'uncertain' ? 'Uncertain reading' : 'Auto-accepted'}
                  </span>
                )}
                {repeat && <span className="pill pending">Repeated</span>}
                {!saved && <span className="pill pending">No name</span>}
              </small>
              {grid && editableName(row) ? (
                <input
                  className="input proof-cell"
                  defaultValue={saved}
                  ref={(el) => {
                    if (el) cells.current.set(script.id, el)
                    else cells.current.delete(script.id)
                  }}
                  aria-label={'Name on ' + paper.code + ', ' + script.source + ', page ' + script.page}
                  readOnly={saveFailed}
                  maxLength={100}
                  autoComplete="off"
                  spellCheck={false}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={(e) => commit(row, e.currentTarget, true)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
                    const input = e.currentTarget
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      input.value = input.defaultValue
                      input.select()
                      tell('Change cancelled.')
                      return
                    }
                    if (!['Enter', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
                    const backwards = e.shiftKey || e.key === 'ArrowUp'
                    const next = editable[editable.indexOf(row) + (backwards ? -1 : 1)]
                    if (e.repeat) {
                      e.preventDefault()
                      return
                    }
                    if (!commit(row, input)) {
                      e.preventDefault()
                      return
                    }
                    if (!next && e.key === 'Tab') return
                    e.preventDefault()
                    if (next) jump(next)
                    else {
                      input.select()
                      tell(
                        backwards
                          ? 'First editable name.'
                          : 'End of list. Choose Done editing to refresh the order.'
                      )
                    }
                  }}
                />
              ) : (
                <strong>{student}</strong>
              )}
              {(different || (!saved && registered)) && (
                <small className="gold">Register shows {registered}</small>
              )}
              <small>
                {saved
                  ? different
                    ? 'Check spelling'
                    : registered
                      ? 'Register name'
                      : 'Recorded on script'
                  : 'Placeholder on report'}
                {awards && (
                  <>
                    {' '}
                    · <span className="accent">{awards}</span>
                  </>
                )}
              </small>
            </div>
            <div>
              {script.manual ? (
                <span className="pill neutral">Manual entry</span>
              ) : (
                <button
                  type="button"
                  className="proof-original"
                  onClick={() => enlarge(row)}
                  aria-label={'Enlarge original for ' + identity}
                  title="Open the original scan"
                >
                  {area ? <Crop image={script.image} area={area} /> : <span>View full sheet</span>}
                  <ZoomIn size={16} />
                </button>
              )}
              <small className="truncate" title={script.source}>
                Page {script.page} · {script.source}
              </small>
            </div>
            <button
              className="btn small"
              onClick={() =>
                go(script.manual ? 'marking' : 'review', script.id, 'proof', {
                  query,
                  paper: paperId,
                  filter,
                  order,
                  page: position,
                })
              }
              aria-label={'Review script for ' + identity}
            >
              Review <ArrowUpRight />
            </button>
          </article>
        )
      })}
      {list.length > size && (
        <div className="card-bottom">
          <small>Showing scored scripts only</small>
          {pager()}
        </div>
      )}
      {inspect && (
        <ScanInspector
          script={inspect.result.script}
          area={inspectedArea}
          caption="name"
          detail={!!inspectedArea}
          close={() => enlarge(undefined)}
        />
      )}
    </div>
  )
}
