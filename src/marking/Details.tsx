import { useState } from 'react'
import { ArrowRight, UserRoundCheck, Unlink } from 'lucide-react'
import type { Paper, RosterEntry } from '../core/types'
import { Labeled, Modal, NoticeBox, useDesk } from '../ui/common'
import { inspectDetails, rowIsScan, type Disposition, type Entry } from './entries'

type Props = {
  paper: Paper
  row: Entry
  rows: Entry[]
  adding: boolean
  close: () => void
  commit: (entry: Entry) => void
  locate: (entry: Entry) => void
}

export function Details({ paper, row, rows, adding, close, commit, locate }: Props) {
  const { project } = useDesk()
  const [draft, change] = useState(row)
  const [lookup, find] = useState(row.code)
  const [message, setMessage] = useState('')
  const [confirmClose, leave] = useState(false)
  const person = project.roster.find((p) => p.code === draft.code && p.paperId === paper.id)
  const fixed = row.key.startsWith('code:')
  const mayBeAbsent = !draft.values.some((s) => s.trim()) && !draft.before?.answers.some(Boolean)
  const linked = !!draft.code
  const withdrawn = draft.disposition === 'withdrawn'
  const keep = () => {
    if (draft === row && lookup === row.code) close()
    else leave(true)
  }
  const edit = (patch: Partial<Entry>) => {
    change((p) => ({ ...p, ...patch }))
    setMessage('')
    leave(false)
  }
  function link(p?: RosterEntry) {
    if (!p || p.paperId !== paper.id) {
      setMessage('Enter a register code assigned to ' + paper.code + '.')
      return
    }
    const other = rows.find((r) => r.code === p.code && r.key !== draft.key)
    if (other && (other.before || !other.key.startsWith('code:') || other.values.some(Boolean))) {
      setMessage(
        rowIsScan(other)
          ? 'This candidate already has a scan. Open Review to check it.'
          : 'This candidate already has an entry. Open their row instead.'
      )
      return
    }
    if (other && adding) {
      if (draft !== row) {
        setMessage('Close this form and select the candidate in the grid to use an existing register row.')
        return
      }
      locate(other)
      return
    }
    edit({ code: p.code, name: p.name, email: p.email, fields: { ...draft.fields, ...p.fields } })
    find(p.code)
  }
  function apply() {
    if (!withdrawn && !linked && lookup.trim()) {
      setMessage('Use the register code or clear it before continuing without a link.')
      return
    }
    const { errors, name, email, fields } = inspectDetails(paper, draft)
    if (errors.length) {
      setMessage(errors[0])
      return
    }
    if (!withdrawn && linked && (!person || person.name.trim() !== name || person.email.trim() !== email)) {
      setMessage('Check the register details. Refresh the link or unlink it before continuing.')
      return
    }
    commit({ ...draft, name, email, fields, notes: draft.notes.trim() })
  }
  return (
    <Modal
      title={adding ? 'Add candidate' : 'Candidate details'}
      width={626}
      onClose={keep}
      actions={
        confirmClose ? (
          <>
            <button className="btn" onClick={() => leave(false)}>
              Keep editing
            </button>
            <button className="btn danger" onClick={close}>
              Discard details
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={keep}>
              Cancel
            </button>
            <button form="mark-person-form" type="submit" className="btn primary">
              {adding ? 'Add to grid' : 'Apply to grid'}
              <ArrowRight />
            </button>
          </>
        )
      }
    >
      <form
        id="mark-person-form"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <div className="split wrap">
          <span className="kicker">
            {paper.code} · {paper.title}
          </span>
          <select
            className="input compact"
            aria-label="Participation"
            value={draft.disposition}
            onChange={(e) => edit({ disposition: e.target.value as Disposition })}
          >
            <option value="present">Present</option>
            <option value="absent" disabled={!mayBeAbsent}>
              Absent
            </option>
            {!!row.before && <option value="withdrawn">Withdrawn</option>}
          </select>
        </div>
        {withdrawn ? (
          <NoticeBox type="warn">
            Withdrawing keeps the last recorded marks but removes the candidate from results. Reopen by
            changing participation to Present.
          </NoticeBox>
        ) : draft.disposition === 'absent' ? (
          <NoticeBox>Absences are recorded separately and do not receive a score.</NoticeBox>
        ) : (
          !mayBeAbsent && (
            <small>
              Absence is available on empty rows. To exclude saved marks while retaining them, choose
              Withdrawn.
            </small>
          )
        )}
        {!withdrawn && linked && (
          <div className="me-linked">
            <div>
              <b>Register code {draft.code}</b>
              <small>
                {person
                  ? person.name + ' · ' + (person.email || 'No email')
                  : 'This code is no longer registered on this paper.'}
              </small>
            </div>
            {person && (
              <button type="button" className="btn small" onClick={() => link(person)}>
                Refresh
              </button>
            )}
            {!fixed && (
              <button
                className="btn small"
                type="button"
                onClick={() => {
                  edit({ code: '' })
                  find('')
                }}
              >
                <Unlink /> Unlink
              </button>
            )}
          </div>
        )}
        {!linked && !withdrawn && project.roster.some((p) => p.paperId === paper.id) && (
          <div className="row wrap gap8">
            <input
              className="input compact"
              placeholder="Register code"
              aria-label="Register code"
              inputMode="numeric"
              maxLength={6}
              value={lookup}
              onChange={(e) => find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  link(project.roster.find((p) => p.code === lookup.trim()))
                }
              }}
            />
            <button
              type="button"
              className="btn small"
              onClick={() => link(project.roster.find((p) => p.code === lookup.trim()))}
            >
              <UserRoundCheck />
              {adding ? 'Find in grid' : 'Link candidate'}
            </button>
          </div>
        )}
        {!withdrawn && !linked && (
          <small>
            Leave the code empty to record a candidate outside the register. Names alone never establish a
            link.
          </small>
        )}
        <div className="me-detail-fields">
          <Labeled label="Candidate name *">
            <input
              required
              className="input"
              readOnly={linked || withdrawn}
              autoFocus={!linked}
              value={draft.name}
              maxLength={120}
              onChange={(e) => edit({ name: e.target.value })}
            />
          </Labeled>
          <Labeled label={'Email' + (paper.fields.some((f) => f.role === 'email' && f.required) ? ' *' : '')}>
            <input
              className="input"
              readOnly={linked || withdrawn}
              value={draft.email}
              maxLength={254}
              onChange={(e) => edit({ email: e.target.value })}
            />
          </Labeled>
          {paper.fields
            .filter((f) => f.role === 'other')
            .map((f) => (
              <Labeled label={f.label + (f.required ? ' *' : '')} key={f.id}>
                {f.kind === 'choice' ? (
                  <select
                    className="input"
                    value={draft.fields[f.id] || ''}
                    disabled={withdrawn}
                    onChange={(e) => edit({ fields: { ...draft.fields, [f.id]: e.target.value } })}
                  >
                    <option value="">Select…</option>
                    {f.options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="input"
                    value={draft.fields[f.id] || ''}
                    readOnly={withdrawn}
                    maxLength={500}
                    onChange={(e) => edit({ fields: { ...draft.fields, [f.id]: e.target.value } })}
                  />
                )}
              </Labeled>
            ))}
        </div>
        <Labeled
          label="Marker’s notes"
          hint="Part of the project. Other staff opening an exported project can see these notes."
        >
          <textarea
            className="input"
            rows={2}
            maxLength={1000}
            value={draft.notes}
            onChange={(e) => edit({ notes: e.target.value })}
          />
        </Labeled>
        {!withdrawn && (
          <small>
            Complete mandatory fields (*) before submitting marks. Changes here apply to this entry only.
          </small>
        )}
        {message && (
          <p className="error" role="alert">
            {message}
          </p>
        )}
        {confirmClose && (
          <p className="error" role="alert">
            Discard changes to these candidate details?
          </p>
        )}
      </form>
    </Modal>
  )
}
