import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ClipboardEvent } from 'react'
import { ArrowDown, Check, ExternalLink, History, Save } from 'lucide-react'
import { errorText, NoticeBox, useDesk, useDirty } from '../ui/common'
import { responseHint } from '../core/response'
import { letters } from '../core/scoring'
import { applyChanges, diffEntries, sameResponse } from './actions'
import {
  complete,
  entryState,
  scoreEntry,
  standings,
  unresolved,
  type Response,
  type Round,
  type RoundEntry,
} from './model'
import { displayCell, parseCell, parsePaste, type ImportSummary } from './table'
import {
  batchSize,
  CellValue,
  Find,
  MarkLegend,
  Pager,
  PreviewChanges,
  statusOptions,
  type SaveRound,
} from './parts'
import { Discard } from './Entrants'

type Draft = { status: RoundEntry['status']; notes: string; values: string[] }
function draftOf(e: RoundEntry): Draft {
  return { status: e.status, notes: e.notes, values: e.answers.map(displayCell) }
}
type Checked = { row: Response; errors: Map<number, string> }
function validated(r: Round, e: RoundEntry, d: Draft): Checked {
  const errors = new Map<number, string>()
  const answers = d.values.map((value, i) => {
    if (value === displayCell(e.answers[i])) return e.answers[i]
    try {
      return parseCell(r.questions[i], value, r.options)
    } catch (error) {
      errors.set(i, errorText(error))
      return null
    }
  })
  return { row: { status: d.status, notes: d.notes, answers }, errors }
}
function heading(r: Round, i: number) {
  return r.totalOnly ? 'Total' : 'Q' + (i + 1)
}
function fieldHint(round: Round, i: number) {
  const q = round.questions[i]
  if (q.voided) return q.voided === 'credit' ? 'Full credit for all' : 'Dropped question'
  if (q.mode === 'written') return 'Mark / ' + q.right
  if (q.mode === 'integer') return (q.integerSigned ? '± ' : '') + (q.integerDigits ?? 3) + ' digits'
  return 'A–' + letters(round.options).at(-1) + (q.mode === 'all' ? ' · All' : '')
}
type RenderRow = { e: RoundEntry; d: Draft; checked: Checked }
export function MarkGrid({
  round,
  save,
  changed,
  analyse,
  activity,
}: {
  round: Round
  save: SaveRound
  changed: (v: boolean) => void
  analyse: (id: string) => void
  activity: () => void
}) {
  const { notify, results } = useDesk()
  const [drafts, edit] = useState(new Map<string, Draft>())
  const [page, showPage] = useState(0)
  const [search, query] = useState('')
  const [scope, filter] = useState('all')
  const [order, sort] = useState('code')
  const [column, view] = useState(-1)
  const [blind, hide] = useState(false)
  const [pasted, preview] = useState<ImportSummary>()
  const [discard, ask] = useState(false)
  const [message, warn] = useState('')
  const section = useRef<HTMLDivElement>(null)
  const locked = !!round.confirmedAt
  const dirty = !!drafts.size
  useDirty(dirty)
  useEffect(() => {
    changed(dirty)
    return () => changed(false)
  }, [changed, dirty])
  const byId = useMemo(() => new Map(round.entries.map((e) => [e.scriptId, e])), [round])
  const labels = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of round.entries) {
      const key = e.name.trim().toLowerCase()
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const info = new Map<string, { text: string; duplicate: boolean }>()
    for (const r of results) {
      const e = byId.get(r.script.id)
      if (!e) continue
      const groups = r.paper.fields
        .filter((f) => f.role === 'other')
        .map((f) => r.script.fields[f.id])
        .filter(Boolean)
      const identity = r.script.studentCode
        ? 'Code ' + r.script.studentCode
        : 'Script ' + r.script.id.slice(0, 8)
      const text = [r.paper.code, identity, ...groups].join(' · ')
      info.set(e.scriptId, { text, duplicate: (counts.get(e.name.trim().toLowerCase()) ?? 0) > 1 })
    }
    return info
  }, [byId, results, round])
  const checked = useMemo(
    () => new Map([...drafts].map(([id, d]) => [id, validated(round, byId.get(id)!, d)])),
    [drafts, byId, round]
  )
  const invalid = [...checked].find(([, v]) => v.errors.size)
  const firstError = invalid && [...invalid[1].errors][0]
  const ranked = useMemo(() => new Map(standings(round).map((r) => [r.entry.scriptId, r])), [round])
  const filtered = useMemo(() => {
    const key = search.toLowerCase().trim()
    const list = round.entries.filter((e) => {
      if (
        key &&
        !e.code.includes(key) &&
        (blind ||
          (!e.name.toLowerCase().includes(key) && !labels.get(e.scriptId)?.text.toLowerCase().includes(key)))
      )
        return false
      if (scope === 'incomplete') return unresolved(e)
      if (scope === 'complete') return complete(e)
      if (scope === 'missing') return e.status === 'absent' || e.status === 'withdrawn'
      return true
    })
    if (order === 'name' && !blind)
      list.sort((a, b) => a.name.localeCompare(b.name, 'en-GB') || Number(a.code) - Number(b.code))
    if (order === 'rank' && !blind)
      list.sort(
        (a, b) =>
          (ranked.get(a.scriptId)?.rank ?? Infinity) - (ranked.get(b.scriptId)?.rank ?? Infinity) ||
          Number(a.code) - Number(b.code)
      )
    return list
  }, [round, search, scope, order, ranked, blind, labels])
  const safePage = Math.max(0, Math.min(page, Math.ceil(filtered.length / batchSize) - 1))
  const shown = filtered.slice(safePage * batchSize, (safePage + 1) * batchSize)
  const rows: RenderRow[] = shown.map((e) => ({
    e,
    d: drafts.get(e.scriptId) ?? draftOf(e),
    checked: checked.get(e.scriptId) ?? { row: e, errors: new Map() },
  }))
  const fields = column < 0 ? round.questions.map((_, i) => i) : [column]
  function resetPage(n = 0) {
    showPage(n)
    section.current?.querySelector('.follow-sheet')?.scrollTo({ top: 0, left: 0 })
  }
  function patch(e: RoundEntry, next: Draft) {
    warn('')
    const nextMap = new Map(drafts)
    if (
      next.status === e.status &&
      next.notes === e.notes &&
      next.values.every((v, i) => v === displayCell(e.answers[i]))
    )
      nextMap.delete(e.scriptId)
    else nextMap.set(e.scriptId, next)
    edit(nextMap)
  }
  function cell(e: RoundEntry, d: Draft, i: number, value: string) {
    const values = [...d.values]
    values[i] = value
    const any = values.some((s) => s.trim())
    patch(e, {
      ...d,
      values,
      status:
        d.status === 'pending' && any
          ? 'present'
          : e.status === 'pending' && !any && d.status === 'present'
            ? 'pending'
            : d.status,
    })
  }
  function commit() {
    if (!dirty || invalid || locked) return
    try {
      const changes = diffEntries(round, new Map([...checked].map(([id, c]) => [id, c.row])))
      if (changes.length) save(applyChanges(round, changes, 'mark'))
      else notify('These values already match the saved marks.', 'info')
      edit(new Map())
      warn('')
    } catch (error) {
      warn(errorText(error))
    }
  }
  function receivePaste(ev: ClipboardEvent<HTMLInputElement>, rowIndex: number, i: number) {
    const value = ev.clipboardData.getData('text/plain')
    if (!/[\r\n\t]/.test(value)) return
    ev.preventDefault()
    if (dirty) {
      warn('Save or discard your edits before pasting a table.')
      return
    }
    if (column >= 0 && value.includes('\t')) {
      warn('Switch to all questions before pasting more than one column.')
      return
    }
    try {
      preview(parsePaste(round, shown.slice(rowIndex), i, value))
      warn('')
    } catch (error) {
      warn(errorText(error))
    }
  }
  function focus(id: string, i: number) {
    requestAnimationFrame(() => {
      const target = section.current?.querySelector<HTMLInputElement>(
        'input[data-entrant="' + id + '"][data-question="' + i + '"]'
      )
      if (!target || target.disabled) return
      target.focus()
      target.select()
    })
  }
  function jump(id: string, i: number) {
    query('')
    sort('code')
    filter('all')
    view(i)
    resetPage(Math.floor(round.entries.findIndex((e) => e.scriptId === id) / batchSize))
    focus(id, i)
  }
  function advance(ev: KeyboardEvent<HTMLInputElement>, e: RoundEntry, i: number) {
    if (
      ev.nativeEvent.isComposing ||
      ev.ctrlKey ||
      ev.metaKey ||
      ev.altKey ||
      !['Enter', 'ArrowDown', 'ArrowUp'].includes(ev.key)
    )
      return
    ev.preventDefault()
    if (checked.get(e.scriptId)?.errors.has(i)) {
      ev.currentTarget.select()
      return
    }
    const direction = ev.key === 'ArrowUp' || ev.shiftKey ? -1 : 1
    let pos = filtered.indexOf(e) + direction
    while (pos >= 0 && pos < filtered.length) {
      const next = filtered[pos]
      const status = drafts.get(next.scriptId)?.status ?? next.status
      if (status === 'present' || status === 'pending') {
        if (Math.floor(pos / batchSize) !== safePage) resetPage(Math.floor(pos / batchSize))
        focus(next.scriptId, i)
        return
      }
      pos += direction
    }
    section.current?.querySelector<HTMLButtonElement>('.follow-save')?.focus()
  }
  const changes = [...checked].filter(
    ([id, c]) => !sameResponse(c.row, byId.get(id)!) || c.errors.size
  ).length
  return (
    <section
      ref={section}
      className="card follow-markbook"
      aria-label="Follow-on marksheet"
      onKeyDown={(e) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key === 'Enter' &&
          !e.nativeEvent.isComposing &&
          dirty &&
          !invalid &&
          !discard
        ) {
          e.preventDefault()
          commit()
        }
      }}
    >
      <div className="follow-toolbar">
        <div className="split wrap">
          <h2>{locked ? 'Confirmed marks' : 'Enter marks'}</h2>
          {!locked ? (
            <div className="actions">
              {dirty && (
                <button className="btn small quiet" onClick={() => ask(true)}>
                  Discard edits
                </button>
              )}
              <button
                className="btn primary follow-save"
                onClick={commit}
                disabled={!dirty || !!invalid}
                title="Save changes (Ctrl+Enter)"
              >
                <Save />
                Save marks{dirty && changes > 0 ? ' (' + changes + ')' : ''}
              </button>
            </div>
          ) : (
            <span className="pill">
              <Check size={14} />
              Locked
            </span>
          )}
        </div>
        <div className="row wrap gap8">
          <Find
            label={blind ? 'Find a candidate number' : 'Find by name, number or group'}
            value={search}
            onChange={(s) => {
              query(s)
              resetPage()
            }}
          />
          <select
            className="input compact"
            aria-label="Show candidates"
            value={scope}
            onChange={(e) => {
              filter(e.target.value)
              resetPage()
            }}
          >
            <option value="all">All entrants</option>
            <option value="incomplete">Unfinished</option>
            <option value="complete">Marked</option>
            <option value="missing">Absent or withdrawn</option>
          </select>
          {round.questions.length > 1 && (
            <select
              aria-label="Question view"
              className="input compact"
              value={column}
              onChange={(e) => {
                view(Number(e.target.value))
                resetPage()
              }}
            >
              <option value={-1}>All questions</option>
              {round.questions.map((_, i) => (
                <option key={i} value={i}>
                  Q{i + 1} · {fieldHint(round, i)}
                </option>
              ))}
            </select>
          )}
          {!blind && (
            <select
              className="input compact"
              value={order}
              aria-label="Sort entrants"
              onChange={(e) => {
                sort(e.target.value)
                resetPage()
              }}
            >
              <option value="code">Number order</option>
              <option value="name">Name order</option>
              <option value="rank">Rank order</option>
            </select>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={blind}
              onChange={(e) => {
                hide(e.target.checked)
                query('')
                sort('code')
                resetPage()
              }}
            />
            Hide names and scores
          </label>
        </div>
        {!locked && (
          <div className="follow-help">
            <MarkLegend />
            <small>
              <kbd>Enter</kbd> down <ArrowDown size={13} /> <kbd>Tab</kbd> across · <kbd>Ctrl</kbd>{' '}
              <kbd>Enter</kbd> save
            </small>
          </div>
        )}
        {!!message && (
          <p className="error" role="alert">
            {message}
          </p>
        )}
        {invalid && firstError && (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={() => jump(invalid[0], firstError[0])}>
                Show entry
              </button>
            }
          >
            <span role="alert">
              № {byId.get(invalid[0])?.code}, {heading(round, firstError[0])} · {firstError[1]}
            </span>
          </NoticeBox>
        )}
        {dirty && !invalid && (
          <small role="status" className="gold">
            Unsaved edits. Save before changing tabs. The filter and ranks use the last saved values.
          </small>
        )}
      </div>
      <div className="follow-scroll follow-sheet">
        <table className="follow-table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Attendance</th>
              {fields.map((i) => (
                <th key={i} className="follow-q">
                  <b>{heading(round, i)}</b>
                  <small className="follow-sub">{fieldHint(round, i)}</small>
                </th>
              ))}
              {!blind && (
                <>
                  <th>Score</th>
                  <th>Rank</th>
                  <th>Notes</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ e, d, checked: { row, errors } }, index) => {
              const inactive = row.status === 'absent' || row.status === 'withdrawn'
              const modified = drafts.has(e.scriptId)
              const name = 'Candidate ' + e.code
              const score = errors.size ? undefined : scoreEntry(round, row)
              const sourceLabel = labels.get(e.scriptId)
              return (
                <tr key={e.scriptId} className={modified ? 'follow-edited' : ''}>
                  <th scope="row">
                    {!blind ? (
                      <button
                        className="link follow-person"
                        title={
                          (sourceLabel ? sourceLabel.text + ' · ' : '') + 'View performance across rounds'
                        }
                        disabled={dirty}
                        onClick={() => analyse(e.scriptId)}
                      >
                        {e.name}
                        <ExternalLink />
                      </button>
                    ) : null}
                    {!blind && sourceLabel?.duplicate && (
                      <small className="follow-sub follow-identity" title={sourceLabel.text}>
                        {sourceLabel.text}
                      </small>
                    )}
                    <span className="follow-sub">
                      № {e.code} · {entryState(row)}
                    </span>
                  </th>
                  <td>
                    {locked ? (
                      entryState(row)
                    ) : (
                      <select
                        className="input"
                        aria-label={name + ' attendance'}
                        value={d.status}
                        onChange={(ev) => patch(e, { ...d, status: ev.target.value as Draft['status'] })}
                      >
                        {statusOptions(!d.values.some((s) => s.trim()), !errors.size)}
                      </select>
                    )}
                  </td>
                  {fields.map((i) => {
                    const q = round.questions[i],
                      label = name + ' ' + heading(round, i)
                    return (
                      <td className="follow-q" key={i}>
                        {locked ? (
                          <CellValue value={row.answers[i]} />
                        ) : (
                          <input
                            className={'input follow-value' + (q.mode === 'integer' ? ' follow-int' : '')}
                            value={d.values[i]}
                            aria-label={label}
                            data-question={i}
                            data-entrant={e.scriptId}
                            aria-invalid={errors.has(i)}
                            title={errors.get(i) ?? responseHint(q)}
                            autoComplete="off"
                            inputMode={q.mode === 'written' ? 'decimal' : 'text'}
                            spellCheck={false}
                            onFocus={(ev) => ev.target.select()}
                            onKeyDown={(ev) => advance(ev, e, i)}
                            onPaste={(ev) => receivePaste(ev, index, i)}
                            onChange={(ev) => cell(e, d, i, ev.target.value)}
                            disabled={inactive}
                          />
                        )}
                      </td>
                    )
                  })}
                  {!blind && (
                    <>
                      <td className="mono">{score?.score ?? '—'}</td>
                      <td>{!modified ? (ranked.get(e.scriptId)?.rank ?? '—') : '—'}</td>
                      <td>
                        {locked ? (
                          <span className="follow-notes">{e.notes || '—'}</span>
                        ) : (
                          <input
                            aria-label={name + ' notes'}
                            className="input follow-notes"
                            maxLength={500}
                            value={d.notes}
                            onChange={(ev) => patch(e, { ...d, notes: ev.target.value })}
                          />
                        )}
                      </td>
                    </>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows.length && <p className="follow-empty">No entrants match the current filter.</p>}
      </div>
      <div className="card-bottom wrap">
        <Pager page={safePage} count={filtered.length} set={resetPage} />
        <button className="link" onClick={activity} disabled={dirty}>
          <History />
          View changes
        </button>
      </div>
      {!locked && (
        <div className="follow-footnote">
          <small>
            Absent or withdrawn entrants retain earlier marks for reference and are left out of the rankings.
            To paste a table, select its first cell, then paste up to the end of this page. Check the preview
            before applying.
          </small>
        </div>
      )}
      {pasted && (
        <PreviewChanges
          round={round}
          source="Pasted values"
          blind={blind}
          summary={pasted}
          cancel={() => preview(undefined)}
          apply={() => {
            try {
              save(applyChanges(round, pasted.changes, 'csv'))
              warn('')
            } catch (error) {
              warn(errorText(error))
            }
            preview(undefined)
          }}
        />
      )}
      {discard && (
        <Discard
          onDiscard={() => {
            edit(new Map())
            warn('')
            ask(false)
          }}
          onKeep={() => ask(false)}
        />
      )}
    </section>
  )
}
