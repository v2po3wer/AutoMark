import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  CircleHelp,
  ClipboardPenLine,
  Download,
  FileUp,
  Plus,
  Save,
  UserRoundPlus,
} from 'lucide-react'
import { filename } from '../core/io'
import type { Paper, Project } from '../core/types'
import { attendanceFor } from '../verification/attendance'
import { Empty, Header, Modal, SearchBox, errorText, titles, useDesk, useDirty } from '../ui/common'
import {
  applyBatch,
  codeKey,
  countOf,
  emptyRow,
  label,
  makeRows,
  overlay,
  prepareBatch,
  rowIsScan,
  submitted,
  type Action,
  type Entry,
  type Preview,
} from './entries'
import { marksCsv, readMatrix, type ImportPreview } from './import'
import { rememberMarking, readMarkingResume } from './resume'
import { Details } from './Details'
import { CheckMarks, ImportForm, ImportReview } from './Preview'
import { MarkGrid, type Cursor } from './MarkGrid'
import './marking.css'

const byCandidateName = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' })

type Filter = 'all' | 'manual' | 'draft' | 'edited' | 'submitted' | 'excluded' | 'scan'
const filters: [Filter, string][] = [
  ['manual', 'For entry'],
  ['draft', 'Saved drafts'],
  ['edited', 'Unsaved changes'],
  ['submitted', 'Submitted'],
  ['excluded', 'Absent or withdrawn'],
  ['scan', 'Scans only'],
  ['all', 'All candidates'],
]

type Dialog =
  | { kind: 'help' }
  | { kind: 'confirm'; preview: Preview }
  | { kind: 'import'; raw: string }
  | { kind: 'paste'; plan: ImportPreview; raw?: string }
  | { kind: 'person'; entry: Entry; adding: boolean }
  | { kind: 'discard'; row?: Entry }

function heading(p: Paper) {
  if (p.questions.length === 1 && p.questions[0].mode === 'written')
    return 'Enter the total awarded by hand, out of ' + p.questions[0].right + '.'
  const typed = new Set(p.questions.map((q) => q.mode))
  const hints = [
    (typed.has('one') || typed.has('all')) && 'selected letters for choice questions',
    typed.has('integer') && 'responses for integers',
    typed.has('written') && 'marks awarded for written work',
  ].filter(Boolean)
  return 'Enter ' + hints.join(', ') + '.'
}
function Help({ close }: { close: () => void }) {
  return (
    <Modal
      title="Entering marks by hand"
      onClose={close}
      width={620}
      actions={
        <button className="btn primary" onClick={close}>
          Done
        </button>
      }
    >
      <div className="stack">
        <section>
          <h3>Start with a paper</h3>
          <p>
            Register rows appear automatically. Add unlisted candidates individually or import a CSV. Use a
            single written question in Papers &amp; keys to enter totals. For a mixed paper, make each
            question a choice, an integer or a written mark.
          </p>
        </section>
        <section>
          <h3>Enter a response or a mark</h3>
          <p>
            For choices, enter the selected letters (for example AC). For integer questions, type the
            candidate’s number. For written questions, mark the work yourself and enter the points awarded.
            Zero counts as a genuine entry.
          </p>
        </section>
        <section>
          <h3>Distinguish blanks and absence</h3>
          <p>
            Space marks an intentional blank. Delete the cell contents to leave a response unfinished. In
            candidate details choose Absent for an empty row. Withdraw a saved entry to exclude its marks
            while retaining them.
          </p>
        </section>
        <section>
          <h3>Work across or down</h3>
          <p>
            Enter moves in the direction you choose. Shift+Enter reverses it. Use ↑ and ↓ to stay on the same
            question, Alt+← and Alt+→ to change question, Ctrl+Enter to check one row. Paste a block from a
            spreadsheet and check the preview before applying.
          </p>
        </section>
        <section>
          <h3>Save and submit</h3>
          <p>
            Save progress stores drafts in the project without scoring. Submit marks to include complete
            entries in Results. Select rows for a smaller batch. Submitted rows can be corrected with a
            reason. Use Review for any scanned script.
          </p>
        </section>
      </div>
    </Modal>
  )
}

function initialRow(project: Project, id?: string) {
  if (!id) return
  if (id.startsWith('code:')) {
    const code = id.slice(5)
    const person = project.roster.find((p) => p.code === code)
    if (person) {
      const existing = project.scripts.find(
        (s) => s.studentCode === code && s.paperId === person.paperId && (s.manual || s.status !== 'excluded')
      )
      return { paperId: person.paperId, key: existing?.id || codeKey(code) }
    }
  }
  const script = project.scripts.find((s) => s.id === id)
  if (script) return { paperId: script.paperId, key: script.id }
  if (project.preset.papers.some((p) => p.id === id)) return { paperId: id }
}

export default function MarkEntry() {
  const { project, nav } = useDesk()
  const [initial] = useState(() => {
    const saved = readMarkingResume(project)
    const row = initialRow(project, nav.id || saved?.id)
    return {
      paperId: row?.paperId || project.preset.papers[0].id,
      key: row?.key,
      q: saved && row?.key === saved.id ? saved.question : 0,
    }
  })
  const [id, select] = useState(initial.paperId)
  const paper = project.preset.papers.find((p) => p.id === id) || project.preset.papers[0]
  return (
    <PaperEntry
      key={paper.id}
      paper={paper}
      pick={select}
      initial={paper.id === initial.paperId && initial.key ? { key: initial.key, q: initial.q } : undefined}
    />
  )
}
function PaperEntry({
  paper,
  pick,
  initial,
}: {
  paper: Paper
  pick: (id: string) => void
  initial?: Cursor
}) {
  const { project, current, update, notify, go, nav, run, save } = useDesk()
  const [edits, change] = useState<Map<string, Entry>>(() => new Map())
  const [unlocked, unlock] = useState<Set<string>>(() => new Set())
  const [selection, select] = useState<Set<string>>(() => new Set())
  const [modal, show] = useState<Dialog>()
  const [query, search] = useState('')
  const [anchor, focus] = useState<Cursor | undefined>(initial)
  const base = useMemo(() => makeRows(project, paper), [project.roster, project.scripts, paper])
  const rows = useMemo(() => overlay(base, edits), [base, edits])
  const [filter, choose] = useState<Filter>(() =>
    initial || !base.some((r) => !rowIsScan(r)) ? 'all' : 'manual'
  )
  const [last, remember] = useState<Cursor | undefined>(initial)
  const [byName, sort] = useState(false)
  const counts = useMemo(() => {
    const n: Record<Filter, number> = {
      all: rows.length,
      manual: 0,
      edited: 0,
      scan: 0,
      excluded: 0,
      draft: 0,
      submitted: 0,
    }
    for (const row of rows) {
      if (rowIsScan(row)) {
        n.scan++
        continue
      }
      n.manual++
      if (edits.has(row.key)) n.edited++
      if (row.before?.status === 'pending') n.draft++
      if (submitted(row)) n.submitted++
      if (row.before?.status === 'excluded') n.excluded++
    }
    return n
  }, [rows, edits])
  const filtered = useMemo(() => {
    const term = label(query)
    const output = rows.filter((row) => {
      const scan = rowIsScan(row)
      if ((filter === 'scan' && !scan) || (filter !== 'all' && filter !== 'scan' && scan)) return false
      if (
        (filter === 'edited' && !edits.has(row.key)) ||
        (filter === 'submitted' && !submitted(row)) ||
        (filter === 'draft' && row.before?.status !== 'pending') ||
        (filter === 'excluded' && row.before?.status !== 'excluded')
      )
        return false
      return !term || label([row.name, row.code, ...Object.values(row.fields)].join(' ')).includes(term)
    })
    if (byName) output.sort((a, b) => byCandidateName.compare(a.name, b.name))
    return output
  }, [filter, query, rows, edits, byName])
  const dirty = edits.size > 0
  const selected = selection.size ? rows.filter((r) => selection.has(r.key)) : []
  const drafts = useMemo(
    () => rows.filter((row) => !rowIsScan(row) && row.before?.status === 'pending'),
    [rows]
  )
  const targets = selected.length ? selected : dirty ? [...edits.values()] : drafts
  const visible = new Set(filtered)
  const hidden = targets.filter((row) => !visible.has(row)).length
  useDirty(dirty || modal?.kind === 'person' || modal?.kind === 'import' || modal?.kind === 'paste')
  function close() {
    show(undefined)
  }
  function locate(row: Entry, q = 0) {
    close()
    choose(rowIsScan(row) ? 'all' : 'manual')
    search('')
    focus({ key: row.key, q })
  }
  function stage(items: Entry[]) {
    change((previous) => {
      const next = new Map(previous)
      for (const row of items) next.set(row.key, row)
      return next
    })
  }
  function importRows(items: Entry[]) {
    stage(items)
    select(new Set())
    locate(items[0])
    choose('edited')
    notify(countOf(items.length, 'row') + ' in the grid. Save or submit to keep the changes.', 'info')
  }
  function paste(raw: string, index: number, q: number, single: boolean) {
    const inspect = () => {
      try {
        show({ kind: 'paste', plan: readMatrix(raw, paper, filtered.slice(index), q, single) })
      } catch (e) {
        notify(errorText(e), 'error')
      }
    }
    if (raw.length > 32000) void run('Checking pasted responses', async () => inspect())
    else inspect()
  }
  function check(action: Action, chosen: Entry[]) {
    const inspect = () => {
      try {
        const p = current()
        show({ kind: 'confirm', preview: prepareBatch(p, paper, chosen, action, attendanceFor(p)) })
      } catch (e) {
        notify(errorText(e), 'error')
      }
    }
    if (chosen.length > 500)
      void run('Checking ' + countOf(chosen.length, 'candidate'), async () => inspect())
    else inspect()
  }
  function commit(plan: Preview, checked: Set<string>, reason: string) {
    const fresh = current()
    const batch = applyBatch(fresh, plan, checked, reason)
    update({ scripts: batch.scripts }, batch.message)
    const saved = current().scripts
    if (saved !== batch.scripts) {
      // A concurrent scan can cause mergeScripts to return a new array.
      const byId = new Map(saved.map((s) => [s.id, s]))
      if (!plan.entries.every((e) => byId.get(e.entry.id) === e.entry))
        throw new Error('Could not apply these entries. Check the project and try again.')
    }
    const remaining = new Map(edits)
    const open = new Set(unlocked)
    for (const item of plan.entries) {
      remaining.delete(item.row.key)
      open.delete(item.row.key)
    }
    change(remaining)
    unlock(open)
    select(new Set())
    close()
    const focusRow = plan.entries.find((e) => e.row.key === last?.key) || plan.entries[0]
    const q = focusRow.entry.unmarked?.[0] ?? (last?.key === focusRow.row.key ? last.q : 0)
    rememberMarking(project, focusRow.entry.id, q)
    if (remaining.size === 0) {
      if (filter === 'draft' || filter === 'edited' || filter === 'excluded' || filter === 'submitted')
        choose('manual')
      focus({ key: focusRow.entry.id, q, focus: focusRow.entry.status === 'pending' })
    }
    notify(batch.message.split('. ')[0])
  }
  function revert(row?: Entry) {
    if (row) {
      const remain = new Map(edits)
      remain.delete(row.key)
      change(remain)
      select(new Set([...selection].filter((k) => k !== row.key)))
      unlock(new Set([...unlocked].filter((k) => k !== row.key)))
    } else {
      change(new Map())
      select(new Set())
      unlock(new Set())
    }
    if (filter === 'edited' && (!row || edits.size === 1)) choose('manual')
    close()
  }
  function exportTable() {
    void run('Preparing mark sheet', async () => {
      await save(filename(paper.code + ' manual marks.csv'), marksCsv(paper, base))
    })
  }
  const add = () => show({ kind: 'person', entry: emptyRow(paper), adding: true })
  const upload = () => show({ kind: 'import', raw: '' })
  const returnPage =
    nav.tab === 'review' || nav.tab === 'verification' || nav.tab === 'awards' || nav.tab === 'results'
      ? nav.tab
      : undefined
  const changed = targets.filter((r) => edits.has(r.key)).length
  return (
    <div className="me-page">
      <Header sub="Record marks without a scan. Scanned scripts stay in Review.">
        <button
          className="icon-btn"
          title="Mark entry help"
          aria-label="Mark entry help"
          onClick={() => show({ kind: 'help' })}
        >
          <CircleHelp />
        </button>
        <button
          className="btn"
          disabled={dirty}
          title={
            dirty ? 'Save or discard changes first' : 'Export all manual and unstarted rows on this paper'
          }
          onClick={exportTable}
        >
          <Download />
          Export CSV
        </button>
        <button className="btn" onClick={upload}>
          <FileUp />
          Import marks
        </button>
        <button className="btn primary" onClick={add}>
          <UserRoundPlus />
          Add candidate
        </button>
      </Header>
      {returnPage && (
        <button className="link me-return" onClick={() => go(returnPage)}>
          <ArrowLeft /> Back to {titles[returnPage]}
        </button>
      )}
      <section className="card me-sheet">
        <div className="me-tools">
          <select
            value={paper.id}
            className="input compact"
            aria-label="Paper"
            onChange={(e) => {
              if (dirty) {
                notify('Save or discard these changes before switching papers.', 'info')
                return
              }
              pick(e.target.value)
            }}
          >
            {project.preset.papers.map((p) => (
              <option value={p.id} key={p.id}>
                {p.code} · {p.title}
              </option>
            ))}
          </select>
          {!!rows.length && (
            <>
              <SearchBox placeholder="Name, code or group" value={query} onChange={search} />
              <select
                className="input compact"
                aria-label="Filter entries"
                value={filter}
                onChange={(e) => choose(e.target.value as Filter)}
              >
                {filters.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v} ({counts[k]})
                  </option>
                ))}
              </select>
              <select
                className="input compact"
                aria-label="Entry order"
                value={byName ? 'name' : 'original'}
                onChange={(e) => sort(e.target.value === 'name')}
              >
                <option value="original">Register order</option>
                <option value="name">Name order</option>
              </select>
            </>
          )}
        </div>
        <div className="me-guide">
          <span>
            {heading(paper)} Empty cells stay unfinished. <kbd>Space</kbd> records a blank.
          </span>
          <span>
            {countOf(counts.draft, 'draft')} · {counts.submitted} submitted · {countOf(counts.scan, 'scan')}
          </span>
        </div>
        {filtered.length ? (
          <MarkGrid
            paper={paper}
            rows={filtered}
            edits={edits}
            selected={selection}
            select={select}
            unlocked={unlocked}
            unlock={(row) => unlock((prev) => new Set(prev).add(row.key))}
            change={(e) => stage([e])}
            edit={(entry) => show({ kind: 'person', entry, adding: false })}
            revert={(row) => show({ kind: 'discard', row })}
            submit={(row) => check('submit', [row])}
            scan={(row) => go('review', row.key, 'marking')}
            paste={paste}
            anchor={anchor}
            remember={(row, q) => {
              remember({ key: row.key, q })
              if (row.before?.manual) rememberMarking(project, row.key, q)
            }}
          />
        ) : rows.length ? (
          <div className="me-nothing">
            No matching candidates.{' '}
            <button
              className="link"
              onClick={() => {
                search('')
                choose('all')
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <Empty
            icon={<ClipboardPenLine />}
            heading="Start a mark sheet"
            text="Add a candidate here, import a completed spreadsheet or use the register to prepare rows in advance."
          >
            <div className="actions">
              <button className="btn" onClick={() => go('register')}>
                <Plus />
                Open register
              </button>
              <button className="btn" onClick={add}>
                <UserRoundPlus />
                Add first candidate
              </button>
            </div>
          </Empty>
        )}
        {!!rows.length && (
          <div className="me-actions">
            <div className="me-action-status">
              {selection.size ? (
                <span>
                  <b>{selection.size} selected</b> ·{' '}
                  <button className="link" onClick={() => select(new Set())}>
                    Clear
                  </button>
                </span>
              ) : dirty ? (
                <b>
                  {edits.size} unsaved {edits.size === 1 ? 'row' : 'rows'}
                </b>
              ) : drafts.length ? (
                <b>
                  {drafts.length} saved {drafts.length === 1 ? 'draft' : 'drafts'}
                </b>
              ) : (
                <small>Save drafts to resume later.</small>
              )}
              {!!hidden && <small className="gold">{hidden} outside this filter</small>}
            </div>
            <div className="actions">
              {dirty && (
                <button className="btn small quiet" onClick={() => show({ kind: 'discard' })}>
                  Discard changes
                </button>
              )}
              <button
                className="btn"
                disabled={!changed}
                onClick={() =>
                  check(
                    'draft',
                    targets.filter((r) => edits.has(r.key))
                  )
                }
              >
                <Save />
                Save progress
              </button>
              <button
                className="btn primary"
                disabled={!targets.length}
                onClick={() => check('submit', targets)}
              >
                <Check />
                Submit marks{targets.length ? ' (' + targets.length + ')' : ''}
              </button>
            </div>
          </div>
        )}
      </section>
      {counts.draft > 0 && !dirty && (
        <p className="me-small">
          Resume a draft by entering its missing responses. Use the checkboxes to submit a smaller batch.
        </p>
      )}
      {!!counts.scan && filter !== 'all' && filter !== 'scan' && (
        <p className="me-small">
          Scans are protected.{' '}
          <button className="link" onClick={() => choose('scan')}>
            Show scans
          </button>
        </p>
      )}
      {modal?.kind === 'help' && <Help close={close} />}
      {modal?.kind === 'discard' && (
        <Modal
          title="Discard grid changes?"
          onClose={close}
          actions={
            <>
              <button className="btn" onClick={close}>
                Keep editing
              </button>
              <button className="btn danger" onClick={() => revert(modal.row)}>
                Discard
              </button>
            </>
          }
        >
          <p>
            Unapplied changes {modal.row ? 'for ' + modal.row.name : 'for all ' + edits.size + ' rows'} will
            be lost. Saved marks will stay in the project.
          </p>
        </Modal>
      )}
      {modal?.kind === 'person' && (
        <Details
          paper={paper}
          rows={rows}
          row={modal.entry}
          close={close}
          adding={modal.adding}
          commit={(entry) => {
            stage([entry])
            locate(
              entry,
              entry.values.findIndex((v) => !v)
            )
          }}
          locate={locate}
        />
      )}
      {modal?.kind === 'import' && (
        <ImportForm
          paper={paper}
          rows={rows}
          initial={modal.raw}
          close={close}
          preview={(plan, raw) => show({ kind: 'paste', plan, raw })}
        />
      )}
      {modal?.kind === 'paste' && (
        <ImportReview
          plan={modal.plan}
          close={close}
          back={modal.raw ? () => show({ kind: 'import', raw: modal.raw || '' }) : undefined}
          stage={importRows}
        />
      )}
      {modal?.kind === 'confirm' && (
        <CheckMarks
          plan={modal.preview}
          close={close}
          extra={edits.size - modal.preview.entries.filter((item) => edits.has(item.row.key)).length}
          jump={(row) => {
            const i = modal.preview.entries.find((r) => r.row === row)?.firstProblem
            locate(row, i || 0)
          }}
          commit={(checked, reason) => commit(modal.preview, checked, reason)}
        />
      )}
    </div>
  )
}
