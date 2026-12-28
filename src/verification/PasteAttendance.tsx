import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { Labeled, Modal, NoticeBox, useDesk, useDirty } from '../ui/common'
import { applyAttendance, attendanceReport, previewAttendance, type AttendancePreview } from './attendance'
import { countText, type Attendance } from './model'
import { commit } from './commit'

const pageSize = 10
export default function PasteAttendance({ paperId, close }: { paperId: string; close: () => void }) {
  const desk = useDesk()
  const papers = desk.project.preset.papers
  const code = new Map(papers.map((p) => [p.id, p.code]))
  const [raw, edit] = useState('')
  const [decision, choose] = useState<Attendance>('present')
  const [paper, pick] = useState(paperId)
  const [preview, setPreview] = useState<AttendancePreview>()
  const [cancel, confirm] = useState(false)
  const [error, fail] = useState('')
  const [start, page] = useState(0)
  useDirty(!!raw.trim())
  function leave() {
    if (raw.trim()) confirm(true)
    else close()
  }
  function check() {
    try {
      const plan = previewAttendance(attendanceReport(desk.current()), raw, decision, paper)
      setPreview(plan)
      page(0)
      fail('')
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Check the pasted codes.')
    }
  }
  const blocked = !!preview?.issues.length
  const length = (blocked ? preview?.issues.length : preview?.people.length) ?? 0
  return (
    <Modal
      title="Paste attendance codes"
      width={650}
      onClose={leave}
      actions={
        <>
          {preview ? (
            <button className="btn" onClick={() => setPreview(undefined)}>
              <ArrowLeft /> Edit codes
            </button>
          ) : (
            <button className="btn" onClick={leave}>
              Cancel
            </button>
          )}
          {preview ? (
            <button
              className="btn primary"
              disabled={blocked || !preview.people.length}
              onClick={() => {
                const message =
                  'Attendance · Recorded ' +
                  countText(preview.people.length, 'candidate') +
                  ' as ' +
                  decision +
                  ' from checked codes.'
                if (commit(desk, (p, at) => applyAttendance(p, raw, preview, at), message)) close()
                else {
                  fail('Review the list against the current register before applying it.')
                  setPreview(undefined)
                }
              }}
            >
              <Check /> Record {decision}
            </button>
          ) : (
            <button className="btn primary" disabled={!raw.trim()} onClick={check}>
              Check codes <ArrowRight />
            </button>
          )}
        </>
      }
    >
      {!preview ? (
        <div className="stack">
          <p>
            Paste the register codes for one attendance status. Separate codes with spaces, commas or line
            breaks. The list applies to the paper selected here. Name and status filters on the register do
            not apply.
          </p>
          <Labeled label="Record as">
            <select className="input" value={decision} onChange={(e) => choose(e.target.value as Attendance)}>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
            </select>
          </Labeled>
          <Labeled label="Paper">
            <select className="input" value={paper} onChange={(e) => pick(e.target.value)}>
              <option value="">All papers</option>
              {papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.title}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Register codes">
            <textarea
              className="input"
              rows={5}
              spellCheck={false}
              autoComplete="off"
              value={raw}
              onChange={(e) => edit(e.target.value)}
            />
          </Labeled>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <small>
            Only the codes you enter will be checked. A missing scan alone cannot establish absence.
          </small>
        </div>
      ) : (
        <div className="stack">
          <p>
            {countText(preview.entered, 'code')} entered · {preview.unchanged} already {decision} ·{' '}
            {code.get(paper) ?? 'All papers'}
          </p>
          {blocked ? (
            <NoticeBox type="warn">
              Check {countText(preview.issues.length, 'entry', 'entries')} before recording attendance. No
              changes have been made.
            </NoticeBox>
          ) : !preview.people.length ? (
            <NoticeBox>All these codes already have the requested status.</NoticeBox>
          ) : (
            <NoticeBox>
              Record{' '}
              <b>
                {countText(preview.people.length, 'candidate')} as {decision}
              </b>
              . All other candidates and marks stay unchanged.
            </NoticeBox>
          )}
          {length > 0 && (
            <div className="table-wrap">
              <table className="table vfy-table">
                {blocked ? (
                  <>
                    <thead>
                      <tr>
                        <th>Position in list</th>
                        <th>Issue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.issues.slice(start, start + pageSize).map((i) => (
                        <tr key={i.position}>
                          <td>{i.position}</td>
                          <td>{i.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                ) : (
                  <>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Candidate</th>
                        <th>Paper</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.people.slice(start, start + pageSize).map((p) => (
                        <tr key={p.code}>
                          <td>{p.code}</td>
                          <td>{p.name}</td>
                          <td>{code.get(p.paperId)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </table>
            </div>
          )}
          {length > pageSize && (
            <div className="split wrap">
              <small aria-live="polite">
                {start + 1}–{Math.min(start + pageSize, length)} of {length}
              </small>
              <div className="row gap8">
                <button className="btn small" disabled={!start} onClick={() => page(start - pageSize)}>
                  <ChevronLeft /> Previous
                </button>
                <button
                  className="btn small"
                  disabled={start + pageSize >= length}
                  onClick={() => page(start + pageSize)}
                >
                  Next <ChevronRight />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {cancel && (
        <Modal
          title="Discard pasted codes?"
          onClose={() => confirm(false)}
          actions={
            <>
              <button className="btn" onClick={() => confirm(false)}>
                Keep working
              </button>
              <button className="btn danger" onClick={close}>
                Discard codes
              </button>
            </>
          }
        >
          <p>The pasted list will be lost. Previously recorded attendance stays saved.</p>
        </Modal>
      )}
    </Modal>
  )
}
