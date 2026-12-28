import { useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Save,
} from 'lucide-react'
import type { Paper } from '../core/types'
import { Labeled, Modal, NoticeBox, errorText, useDesk } from '../ui/common'
import { blank, countOf, submitted, type Entry, type Preview } from './entries'
import { maxImportSize, readTable, type ImportPreview } from './import'

export function Pagination({
  page,
  count,
  per,
  move,
}: {
  page: number
  count: number
  per: number
  move: (page: number) => void
}) {
  if (!count) return null
  const pages = Math.ceil(count / per)
  return (
    <div className="me-pages">
      <small>
        {page * per + 1}–{Math.min((page + 1) * per, count)} of {count.toLocaleString('en-GB')}
      </small>
      {pages > 1 && (
        <>
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous page"
            disabled={!page}
            onClick={() => move(page - 1)}
          >
            <ChevronLeft />
          </button>
          {pages > 5 && (
            <input
              className="input"
              key={page}
              type="number"
              aria-label="Jump to page"
              min={1}
              max={pages}
              defaultValue={page + 1}
              onBlur={(e) => {
                const n = Number(e.target.value)
                if (Number.isInteger(n) && n > 0 && n <= pages) move(n - 1)
                else e.target.value = String(page + 1)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Next page"
            disabled={page === pages - 1}
            onClick={() => move(page + 1)}
          >
            <ChevronRight />
          </button>
        </>
      )}
    </div>
  )
}

function BatchTable<T>({
  items,
  header,
  render,
}: {
  items: T[]
  header: ReactNode
  render: (item: T) => ReactNode
}) {
  const [at, move] = useState(0)
  const per = 15
  const page = Math.min(at, Math.max(0, Math.ceil(items.length / per) - 1))
  return (
    <>
      <div className="me-changes" key={page}>
        <table>
          <thead>
            <tr>{header}</tr>
          </thead>
          <tbody>{items.slice(page * per, page * per + per).map(render)}</tbody>
        </table>
      </div>
      <Pagination page={page} count={items.length} per={per} move={move} />
    </>
  )
}

function importHint(p: Paper) {
  const q = p.questions
  const heading =
    q.length === 1 && q[0].mode === 'written'
      ? 'Score'
      : q
          .slice(0, 4)
          .map((_, i) => 'Q' + (i + 1))
          .join(', ')
  return 'Code, Name, ' + heading + (q.length > 4 ? ', …' : '')
}
export function ImportForm({
  paper,
  rows,
  close,
  preview,
  initial,
}: {
  paper: Paper
  rows: Entry[]
  close: () => void
  preview: (p: ImportPreview, raw: string) => void
  initial: string
}) {
  const { run } = useDesk()
  const [raw, set] = useState(initial)
  const [source, file] = useState('')
  const [error, show] = useState('')
  const [reading, busy] = useState(false)
  const [confirm, ask] = useState(false)
  const cancel = () => {
    if (raw && !source) ask(true)
    else close()
  }
  async function load(f: File) {
    busy(true)
    show('')
    try {
      if (f.size > maxImportSize) throw new Error('Choose a file under 16 MB.')
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
      set(value)
      file(f.name)
    } catch (e) {
      show(e instanceof TypeError ? 'Choose a UTF-8 CSV file.' : errorText(e))
      set('')
      file('')
    } finally {
      busy(false)
    }
  }
  return (
    <Modal
      title="Import marks"
      width={690}
      onClose={cancel}
      actions={
        confirm ? (
          <>
            <button className="btn" onClick={() => ask(false)}>
              Keep editing
            </button>
            <button className="btn danger" onClick={close}>
              Discard paste
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={cancel}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={reading || !raw.trim()}
              onClick={() => {
                const inspect = () => {
                  try {
                    preview(readTable(raw, paper, rows), raw)
                  } catch (e) {
                    show(errorText(e))
                  }
                }
                if (raw.length > 32000) void run('Checking imported records', async () => inspect())
                else inspect()
              }}
            >
              Preview changes
              <ArrowRight />
            </button>
          </>
        )
      }
    >
      <div className="stack">
        <div>
          <h3>
            {paper.code} · {paper.title}
          </h3>
          <p>
            Paste a table with headings from a spreadsheet, or select a UTF-8 CSV file. Export CSV in Mark
            entry gives you a template.
          </p>
        </div>
        <span className="me-example">{importHint(paper)}</span>
        <p>
          Include a register <b>Code</b> or exported <b>Entry ID</b> to update a candidate. A distinct{' '}
          <b>Name</b> without either creates an unlinked candidate. Use <b>Status</b> for absences and{' '}
          <b>Absent</b> as its value.
        </p>
        <p>
          Use response letters for multiple choice, the candidate’s number for integers and awarded marks for
          written work. Empty cells leave existing work untouched. Type <b>BLANK</b> for an intentional blank.
        </p>
        <label className="me-drop">
          <FileUp size={18} />
          <span>{reading ? 'Reading file…' : source || 'Choose CSV or TSV'}</span>
          <input
            type="file"
            accept=".csv,.tsv,.txt"
            disabled={reading}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void load(f)
              e.currentTarget.value = ''
            }}
          />
        </label>
        <Labeled label="Or paste a table">
          <textarea
            className="input mono"
            rows={6}
            disabled={reading}
            spellCheck={false}
            maxLength={maxImportSize + 1}
            value={raw}
            onChange={(e) => {
              set(e.target.value)
              file('')
              show('')
              ask(false)
            }}
          />
        </Labeled>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {confirm && (
          <p className="error" role="alert">
            Discard the pasted marks?
          </p>
        )}
      </div>
    </Modal>
  )
}

export function ImportReview({
  plan,
  close,
  back,
  stage,
}: {
  plan: ImportPreview
  close: () => void
  back?: () => void
  stage: (rows: Entry[]) => void
}) {
  const [verified, verify] = useState(false)
  const [only, focus] = useState(false)
  const affected = plan.items.filter((item) => item.overwrite || submitted(item.entry))
  const needsCheck = affected.length > 0 || plan.matrix
  return (
    <Modal
      title="Preview imported marks"
      width={870}
      onClose={close}
      actions={
        <>
          {back && (
            <button className="btn" onClick={back}>
              <ArrowLeft /> Edit table
            </button>
          )}
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={needsCheck && !verified}
            onClick={() => stage(plan.items.map((item) => item.entry))}
          >
            Apply to grid
            <ArrowRight />
          </button>
        </>
      }
    >
      <div className="stack tight">
        <p>
          <b>{countOf(plan.items.length, 'row')} to change</b> of {plan.read}. {plan.skipped} unchanged.{' '}
          {countOf(plan.items.filter((i) => i.added).length, 'new candidate')}.
        </p>
        <p>Changes go into the edit grid first. Review them before you save or submit.</p>
        {plan.matrix && (
          <NoticeBox type="warn">
            This paste follows the current row order. Check the names against your original table.
          </NoticeBox>
        )}
        {!!affected.length && (
          <label className="check">
            <input type="checkbox" checked={only} onChange={(e) => focus(e.target.checked)} />
            Only show replacements and submitted rows ({affected.length})
          </label>
        )}
        <BatchTable
          key={String(only)}
          items={only ? affected : plan.items}
          header={
            <>
              <th>Row</th>
              <th>Candidate</th>
              <th>Changes</th>
            </>
          }
          render={({ entry, source, changed, added, overwrite }) => (
            <tr key={entry.key}>
              <td>{source}</td>
              <th>
                {entry.name}
                <small>{entry.code ? 'Code ' + entry.code : added ? 'New candidate' : 'Unlinked'}</small>
              </th>
              <td>
                {!!(overwrite || submitted(entry)) && (
                  <strong className="gold">
                    {submitted(entry) ? 'Correction · ' : ''}
                    {countOf(overwrite, 'replacement')}
                  </strong>
                )}
                <div>{changed.join(' · ') || 'New candidate'}</div>
              </td>
            </tr>
          )}
        />
        {needsCheck && (
          <label className="check">
            <input type="checkbox" checked={verified} onChange={(e) => verify(e.target.checked)} />I checked
            the candidate order and any replacements.
          </label>
        )}
      </div>
    </Modal>
  )
}

function answerSummary(item: Preview['entries'][number]) {
  const before = item.row.before
  const display = (v: string) => v || 'unentered'
  const missing = new Set(before?.unmarked)
  const afterMissing = new Set(item.entry.unmarked)
  return item.entry.answers
    .flatMap((v, i) => {
      const previous = before?.answers[i] || (!before || missing.has(i) || before.absent ? '' : blank)
      const next = v || (afterMissing.has(i) ? '' : blank)
      if (item.entry.absent) return []
      if (next === previous) {
        // A saved draft still needs checking, even when no cell has changed.
        if (before?.status === 'pending' && item.entry.status === 'reviewed')
          return ['Q' + (i + 1) + ' ' + display(next)]
        return []
      }
      return ['Q' + (i + 1) + ' ' + (before ? display(previous) + ' → ' : '') + display(next)]
    })
    .join(' · ')
}

type VerifyProps = {
  plan: Preview
  close: () => void
  jump: (row: Entry) => void
  commit: (checked: Set<string>, reason: string) => void
  extra: number
}
export function CheckMarks({ plan, close, jump, commit, extra }: VerifyProps) {
  const [checked, check] = useState<Set<string>>(() => new Set())
  const [reason, setReason] = useState('')
  const [problemsOnly, filter] = useState(false)
  const [failed, show] = useState('')
  const [confirm, approve] = useState(false)
  const errors = plan.entries.filter((e) => e.errors.length)
  const warnings = plan.entries.filter((e) => e.warnings.length)
  const concerns = plan.entries.filter((e) => e.errors.length || e.warnings.length)
  const unchecked = warnings.filter((e) => !checked.has(e.row.key)).length
  const correcting = plan.entries.filter((e) => e.prior !== undefined).length
  const scored = plan.entries.filter((e) => e.score !== undefined).length
  const drafts = plan.entries.filter((e) => e.entry.status === 'pending').length
  const absent = plan.entries.filter((e) => e.entry.absent).length
  const withdrawn = plan.entries.filter((e) => e.entry.status === 'excluded' && !e.entry.absent).length
  const submit = plan.action === 'submit'
  const apply = () => {
    try {
      commit(checked, reason)
    } catch (error) {
      show(errorText(error))
    }
  }
  return (
    <Modal
      title={submit ? 'Check marks before submission' : 'Save progress'}
      width={880}
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Back to grid
          </button>
          <button
            className="btn primary"
            disabled={
              !!errors.length || !!unchecked || (!!correcting && !reason.trim()) || (submit && !confirm)
            }
            onClick={apply}
          >
            {submit ? (
              <>
                <Check />
                Submit {plan.entries.length === 1 ? 'entry' : plan.entries.length + ' entries'}
              </>
            ) : (
              <>
                <Save />
                Save to project
              </>
            )}
          </button>
        </>
      }
    >
      <div className="stack tight">
        <div className="split wrap">
          <b>
            {plan.paper.code} · {plan.entries.length} selected
          </b>
          <span>
            {[
              scored && scored + ' to score',
              drafts && countOf(drafts, 'draft'),
              absent && absent + ' absent',
              withdrawn && withdrawn + ' withdrawn',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        {!submit && (
          <p>
            Drafts stay out of the results until you submit them. You can resume from Mark entry after
            reopening the project.
          </p>
        )}
        {plan.project.confirmed && (
          <NoticeBox type="warn">
            Saving changes reopens confirmed results. Recheck awards and regenerate affected documents.
          </NoticeBox>
        )}
        {!!extra && (
          <p>
            {extra} other edited {extra === 1 ? 'row remains' : 'rows remain'} unsaved in the grid.
          </p>
        )}
        {!!concerns.length && (
          <div className="split wrap">
            <label className="check">
              <input type="checkbox" checked={problemsOnly} onChange={(e) => filter(e.target.checked)} />
              Only show rows needing checks ({concerns.length})
            </label>
            <small className={errors.length ? 'error' : 'gold'}>
              {countOf(errors.length, 'row')} to fix · {countOf(unchecked, 'warning')} to confirm
            </small>
          </div>
        )}
        <BatchTable
          key={String(problemsOnly)}
          items={problemsOnly ? concerns : plan.entries}
          header={
            <>
              <th>Candidate</th>
              <th>Decision</th>
              <th>Check</th>
            </>
          }
          render={(item) => {
            const { entry, row, warnings, errors, score, prior } = item
            const summary = answerSummary(item)
            return (
              <tr key={row.key}>
                <th>
                  <button className="link" onClick={() => jump(row)}>
                    {row.name || 'Edit details'}
                  </button>
                  <small>{row.code ? 'Code ' + row.code : 'Unlinked'}</small>
                </th>
                <td>
                  <b>
                    {prior !== undefined && <>{prior} → </>}
                    {entry.absent
                      ? 'Absent'
                      : entry.status === 'excluded'
                        ? 'Withdrawn'
                        : score !== undefined
                          ? countOf(score, 'mark')
                          : entry.status === 'pending'
                            ? 'Draft'
                            : 'Check'}
                  </b>
                  {entry.status !== 'excluded' && (
                    <small>
                      {item.missing} missing · {item.blanks} blank
                    </small>
                  )}
                </td>
                <td>
                  {!!errors.length && (
                    <div className="error">
                      {errors.join(' ')}{' '}
                      <button className="link" onClick={() => jump(row)}>
                        Go to row
                      </button>
                    </div>
                  )}
                  {!!warnings.length && (
                    <label className="check me-warning">
                      <input
                        type="checkbox"
                        checked={checked.has(row.key)}
                        onChange={(e) => {
                          const next = new Set(checked)
                          if (e.target.checked) next.add(row.key)
                          else next.delete(row.key)
                          check(next)
                        }}
                      />
                      <span>
                        <AlertTriangle size={14} /> {warnings.join(' ')} <b>Checked</b>
                      </span>
                    </label>
                  )}
                  {summary && <div className="me-responses">{summary}</div>}
                  {!!entry.notes && <small>{entry.notes}</small>}
                  {!summary && !errors.length && !warnings.length && !entry.notes && (
                    <span className="muted">No response changes</span>
                  )}
                </td>
              </tr>
            )
          }}
        />
        {!!correcting && (
          <Labeled label="Reason for changing submitted marks" hint="This appears in project history.">
            <input
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={350}
            />
          </Labeled>
        )}
        {submit && (
          <label className="check">
            <input type="checkbox" checked={confirm} onChange={(e) => approve(e.target.checked)} />I checked
            the selected candidates, responses and attendance.
          </label>
        )}
        {failed && (
          <p className="error" role="alert">
            {failed}
          </p>
        )}
      </div>
    </Modal>
  )
}
