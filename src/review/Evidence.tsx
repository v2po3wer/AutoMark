import { useMemo, useState } from 'react'
import { ChevronRight, History, Info } from 'lucide-react'
import type { Paper, Script } from '../core/types'
import { validResponse } from '../core/response'
import { numberText, questionPoints } from '../core/scoring'
import { PAGE, plan } from '../scan/layout'
import { dateText, Modal } from '../ui/common'
import { gridSymbols, overlayMark } from './highlight'
import { issueFor, needsDecision } from './logic'

export function MarkOverlay({
  paper,
  script,
  focus,
  showKey = false,
  invalidIndex,
}: {
  paper: Paper
  script: Script
  focus?: string
  showKey?: boolean
  invalidIndex?: number
}) {
  const map = useMemo(() => plan(paper), [paper])
  return (
    <svg
      className="rv-mark-overlay"
      aria-hidden="true"
      viewBox={'0 0 ' + PAGE.width + ' ' + PAGE.height}
      preserveAspectRatio="none"
    >
      {map.answers.map((row, i) => {
        const q = paper.questions[i]
        const answer = script.answers[i] || ''
        function circles(value: string) {
          const symbols = gridSymbols(q, value)
          return row.grid
            ? row.grid.flatMap((bubbles, k) => bubbles.filter((b) => b.value === symbols[k]))
            : row.bubbles.filter((b) => value.includes(b.value))
        }
        const invalid = invalidIndex === i
        const selected = invalid ? [] : circles(answer)
        const targets = showKey && !q.voided ? circles(q.correct).filter((b) => !selected.includes(b)) : []
        const ambiguous =
          invalid ||
          needsDecision(script, q, i) ||
          (script.status === 'pending' &&
            !script.review?.checked?.includes(i) &&
            script.issues.some((f) => f.kind === 'answer' && f.question === i))
        const { state, symbol } = overlayMark(q, answer, paper.options, ambiguous, showKey)
        const label = i + 1 + ' · ' + (invalid ? '' : answer || (ambiguous ? '' : '–')) + symbol
        // Use only the printed number strip plus a small part of the gutter.
        // Even four columns fit without obscuring the previous column's bubbles.
        const width = (map.blocks.find((b) => b.x === row.x)?.numberWidth ?? 23) + 4
        const x = row.x - 5
        return (
          <g key={i} className={state}>
            {targets.map((b, k) => (
              <circle key={'target' + k} className="target" cx={b.x} cy={b.y} r={b.radius + 1} />
            ))}
            {selected.map((b, k) => (
              <circle key={k} cx={b.x} cy={b.y} r={b.radius + 1} />
            ))}
            <rect x={x} y={row.y + row.h / 2 - 5} width={width} height={10} rx={2.5} />
            <text
              x={x + width / 2}
              y={row.y + row.h / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={label.length > 8 ? 5.2 : 7.3}
              textLength={label.length > 6 ? width - 3 : undefined}
              lengthAdjust="spacingAndGlyphs"
            >
              {label}
            </text>
            {focus === 'q:' + i && (
              <rect className="focused" x={row.x} y={row.y} width={row.w} height={row.h} rx={2} />
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function Evidence({
  paper,
  script: s,
  index,
  blind,
  invalid = false,
}: {
  paper: Paper
  script: Script
  index: number
  blind: boolean
  invalid?: boolean
}) {
  const [detail, open] = useState(false)
  const q = paper.questions[index]
  if (!q) return null
  const selected = s.answers[index]
  const shape = s.optical?.answers[index]
  const ink = s.rawAnswers?.[index]
  const grid = q.mode === 'integer' && q.integerGrid
  const scanned = !!grid || q.mode === 'one' || q.mode === 'all'
  const unresolved = needsDecision(s, q, index)
  const caution = s.optical?.caution.includes(index) || !!issueFor(s, index)
  const empty = caution ? 'No reading' : 'Blank'
  const changes = (s.review?.changes || []).filter((c) => c.question === index).reverse()
  const flags = [
    ...s.issues.filter((i) => i.kind === 'answer' && i.question === index),
    ...(s.review?.flags?.filter((i) => i.question === index) ?? []),
  ]
  const values = s.ink?.[index] ?? []
  const input = invalid ? 'Check entry' : selected || (unresolved ? 'Awaiting entry' : 'Blank')
  const marks =
    !blind && !invalid && !unresolved && validResponse(q, selected, paper.options)
      ? numberText(questionPoints(q, selected || ''))
      : undefined
  const mismatch = scanned && shape !== undefined && ink !== undefined && shape !== ink
  return (
    <>
      <button
        type="button"
        className="rv-evidence"
        onClick={() => open(true)}
        aria-label={'Reading details for question ' + (index + 1)}
      >
        <Info size={15} />
        <span className="grow row gap12">
          {scanned && ink !== undefined && (
            <span>
              Ink <b>{ink || empty}</b>
            </span>
          )}
          {scanned && shape !== undefined && (
            <span>
              Shape <b className={mismatch ? 'gold' : ''}>{shape || empty}</b>
            </span>
          )}
          {!scanned && <span>{q.mode === 'written' ? 'Written mark' : 'Transcription'}</span>}
          <span>
            Current <b>{input}</b>
          </span>
        </span>
        <ChevronRight size={14} />
      </button>
      {detail && (
        <Modal title={'Q' + (index + 1) + ' · Reading details'} width={570} onClose={() => open(false)}>
          <div className="stack rv-details">
            <div className="rv-evidence-cells">
              {scanned && ink !== undefined && (
                <div>
                  Ink reader<b>{ink || empty}</b>
                </div>
              )}
              {scanned && shape !== undefined && (
                <div>
                  Shape reader<b>{shape || empty}</b>
                </div>
              )}
              <div>
                Current entry<b>{input}</b>
              </div>
              {marks !== undefined && (
                <div>
                  Points<b>{marks}</b>
                </div>
              )}
            </div>
            {flags.length > 0 && (
              <section className="stack tight">
                <h3>Checks raised</h3>
                {flags.map((f, i) => (
                  <p key={i}>{f.message}</p>
                ))}
              </section>
            )}
            {mismatch && (
              <p className="gold">The two readings differ. Use the scan to decide which response to enter.</p>
            )}
            {scanned && values.length > 0 && (
              <section className="stack tight">
                <h3>{grid ? 'Strongest shading in each row' : 'Shading inside the printed circles'}</h3>
                {values.map((v, i) => (
                  <div className="row gap12 rv-evidence-meter" key={i}>
                    <strong>
                      {grid
                        ? i === 0 && q.integerSigned
                          ? 'Sign'
                          : 'Digit ' + (i + (q.integerSigned ? 0 : 1))
                        : String.fromCharCode(65 + i)}
                    </strong>
                    <div className="grow">
                      <span style={{ width: v * 100 + '%' }} />
                    </div>
                    <b>{Math.round(v * 100)}%</b>
                  </div>
                ))}
                <small>
                  Shading measures darkness inside the circle. Pencil pressure and lighting can affect it.
                </small>
              </section>
            )}
            {s.optical && (
              <p>
                Scan quality <b>{s.optical.quality}/100</b> · about {Math.round(s.optical.resolution)}{' '}
                effective dpi · {s.optical.aligned} {s.optical.aligned === 1 ? 'question' : 'questions'}{' '}
                realigned. Check the original page if the image is unclear.
              </p>
            )}
            {!scanned && (
              <p>
                {q.mode === 'written'
                  ? 'Read the written work and enter the mark awarded by the examiner.'
                  : 'Read the number on the scan and transcribe the entire integer.'}{' '}
                Enter zero for 0. Only use Blank for an unanswered question.
              </p>
            )}
            {blind ? (
              <small>The answer key and marks are hidden in blind mode.</small>
            ) : (
              q.mode !== 'written' && (
                <p>
                  {q.voided === 'drop' ? (
                    'Question cancelled.'
                  ) : q.voided === 'credit' ? (
                    'Everyone receives full credit.'
                  ) : (
                    <>
                      Answer key <b>{q.correct}</b> · {q.right} for a correct answer, {q.wrong} for an error
                      and {q.blank} for blank.
                    </>
                  )}
                </p>
              )
            )}
            <section className="stack tight">
              <h3 className="row gap6">
                <History size={16} />
                Recorded changes
              </h3>
              {changes.length ? (
                changes.map((item, i) => (
                  <div key={i} className="split">
                    <span>
                      {item.before || 'Blank'} → <b>{item.after || 'Blank'}</b>
                    </span>
                    <small>{dateText(item.at, true)}</small>
                  </div>
                ))
              ) : (
                <small>
                  {selected !== ink && ink !== undefined
                    ? 'The saved scan and current entry differ. Check the project history for older edits.'
                    : 'No response changes recorded for this question.'}
                </small>
              )}
              {s.review?.checked?.includes(index) && (
                <small>Checked during review. Only saved changes are listed.</small>
              )}
            </section>
          </div>
        </Modal>
      )}
    </>
  )
}
