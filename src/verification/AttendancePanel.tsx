import { useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Download,
  ListChecks,
  UsersRound,
} from 'lucide-react'
import { csv, filename } from '../core/io'
import type { Project, Script } from '../core/types'
import { Empty, Modal, NoticeBox, SearchBox, dateText, useDesk } from '../ui/common'
import {
  attendanceLabel,
  recordAttendance,
  type AttendanceReport,
  type AttendanceRow,
  type LinkState,
} from './attendance'
import { commit } from './commit'
import { countText } from './model'
import PasteAttendance from './PasteAttendance'

export function attendanceCsv(p: Project, entries: AttendanceRow[]) {
  const papers = new Map(p.preset.papers.map((paper) => [paper.id, paper.code]))
  return csv([
    [
      'Paper',
      'Code',
      'Candidate',
      'Attendance',
      'Absence in Mark entry',
      'Status',
      'Active scripts',
      'Recorded at (UTC)',
    ],
    ...entries.map((row) => [
      papers.get(row.person.paperId) ?? '',
      row.person.code,
      row.person.name,
      row.decision ?? '',
      row.absence ? 'Yes' : '',
      attendanceLabel[row.state],
      row.included.length,
      row.at ?? '',
    ]),
  ])
}
const limit = 25
type Filter = LinkState | 'attention' | 'all'
function needsCheck(row: AttendanceRow) {
  return row.state !== 'matched' && row.state !== 'absent'
}

export default function Attendance({ report }: { report: AttendanceReport }) {
  const desk = useDesk()
  const { project: p, go, save, run } = desk
  const [paper, setPaper] = useState('')
  const [search, setSearch] = useState('')
  const [state, setState] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const [paste, setPaste] = useState(false)
  const papers = new Map(p.preset.papers.map((item) => [item.id, item.code]))
  const query = search.trim().toLocaleLowerCase('en-GB').normalize()
  const entries = report.entries.filter(
    (row) =>
      (!paper || row.person.paperId === paper) &&
      (state === 'all' || (state === 'attention' ? needsCheck(row) : row.state === state)) &&
      (!query ||
        [row.person.name, row.person.code].join(' ').toLocaleLowerCase('en-GB').normalize().includes(query))
  )
  const shown = Math.max(0, Math.min(page, Math.ceil(entries.length / limit) - 1))
  const first = shown * limit
  function open(s: Script) {
    if (s.manual) go('marking', s.id, 'verification')
    else go('review', s.id)
  }
  const noRegister = !p.roster.length
  return (
    <div className="stack">
      <div className="vfy-metrics">
        <div>
          <small>Registered</small>
          <b>{report.entries.length.toLocaleString('en-GB')}</b>
        </div>
        <div>
          <small>With a linked script</small>
          <b>{report.received.toLocaleString('en-GB')}</b>
        </div>
        <div>
          <small>Absent on register</small>
          <b>{report.absent.toLocaleString('en-GB')}</b>
        </div>
        <div>
          <small>No script or absence</small>
          <b className={report.missing ? 'gold' : ''}>{report.missing.toLocaleString('en-GB')}</b>
        </div>
      </div>
      {!!report.otherAbsences.length && (
        <NoticeBox
          action={
            <button className="link" onClick={() => open(report.otherAbsences[0])}>
              Check in Mark entry <ArrowRight />
            </button>
          }
        >
          {countText(report.otherAbsences.length, 'recorded absence')} outside this register. These records
          are excluded from results and from the register totals above.
        </NoticeBox>
      )}
      {!!report.conflicts && (
        <NoticeBox type="warn">
          <b>
            {report.conflicts} attendance {report.conflicts === 1 ? 'conflict needs' : 'conflicts need'} a
            decision.
          </b>{' '}
          Check for a returned paper or a mark against a recorded absence. Correct the attendance entry or
          open Mark entry to change a recorded absence there.
          {!!report.orphanConflicts.length && (
            <div>
              <button className="link" onClick={() => open(report.orphanConflicts[0])}>
                Check an unlinked absence <ArrowRight />
              </button>
            </div>
          )}
        </NoticeBox>
      )}
      {!!report.stale && (
        <NoticeBox type="warn">
          The register changed after {report.stale} attendance{' '}
          {report.stale === 1 ? 'entry was' : 'entries were'} made. Check the current names and record
          attendance again or clear the old entry.
        </NoticeBox>
      )}
      {noRegister ? (
        <Empty
          icon={<UsersRound />}
          heading="No register for this competition"
          text="Anonymous papers count towards the headcounts in the checklist. A register lets you track attendance by candidate code."
        >
          <button className="btn" onClick={() => go('register')}>
            Open register <ArrowRight />
          </button>
        </Empty>
      ) : (
        <>
          <section className="card">
            <div className="card-top wrap">
              <div className="grow">
                <h2>Attendance register</h2>
                <p>
                  Only an exact code on the right paper links a script. Attendance does not award marks or
                  change headcounts.
                </p>
              </div>
              <button className="btn small" onClick={() => setPaste(true)}>
                <ClipboardPaste /> Paste codes
              </button>
              <button className="btn small" disabled={!entries.length} onClick={() => setConfirm(true)}>
                <Download />
                Export attendance
              </button>
            </div>
            <div className="vfy-filters">
              <SearchBox
                placeholder="Name or code"
                value={search}
                onChange={(v) => {
                  setSearch(v)
                  setPage(0)
                }}
              />
              <select
                className="input"
                aria-label="Attendance paper"
                value={paper}
                onChange={(e) => {
                  setPaper(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">All papers</option>
                {p.preset.papers.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.code} · {q.title}
                  </option>
                ))}
              </select>
              <select
                className="input"
                aria-label="Attendance filter"
                value={state}
                onChange={(e) => {
                  setState(e.target.value as Filter)
                  setPage(0)
                }}
              >
                <option value="all">All candidates</option>
                <option value="attention">Needs attention</option>
                {Object.entries(attendanceLabel).map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
              </select>
            </div>
            <div className="table-wrap">
              <table className="table vfy-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Link</th>
                    <th>Attendance</th>
                    <th>
                      <span className="vfy-sr">Next action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.slice(first, first + limit).map((row) => {
                    const { person, included, absence, decision } = row
                    return (
                      <tr key={person.code}>
                        <td>
                          <b>{person.name}</b>
                          <small>
                            {papers.get(person.paperId)} · {person.code}
                          </small>
                        </td>
                        <td>
                          <span
                            className={
                              'pill ' +
                              (row.state === 'matched' ? 'ready' : needsCheck(row) ? 'pending' : 'neutral')
                            }
                          >
                            {attendanceLabel[row.state]}
                          </span>
                          {included.length > 1 && <small>{included.length} active scripts</small>}
                        </td>
                        <td>
                          <select
                            className="input compact"
                            aria-label={'Attendance for ' + person.name + ' · ' + person.code}
                            value={row.stale ? 'changed' : (decision ?? 'clear')}
                            onChange={(e) => {
                              const status = e.target.value as 'present' | 'absent' | 'clear'
                              commit(
                                desk,
                                (q, at) => recordAttendance(q, [person], status, at),
                                'Attendance for code ' +
                                  person.code +
                                  ' ' +
                                  (status === 'clear' ? 'cleared' : 'marked ' + status)
                              )
                            }}
                          >
                            {row.stale && (
                              <option value="changed" disabled>
                                Check again
                              </option>
                            )}
                            <option value="clear">{absence ? 'Absent in Mark entry' : 'Unrecorded'}</option>
                            <option value="present">Present</option>
                            <option value="absent">Absent</option>
                          </select>
                          {row.at && <small>{dateText(row.at, true)}</small>}
                        </td>
                        <td className="right">
                          {absence && (
                            <button className="link" onClick={() => open(absence)}>
                              Edit absence
                            </button>
                          )}
                          {included.length > 0 ? (
                            <button
                              className="link"
                              onClick={() =>
                                open(included.find((s) => s.status === 'pending') || included[0])
                              }
                            >
                              {included.length === 1 && included[0].manual ? 'Mark entry' : 'Check script'}{' '}
                              <ArrowRight />
                            </button>
                          ) : (
                            !absence && (
                              <button
                                className="link"
                                onClick={() => go('marking', 'code:' + person.code, 'verification')}
                              >
                                Enter marks <ArrowRight />
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {!entries.length && (
                    <tr>
                      <td colSpan={4}>No register entries match these filters.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="card-bottom">
              <small aria-live="polite">
                {entries.length
                  ? first + 1 + '–' + Math.min(entries.length, first + limit) + ' of ' + entries.length
                  : '0 candidates'}
              </small>
              <div className="row gap8">
                <button className="btn small" disabled={shown === 0} onClick={() => setPage(shown - 1)}>
                  <ChevronLeft />
                  Previous
                </button>
                <button
                  className="btn small"
                  disabled={first + limit >= entries.length}
                  onClick={() => setPage(shown + 1)}
                >
                  Next
                  <ChevronRight />
                </button>
              </div>
            </div>
          </section>
          {!!report.outstanding.length && (
            <NoticeBox
              type="warn"
              action={
                <button className="link" onClick={() => open(report.outstanding[0])}>
                  Check first <ArrowRight />
                </button>
              }
            >
              <ListChecks size={15} />{' '}
              {countText(report.outstanding.length, 'active script has', 'active scripts have')} no matching
              register entry. These include anonymous returns. Compare the original name to the register
              before linking a script.
            </NoticeBox>
          )}
        </>
      )}
      {paste && <PasteAttendance paperId={paper} close={() => setPaste(false)} />}
      {confirm && (
        <Modal
          title="Export private attendance list?"
          onClose={() => setConfirm(false)}
          actions={
            <>
              <button className="btn" onClick={() => setConfirm(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setConfirm(false)
                  void run('Saving private register', () =>
                    save(filename(p.name + ' attendance.csv'), attendanceCsv(p, entries))
                  )
                }}
              >
                Save private CSV
              </button>
            </>
          }
        >
          <p>
            This file includes names, codes and attendance for {countText(entries.length, 'candidate')}{' '}
            matching the current filter, across all pages. Keep it in an approved private location.
          </p>
        </Modal>
      )}
    </div>
  )
}
