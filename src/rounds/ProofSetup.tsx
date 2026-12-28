import { useMemo, useState } from 'react'
import { ClipboardPenLine } from 'lucide-react'
import { Labeled, Modal, NoticeBox, errorText, useDesk, useDirty } from '../ui/common'
import { createRound } from './actions'
import { sourcePool } from './link'
import { type RoundDefinition, roundMaximum, selectionSchema } from './model'
import { Discard, Entrants, type Intake, startingIntake } from './Entrants'
import type { SaveRound } from './parts'

export function ProofSummary({ paper }: { paper: RoundDefinition }) {
  return (
    <>
      {paper.questions.length} proof questions · {paper.questions[0].right} marks each · {roundMaximum(paper)}{' '}
      in total
    </>
  )
}

/** A fixed proof paper needs only a register and optional date. */
export function ProofSetup({
  paper,
  invite,
  save,
  close,
}: {
  paper: RoundDefinition
  invite?: string
  save: SaveRound
  close: () => void
}) {
  const { results, project } = useDesk()
  const pool = useMemo(() => sourcePool(undefined, [], results), [results])
  const [draft, edit] = useState<Intake>(() =>
    invite ? startingIntake(pool, invite) : { rule: { kind: 'manual' }, picked: new Set() }
  )
  const [date, setDate] = useState(paper.date)
  const [touched, touch] = useState(false)
  const [error, warn] = useState('')
  const [discard, ask] = useState(false)
  const dirty = touched || date !== paper.date
  useDirty(dirty)
  const cancel = () => (dirty ? ask(true) : close())
  function create() {
    try {
      save(createRound({ ...paper, date }, undefined, draft.rule, pool, draft.picked))
      close()
    } catch (err) {
      warn(errorText(err))
    }
  }
  return (
    <Modal
      title={'Set up ' + paper.title}
      onClose={cancel}
      width={880}
      actions={
        <>
          <button className="btn" onClick={cancel}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={create}
            disabled={!draft.picked.size || !selectionSchema.safeParse(draft.rule).success}
          >
            <ClipboardPenLine /> Create marksheet ({draft.picked.size})
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="follow-title-line">
          <div>
            <h3>
              <ProofSummary paper={paper} />
            </h3>
            <p>
              Check the entrants. You can add candidates later and record the marks once you have marked the
              scripts.
            </p>
          </div>
          <Labeled label="Date (optional)">
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Labeled>
        </div>
        {!project.confirmed && (
          <NoticeBox type="warn">
            The opening results are provisional. Confirm them before locking these marks.
          </NoticeBox>
        )}
        <Entrants
          pool={pool}
          value={draft}
          onChange={(next) => {
            edit(next)
            touch(true)
          }}
        />
        {!!error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {discard && <Discard onKeep={() => ask(false)} onDiscard={close} />}
      </div>
    </Modal>
  )
}
