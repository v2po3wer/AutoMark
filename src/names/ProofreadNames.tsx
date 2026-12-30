import { proofPrefix } from '../workspace/history'
import { repeatedGroups } from './groups'
import { CompareButton, CompareNames } from './CompareNames'
import {
  reviewSteps,
  nextStepInReview,
  remainingChecks,
  selectBox,
  type CheckStep,
  type CheckBox,
} from './boxReview'
import { savedReading } from '../handwriting/saved'
import { nameOptions } from '../handwriting/capitalise'
import { boxChoices, boxLabels, selectDoubtful } from './boxReview'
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
  const { project, results, pending, go, nav, current, update, notify, saveFailed, history, restore } =
    useDesk()
  const rows = useMemo(() => nameProof(results, project.roster), [results, project.roster])
  const [initial] = useState(() => returningView(rows, nav.id, nav.proof))
  const [query, search] = useState(initial.query)
  const [paperId, choose] = useState(initial.paper)
  const [filter, show] = useState<ProofFilter>(initial.filter)
  const [order, sort] = useState<ProofOrder>(initial.order)
  const [inspect, enlarge] = useState<ProofRow>()
  const [compare, showCompare] = useState<string>()
  const [pinned, pin] = useState(true)
  const [activeId, setActive] = useState<string>()
  const cursor = useRef<CheckStep | undefined>(undefined)
  const requested = useRef<CheckBox | undefined>(undefined)
  const undoId = useRef<string | undefined>(undefined)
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
  const groups = useMemo(
    () =>
      repeatedGroups(
        rows
          .filter((r) => r.repeat)
          .map((r) => ({ script: r.result.script, paper: r.result.paper, name: r.saved }))
      ),
    [rows]
  )
  const match = compare && rows.find((r) => r.result.script.id === compare)
  const similar = match ? groups.get(match.key)?.filter((r) => r.script.id !== compare) : undefined
  const suggestions = useMemo(() => {
    const map = new Map<string, ReturnType<typeof savedReading>>()
    for (const {
      result: { script, paper },
      registered,
    } of rows) {
      if (script.autoName && !registered)
        map.set(script.id, savedReading(project.nameReadings, script, paper))
    }
    return map
  }, [rows, project.nameReadings])
  const steps = useMemo(
    () =>
      editable.flatMap(({ result: { script: s } }) =>
        s.autoName === 'uncertain' ? reviewSteps(s.id, suggestions.get(s.id), true) : []
      ),
    [editable, suggestions]
  )
  const activeRow = visible.find((r) => r.result.script.id === activeId)
  const activeArea = areaFor(activeRow)
  const correction = history.peek('undo')?.proofId
  function undoCorrection() {
    if (!correction || saveFailed) return
    const input = activeId && cells.current.get(activeId)
    if (input && input.value !== input.defaultValue) {
      tell('Save this spelling or press Escape before undoing a previous correction.')
      input.focus()
      return
    }
    const before = current()
    restore('undo')
    if (current() === before) return
    const row = list.find((r) => r.result.script.id === correction)
    if (grid && row) {
      undoId.current = correction
      jump(row)
    }
    tell('Previous spelling and review status restored.')
  }
  function nextUncertain(back = false) {
    const ids = editable.map((r) => r.result.script.id)
    const step = nextStepInReview(
      back ? steps.slice().reverse() : steps,
      back ? ids.reverse() : ids,
      cursor.current
    )
    if (!step) return
    const row = editable.find((r) => r.result.script.id === step.id)!
    const last = activeId && cells.current.get(activeId)
    if (last && activeRow && step.id !== activeId && !commit(activeRow, last)) return
    if (!grid) freeze(list.map((r) => r.result.script.id))
    jump(row, step.box)
  }
  function jump(row: ProofRow, box?: CheckBox) {
    requested.current = box
    const i = list.indexOf(row)
    turn(Math.floor(i / size))
    focusCell(row.result.script.id)
  }
  useEffect(() => {
    if (!target) return
    const input = cells.current.get(target)
    const row = list.find((r) => r.result.script.id === target)
    if (input && row) {
      const box = requested.current ?? reviewSteps(target, suggestions.get(target))[0]?.box ?? -1
      requested.current = undefined
      if (undoId.current === target) {
        input.value = input.defaultValue = row.saved
        undoId.current = undefined
      }
      input.focus({ preventScroll: true })
      cursor.current = { id: target, box }
      setActive(target)
      selectBox(input, suggestions.get(target), box)
      input.scrollIntoView({ block: 'center' })
    }
    focusCell(undefined)
  }, [target, position])
  function commit(row: ProofRow, input: HTMLInputElement, blur = false, accept = false) {
    const checked = accept && row.result.script.autoName === 'uncertain'
    if (input.value === input.defaultValue && !checked) return true
    try {
      if (saveFailed) throw new Error('Retry the local save before changing names.')
      const script = row.result.script
      const scripts = amendName(current(), script, input.value)
      const value = input.value.trim().replace(/\s+/gu, ' ')
      if (value !== row.saved || checked) {
        update(
          { scripts },
          proofPrefix +
            (checked && value === row.saved ? 'Checked name on ' : 'Corrected name on ') +
            script.source +
            ', page ' +
            script.page +
            '.',
          value !== row.saved
        )
        if (current().scripts !== scripts) throw new Error('The script changed. Check the latest spelling.')
        tell(
          (checked && value === row.saved ? 'Checked page ' : 'Updated page ') +
            script.page +
            ' · ' +
            script.source
        )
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
    cursor.current = undefined
    if (grid) {
      const start = (position + by) * size
      const next = list.slice(start, start + size).find(editableName)
      if (next) {
        jump(next)
        return
      }
    }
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
    <div
      className="card name-proof"
      ref={top}
      onKeyDown={(e) => {
        if (
          e.key === 'F8' &&
          !e.nativeEvent.isComposing &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          !inspect &&
          !match &&
          steps.length &&
          !saveFailed
        ) {
          e.preventDefault()
          if (!e.repeat) nextUncertain()
        }
      }}
    >
      <div className="card-top split wrap">
        <h2>Check names before printing</h2>
        <div className="actions wrap">
          {grid ? (
            <button
              className="btn small primary"
              onClick={() => {
                freeze(undefined)
                setActive(undefined)
                cursor.current = undefined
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
            ? 'Enter confirms the whole name. Tab saves edits. Shift goes back. ↑ and ↓ visit uncertain boxes. Escape cancels typing.'
            : 'Choose Edit names to correct spellings beside the scans. Use Review for linked names and contact details.'}{' '}
          {pending > 0 && 'Only scored scripts appear here.'}{' '}
          {project.confirmed && 'Editing a script will reopen the results.'}
        </p>
        {grid ? (
          <small role="status">{'Order fixed while editing · ' + editable.length + ' editable names'}</small>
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
      {(grid || steps.length > 0 || correction) && (
        <div className={'proof-station' + (grid && pinned ? ' is-pinned' : '')}>
          <div className="split wrap">
            <div className="stack tight">
              <b aria-live="polite">
                {steps.length ? remainingChecks(steps) : 'No uncertain spellings in this list'}
              </b>
              {grid && activeRow && (
                <small className="truncate">
                  {activeRow.result.paper.code} · {activeRow.result.script.source} · Page{' '}
                  {activeRow.result.script.page}
                </small>
              )}
            </div>
            <div className="actions wrap">
              {grid && (
                <button
                  className="btn small"
                  type="button"
                  aria-pressed={pinned}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pin(!pinned)}
                >
                  {pinned ? 'Unpin scan' : 'Pin scan'}
                </button>
              )}
              {(grid || correction) && (
                <button
                  type="button"
                  className="btn small"
                  onMouseDown={(e) => e.preventDefault()}
                  disabled={!correction || saveFailed}
                  aria-keyshortcuts="Control+z"
                  onClick={undoCorrection}
                >
                  Undo last correction <kbd>Ctrl Z</kbd>
                </button>
              )}
              {!!steps.length && (
                <button
                  type="button"
                  disabled={saveFailed}
                  className="btn small"
                  onMouseDown={(e) => e.preventDefault()}
                  aria-keyshortcuts="ArrowDown F8"
                  title="Down goes to the next uncertain box. Up goes back."
                  onClick={() => nextUncertain()}
                >
                  Next uncertain box <kbd>↓</kbd>
                </button>
              )}
            </div>
          </div>
          {grid && pinned && activeArea && activeRow && !activeRow.result.script.manual && (
            <button
              type="button"
              className="proof-pin-image"
              aria-label="Enlarge pinned handwriting"
              onClick={() => enlarge(activeRow)}
            >
              <Crop
                key={activeRow.result.script.id}
                image={activeRow.result.script.image}
                area={activeArea}
              />
            </button>
          )}
          {grid && !!message && <small role="status">{message}</small>}
        </div>
      )}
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
        const proposal = suggestions.get(script.id)
        const partChoices = boxChoices(proposal, true)
        const alternate = proposal
          ? nameOptions(proposal.readings, true).find((v) => v.toUpperCase() !== saved.toUpperCase())
          : undefined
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
                  onFocus={(e) => {
                    setActive(script.id)
                    const box = reviewSteps(script.id, proposal)[0]?.box ?? -1
                    cursor.current = { id: script.id, box }
                    if (e.currentTarget.value === saved) selectDoubtful(e.currentTarget, proposal)
                  }}
                  onBlur={(e) => commit(row, e.currentTarget, true)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      !e.altKey &&
                      !e.shiftKey &&
                      e.key.toLowerCase() === 'z' &&
                      correction &&
                      !saveFailed &&
                      e.currentTarget.value === e.currentTarget.defaultValue
                    ) {
                      // Native undo belongs to the field while a spelling is being typed.
                      e.preventDefault()
                      if (!e.repeat) undoCorrection()
                      return
                    }
                    if (
                      !e.altKey &&
                      !e.ctrlKey &&
                      !e.metaKey &&
                      !e.shiftKey &&
                      steps.length &&
                      !saveFailed &&
                      (e.key === 'ArrowUp' || e.key === 'ArrowDown')
                    ) {
                      e.preventDefault()
                      if (!e.repeat) nextUncertain(e.key === 'ArrowUp')
                      return
                    }
                    if (e.altKey && e.key === '2' && !e.shiftKey && !e.ctrlKey && !e.metaKey && alternate) {
                      e.preventDefault()
                      if (!e.repeat && e.currentTarget.value === saved) e.currentTarget.value = alternate
                      return
                    }
                    if (e.altKey || e.ctrlKey || e.metaKey) return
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
                    if (!commit(row, input, false, e.key === 'Enter')) {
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
              {repeat && (
                <CompareButton
                  count={groups.get(row.key)?.length ?? 2}
                  onClick={() => showCompare(script.id)}
                />
              )}
              {script.autoName === 'uncertain' && partChoices && (
                <div className="row gap8 wrap proof-hints">
                  {partChoices.map(
                    (part, i) =>
                      part.reason && (
                        <small key={i} className="gold" title={part.reason}>
                          Check {boxLabels[i].toLowerCase()}
                        </small>
                      )
                  )}
                </div>
              )}
              {alternate &&
                (grid && editableName(row) ? (
                  <button
                    type="button"
                    className="link proof-alternative"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const input = cells.current.get(script.id)
                      if (input && input.value === saved) {
                        input.focus()
                        input.value = alternate
                        input.select()
                      }
                    }}
                  >
                    Use “{alternate}” <kbd>Alt 2</kbd>
                  </button>
                ) : (
                  <small>Alternative · {alternate}</small>
                ))}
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
      {match && similar?.length ? (
        <CompareNames
          left={{ script: match.result.script, paper: match.result.paper, name: match.saved }}
          others={similar}
          close={() => {
            showCompare(undefined)
            if (grid && activeRow) jump(activeRow, cursor.current?.box)
          }}
        />
      ) : null}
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
