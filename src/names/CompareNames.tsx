import { useState } from 'react'
import { UsersRound } from 'lucide-react'
import { layout } from '../scan/layout'
import { Modal } from '../ui/common'
import { nameField } from './entry'
import type { CandidateScan } from './groups'
import { Crop } from './Crop'
import './compareNames.css'

export function CompareButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className="link compare-names"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <UsersRound size={15} /> Compare names{count > 2 ? ' (' + count + ')' : ''}
    </button>
  )
}

function Details({ row }: { row: CandidateScan }) {
  const { script: s, paper: p } = row
  const field = nameField(p)
  const area =
    field &&
    !s.manual &&
    !s.issues.some((i) => i.kind === 'registration' || i.kind === 'paper') &&
    layout(p).fields[field.id]
  const groups = p.fields.filter(
    (f) => f.role === 'other' && (f.kind === 'choice' || /house|form|year|group|class|set/i.test(f.label))
  )
  return (
    <article className="stack name-pair-detail">
      <div className="split wrap">
        <b>
          {p.code} · {p.title}
        </b>
        <small>{row.proposed ? 'Suggested' : 'Recorded'}</small>
      </div>
      <h3>{row.name}</h3>
      {area && s.image ? (
        <Crop image={s.image} area={area} />
      ) : (
        <small>{s.manual ? 'Entered manually' : 'No aligned handwriting strip'}</small>
      )}
      <dl>
        <div>
          <dt>Year</dt>
          <dd>{p.year || '—'}</dd>
        </div>
        {groups.map((f) => (
          <div key={f.id}>
            <dt>{f.label}</dt>
            <dd>{s.fields[f.id] || '—'}</dd>
          </div>
        ))}
        <div>
          <dt>Printed code</dt>
          <dd>{s.studentCode || '—'}</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>
            {s.source} · Page {s.page}
          </dd>
        </div>
      </dl>
    </article>
  )
}

export function CompareNames({
  left,
  others,
  close,
}: {
  left: CandidateScan
  others: CandidateScan[]
  close: () => void
}) {
  const [index, show] = useState(0)
  const right = others[index] ?? others[0]
  if (!right) return null
  const same = !!left.script.image && left.script.image === right.script.image
  return (
    <Modal
      title="Compare repeated names"
      width={1080}
      onClose={close}
      actions={
        <button type="button" className="btn primary" onClick={close}>
          Back to names
        </button>
      }
    >
      <div className="stack">
        {others.length > 1 && (
          <label className="row gap8 wrap">
            Compare with
            <select className="input compact" value={index} onChange={(e) => show(Number(e.target.value))}>
              {others.map(({ paper, script }, i) => (
                <option key={script.id} value={i}>
                  {paper.code} · {script.source} · Page {script.page}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="name-pair">
          <Details row={left} />
          <Details row={right} />
        </div>
        {same && <b className="gold">The stored scans are identical. Check for a duplicate import.</b>}
        <p>
          Compare the handwriting, groups and page references. Two pupils can share a name. Use Review for a
          duplicate scan or a register change. Comparing leaves both records unchanged.
        </p>
      </div>
    </Modal>
  )
}
