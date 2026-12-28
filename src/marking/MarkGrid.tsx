import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  ArrowDown,
  ChevronRight,
  CheckCircle2,
  FileScan,
  Pencil,
  RotateCcw,
  SquarePen,
} from 'lucide-react'
import type { Paper, Question } from '../core/types'
import { isNumeric, responseHint } from '../core/response'
import { letters } from '../core/scoring'
import {
  type Entry,
  blank,
  countOf,
  inspectValues,
  editable,
  readCell,
  submitted,
  rowIsScan,
} from './entries'
import { entryStatus } from './import'
import { Pagination } from './Preview'

type Position = { key: string; q: number }
export type Cursor = Position & { focus?: boolean }
function caption(q: Question, p: Paper) {
  if (q.mode === 'written') return '0 to ' + q.right
  if (q.mode === 'integer') return (q.integerSigned ? '± ' : '') + countOf(q.integerDigits ?? 3, 'digit')
  return 'A–' + letters(p.options).at(-1) + (q.mode === 'all' ? ' · all' : ' · one')
}
const detail = (q: Question, paper: Paper) =>
  q.voided
    ? 'Cancelled question. You can leave this empty.'
    : isNumeric(q)
      ? responseHint(q) + '.'
      : 'Use A to ' +
        letters(paper.options).at(-1) +
        '. ' +
        (q.mode === 'all' ? 'Enter all selected letters.' : 'Enter the selected letter.')
const chunkSize = (paper: Paper, q: number) =>
  q >= 0 ? 30 : Math.min(30, Math.max(8, Math.floor(520 / paper.questions.length)))
type Props = {
  paper: Paper
  rows: Entry[]
  edits: Map<string, Entry>
  selected: Set<string>
  select: (next: Set<string>) => void
  unlocked: Set<string>
  unlock: (row: Entry) => void
  change: (row: Entry) => void
  edit: (row: Entry) => void
  revert: (row: Entry) => void
  submit: (row: Entry) => void
  scan: (row: Entry) => void
  paste: (raw: string, from: number, q: number, single: boolean) => void
  anchor?: Cursor
  remember: (row: Entry, q: number) => void
}

export function MarkGrid({
  paper,
  rows,
  edits,
  selected,
  select,
  unlocked,
  unlock,
  change,
  edit,
  revert,
  submit,
  scan,
  paste,
  anchor,
  remember,
}: Props) {
  const [flow, setFlow] = useState<'across' | 'down'>('across')
  const [only, choose] = useState(-1)
  const questions = paper.questions.map((_, i) => i).filter((i) => only < 0 || i === only)
  const size = chunkSize(paper, only)
  const [offset, setOffset] = useState(0)
  const page = Math.floor(Math.min(offset, Math.max(rows.length - 1, 0)) / size)
  const start = page * size
  const slice = rows.slice(start, start + size)
  const grid = useRef<HTMLDivElement>(null)
  const [point, aim] = useState<Position>()
  const [focus, request] = useState<Position>()
  const [message, tell] = useState('')
  const canEdit = (row: Entry) =>
    editable(row) && (!submitted(row) || unlocked.has(row.key) || edits.has(row.key))
  const canSave = (row: Entry) => !rowIsScan(row) && (edits.has(row.key) || row.before?.status === 'pending')
  const pickable = slice.filter(canSave)
  const all = !!pickable.length && pickable.every((row) => selected.has(row.key))
  const focused = slice.find((row) => row.key === point?.key)
  function move(index: number, q: number) {
    const row = rows[index]
    if (!row) return
    setOffset(index)
    request({ key: row.key, q })
  }
  useLayoutEffect(() => {
    if (!anchor) return
    const index = rows.findIndex((r) => r.key === anchor.key)
    if (index < 0) return
    const q = Math.min(Math.max(0, anchor.q), paper.questions.length - 1)
    setOffset(index)
    if (only >= 0) choose(q)
    if (anchor.focus !== false) request({ key: anchor.key, q })
  }, [anchor])
  useLayoutEffect(() => {
    if (!focus) return
    const relative = slice.findIndex((row) => row.key === focus.key)
    if (relative < 0) return
    const target =
      grid.current?.querySelector<HTMLElement>(
        '[data-row="' + relative + '"] [data-q="' + focus.q + '"]:not([disabled])'
      ) || grid.current?.querySelector<HTMLElement>('[data-row="' + relative + '"] .me-person')
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (target instanceof HTMLInputElement) target.select()
    request(undefined)
  }, [focus, offset, only, rows])
  function update(row: Entry, i: number, value: string) {
    const values = [...row.values]
    values[i] = value
    tell('')
    change({ ...row, values })
  }
  function navigate(e: KeyboardEvent<HTMLInputElement>, row: Entry, index: number, q: number) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (canSave(row)) submit(row)
      return
    }
    const vertical = e.key === 'ArrowDown' || e.key === 'ArrowUp'
    const horizontal = e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
    if (!vertical && !horizontal && e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    const delta = e.shiftKey || e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1
    if (e.key === ' ') update(row, q, blank)
    if (e.key === 'Enter') {
      try {
        readCell(paper, q, row.values[q])
      } catch {
        e.currentTarget.select()
        return
      }
    }
    let next = index
    let column = q
    if (only >= 0 || vertical || (!horizontal && flow === 'down')) next += delta
    else {
      column += delta
      if (column < 0 || column >= paper.questions.length) {
        if (horizontal) return
        next += delta
        column = delta === 1 ? 0 : paper.questions.length - 1
      }
    }
    while (rows[next] && !canEdit(rows[next])) next += delta
    if (!rows[next]) {
      tell(
        delta === 1 ? 'End of editable rows. You can save progress or submit marks.' : 'First editable row.'
      )
      return
    }
    move(next, column)
  }
  const activeQ = point && focused ? paper.questions[point.q] : undefined
  let error = ''
  if (activeQ && point && focused) {
    try {
      readCell(paper, point.q, focused.values[point.q] || '')
    } catch (e) {
      error = e instanceof Error ? e.message : 'Check this cell.'
    }
  }
  return (
    <>
      <div className="me-flow">
        <label>
          View
          <select
            aria-label="Question view"
            className="input compact"
            value={only}
            onChange={(e) => {
              const q = Number(e.target.value)
              choose(q)
              const current = focused ? rows.indexOf(focused) : page * size
              setOffset(current)
              tell('')
              aim(undefined)
              if (focused && point) move(current, q < 0 ? point.q : q)
            }}
          >
            <option value={-1}>All questions</option>
            {paper.questions.map((question, i) => (
              <option value={i} key={i}>
                Q{i + 1} ·{' '}
                {question.mode === 'written'
                  ? 'Written marks'
                  : question.mode === 'integer'
                    ? 'Integer'
                    : 'Choice'}{' '}
                {caption(question, paper)}
              </option>
            ))}
          </select>
        </label>
        {only < 0 && paper.questions.length > 1 ? (
          <div className="row gap6">
            <span>Enter</span>
            <div className="me-toggle" role="group" aria-label="Direction after Enter">
              <button aria-pressed={flow === 'across'} onClick={() => setFlow('across')}>
                <ArrowRight /> Across
              </button>
              <button aria-pressed={flow === 'down'} onClick={() => setFlow('down')}>
                <ArrowDown /> Down
              </button>
            </div>
          </div>
        ) : (
          <span>
            <ArrowDown size={14} /> Enter moves down
          </span>
        )}
        <Pagination
          page={page}
          count={rows.length}
          per={size}
          move={(n) => {
            setOffset(n * size)
            aim(undefined)
            grid.current?.scrollTo({ top: 0 })
          }}
        />
      </div>
      <div className="me-context" aria-live="polite">
        {message ||
          (focused && point && activeQ ? (
            <>
              <b className="truncate">
                {focused.name} · Q{point.q + 1}
              </b>
              <span className={error ? 'error' : ''}>{error || detail(activeQ, paper)}</span>
            </>
          ) : (
            <span>Select a cell to type a mark or paste a block of responses.</span>
          ))}
      </div>
      <div className="me-grid" ref={grid}>
        <table aria-label={'Manual marks for ' + paper.code}>
          <thead>
            <tr>
              <th scope="col" className="me-fixed">
                <div className="me-summary">
                  <input
                    type="checkbox"
                    checked={all}
                    disabled={!pickable.length}
                    aria-label="Select edited rows and drafts on this page"
                    onChange={(e) => {
                      const next = new Set(selected)
                      for (const r of pickable)
                        if (e.target.checked) next.add(r.key)
                        else next.delete(r.key)
                      select(next)
                    }}
                  />
                  <span>Candidate</span>
                </div>
              </th>
              {questions.map((i) => {
                const q = paper.questions[i]
                return (
                  <th
                    scope="col"
                    key={i}
                    title={detail(q, paper)}
                    className={point?.q === i ? 'me-current' : ''}
                  >
                    <div className={isNumeric(q) ? 'me-number' : ''}>
                      <b>{paper.questions.length === 1 && q.mode === 'written' ? 'Total' : 'Q' + (i + 1)}</b>
                      <small>{q.voided ? 'Cancelled' : caption(q, paper)}</small>
                    </div>
                  </th>
                )
              })}
              <th scope="col">Entry</th>
            </tr>
          </thead>
          <tbody>
            {slice.map((row, i) => {
              const modified = edits.has(row.key)
              const scanRow = rowIsScan(row)
              const enabled = canEdit(row)
              const { problems, unmarked, multiple } = inspectValues(paper, row)
              const checking = !!problems.size
              const state = checking ? 'Check' : modified ? 'Edited' : entryStatus(row)
              const selectedRow = selected.has(row.key)
              const reviewAction = () => (scanRow ? scan(row) : edit(row))
              const locked = !enabled && editable(row)
              return (
                <tr key={row.key} data-row={i} className={point?.key === row.key ? 'me-active' : ''}>
                  <th scope="row" className="me-fixed">
                    <div className="me-summary">
                      <input
                        type="checkbox"
                        aria-label={'Select ' + row.name}
                        checked={selectedRow}
                        disabled={!canSave(row)}
                        onChange={(e) => {
                          const next = new Set(selected)
                          if (e.target.checked) next.add(row.key)
                          else next.delete(row.key)
                          select(next)
                        }}
                      />
                      <button
                        className="me-person"
                        title={row.name + ' · ' + (row.code || 'Unlinked')}
                        aria-label={(scanRow ? 'Open scan for ' : 'Candidate details for ') + row.name}
                        onClick={reviewAction}
                      >
                        <b className="truncate">{row.name}</b>
                        <small>
                          <span>{row.code || 'Unlinked'}</span> ·{' '}
                          <span className={checking ? 'error' : modified ? 'accent' : ''}>{state}</span>
                          {modified && row.disposition !== 'present' && <> · {row.disposition}</>}
                        </small>
                      </button>
                      {modified ? (
                        <button
                          className="icon-btn"
                          aria-label={'Revert ' + row.name}
                          title="Revert this row"
                          onClick={() => revert(row)}
                        >
                          <RotateCcw />
                        </button>
                      ) : (
                        <button
                          className="icon-btn"
                          title={scanRow ? 'Open scan' : 'Edit details or mark absent'}
                          aria-label={(scanRow ? 'Review scan for ' : 'Edit details for ') + row.name}
                          onClick={reviewAction}
                        >
                          {scanRow ? <FileScan /> : <SquarePen />}
                        </button>
                      )}
                    </div>
                  </th>
                  {questions.map((q) => {
                    const question = paper.questions[q]
                    const value = row.values[q] || ''
                    const help =
                      problems.get(q) ||
                      (multiple.includes(q)
                        ? 'Multiple answers will count as incorrect.'
                        : detail(question, paper))
                    return (
                      <td
                        key={q}
                        className={
                          problems.has(q)
                            ? 'me-invalid'
                            : multiple.includes(q)
                              ? 'me-several'
                              : question.voided
                                ? 'me-voided'
                                : ''
                        }
                      >
                        {enabled ? (
                          <input
                            aria-label={row.name + ', Q' + (q + 1)}
                            title={help}
                            aria-invalid={problems.has(q)}
                            placeholder={question.voided ? '–' : '·'}
                            data-q={q}
                            value={value}
                            autoComplete="off"
                            spellCheck={false}
                            inputMode={
                              question.mode === 'written'
                                ? 'decimal'
                                : question.mode === 'integer' && !question.integerSigned
                                  ? 'numeric'
                                  : 'text'
                            }
                            onChange={(e) => update(row, q, e.target.value)}
                            onKeyDown={(e) => navigate(e, row, start + i, q)}
                            onFocus={(e) => {
                              e.target.select()
                              tell('')
                              aim({ key: row.key, q })
                              remember(row, q)
                            }}
                            onPaste={(e) => {
                              const raw = e.clipboardData.getData('text/plain')
                              if (!/[\r\n\t]/.test(raw)) return
                              e.preventDefault()
                              paste(raw, start + i, q, only >= 0)
                            }}
                          />
                        ) : (
                          <span title={help}>
                            {row.disposition === 'absent' ? '–' : scanRow ? '·' : value || '·'}
                          </span>
                        )}
                      </td>
                    )
                  })}
                  <td className="me-decision">
                    {scanRow ? (
                      <button className="link" onClick={() => scan(row)}>
                        Review scan
                        <ChevronRight />
                      </button>
                    ) : locked ? (
                      <button
                        className="link"
                        onClick={() => {
                          unlock(row)
                          move(start + i, questions[0])
                        }}
                      >
                        <Pencil /> Correct
                      </button>
                    ) : row.disposition !== 'present' && !modified ? (
                      <button className="link" onClick={() => edit(row)}>
                        Reopen
                        <ChevronRight />
                      </button>
                    ) : canSave(row) ? (
                      <button className="link" onClick={() => submit(row)} title={'Check ' + row.name}>
                        {checking ? (
                          countOf(problems.size, 'error')
                        ) : row.disposition !== 'present' ? (
                          'Check'
                        ) : unmarked.length ? (
                          unmarked.length + ' left'
                        ) : (
                          <>
                            <CheckCircle2 /> Check
                          </>
                        )}
                        <ChevronRight />
                      </button>
                    ) : (
                      <button className="link" onClick={() => edit(row)}>
                        Details
                        <ChevronRight />
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
