import { useState } from 'react'
import { File, Files, ListChecks, Plus, UserRound, UserRoundMinus, X } from 'lucide-react'
import type { Field, Paper } from '../core/types'
import { nameField } from '../data/presets'
import { Labeled, Modal, NoticeBox, errorText, useDirty } from '../ui/common'
import { groupField, shapeLock } from './builder'
import { layoutError } from './checks'
import { sitting, withPaper, withSitting } from './draft'
import { registrationLabel, type Sitting } from './plan'
import type { StepProps } from './Step'

const routes = [
  { id: 'open', icon: File, note: 'No register needed. Collect details on the sheet or leave names off.' },
  { id: 'register', icon: ListChecks, note: 'Assign a unique code to each registered candidate.' },
  { id: 'mixed', icon: Files, note: 'Personalised copies plus spare blanks for late arrivals.' },
] as const

function AddGroup({
  paper,
  append,
  cancel,
}: {
  paper: Paper
  append: (field: Field) => void
  cancel: () => void
}) {
  useDirty(true)
  const [title, setTitle] = useState('')
  const [options, setOptions] = useState('')
  const [required, setRequired] = useState(true)
  const [error, problem] = useState('')
  function add() {
    try {
      append(groupField(paper.fields, title, options, required))
    } catch (e) {
      problem(errorText(e))
    }
  }
  return (
    <Modal
      title="Add a candidate group"
      width={540}
      onClose={cancel}
      actions={
        <>
          <button className="btn" onClick={cancel}>
            Cancel
          </button>
          <button className="btn primary" disabled={!title.trim()} onClick={add}>
            Add field
          </button>
        </>
      }
    >
      <div className="stack sa-dialog">
        <div className="actions">
          {['School', 'Form', 'House', 'Team', 'Class', 'Set'].map((label) => (
            <button
              key={label}
              className="btn small"
              disabled={paper.fields.some((f) => f.label.trim().toLowerCase() === label.toLowerCase())}
              onClick={() => setTitle(label)}
            >
              {label}
            </button>
          ))}
        </div>
        <Labeled label="Printed group label">
          <input className="input" maxLength={64} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Labeled>
        <Labeled
          label="Choices"
          hint="Enter 2–20 choices separated by commas or lines, or leave empty to write in a group."
        >
          <textarea
            className="input"
            rows={3}
            maxLength={1360}
            placeholder="Red, Green, Blue, Yellow"
            value={options}
            onChange={(e) => setOptions(e.target.value)}
          />
        </Labeled>
        <label className="check">
          <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Require
          this field for each candidate
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function Candidates({ draft, paper, change }: StepProps) {
  const { source } = draft
  const registered = source.roster.filter((r) => r.paperId === paper.id).length
  const mode = sitting(draft, paper.id).registration
  const [add, ask] = useState(false)
  const [remove, askRemove] = useState<Field | 'identity'>()
  const lock = shapeLock(source, paper.id)
  const locked = !!lock || !!source.roundLink
  const issue = layoutError(paper)
  const target = draft.targets[paper.id] ?? ''
  const setTarget = (n: string) => change({ ...draft, targets: { ...draft.targets, [paper.id]: n } })
  const choose = (v: Sitting['registration']) => change(withSitting(draft, paper.id, { registration: v }))
  const setFields = (fields: Field[]) => change(withPaper(draft, paper.id, { fields }))
  const identity = paper.fields.filter((f) => f.role === 'name' || f.role === 'email')
  const anonymous = identity.length === 0
  function addName() {
    const initial = nameField()
    if (paper.fields.some((field) => field.id === initial.id)) initial.id = crypto.randomUUID()
    setFields([initial, ...paper.fields])
  }
  return (
    <div className="stack">
      <section className="card padded stack">
        <div>
          <h2>How will you identify candidates?</h2>
          <p>The running order records your printing plan. Existing registers and scans stay intact.</p>
        </div>
        <div className="sa-options" role="group" aria-label="Printing plan">
          {routes.map(({ id, icon: Icon, note }) => (
            <button
              key={id}
              className="sa-choice"
              aria-pressed={mode === id}
              onClick={() => choose(id)}
              disabled={!!source.roundLink}
            >
              <Icon size={20} className="accent" />
              <b>{registrationLabel[id]}</b>
              <small>{note}</small>
            </button>
          ))}
        </div>
        {mode !== 'open' && (
          <p>
            {registered
              ? registered.toLocaleString('en-GB') + ' already registered on this paper.'
              : 'Open Register after applying setup to add names and generate personalised copies.'}
          </p>
        )}
        <div className="sa-headcount">
          <Labeled label="Expected scripts" hint="Include blank-sheet entrants. Leave empty for unknown.">
            <input
              className="input"
              inputMode="numeric"
              value={target}
              placeholder="Optional"
              maxLength={5}
              onChange={(e) => setTarget(e.target.value)}
            />
          </Labeled>
          {registered > 0 && (
            <button className="btn small" onClick={() => setTarget(String(registered))}>
              Use register count ({registered})
            </button>
          )}
        </div>
        {target && !/^\d{1,5}$/.test(target) && (
          <p className="error" role="alert">
            Enter a whole number, or leave the headcount empty.
          </p>
        )}
      </section>
      <section className="card">
        <div className="card-top wrap">
          <div>
            <h2>Candidate fields</h2>
            <p>Use group labels consistently across papers to compare teams and schools.</p>
          </div>
          {!locked && (
            <div className="actions">
              {!anonymous && mode !== 'register' && (
                <button className="btn small" onClick={() => askRemove('identity')}>
                  <UserRoundMinus /> Omit personal fields
                </button>
              )}
              {!paper.fields.some((f) => f.role === 'name' || f.label.trim().toLowerCase() === 'name') && (
                <button className="btn small" onClick={addName} disabled={paper.fields.length >= 12}>
                  <UserRound /> Name field
                </button>
              )}
              <button className="btn small" disabled={paper.fields.length >= 12} onClick={() => ask(true)}>
                <Plus /> Add group
              </button>
            </div>
          )}
        </div>
        {paper.fields.map((field) => (
          <div className="sa-section" key={field.id}>
            <b>{field.label}</b>
            <div className="grow">
              <span>
                {field.kind === 'choice'
                  ? 'Shade one choice'
                  : field.role === 'name'
                    ? 'Candidate name'
                    : field.role === 'email'
                      ? 'Email address'
                      : 'Written response'}
              </span>
              {field.role === 'name' && field.kind === 'text' && (
                <label className="check">
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={!!field.splitName}
                    onChange={(e) =>
                      setFields(
                        paper.fields.map((f) => (f === field ? { ...f, splitName: e.target.checked } : f))
                      )
                    }
                  />
                  Separate First name and Surname boxes on blank sheets
                </label>
              )}
              {field.kind === 'choice' && <small>{field.options.join(' · ')}</small>}
            </div>
            <div className="row gap8">
              <small>{field.required ? 'Required' : 'Optional'}</small>
              {!locked && (
                <button
                  className="icon-btn delete"
                  aria-label={'Remove field ' + field.label}
                  onClick={() => askRemove(field)}
                >
                  <X />
                </button>
              )}
            </div>
          </div>
        ))}
        <div className="card-bottom">
          <small>
            {lock ||
              (anonymous
                ? 'Blank sheets omit name and email fields. Keep a separate record if you need to identify candidates later.'
                : 'Remove name and email fields to leave identities off blank sheets. Personalised copies still carry register identifiers.')}
          </small>
        </div>
      </section>
      {issue && <NoticeBox type="warn">{issue}</NoticeBox>}
      {add && (
        <AddGroup
          paper={paper}
          append={(field) => {
            setFields([...paper.fields, field])
            ask(false)
          }}
          cancel={() => ask(false)}
        />
      )}
      {remove && (
        <Modal
          title={remove === 'identity' ? 'Omit name and email fields?' : 'Remove ' + remove.label + '?'}
          onClose={() => askRemove(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => askRemove(undefined)}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  setFields(
                    paper.fields.filter((f) => (remove === 'identity' ? !identity.includes(f) : f !== remove))
                  )
                  askRemove(undefined)
                }}
              >
                {remove === 'identity' ? 'Omit personal fields' : 'Remove field'}
              </button>
            </>
          }
        >
          {remove === 'identity' ? (
            <div className="stack">
              <p>
                This removes {identity.map((f) => f.label).join(' and ')} from {paper.code}. Other fields stay
                on the paper. Check them for identifying details if candidates should remain anonymous.
              </p>
              <p>
                Without names, keep a separate means of matching scripts for feedback or follow-on
                invitations. Personalised copies still use register details.
              </p>
            </div>
          ) : (
            <p>
              Check any team standings, eligibility rules and document templates using this field. This
              changes the printed layout of {paper.code}.
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
