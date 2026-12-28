import { useState } from 'react'
import { Calculator } from 'lucide-react'
import { scoreOne, numberText, total, letters } from '../core/scoring'
import { isNumeric, responseHint } from '../core/response'
import type { Paper } from '../core/types'
import { Labeled } from '../ui/common'
import { ScoringEditor } from '../ui/questions'
import '../ui/papers.css'
import { correctEntry, exampleScript, formatName, previewAnswers } from './builder'
import { withPaper } from './draft'
import type { StepProps } from './Step'

function Example({ paper }: { paper: Paper }) {
  const [active, open] = useState(0)
  const [changes, set] = useState<Record<number, string>>({})
  const { entries, invalid } = previewAnswers(paper, changes)
  const row = scoreOne(paper, exampleScript(paper, 'example', entries))
  const selected = paper.questions[active]
  const value = changes[active] ?? correctEntry(selected)
  const write = (text: string) => set({ ...changes, [active]: text })
  return (
    <section className="card sa-worked stack">
      <div>
        <h2 className="row gap8">
          <Calculator size={18} className="accent" /> Try the scoring
        </h2>
        <p>Test a fictional response. This example stays out of your results.</p>
      </div>
      <div className="sa-example">
        <small>Example total</small>
        <strong aria-live="polite">
          {invalid.length ? '—' : numberText(row.score)} <small>out of {numberText(row.maximum)}</small>
        </strong>
        {!invalid.length && (
          <dl>
            <div>
              <dt>Question marks</dt>
              <dd>{numberText(total(row.marks))}</dd>
            </div>
            {row.adjustments?.map((a) => (
              <div key={a.label}>
                <dt>{a.label}</dt>
                <dd>
                  {a.points > 0 ? '+' : ''}
                  {numberText(a.points)}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {invalid.length > 0 && (
          <button className="link" onClick={() => open(invalid[0])}>
            Check example Q{invalid[0] + 1}
          </button>
        )}
      </div>
      <div className="actions">
        <button className="btn small" onClick={() => set({})}>
          Full credit
        </button>
        <button
          className="btn small"
          onClick={() => set(Object.fromEntries(paper.questions.map((_, i) => [i, ''])))}
        >
          All blank
        </button>
      </div>
      <Labeled label="Try a question">
        <select className="input" value={active} onChange={(e) => open(+e.target.value)}>
          {paper.questions.map((q, i) => (
            <option key={i} value={i}>
              Q{i + 1} · {formatName(q)}
            </option>
          ))}
        </select>
      </Labeled>
      {selected.voided ? (
        <p>{selected.voided === 'credit' ? 'Everyone receives full credit.' : 'This question is dropped.'}</p>
      ) : (
        <>
          <Labeled
            label={selected.mode === 'written' ? 'Sample mark' : 'Sample answer'}
            hint={
              isNumeric(selected)
                ? responseHint(selected)
                : 'Use A–' +
                  letters(paper.options).at(-1) +
                  (selected.mode === 'all' ? '. Type sets together, e.g. AC.' : '.')
            }
          >
            <input
              className="input"
              maxLength={32}
              aria-invalid={invalid.includes(active)}
              value={value}
              onChange={(e) => write(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </Labeled>
          <div className="actions">
            <button className="link" onClick={() => write(correctEntry(selected))}>
              Use full credit
            </button>
            <button className="link" onClick={() => write('')}>
              Leave blank
            </button>
          </div>
        </>
      )}
      {!invalid.includes(active) && (
        <div className="sa-highlight">
          <span>Q{active + 1} points</span>
          <b>{numberText(row.marks[active])}</b>
        </div>
      )}
    </section>
  )
}

export function ScorePlan({ draft, paper, change }: StepProps) {
  return (
    <div className="sa-split">
      <div className="stack">
        {draft.source.roundLink ? (
          <div className="card padded">
            <h2>Linked marking rules</h2>
            <p>
              Adjust scoring in the original project’s Follow-on rounds. Keep both keys identical for
              transfer.
            </p>
          </div>
        ) : (
          <ScoringEditor
            paper={paper}
            locked={false}
            edit={(patch) => change(withPaper(draft, paper.id, patch))}
            papers={draft.preset.papers}
            applyPapers={(papers) => change({ ...draft, preset: { ...draft.preset, papers } })}
          />
        )}
      </div>
      <Example paper={paper} />
    </div>
  )
}
