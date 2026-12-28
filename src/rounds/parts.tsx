import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { Modal, NoticeBox } from '../ui/common'
import type { EntryStatus, MarkChange, Round, RoundEntry } from './model'
import { entryLabels } from './model'
import type { ImportSummary } from './table'
import { displayCell } from './table'
import { canUndoImport } from './actions'

export type SaveRound = (next: Round) => void
export const batchSize = 24
export function Pager({
  page,
  count,
  set,
  size = batchSize,
}: {
  page: number
  count: number
  set: (n: number) => void
  size?: number
}) {
  const pages = Math.max(1, Math.ceil(count / size))
  return (
    <div className="row gap8 follow-pager">
      <small>
        {count
          ? (page * size + 1).toLocaleString('en-GB') +
            '–' +
            Math.min(count, (page + 1) * size).toLocaleString('en-GB') +
            ' of ' +
            count.toLocaleString('en-GB')
          : 'No rows'}
      </small>
      {pages > 1 && (
        <>
          <button
            className="icon-btn"
            title="Previous page"
            aria-label="Previous page"
            disabled={page < 1}
            onClick={() => set(page - 1)}
          >
            <ChevronLeft />
          </button>
          <select
            className="input compact"
            aria-label="Page number"
            value={page}
            onChange={(e) => set(Number(e.target.value))}
          >
            {Array.from({ length: pages }, (_, i) => (
              <option value={i} key={i}>
                {i + 1} / {pages}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            title="Next page"
            aria-label="Next page"
            disabled={page >= pages - 1}
            onClick={() => set(page + 1)}
          >
            <ChevronRight />
          </button>
        </>
      )}
    </div>
  )
}

export function Find({
  value,
  onChange,
  label = 'Find a candidate',
}: {
  value: string
  onChange: (v: string) => void
  label?: string
}) {
  return (
    <label className="search">
      <Search size={15} />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
      />
    </label>
  )
}

export function statusOptions(allowPending: boolean, allowInactive = true) {
  return (Object.keys(entryLabels) as EntryStatus[]).map((s) => (
    <option
      value={s}
      key={s}
      disabled={
        (s === 'pending' && !allowPending) || (!allowInactive && (s === 'absent' || s === 'withdrawn'))
      }
    >
      {entryLabels[s]}
    </option>
  ))
}

export function CellValue({ value }: { value: string | null }) {
  return value === null ? (
    <span className="muted">Unmarked</span>
  ) : value === '' ? (
    <span className="muted">Blank</span>
  ) : (
    <>{value}</>
  )
}

function ChangeDetail({
  change,
  entry,
  totalOnly,
  blind,
}: {
  blind?: boolean
  change: MarkChange
  entry?: RoundEntry
  totalOnly?: boolean
}) {
  const { before, after } = change
  return (
    <tr>
      <td>
        {!blind && <b>{entry?.name || 'Unknown entrant'}</b>}
        <small> № {entry?.code}</small>
      </td>
      <td>
        <div className="follow-deltas">
          {before.status !== after.status && (
            <span>
              Attendance <b>{entryLabels[before.status]}</b> → <b>{entryLabels[after.status]}</b>
            </span>
          )}
          {before.answers.map(
            (a, i) =>
              a !== after.answers[i] && (
                <span key={i}>
                  {totalOnly ? 'Total' : 'Q' + (i + 1)}{' '}
                  <b>
                    <CellValue value={a} />
                  </b>{' '}
                  →{' '}
                  <b>
                    <CellValue value={after.answers[i]} />
                  </b>
                </span>
              )
          )}
          {!blind && before.notes !== after.notes && (
            <span>
              Notes <b>{before.notes || 'None'}</b> → <b>{after.notes || 'None'}</b>
            </span>
          )}
        </div>
      </td>
    </tr>
  )
}
export function ChangeTable({
  round,
  changes,
  blind,
}: {
  round: Round
  changes: MarkChange[]
  blind?: boolean
}) {
  const [page, show] = useState(0)
  const names = useMemo(() => new Map(round.entries.map((e) => [e.scriptId, e])), [round])
  return (
    <div className="stack tight">
      <div className="follow-scroll follow-small">
        <table className="follow-table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Changes</th>
            </tr>
          </thead>
          <tbody>
            {changes.slice(page * batchSize, (page + 1) * batchSize).map((c) => (
              <ChangeDetail
                key={c.scriptId}
                change={c}
                entry={names.get(c.scriptId)}
                totalOnly={round.totalOnly}
                blind={blind}
              />
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} count={changes.length} set={show} />
    </div>
  )
}

export function PreviewChanges({
  round,
  source,
  summary,
  apply,
  cancel,
  blind,
}: {
  blind?: boolean
  round: Round
  source: string
  summary: ImportSummary
  apply: () => void
  cancel: () => void
}) {
  const { received, changes, omitted } = summary
  const overwriting = changes.filter(
    ({ before, after }) =>
      before.answers.some((a, i) => a !== null && a !== after.answers[i]) ||
      (before.notes && before.notes !== after.notes) ||
      (before.status !== 'pending' && before.status !== after.status)
  ).length
  const [checked, acknowledge] = useState(false)
  const large = useMemo(() => !canUndoImport(changes), [changes])
  return (
    <Modal
      title="Check changes"
      width={825}
      onClose={cancel}
      actions={
        <>
          <button className="btn" onClick={cancel}>
            {changes.length ? 'Cancel' : 'Close'}
          </button>
          {!!changes.length && (
            <button className="btn primary" disabled={!!overwriting && !checked} onClick={apply}>
              Apply changes ({changes.length})
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        <div>
          <h3>
            {source} · {round.title}
          </h3>
          <p>
            {received} rows read · {received - changes.length} unchanged · {omitted} outside this import
          </p>
        </div>
        {!changes.length ? (
          <NoticeBox type="info">These values already match the saved marksheet.</NoticeBox>
        ) : (
          <>
            {large && (
              <NoticeBox type="warn">
                This import is too large to undo from Changes. Save a backup first or import smaller groups.
              </NoticeBox>
            )}
            <ChangeTable round={round} changes={changes} blind={blind} />
            {!!overwriting && (
              <NoticeBox type="warn">
                <label className="check">
                  <input type="checkbox" checked={checked} onChange={(e) => acknowledge(e.target.checked)} />
                  Replace saved marks, notes or attendance for {overwriting}{' '}
                  {overwriting === 1 ? 'candidate' : 'candidates'}.
                </label>
              </NoticeBox>
            )}
          </>
        )}
        <small>
          The other rows will stay unchanged. Scores and shared ranks are calculated from complete entries
          only.
        </small>
      </div>
    </Modal>
  )
}

export function MarkLegend() {
  return (
    <small>
      Empty cells still need marking. Enter <kbd>{displayCell('')}</kbd> for a deliberately blank response.
      Enter <kbd>0</kbd> for zero.
    </small>
  )
}
