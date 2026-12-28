import { useState } from 'react'
import { useDesk, errorText } from '../ui/common'
import type { Learning } from './schema'
import { decide, detail, type Choices, type Suggestion } from './matching'
export function MatchReview({
  draft,
  plan,
  apply,
  cancel,
}: {
  draft: Learning
  plan: Suggestion[]
  apply: (next: Learning) => void
  cancel: () => void
}) {
  const { notify } = useDesk()
  const [choices, set] = useState<Choices>({}),
    [all, show] = useState(false),
    [offset, page] = useState(0)
  const flags = plan.filter((p) => p.action === 'review')
  const waiting = flags.filter((s) => !choices[s.row.result.script.id]).length
  const shown = all ? plan : flags
  function save() {
    try {
      apply(decide(plan, choices, draft))
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }
  return (
    <section className="lrbox">
      <h2>Review pupil matches</h2>
      <p>
        {plan.filter((s) => s.action === 'match').length} clear matches ·{' '}
        {plan.filter((s) => s.action === 'new').length} new pupils ·{' '}
        {plan.filter((s) => s.action === 'kept').length} existing IDs · {waiting} decisions outstanding
      </p>
      <p>
        Only a unique name with the expected year progression and a matching house is linked automatically.
        For a flagged pupil, select every earlier entry that belongs to them, or keep them separate. Original
        events stay unchanged.
      </p>
      <div className="lrbar">
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => {
              show(e.target.checked)
              page(0)
            }}
          />{' '}
          Show all pupils
        </label>
        <button className="btn" disabled={!offset} onClick={() => page(offset - 20)}>
          Previous 20
        </button>
        <button className="btn" disabled={offset + 20 >= shown.length} onClick={() => page(offset + 20)}>
          Next 20
        </button>
        <button className="btn" onClick={cancel}>
          Back to IDs
        </button>
        <button className="btn primary" disabled={!!waiting} onClick={save}>
          Save reviewed matches
        </button>
      </div>
      {shown.slice(offset, offset + 20).map((s) => {
        const sid = s.row.result.script.id,
          selected = choices[sid] ?? s.previous.map((x) => x.ref)
        return (
          <div className="lrbox" key={sid}>
            <b>{detail(s.row)}</b>
            <span>
              {s.reason} ·{' '}
              {choices[sid]
                ? selected.length + ' chosen'
                : s.action === 'review'
                  ? 'Decision required'
                  : s.action}
            </span>
            {s.hits.map(({ candidate: b, reason }) => (
              <label key={b.ref}>
                <input
                  type="checkbox"
                  checked={selected.includes(b.ref)}
                  onChange={(e) =>
                    set({
                      ...choices,
                      [sid]: e.target.checked
                        ? [...selected, b.ref]
                        : selected.filter((ref) => ref !== b.ref),
                    })
                  }
                />
                {b.x.event} · {detail(b.x)} · {b.x.id || 'No ID'}
                <small>{reason}</small>
              </label>
            ))}
            <div className="lrbar">
              <button className="btn" onClick={() => set({ ...choices, [sid]: [] })}>
                Keep separate
              </button>
              {choices[sid] && (
                <button
                  className="btn"
                  onClick={() => {
                    const c = { ...choices }
                    delete c[sid]
                    set(c)
                  }}
                >
                  Reset decision
                </button>
              )}
            </div>
          </div>
        )
      })}
    </section>
  )
}
