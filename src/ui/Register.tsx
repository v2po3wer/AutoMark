import { recordIssue } from '../sheets/issue'
import { useMemo, useRef, useState } from 'react'
import type { DragEvent, FormEvent } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileUp,
  FileUser,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Upload,
  UsersRound,
} from 'lucide-react'
import { filename, rosterCSV } from '../core/io'
import type { Paper, RosterEntry, Script } from '../core/types'
import { makeSheets } from '../scan/sheets'
import {
  Header,
  Labeled,
  Modal,
  NoticeBox,
  PaperTabs,
  PersonBadge,
  SearchBox,
  Status,
  Tabs,
  errorText,
  inputFile,
  useDesk,
  useDirty,
} from './common'
import {
  availableCode,
  changePaper,
  combineRoster,
  copiesFor,
  planRegister,
  readRegister,
  samplePeople,
  validatedPerson,
} from './registerTools'
import type { ImportMode, RegisterImport, RegisterPlan } from './registerTools'
import './register.css'

type Apply = (plan: RegisterPlan, message: string, practice?: boolean) => void
type Dialog =
  | { kind: 'editor'; person?: RosterEntry }
  | { kind: 'delete'; person: RosterEntry }
  | { kind: 'import'; data: RegisterImport }
type Filter = 'all' | 'linked' | 'waiting' | 'review' | 'email'
type Order = 'code' | 'name' | 'paper'
const fmt = (n: number) => n.toLocaleString('en-GB')
const pupils = (n: number) => fmt(n) + (n === 1 ? ' pupil' : ' pupils')
const scripts = (n: number) => fmt(n) + (n === 1 ? ' script' : ' scripts')
const actionSize = 18

function codeList(codes: string[]) {
  return codes.slice(0, 4).join(', ') + (codes.length > 4 ? ' and ' + fmt(codes.length - 4) + ' more' : '')
}

function CodeWarning({ plan }: { plan: RegisterPlan }) {
  if (!plan.removed.length && !plan.reused.length) return null
  const removed = plan.removed.map((p) => p.code)
  return (
    <NoticeBox type="warn">
      {!!removed.length && (
        <p>
          AutoMark will keep {removed.length === 1 ? 'code' : 'codes'} {codeList(removed)} reserved. Later
          scans using {removed.length === 1 ? 'this code' : 'these codes'} will need an identity check.
        </p>
      )}
      {!!plan.reused.length && (
        <p>
          <b>
            {plan.reused.length === 1 ? 'Code' : 'Codes'} {codeList(plan.reused)}{' '}
            {plan.reused.length === 1 ? 'has' : 'have'} been used before.
          </b>{' '}
          Reprint affected sheets. Every matching scan will require a name and email check in Review.
        </p>
      )}
    </NoticeBox>
  )
}

function Impact({ plan }: { plan: RegisterPlan }) {
  const { project } = useDesk()
  if (!plan.touched) return null
  return (
    <div className="reg-impact">
      <strong>Scanned sheets</strong>
      <p>
        {!!plan.linked && <>{scripts(plan.linked)} matched by code and paper. </>}
        {!!plan.unlinked && <>{scripts(plan.unlinked)} will have no matching register entry. </>}
        {plan.addresses > 0 && (
          <>
            AutoMark will fill {plan.addresses} blank email {plan.addresses === 1 ? 'address' : 'addresses'}
            .{' '}
          </>
        )}
        Existing answers and email addresses stay as recorded.
      </p>
      {!!plan.needsReview && (
        <p>
          {scripts(plan.needsReview)} will need review after this change
          {plan.reopened ? ', including ' + plan.reopened + ' previously checked' : ''}. Verify any
          conflicting pupil details in Review.
        </p>
      )}
      {project.confirmed && (
        <p>
          <b>Confirmed results will reopen.</b> Check the awards again before sending.
        </p>
      )}
    </div>
  )
}

function EditPupil({
  person,
  initialPaper,
  apply,
  close,
}: {
  person?: RosterEntry
  initialPaper: string
  apply: Apply
  close: () => void
}) {
  const { project } = useDesk()
  const papers = project.preset.papers
  const [draft, setDraft] = useState<RosterEntry>(() => {
    if (person) return person
    let code = ''
    try {
      code = availableCode(project)()
    } catch {
      /* An explicit, unregistered printed code is still possible. */
    }
    return { code, name: '', email: '', paperId: initialPaper || papers[0].id, fields: {} }
  })
  const paper = papers.find((p) => p.id === draft.paperId) ?? papers[0]
  const [error, setError] = useState('')
  const [review, setReview] = useState<RegisterPlan>()
  const first = useRef(draft)
  useDirty(draft !== first.current)
  const message = (person ? 'Updated pupil ' : 'Added pupil ') + draft.code
  function save(e: FormEvent) {
    e.preventDefault()
    if (review) return apply(review, message)
    try {
      const row = validatedPerson(draft, project, person)
      const next = person
        ? project.roster.map((p) => (p.code === person.code ? row : p))
        : [...project.roster, row]
      const plan = planRegister(project, next)
      if (!plan.changes) return close()
      if (plan.touched || plan.removed.length || plan.reused.length) setReview(plan)
      else apply(plan, message)
    } catch (e) {
      setError(errorText(e))
    }
  }
  function change(patch: Partial<RosterEntry>) {
    setDraft({ ...draft, ...patch })
    setError('')
  }
  if (review)
    return (
      <Modal
        title={review.touched ? 'Check linked sheets' : 'Check candidate codes'}
        onClose={close}
        actions={
          <>
            <button className="btn" onClick={() => setReview(undefined)}>
              Back
            </button>
            <button className="btn primary" onClick={() => apply(review, message)}>
              Apply changes
            </button>
          </>
        }
      >
        <p>
          <b>{draft.name}</b> · {paper.code} · Code {draft.code}
        </p>
        <CodeWarning plan={review} />
        <Impact plan={review} />
        {review.touched && (
          <p className="muted">
            Only the register and linked scripts in this project will change. Already sent messages stay in
            the delivery history.
          </p>
        )}
      </Modal>
    )
  return (
    <Modal
      title={person ? 'Edit pupil' : 'Add pupil'}
      width={562}
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" form="reg-editor" type="submit">
            {person ? 'Save changes' : 'Add pupil'}
          </button>
        </>
      }
    >
      <form id="reg-editor" className="reg-editor stack" onSubmit={save} noValidate>
        <Labeled label="Pupil name">
          <input
            className="input"
            value={draft.name}
            autoFocus
            required
            maxLength={100}
            onChange={(e) => change({ name: e.target.value })}
            autoComplete="off"
          />
        </Labeled>
        <div className="two">
          <Labeled label="Candidate code" hint="1–999999, no leading zeroes">
            <input
              className="input mono"
              value={draft.code}
              required
              inputMode="numeric"
              onChange={(e) => change({ code: e.target.value.trim() })}
            />
          </Labeled>
          <Labeled label="Paper">
            <select
              className="input"
              value={draft.paperId}
              onChange={(e) => {
                const target = papers.find((p) => p.id === e.target.value)
                if (target) change(changePaper(draft, paper, target))
              }}
            >
              {papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.title}
                </option>
              ))}
            </select>
          </Labeled>
        </div>
        {person && (person.code !== draft.code || person.paperId !== draft.paperId) && (
          <NoticeBox type="warn">
            Reprint this pupil’s sheet. Existing copies still use code {person.code} and the original paper.
          </NoticeBox>
        )}
        {person?.code !== draft.code && project.retiredCodes?.includes(draft.code) && (
          <NoticeBox type="warn">
            This code was used before. Choose an unused code to avoid a manual check on each scan.
          </NoticeBox>
        )}
        <Labeled label="Email address" hint="Optional. Used for individual delivery.">
          <input
            className="input"
            type="email"
            autoComplete="off"
            placeholder="pupil@school.example.org"
            value={draft.email}
            onChange={(e) => change({ email: e.target.value })}
          />
        </Labeled>
        {paper.fields.some((f) => f.role === 'other') && (
          <>
            <div className="two">
              {paper.fields
                .filter((f) => f.role === 'other')
                .map((f) => {
                  const set = (value: string) => change({ fields: { ...draft.fields, [f.id]: value } })
                  return (
                    <Labeled key={f.id} label={f.label}>
                      {f.kind === 'choice' ? (
                        <select
                          className="input"
                          value={draft.fields[f.id] || ''}
                          onChange={(e) => set(e.target.value)}
                        >
                          <option value="">Leave blank</option>
                          {f.options.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          className="input"
                          maxLength={180}
                          value={draft.fields[f.id] || ''}
                          onChange={(e) => set(e.target.value)}
                        />
                      )}
                    </Labeled>
                  )
                })}
            </div>
            <small>Leave unknown details blank for the pupil to complete on the sheet.</small>
          </>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </form>
    </Modal>
  )
}

function DeletePupil({ person, close, apply }: { person: RosterEntry; close: () => void; apply: Apply }) {
  const { project } = useDesk()
  const plan = planRegister(
    project,
    project.roster.filter((p) => p.code !== person.code)
  )
  return (
    <Modal
      title="Remove pupil?"
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn danger" onClick={() => apply(plan, 'Removed pupil ' + person.code)}>
            Remove pupil
          </button>
        </>
      }
    >
      <p>
        Remove <b>{person.name}</b> (code {person.code}) from the register? Scanned pages will stay in this
        project.
      </p>
      <CodeWarning plan={plan} />
      <Impact plan={plan} />
    </Modal>
  )
}

function ImportPreview({ data, apply, close }: { data: RegisterImport; apply: Apply; close: () => void }) {
  const { project } = useDesk()
  const { roster, preset } = project
  const [mode, setMode] = useState<ImportMode>('add')
  const [ack, setAck] = useState(false)
  const plan = useMemo(
    () => planRegister(project, combineRoster(roster, data.people, mode)),
    [project, roster, data, mode]
  )
  const existing = useMemo(() => new Map(roster.map((p) => [p.code, p])), [roster])
  const changed = useMemo(() => new Set(plan.edited.map((p) => p.code)), [plan])
  const reused = useMemo(() => new Set(plan.reused), [plan])
  const ignored = mode === 'add' ? data.people.length - plan.added.length : 0
  const canApply = plan.changes > 0
  const confirm =
    data.practice || plan.touched || plan.removed.length > 0 || plan.edited.length > 0 || reused.size > 0
  const [page, setPage] = useState(0)
  const pages = Math.ceil(data.people.length / 8)
  const practice = data.practice
  const action = practice
    ? 'Load practice CSV'
    : mode === 'replace'
      ? 'Replace register'
      : mode === 'update'
        ? 'Apply import'
        : 'Import pupils'
  const message =
    (practice ? 'Loaded practice register' : 'Imported CSV') +
    ' · ' +
    plan.added.length +
    ' added, ' +
    plan.edited.length +
    ' changed, ' +
    plan.removed.length +
    ' removed'
  return (
    <Modal
      title={practice ? 'Load the practice register?' : 'Preview register import'}
      onClose={close}
      width={760}
      actions={
        <>
          {canApply && confirm && (
            <label className="check reg-accept">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              {practice
                ? 'Use this project for practice and disable live email.'
                : 'I have checked the codes and changes.'}
            </label>
          )}
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!canApply || (confirm && !ack)}
            onClick={() => apply(plan, message, practice)}
          >
            {action}
          </button>
        </>
      }
    >
      <div className="reg-import stack">
        <div className="row gap8">
          <FileSpreadsheet size={18} className="accent" />
          <b className="truncate">{data.source}</b>{' '}
          <span className="muted nowrap">· {pupils(data.people.length)}</span>
        </div>
        {practice && (
          <NoticeBox type="warn">
            This loads fictional pupils for testing and disables live email for this project.
            {!!roster.length &&
              !project.sample &&
              ' Start a separate project to keep practice data away from real records.'}
          </NoticeBox>
        )}
        {!!roster.length && (
          <div className="stack tight">
            <Tabs<ImportMode>
              label="Import mode"
              value={mode}
              onChange={(v) => {
                setMode(v)
                setAck(false)
                setPage(0)
              }}
              list={[
                ['add', 'Add new codes'],
                ['update', 'Update by code'],
                ['replace', 'Replace register'],
              ]}
            />
            <small>
              {mode === 'add'
                ? 'Existing codes are skipped. Current pupils stay in the register.'
                : mode === 'update'
                  ? 'Matching codes use the imported row, including blank cells. Other pupils stay.'
                  : 'Only pupils in this file will remain in the register. Scanned pages are retained.'}
            </small>
          </div>
        )}
        <div className="reg-totals" role="status">
          <span>
            <b>{fmt(plan.added.length)}</b> new
          </span>
          <span>
            <b>{fmt(plan.edited.length)}</b> updated
          </span>
          <span>
            <b>{fmt(plan.removed.length)}</b> removed
          </span>
          {!!ignored && (
            <span>
              <b>{fmt(ignored)}</b> skipped
            </span>
          )}
          <span>
            <b>{fmt(plan.roster.length)}</b> total
          </span>
        </div>
        <CodeWarning plan={plan} />
        {(!!data.generated || !!data.ignored.length || !!data.unused.length) && (
          <NoticeBox type="warn">
            {!!data.generated && (
              <p>
                {fmt(data.generated)} missing {data.generated === 1 ? 'code was' : 'codes were'} assigned
                automatically. Use the original codes to match printed sheets.
              </p>
            )}
            {!!data.ignored.length && (
              <p>Ignored columns · {data.ignored.map((c) => c || '(blank)').join(', ')}</p>
            )}
            {!!data.unused.length && (
              <p>
                These details do not apply to the assigned paper and will be skipped.{' '}
                {data.unused.slice(0, 3).join(' · ')}
                {data.unused.length > 3 ? ' and ' + fmt(data.unused.length - 3) + ' more' : ''}
              </p>
            )}
          </NoticeBox>
        )}
        <div className="reg-preview">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Paper</th>
                  <th>Pupil</th>
                  <th>Email</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.people.slice(page * 8, (page + 1) * 8).map((p) => {
                  const old = existing.get(p.code),
                    edit = changed.has(p.code)
                  const paper = preset.papers.find((x) => x.id === p.paperId)!
                  const oldPaper = old && edit ? preset.papers.find((x) => x.id === old.paperId) : undefined
                  const details = edit ? groupDetails(p, paper) : ''
                  const previous = old && oldPaper ? groupDetails(old, oldPaper) : ''
                  return (
                    <tr key={p.code}>
                      <td>{p.code}</td>
                      <td>
                        {paper.code}
                        {oldPaper && oldPaper !== paper && <small>Was {oldPaper.code}</small>}
                      </td>
                      <td>
                        {p.name}
                        {edit && old?.name !== p.name && <small>Was {old?.name}</small>}
                        {details !== previous && (
                          <>
                            <span className="reg-changes">{details || 'Blank'}</span>
                            <small>Was {previous || 'blank'}</small>
                          </>
                        )}
                      </td>
                      <td>
                        {p.email || '–'}
                        {edit && old?.email !== p.email && <small>Was {old?.email || 'blank'}</small>}
                      </td>
                      <td>
                        {!old ? 'Add' : mode === 'add' ? 'Skip' : edit ? 'Update' : 'Keep'}
                        {reused.has(p.code) && <small>Check code</small>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="row gap8 reg-pagination">
              <button
                className="icon-btn"
                disabled={!page}
                aria-label="Previous preview page"
                onClick={() => setPage(page - 1)}
              >
                <ArrowLeft />
              </button>
              <small>
                {page + 1} / {pages}
              </small>
              <button
                className="icon-btn"
                disabled={page + 1 >= pages}
                aria-label="Next preview page"
                onClick={() => setPage(page + 1)}
              >
                <ArrowRight />
              </button>
            </div>
          )}
        </div>
        {!!plan.addressChanges && (
          <p>
            <b>{plan.addressChanges}</b> existing email{' '}
            {plan.addressChanges === 1 ? 'address will' : 'addresses will'} change in the register.
          </p>
        )}
        <Impact plan={plan} />
        {!canApply && (
          <p className="muted">
            No changes to apply. {ignored ? 'Choose Update by code to change existing pupils.' : ''}
          </p>
        )}
      </div>
    </Modal>
  )
}

function RegisterStart({
  choose,
  template,
  dragging,
}: {
  choose: () => void
  template: () => void
  dragging: boolean
}) {
  const { project } = useDesk()
  const labels = [
    ...new Set(
      project.preset.papers.flatMap((p) => p.fields.filter((f) => f.role === 'other').map((f) => f.label))
    ),
  ]
  return (
    <div className="reg-start">
      <div className={'card reg-drop' + (dragging ? ' active' : '')}>
        <span className="big-ico">
          <FileSpreadsheet />
        </span>
        <h2>{dragging ? 'Drop your CSV here' : 'Start with a class list'}</h2>
        <p>Drop a CSV here or choose a file. You can also add pupils individually.</p>
        <button className="btn primary" onClick={choose}>
          <FileUp />
          Import CSV
        </button>
        <button className="link" onClick={template}>
          <Download />
          Download CSV template
        </button>
      </div>
      <div className="card reg-guide">
        <h3>What to include</h3>
        <p>Use one row per pupil. Replace the sample rows before importing.</p>
        <dl>
          <dt>Code</dt>
          <dd>
            A unique number from 1 to 999999. Leave blank for a new code. Keep existing codes when matching
            scans.
          </dd>
          <dt>Paper</dt>
          <dd>{project.preset.papers.map((p) => p.code).join(', ')}</dd>
          <dt>Name</dt>
          <dd>The name to print on the sheet and documents.</dd>
          <dt>Email</dt>
          <dd>Optional, for individual delivery.</dd>
          {!!labels.length && (
            <>
              <dt>Details</dt>
              <dd>{labels.join(', ')}. Leave unknown values blank.</dd>
            </>
          )}
        </dl>
      </div>
    </div>
  )
}

function groupDetails(person: RosterEntry, paper: Paper) {
  return paper.fields
    .filter((f) => f.role === 'other' && person.fields[f.id])
    .map((f) => f.label + ' ' + person.fields[f.id])
    .join(' · ')
}

function scanIndex(scripts: Script[]) {
  const byCode = new Map<string, Script[]>()
  for (const s of scripts) {
    if (!s.studentCode || s.status === 'excluded') continue
    if (!byCode.has(s.studentCode)) byCode.set(s.studentCode, [])
    byCode.get(s.studentCode)!.push(s)
  }
  return byCode
}

export default function Register() {
  const desk = useDesk()
  const { project, update, notify, save, run, go, nav } = desk
  const { roster, preset } = project
  const [paperId, setPaper] = useState(nav.id && preset.papers.some((p) => p.id === nav.id) ? nav.id : '')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [order, setOrder] = useState<{ field: Order; descending: boolean }>({
    field: 'code',
    descending: false,
  })
  const [page, setPage] = useState(0)
  const [dialog, setDialog] = useState<Dialog>()
  const [dragging, setDragging] = useState(false)
  const [prefill, setPrefill] = useState(true)
  const [printEmail, setPrintEmail] = useState(false)
  const table = useRef<HTMLDivElement>(null)
  const papers = useMemo(() => new Map(preset.papers.map((p) => [p.id, p])), [preset.papers])
  const scans = useMemo(() => scanIndex(project.scripts), [project.scripts])
  const retired = useMemo(() => new Set(project.retiredCodes), [project.retiredCodes])
  const people = useMemo(() => new Map(roster.map((p) => [p.code, p])), [roster])
  const unknown = useMemo(
    () =>
      project.scripts.filter(
        (s) => s.status !== 'excluded' && s.studentCode && people.get(s.studentCode)?.paperId !== s.paperId
      ),
    [project.scripts, people]
  )
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of roster) map.set(p.paperId, (map.get(p.paperId) || 0) + 1)
    return map
  }, [roster])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const result = roster.filter((p) => {
      if (paperId && p.paperId !== paperId) return false
      const found = scans.get(p.code)?.filter((s) => s.paperId === p.paperId)
      if (filter === 'linked' && !found?.length) return false
      if (filter === 'waiting' && found?.length) return false
      if (filter === 'review' && !found?.some((s) => s.status === 'pending')) return false
      if (filter === 'email' && p.email) return false
      return (
        !q ||
        [p.code, p.name, p.email, papers.get(p.paperId)?.code || '', ...Object.values(p.fields)].some(
          (value) => value.toLowerCase().includes(q)
        )
      )
    })
    return result.sort((a, b) => {
      const compare =
        order.field === 'code'
          ? Number(a.code) - Number(b.code)
          : order.field === 'paper'
            ? papers
                .get(a.paperId)!
                .code.localeCompare(papers.get(b.paperId)!.code, 'en-GB', { numeric: true })
            : a.name.localeCompare(b.name, 'en-GB', { numeric: true })
      return (order.descending ? -compare : compare) || Number(a.code) - Number(b.code)
    })
  }, [roster, search, paperId, scans, filter, papers, order])
  const pageSize = 20,
    pages = Math.max(1, Math.ceil(rows.length / pageSize)),
    current = Math.min(page, pages - 1)
  const start = current * pageSize,
    end = Math.min(start + pageSize, rows.length)
  const displayed = paperId ? [papers.get(paperId)!] : preset.papers
  const anyChoice = displayed.some((p) => p.fields.some((f) => f.kind === 'choice'))
  const anyEmail = displayed.some((p) => p.fields.some((f) => f.role === 'email'))
  const hasDetails = displayed.some((p) => p.fields.some((f) => f.role === 'other'))
  const close = () => setDialog(undefined)
  function reset() {
    setPaper('')
    setSearch('')
    setFilter('all')
    setPage(0)
  }
  function apply(plan: RegisterPlan, message: string, practice = false) {
    const sample = practice || project.sample
    update(
      { roster: plan.roster, scripts: plan.scripts, sample, retiredCodes: plan.retiredCodes },
      message,
      plan.touched || !!(practice && !project.sample)
    )
    if (dialog?.kind === 'import' || !plan.roster.length) reset()
    close()
    notify(message + (plan.needsReview ? ' · ' + scripts(plan.needsReview) + ' to review' : ''))
  }
  function load(file: File) {
    setDragging(false)
    if (!file.name.toLowerCase().endsWith('.csv')) return notify('Choose a CSV register.', 'error')
    void run('Checking register', async () => {
      const data = readRegister(await file.text(), file.name, project)
      setDialog({ kind: 'import', data })
    })
  }
  async function choose() {
    const [file] = await inputFile('.csv,text/csv')
    if (file) load(file)
  }
  function drop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    if (e.dataTransfer.files.length !== 1) return notify('Drop one CSV file at a time.', 'error')
    load(e.dataTransfer.files[0])
  }
  const exportList = (template = false) =>
    void run('Preparing CSV', async () => {
      const label = template
        ? 'Register template'
        : (paperId ? papers.get(paperId)!.code : project.name) + ' register'
      await save(
        filename(label).slice(0, 100) + '.csv',
        rosterCSV(preset, template ? samplePeople(preset) : rows)
      )
    })
  const print = (list: RosterEntry[]) =>
    void run('Preparing personalised sheets', async (progress) => {
      progress(pupils(list.length) + ' · One sheet per pupil')
      const name =
        list.length === 1
          ? 'Sheet ' + list[0].code
          : 'Named sheets · ' + (paperId ? papers.get(paperId)!.code : project.name)
      const bytes = await makeSheets(preset, copiesFor(preset, list, prefill, printEmail))
      if (await save(filename(name).slice(0, 100) + '.pdf', bytes))
        recordIssue(desk, [...new Set(list.map((person) => papers.get(person.paperId)!))])
    })
  function jump(next: number) {
    setPage(next)
    table.current?.scrollIntoView({ block: 'start' })
  }
  function heading(field: Order, label: string) {
    const active = order.field === field
    const Direction = active ? (order.descending ? ArrowDown : ArrowUp) : ArrowUpDown
    return (
      <th scope="col" aria-sort={active ? (order.descending ? 'descending' : 'ascending') : 'none'}>
        <button
          className="reg-sort"
          onClick={() => {
            setOrder({ field, descending: active && !order.descending })
            setPage(0)
          }}
        >
          {label}
          <Direction size={12} />
        </button>
      </th>
    )
  }
  return (
    <>
      <Header sub="The printed code and paper link each personalised sheet to one pupil.">
        {!!roster.length && (
          <>
            <button className="btn quiet" onClick={() => exportList(true)}>
              <Download />
              CSV template
            </button>
            <button className="btn" onClick={choose}>
              <FileUp />
              Import CSV
            </button>
          </>
        )}
        <button className="btn primary" onClick={() => setDialog({ kind: 'editor' })}>
          <Plus />
          Add pupil
        </button>
      </Header>
      <div
        className={'reg stack' + (dragging ? ' is-over' : '')}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={drop}
      >
        {!!unknown.length && (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={() => go('review', unknown[0].id, 'register')}>
                Check scan
                <ChevronRight size={14} />
              </button>
            }
          >
            {scripts(unknown.length)} {unknown.length === 1 ? 'has' : 'have'} no matching code and paper.
            Import the original register or check the pupil details.
          </NoticeBox>
        )}
        {!roster.length ? (
          <RegisterStart choose={choose} template={() => exportList(true)} dragging={dragging} />
        ) : (
          <>
            <div className="split wrap reg-filters">
              <PaperTabs
                papers={preset.papers}
                value={paperId}
                onChange={(id) => {
                  setPaper(id)
                  setPage(0)
                }}
                counts={(id) => (id ? counts.get(id) || 0 : roster.length)}
              />
              <div className="row gap8">
                <SearchBox
                  placeholder="Find name, code or group"
                  value={search}
                  onChange={(q) => {
                    setSearch(q)
                    setPage(0)
                  }}
                />
                <select
                  className="input compact"
                  aria-label="Register filter"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value as Filter)
                    setPage(0)
                  }}
                >
                  <option value="all">All pupils</option>
                  <option value="linked">With scans</option>
                  <option value="waiting">Awaiting scan</option>
                  <option value="review">Needs review</option>
                  <option value="email">Missing email</option>
                </select>
              </div>
            </div>
            <div className="card reg-print">
              <span className="glyph">
                <FileUser />
              </span>
              <div className="grow">
                <h3>Personalised sheets</h3>
                <small>One A4 page per matching pupil. Unknown details stay blank.</small>
              </div>
              <div className="stack tight">
                {anyChoice && (
                  <label className="check">
                    <input type="checkbox" checked={prefill} onChange={(e) => setPrefill(e.target.checked)} />
                    Shade known choices
                  </label>
                )}
                {anyEmail && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={printEmail}
                      onChange={(e) => setPrintEmail(e.target.checked)}
                    />
                    Print email addresses
                  </label>
                )}
              </div>
              <button className="btn primary" disabled={!rows.length} onClick={() => print(rows)}>
                <Printer />
                Named sheets ({fmt(rows.length)})
              </button>
            </div>
            <div className="card reg-list" ref={table}>
              <div className="card-top">
                <div className="row gap12">
                  <UsersRound size={actionSize} className="muted" />
                  <h2>{pupils(rows.length)}</h2>
                  {rows.length !== roster.length && (
                    <button className="link" onClick={reset}>
                      Clear filters
                    </button>
                  )}
                </div>
                <button
                  className="btn small"
                  disabled={!rows.length}
                  title={'Export ' + pupils(rows.length) + ' in this view'}
                  onClick={() => exportList()}
                >
                  <Download />
                  Export CSV
                </button>
              </div>
              {dragging && (
                <div className="reg-file-overlay">
                  <Upload size={19} />
                  Drop CSV to preview
                </div>
              )}
              {!!rows.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        {heading('code', 'Code')}
                        {heading('name', 'Pupil')}
                        {heading('paper', 'Paper')}
                        {hasDetails && <th scope="col">Details</th>}
                        <th scope="col">Scan</th>
                        <th scope="col" className="right">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(start, end).map((p) => {
                        const paper = papers.get(p.paperId)!
                        const linked = scans.get(p.code)?.filter((s) => s.paperId === p.paperId) ?? []
                        const scan = linked.find((s) => s.status === 'pending') ?? linked[0]
                        const details = groupDetails(p, paper)
                        const edit = () => setDialog({ kind: 'editor', person: p })
                        return (
                          <tr key={p.code}>
                            <td className="mono">
                              {p.code}
                              {retired.has(p.code) && (
                                <small
                                  className="reg-reused"
                                  title="Previously assigned code. Compare the printed name with the register and verify the email in Review."
                                >
                                  Reused
                                </small>
                              )}
                            </td>
                            <td>
                              <button className="reg-pupil" onClick={edit} title={'Edit ' + p.name}>
                                <PersonBadge name={p.name} />
                                <span className="grow">
                                  <b className="truncate">{p.name}</b>
                                  <small className="truncate">{p.email || 'No email'}</small>
                                </span>
                              </button>
                            </td>
                            <td>
                              <span className="reg-paper">{paper.code}</span>
                            </td>
                            {hasDetails && (
                              <td>
                                <span className="reg-details" title={details}>
                                  {details || '–'}
                                </span>
                              </td>
                            )}
                            <td>
                              {scan ? (
                                <button
                                  className="reg-scan"
                                  title={'Open ' + p.name + ' in Review'}
                                  onClick={() => go('review', scan.id, 'register')}
                                >
                                  <Status s={scan} />
                                  {linked.length > 1 && <small>+{linked.length - 1}</small>}
                                  <ChevronRight size={12} />
                                </button>
                              ) : (
                                <span className="reg-wait">Awaiting scan</span>
                              )}
                            </td>
                            <td>
                              <div className="row reg-actions">
                                <button
                                  className="icon-btn"
                                  title="Save individual sheet"
                                  aria-label={'Save sheet for ' + p.name}
                                  onClick={() => print([p])}
                                >
                                  <Printer />
                                </button>
                                <button
                                  className="icon-btn"
                                  title="Edit pupil"
                                  aria-label={'Edit ' + p.name}
                                  onClick={edit}
                                >
                                  <Pencil />
                                </button>
                                <button
                                  className="icon-btn delete"
                                  title="Remove pupil"
                                  aria-label={'Remove ' + p.name}
                                  onClick={() => setDialog({ kind: 'delete', person: p })}
                                >
                                  <Trash2 />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="reg-no-matches">
                  No matching pupils.{' '}
                  <button className="link" onClick={reset}>
                    Clear filters
                  </button>
                </div>
              )}
              {!!rows.length && (
                <div className="card-bottom">
                  <small>
                    {fmt(start + 1)}–{fmt(end)} of {fmt(rows.length)}
                  </small>
                  <div className="row gap8">
                    <button
                      className="icon-btn"
                      disabled={!current}
                      aria-label="Previous register page"
                      onClick={() => jump(current - 1)}
                    >
                      <ArrowLeft />
                    </button>
                    <small>
                      {current + 1} / {pages}
                    </small>
                    <button
                      className="icon-btn"
                      disabled={current + 1 >= pages}
                      aria-label="Next register page"
                      onClick={() => jump(current + 1)}
                    >
                      <ArrowRight />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {dialog?.kind === 'editor' && (
        <EditPupil initialPaper={paperId} person={dialog.person} close={close} apply={apply} />
      )}
      {dialog?.kind === 'delete' && <DeletePupil person={dialog.person} close={close} apply={apply} />}
      {dialog?.kind === 'import' && <ImportPreview data={dialog.data} close={close} apply={apply} />}
    </>
  )
}
