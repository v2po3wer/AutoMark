import { useMemo, useState } from 'react'
import {
  ArrowRight,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  MailMinus,
  ShieldCheck,
  Undo2,
} from 'lucide-react'
import { csv } from '../core/io'
import type { Result } from '../core/types'
import { Modal, NoticeBox, SearchBox, useDesk, dateText, errorText } from '../ui/common'
import { contactLabels, type Contact, type Directory } from './directory'
import { wasAccepted } from './dispatch'
import {
  emptyCommunications,
  excludeFromMail,
  includeInMail,
  jobTitle,
  recordCSV,
  type Exclusion,
} from './preferences'
import { sizeText } from './mailRun'

const categories = [
  ['all', 'All scored'],
  ['usable', 'Address checked'],
  ['missing', 'Missing'],
  ['shared', 'Shared'],
  ['issues', 'Other checks'],
  ['held', 'Excluded'],
  ['accepted', 'Accepted'],
] as const
type Filter = (typeof categories)[number][0]

function groupFor(contact: Contact) {
  if (contact.excluded) return 'held'
  if (['invalid', 'fictional', 'conflict'].includes(contact.state)) return 'issues'
  return contact.state
}
export function Pager({
  count,
  per = 50,
  page,
  change,
}: {
  count: number
  per?: number
  page: number
  change: (n: number) => void
}) {
  if (count <= per) return null
  return (
    <div className="com-pager row gap8">
      <button
        className="icon-btn"
        type="button"
        aria-label="Previous rows"
        disabled={!page}
        onClick={() => change(page - 1)}
      >
        <ChevronLeft />
      </button>
      <small>
        {page * per + 1}–{Math.min(count, (page + 1) * per)} of {count}
      </small>
      <button
        className="icon-btn"
        type="button"
        aria-label="Next rows"
        disabled={(page + 1) * per >= count}
        onClick={() => change(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  )
}

export function Communications({ contacts, onChange }: { contacts: Directory; onChange: () => void }) {
  const { project, current, update, notify, go } = useDesk()
  const [filter, setFilter] = useState<Filter>()
  const [query, search] = useState('')
  const [index, setPage] = useState(0)
  const [extraIndex, setExtraPage] = useState(0)
  const [restore, confirm] = useState<Exclusion>()
  const settings = project.communications || emptyCommunications
  const exclusions = settings.exclusions
  const list = useMemo(() => [...contacts.values()], [contacts])
  const byCode = useMemo(
    () => new Map(list.filter((c) => c.row.script.studentCode).map((c) => [c.row.script.studentCode, c])),
    [list]
  )
  const totals = useMemo(() => {
    const counts: Record<string, number> = { all: list.length }
    for (const c of list) {
      const category = groupFor(c)
      counts[category] = (counts[category] ?? 0) + 1
      if (wasAccepted(project.sent, c.row.script.id)) counts.accepted = (counts.accepted ?? 0) + 1
    }
    return counts
  }, [list, project.sent])
  const visible = useMemo(() => {
    if (!filter) return []
    const keys = query.toLowerCase().trim()
    const rows = list.filter(
      (c) =>
        (filter === 'all' ||
          filter === groupFor(c) ||
          (filter === 'accepted' && wasAccepted(project.sent, c.row.script.id))) &&
        (!keys ||
          [c.row.student, c.row.paper.code, c.row.script.studentCode, c.row.script.id, c.row.script.email]
            .join(' ')
            .toLowerCase()
            .includes(keys))
    )
    return filter === 'shared'
      ? rows.sort((a, b) => a.row.script.email.toLowerCase().localeCompare(b.row.script.email.toLowerCase()))
      : rows
  }, [list, query, filter, project.sent])
  const extraHolds = useMemo(() => {
    if (filter !== 'held') return []
    const term = query.toLowerCase().trim()
    return exclusions.filter(
      (e) =>
        !contacts.has(e.script) &&
        (!e.code || !byCode.has(e.code)) &&
        (!term || e.script.toLowerCase().includes(term) || e.code?.includes(term))
    )
  }, [contacts, exclusions, byCode, filter, query])
  const extraPage = Math.max(0, Math.min(extraIndex, Math.ceil(extraHolds.length / 50) - 1))
  const page = Math.max(0, Math.min(index, Math.ceil(visible.length / 50) - 1))
  const select = (v?: Filter) => {
    setFilter(v)
    setPage(0)
    setExtraPage(0)
    search('')
    confirm(undefined)
  }
  function exclude(row: Result) {
    const latest = current()
    if (latest !== project) {
      notify('The project changed. Review the list again.', 'error')
      return
    }
    try {
      update(
        { communications: excludeFromMail(settings, [row]) },
        'Excluded script ' + row.script.id + ' from email and drafts.',
        false
      )
      onChange()
    } catch (err) {
      notify(errorText(err), 'error')
    }
  }
  function allow(item: Exclusion) {
    if (current() !== project) return
    update(
      { communications: includeInMail(settings, item.script) },
      'Removed the email exclusion for script ' + item.script + '.',
      false
    )
    confirm(undefined)
    onChange()
  }
  return (
    <section className="com-summary card">
      <div className="split gap12 wrap">
        <div>
          <h2 className="row gap8">
            <ShieldCheck size={18} />
            Project email checks
          </h2>
          <small>All papers, before filtering. The server acceptance count may overlap other groups.</small>
        </div>
        <button className="link" onClick={() => select('all')}>
          Manage exclusions <ArrowRight size={14} />
        </button>
      </div>
      <div className="com-count">
        {categories.map(([key, name]) => (
          <button
            key={key}
            className={
              key === 'usable'
                ? 'com-ok'
                : ['missing', 'shared', 'issues'].includes(key) && totals[key]
                  ? 'com-attend'
                  : ''
            }
            onClick={() => select(key)}
          >
            <b>{totals[key] || 0}</b>
            <span>{name}</span>
          </button>
        ))}
      </div>
      {filter && (
        <Modal
          title="Check recipients"
          width={870}
          onClose={() => select()}
          actions={
            <>
              <Pager page={page} count={visible.length} change={setPage} />
              <button className="btn" onClick={() => select()}>
                Done
              </button>
            </>
          }
        >
          <div className="stack">
            <p>
              Exclusions apply to drafts and direct email, even after reopening. They follow the script and
              its current register code. Printing is unaffected.
            </p>
            <div className="split wrap gap8">
              <select
                aria-label="Address check filter"
                className="input compact"
                value={filter}
                onChange={(e) => select(e.target.value as Filter)}
              >
                {categories.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label} ({totals[key] || 0})
                  </option>
                ))}
              </select>
              <SearchBox
                value={query}
                onChange={(s) => {
                  search(s)
                  setPage(0)
                }}
                placeholder="Name, paper, code or address"
              />
            </div>
            {filter === 'shared' && (
              <NoticeBox type="warn">
                A shared mailbox may belong to a family or to the wrong person. These checks also cover
                unticked scripts and register entries without a result. Each draft keeps a separate PDF and
                leaves the address blank.
              </NoticeBox>
            )}
            {filter === 'issues' && (
              <small>
                Check invalid, fictional or conflicting addresses before sharing documents. Use a separate
                address for each pupil.
              </small>
            )}
            <div className="com-directory">
              {visible.slice(page * 50, (page + 1) * 50).map((c) => {
                const r = c.row
                const script = r.script
                const hold = c.excluded
                  ? exclusions.find(
                      (e) => e.script === script.id || (!!e.code && e.code === script.studentCode)
                    )
                  : undefined
                return (
                  <div key={script.id} className="com-contact">
                    <div>
                      <b>{r.student}</b>
                      <small>
                        {r.paper.code} ·{' '}
                        {script.studentCode ? 'Code ' + script.studentCode : 'Ref ' + script.id.slice(0, 8)}
                      </small>
                      {c.excluded && <span className="dispatch-state">Excluded</span>}
                    </div>
                    <div>
                      <span>{script.email || 'No address'}</span>
                      <small className={c.state === 'usable' ? '' : 'gold'}>{c.detail}</small>
                      {wasAccepted(project.sent, script.id) && (
                        <small>Accepted {dateText(project.sent[script.id], true)}</small>
                      )}
                    </div>
                    <div className="row gap8 wrap">
                      <button
                        className="btn small"
                        onClick={() => {
                          select()
                          go(script.manual ? 'marking' : 'review', script.id)
                        }}
                      >
                        Review
                      </button>
                      {hold ? (
                        <button className="btn small" onClick={() => confirm(hold)}>
                          <Undo2 />
                          Restore
                        </button>
                      ) : (
                        <button className="btn small" onClick={() => exclude(r)}>
                          <MailMinus />
                          Exclude
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              {!visible.length && <p className="muted">No pupils in this view.</p>}
              {filter === 'held' && !!extraHolds.length && (
                <details>
                  <summary>Other protected records ({extraHolds.length})</summary>
                  <p>
                    These exclusions have no matching scored script. They remain active if the pupil returns.
                  </p>
                  <Pager count={extraHolds.length} page={extraPage} change={setExtraPage} />
                  {extraHolds.slice(extraPage * 50, (extraPage + 1) * 50).map((e) => (
                    <div key={e.script} className="split gap8">
                      <span>
                        Script {e.script.slice(0, 8)} {e.code && ' · Code ' + e.code}
                      </span>
                      <button className="link" onClick={() => confirm(e)}>
                        Remove exclusion
                      </button>
                    </div>
                  ))}
                </details>
              )}
            </div>
          </div>
          {restore && (
            <Modal
              title="Remove email exclusion?"
              onClose={() => confirm(undefined)}
              actions={
                <>
                  <button className="btn" onClick={() => confirm(undefined)}>
                    Cancel
                  </button>
                  <button className="btn primary" onClick={() => allow(restore)}>
                    Remove exclusion
                  </button>
                </>
              }
            >
              <p>
                Check contact permissions first. Script {restore.script.slice(0, 8)}
                {restore.code ? ' and register code ' + restore.code : ''} can be selected again for drafts
                and email. All address checks still apply.
              </p>
            </Modal>
          )}
        </Modal>
      )}
    </section>
  )
}

export function Records() {
  const { project, run, save } = useDesk()
  const jobs = project.communications?.jobs || []
  const accepted = Object.entries(project.sent)
  return (
    <div className="card padded stack tight">
      <h3>Delivery record</h3>
      <p>
        Prepared files are separate from server acceptances. Acceptance does not confirm arrival in an inbox.
      </p>
      {!!jobs.length && (
        <>
          <div className="com-log">
            {jobs.slice(0, 4).map((job, i) => (
              <div key={i}>
                <b>{jobTitle[job.kind]}</b>
                <small>
                  {dateText(job.at, true)} · {job.count} {job.count === 1 ? 'pupil' : 'pupils'} ·{' '}
                  {sizeText(job.bytes)}
                </small>
              </div>
            ))}
          </div>
          <button
            className="btn"
            onClick={() =>
              void run('Exporting preparation history', () =>
                save('Preparation and delivery.csv', recordCSV(project))
              )
            }
          >
            <Download />
            Preparation history CSV
          </button>
          <small>
            Includes script references and latest acceptances. Up to 250 recent runs, with the latest 50,000
            references in complete batches. Older runs may retain counts only.
          </small>
        </>
      )}
      <button
        className="btn"
        disabled={!accepted.length}
        onClick={() =>
          void run('Export delivery record', () =>
            save('Delivery record.csv', csv([['Script', 'Accepted (UTC)'], ...accepted]))
          )
        }
      >
        <CheckCheck />
        Export log
      </button>
      <small>Latest server acceptance per script. Drafts and outside mail are omitted.</small>
    </div>
  )
}
export function ContactFlag({ contact }: { contact?: Contact }) {
  if (!contact || contact.state === 'usable') return null
  return (
    <small className="gold">
      {contactLabels[contact.state]}
      {contact.state === 'shared' || contact.state === 'conflict' ? ' · To will be blank' : ''}
    </small>
  )
}
