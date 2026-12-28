import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, ClipboardList, MailOpen, Printer } from 'lucide-react'
import { filename } from '../core/io'
import type { Kind } from '../print/design'
import { NoticeBox, useDesk } from '../ui/common'
import { Pager } from './Communications'
import {
  checklistCSV,
  groupOptions,
  schoolGroup,
  specialOrders,
  sectionHeading,
  type packets,
  type releaseChecks,
} from './dispatch'

const recovery = {
  documents: ['Choose at least one document.', 'Include score reports'],
  filters: ['No pupils match the current filters.', 'Clear filters'],
  ineligible: ['None of the matching pupils qualify for these documents.', 'Include score reports'],
  omitted: ['All eligible pupils are unticked.', 'Select matching pupils'],
}

export function DispatchPanel({
  email,
  plan,
  checks,
  checkMessage,
  paused,
  allHeld,
  kinds,
  order,
  sort,
  exclude,
  recover,
  children,
}: {
  email: boolean
  plan: ReturnType<typeof packets>
  checks: ReturnType<typeof releaseChecks>
  checkMessage: boolean
  paused: boolean
  allHeld: boolean
  kinds: Kind[]
  order: string
  sort: (order: string) => void
  exclude: (id: string) => void
  recover: () => void
  children?: ReactNode
}) {
  const { project, run, save, go } = useDesk()
  const groups = useMemo(() => groupOptions(project.preset), [project.preset])
  const group = groups.get(order) || sectionHeading(order)
  const { chosen, empty, total } = plan
  const ungrouped = group ? chosen.filter((r) => !schoolGroup(r, order)).length : 0
  const { warnings, checks: pupils } = checks
  const [issuePage, setIssuePage] = useState(0)
  const issueRows = useMemo(() => [...pupils.values()], [pupils])
  const page = Math.min(issuePage, Math.max(0, Math.ceil(pupils.size / 50) - 1))
  const Icon = email ? MailOpen : Printer
  const channel = email ? 'Draft' : 'Print'
  const review = warnings.length > 0 || pupils.size > 0 || checkMessage
  const ready = project.confirmed && !empty && !review && !paused

  function exportChecklist() {
    if (!project.confirmed || !chosen.length) return
    void run('Preparing staff checklist', async () => {
      const file = filename(project.name).slice(0, 83) + ' ' + channel.toLowerCase() + ' checklist.csv'
      await save(file, checklistCSV(chosen, kinds, group, pupils, email ? project.sent : undefined, order))
    })
  }
  return (
    <section className="card padded stack dispatch-panel">
      <div className="split wrap">
        <div className="row gap12">
          <span className="glyph">
            <Icon />
          </span>
          <h2>{email ? 'Email drafts' : 'Print run'}</h2>
        </div>
        <span className={'dispatch-state ' + (ready ? 'ready' : review ? 'attention' : '')}>
          {empty
            ? 'Empty selection'
            : paused || !project.confirmed
              ? 'Preview only'
              : review
                ? 'Check details'
                : 'Selection ready'}
        </span>
      </div>
      <div className="packet-stats" aria-live="polite">
        <div>
          <b>{chosen.length}</b> {chosen.length === 1 ? 'pupil' : 'pupils'}
        </div>
        <div>
          <b>{total}</b> {total === 1 ? 'document' : 'documents'}
        </div>
      </div>
      {allHeld ? (
        <NoticeBox type="warn">
          Every scored pupil is excluded from email. Use Manage exclusions above to review permissions.
        </NoticeBox>
      ) : empty ? (
        <NoticeBox type="warn">
          <div>{recovery[empty][0]}</div>
          <button className="link" onClick={recover}>
            {recovery[empty][1]}
          </button>
        </NoticeBox>
      ) : (
        <>
          <label className="dispatch-order">
            Packet order
            <select
              aria-label="Packet order"
              className="input"
              value={order}
              onChange={(e) => sort(e.target.value)}
            >
              <option value="rank">Paper, then rank</option>
              <option value="paper-name">Paper, then name</option>
              <option value="name">Name across all papers</option>
              {[...specialOrders].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              {[...groups].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}, then name
                </option>
              ))}
            </select>
          </label>
          {['surname', 'year-form', 'teacher-class', 'school-year'].includes(order) && (
            <small>Check family names. AutoMark uses the text before a comma or the last word.</small>
          )}
          {!!ungrouped && (
            <small className="gold">
              {ungrouped} without a {group} value will appear last.
            </small>
          )}
          {checkMessage && (
            <small className="error">Correct the fields under Personal message before saving drafts.</small>
          )}
          {!!warnings.length && (
            <div className="dispatch-warning">
              <AlertTriangle size={16} />
              <div>
                {warnings.map((warning, i) => (
                  <p key={i}>{warning}</p>
                ))}
                <button className="link" onClick={() => go('designs')}>
                  Edit details
                </button>
              </div>
            </div>
          )}
          {!!pupils.size && (
            <details className="packet-checks">
              <summary>
                <AlertTriangle size={16} />
                <span className="grow">
                  {pupils.size} {pupils.size === 1 ? 'pupil' : 'pupils'} to check
                </span>
                <ChevronDown size={16} />
              </summary>
              <div className="packet-checks-body">
                <small>
                  {email
                    ? 'Check addresses across all papers and the register before sharing drafts. Blank addresses can be filled later.'
                    : 'Check missing names and distinguish pupils with the same name by script reference.'}
                </small>
                <Pager page={page} count={issueRows.length} change={setIssuePage} />
                {issueRows.slice(page * 50, (page + 1) * 50).map(({ row, identity, address }) => (
                  <div className="packet-issue" key={row.script.id}>
                    <b>{row.student}</b>
                    <small>
                      {row.paper.code} · {row.script.id.slice(0, 8)} ·{' '}
                      {[identity, address].filter(Boolean).join(' · ')}
                    </small>
                    <div className="row gap12">
                      <button
                        className="link"
                        onClick={() => go(row.script.manual ? 'marking' : 'review', row.script.id)}
                      >
                        Review script
                      </button>
                      <button className="link" onClick={() => exclude(row.script.id)}>
                        Deselect
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
      {children}
      <div className="dispatch-checklist stack tight">
        <button className="btn" disabled={!project.confirmed || !!empty} onClick={exportChecklist}>
          <ClipboardList /> {channel} checklist CSV
        </button>
        <small>
          Private staff copy with names, document counts and tick columns in {email ? 'draft' : 'print'}{' '}
          order. Scores and email addresses are omitted.
        </small>
      </div>
    </section>
  )
}
