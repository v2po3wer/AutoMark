import { useState } from 'react'
import { Copy } from 'lucide-react'
import type { Paper } from '../core/types'
import { compatibleMarks, copyScoring, finalise, numberText, questionPoints } from '../core/scoring'
import { Modal } from './common'

export function ScoreExamples({ paper }: { paper: Paper }) {
  const written = paper.questions.some((q) => q.mode === 'written')
  const example = (choice: 'right' | 'wrong' | 'blank') =>
    numberText(
      finalise(
        paper,
        paper.questions.map((q) => (q.voided ? questionPoints(q, '') : q[choice]))
      ).score
    )
  return (
    <div className="score-examples" aria-label="Score examples">
      <span>
        <small>{written ? 'Full credit' : 'All correct'}</small>
        <b>{example('right')}</b>
      </span>
      <span>
        <small>All blank</small>
        <b>{example('blank')}</b>
      </span>
      <span>
        <small>
          {written
            ? paper.questions.every((q) => q.mode === 'written')
              ? 'Zero marks'
              : 'Wrong or zero'
            : 'All wrong'}
        </small>
        <b>{example('wrong')}</b>
      </span>
    </div>
  )
}
export function CopyScoring({
  papers,
  paper,
  apply,
}: {
  papers: Paper[]
  paper: Paper
  apply: (papers: Paper[]) => void
}) {
  const [open, show] = useState(false)
  const [marks, includeMarks] = useState(true)
  const [totals, includeTotals] = useState(true)
  const [targets, select] = useState<string[]>([])
  if (papers.length < 2) return null
  const others = papers.filter((v) => v.id !== paper.id)
  const reason = (target: Paper) => {
    if (marks && target.questions.length !== paper.questions.length) return 'Different question count'
    if (marks && !compatibleMarks(paper, target)) return 'Different written questions'
    if (totals && (paper.scoring?.best || 0) > target.questions.length) return 'Best N exceeds length'
    return ''
  }
  const eligible = others.filter((t) => !reason(t)).map((t) => t.id)
  const selected = eligible.filter((id) => targets.includes(id))
  function copy() {
    apply(papers.map((v) => (selected.includes(v.id) ? copyScoring(paper, v, marks, totals) : v)))
    show(false)
  }
  return (
    <>
      <button
        className="btn small"
        onClick={() => {
          select([])
          show(true)
        }}
      >
        <Copy /> Copy to papers
      </button>
      {open && (
        <Modal
          title={'Copy scoring from ' + paper.code}
          onClose={() => show(false)}
          actions={
            <>
              <button className="btn" onClick={() => show(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={!selected.length || (!marks && !totals)}
                onClick={copy}
              >
                Copy to {selected.length} {selected.length === 1 ? 'paper' : 'papers'}
              </button>
            </>
          }
        >
          <div className="stack">
            <p>
              Choose the rules to replace. Each paper keeps its own answer key, response modes, partial credit
              and cancelled questions.
            </p>
            <label className="check">
              <input type="checkbox" checked={marks} onChange={(e) => includeMarks(e.target.checked)} />
              Correct, wrong and blank marks per question, including written maxima
            </label>
            <label className="check">
              <input type="checkbox" checked={totals} onChange={(e) => includeTotals(e.target.checked)} />
              Paper total rules, including starting points and limits
            </label>
            <div className="split">
              <b>Other papers</b>
              <button className="link" disabled={!eligible.length} onClick={() => select(eligible)}>
                Select all available
              </button>
            </div>
            <div className="score-copy">
              {others.map((v) => (
                <label key={v.id} className="check">
                  <input
                    type="checkbox"
                    checked={selected.includes(v.id)}
                    disabled={!!reason(v)}
                    onChange={(e) =>
                      select(e.target.checked ? [...targets, v.id] : targets.filter((id) => v.id !== id))
                    }
                  />
                  <span>
                    {v.code}
                    <small>{reason(v) || v.questions.length + ' questions'}</small>
                  </span>
                </label>
              ))}
            </div>
            <small>Use Apply changes to save the updated papers together and recalculate scores.</small>
          </div>
        </Modal>
      )}
    </>
  )
}
