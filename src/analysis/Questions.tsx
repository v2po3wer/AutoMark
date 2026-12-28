import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, FileSpreadsheet } from 'lucide-react'
import type { Paper, Result } from '../core/types'
import { isNumeric } from '../core/response'
import { outcome } from '../core/scoring'
import { csv, filename, saveBytes } from '../core/io'
import {
  answerBreakdown,
  expectedLabel,
  axis,
  count,
  itemTable,
  marks,
  number,
  percent,
  questionsFor,
} from './metrics'
import type { Item } from './metrics'
import { barKey, ChartSave, ink, Plot, SaveButton, Tip, useWidth } from './Chart'
import type { PickRows } from './Chart'

type QuestionProps = { papers: Paper[]; rows: Result[]; context: string; pick: PickRows }
type SortMode = 'order' | 'difficulty' | 'blank'
const states = ['correct', 'wrong', 'blank'] as const
const labels = { correct: 'Correct', wrong: 'Wrong', blank: 'Blank' }

export function Questions({ papers, rows, context, pick }: QuestionProps) {
  const available = papers.filter((p) => rows.some((r) => r.paper.id === p.id))
  const [id, setId] = useState(available[0]?.id)
  const paper = available.find((p) => p.id === id) ?? available[0]
  const [sort, setSort] = useState<SortMode>('order')
  const [showMarks, setShowMarks] = useState(false)
  const [question, setQuestion] = useState<number>()
  const [hover, setHover] = useState<number>()
  const { ref, width } = useWidth()
  const [perLetter, setPerLetter] = useState(false)
  const answers = useRef<HTMLDivElement>(null)
  const list = useMemo(() => rows.filter((r) => r.paper.id === paper.id), [paper, rows])
  const items = useMemo(() => questionsFor(paper, list), [paper, list])
  const sorted = useMemo(() => {
    const ordered = items.slice()
    if (sort === 'difficulty') ordered.sort((a, b) => +!!a.q.voided - +!!b.q.voided || a.correct - b.correct)
    if (sort === 'blank') ordered.sort((a, b) => +!!a.q.voided - +!!b.q.voided || b.blank - a.blank)
    return ordered
  }, [items, sort])
  const scored = items.filter((item) => !item.q.voided)
  const hasVoids = scored.length !== items.length
  const hardest = scored.length ? scored.reduce((a, b) => (a.correct <= b.correct ? a : b)) : items[0]
  const easiest = scored.length ? scored.reduce((a, b) => (a.correct >= b.correct ? a : b)) : items[0]
  const mostSkipped = scored.length ? scored.reduce((a, b) => (a.blank >= b.blank ? a : b)) : undefined
  const chosen = (question === undefined ? undefined : items[question]) ?? hardest
  const i = chosen.index
  const position = sorted.indexOf(chosen)
  const multi = chosen.q.mode === 'all'
  const numeric = isNumeric(chosen.q)
  const written = chosen.q.mode === 'written'
  const hasWritten = items.some((item) => item.q.mode === 'written')
  const stateLabel = hasWritten ? { correct: 'Full credit', wrong: 'Below full', blank: 'Blank' } : labels
  const breakdown = useMemo(
    () => answerBreakdown(paper, list, i, perLetter && multi),
    [paper, list, i, perLetter, multi]
  )
  const [showCount, setShowCount] = useState(40)
  const key = expectedLabel(chosen.q)
  const range = showMarks
    ? axis(Math.min(0, ...items.map((s) => s.mean)), Math.max(0, ...items.map((s) => s.mean)), 4)
    : { ticks: [0, 25, 50, 75, 100], lo: 0, hi: 100 }
  const h = 174,
    left = Math.max(43, 11 + Math.max(...range.ticks.map((t) => marks(t).length)) * 7),
    top = 12,
    bottom = h - 27
  const w = Math.max(width + left, items.length * (items.length <= 25 ? 16 : 21) + left + 10)
  const right = w - 7,
    cell = (right - left) / items.length
  const barW = Math.min(48, cell * 0.76)
  const highlight = Math.min(cell * 0.98, barW + 10)
  const mid = (index: number) => left + (index + 0.5) * cell
  const y = (value: number) => bottom - ((value - range.lo) / (range.hi - range.lo)) * (bottom - top)
  const tickLabels = range.ticks.map((t) => (
    <text key={t} x={left - 9} y={y(t) + 3} textAnchor="end">
      {marks(t)}
      {showMarks ? '' : '%'}
    </text>
  ))
  const tip = hover === undefined ? undefined : sorted[hover]
  const title = showMarks ? 'Mean marks by question' : 'Question outcomes'
  const voidNote = hasVoids ? ' * Voided questions show original responses and adjusted marks.' : ''
  const note =
    (showMarks
      ? 'Mean marks earned per pupil, including blanks and penalties.'
      : hasWritten
        ? 'Teal shows full credit, amber shows lower marks including partial credit, grey shows blanks. All scored pupils are included.'
        : 'Teal = correct, amber = wrong, grey = blank. Percentages include all pupils on this paper.') +
    voidNote
  const choose = (item: Item) => setQuestion(item.index)
  useLayoutEffect(() => {
    setShowCount(40)
    answers.current?.scrollTo({ top: 0 })
    const node = ref.current
    if (node && w > width + left) {
      const centre = (position + 0.5) * cell
      if (centre < node.scrollLeft + cell / 2 || centre > node.scrollLeft + node.clientWidth - cell / 2)
        node.scrollTo({ left: centre - node.clientWidth / 2 })
    }
  }, [position, paper.id, cell, width, w, ref, left, perLetter])
  return (
    <section className="ar-card ar-questions">
      <div className="ar-head">
        <div className="ar-title">
          <h3>Question analysis</h3>
          {available.length > 1 ? (
            <select
              className="ar-select ar-compact"
              aria-label="Paper for question analysis"
              value={paper.id}
              onChange={(event) => {
                setId(event.target.value)
                setQuestion(undefined)
                setHover(undefined)
              }}
            >
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code}
                </option>
              ))}
            </select>
          ) : (
            <span className="ar-badge">{paper.code}</span>
          )}
          <span className="ar-n">
            {count(list.length)} {list.length === 1 ? 'pupil' : 'pupils'}
          </span>
        </div>
        <div className="ar-tools">
          <div className="ar-switch" aria-label="Question chart">
            <button aria-pressed={!showMarks} onClick={() => setShowMarks(false)}>
              Outcomes
            </button>
            <button aria-pressed={showMarks} onClick={() => setShowMarks(true)}>
              Mean marks
            </button>
          </div>
          <select
            className="ar-select ar-compact"
            value={sort}
            aria-label="Question order"
            onChange={(e) => {
              setSort(e.target.value as SortMode)
              setHover(undefined)
              setQuestion(undefined)
            }}
          >
            <option value="order">In order</option>
            <option value="difficulty">Hardest first</option>
            <option value="blank">Most blanks</option>
          </select>
          <ChartSave
            title={title}
            context={
              context +
              ' · ' +
              paper.code +
              ' · ' +
              count(list.length) +
              (list.length === 1 ? ' pupil' : ' pupils')
            }
            note={note}
          />
          <SaveButton
            label="Export question statistics as CSV"
            icon={<FileSpreadsheet size={16} />}
            save={() =>
              saveBytes(
                filename(paper.code + ' · Question statistics · ' + context).slice(0, 100) + '.csv',
                csv(itemTable(paper, list, sorted))
              )
            }
          />
        </div>
      </div>
      <div className="ar-question-grid">
        <div className="ar-question-plot">
          <div className="ar-caption ar-legend">
            {showMarks ? (
              <span>Average marks earned, including penalties</span>
            ) : (
              states.map((state) => (
                <span key={state}>
                  <i style={{ background: ink[state] }} />
                  {stateLabel[state]}
                </span>
              ))
            )}
            {w > width + left ? (
              <div className="ar-page-plot">
                <button
                  aria-label="Scroll to earlier bars"
                  onClick={() => ref.current?.scrollBy({ left: -width * 0.8 })}
                >
                  <ChevronLeft size={14} />
                </button>
                <span>{items.length} questions</span>
                <button
                  aria-label="Scroll to later bars"
                  onClick={() => ref.current?.scrollBy({ left: width * 0.8 })}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            ) : (
              <small>Select a question for details</small>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: left + 'px minmax(0,1fr)' }}>
            {/* Pin the y-axis for long papers. The complete plot includes these labels for PNG export. */}
            <svg width={left} height={h} fill={ink.muted} fontSize={11} aria-hidden="true">
              {tickLabels}
            </svg>
            <div ref={ref} className="ar-scroll-x">
              <div style={{ marginLeft: -left }}>
                <Plot width={w} height={h} title={title + ' on ' + paper.code}>
                  {tickLabels}
                  {range.ticks.map((t) => (
                    <line
                      key={t}
                      x1={left}
                      x2={right}
                      y1={y(t)}
                      y2={y(t)}
                      stroke={t === 0 ? '#b8c5c6' : ink.line}
                      strokeDasharray={t ? '3 3' : 'none'}
                    />
                  ))}
                  {sorted.map((item, k) => {
                    const x = mid(k) - barW / 2
                    let offset = y(0)
                    return (
                      <g key={item.index}>
                        {k === position && (
                          <rect
                            data-transient=""
                            x={mid(k) - highlight / 2}
                            y={top - 6}
                            width={highlight}
                            height={bottom - top + 29}
                            fill={ink.pale}
                            rx={4}
                          />
                        )}
                        {showMarks ? (
                          <rect
                            x={x}
                            y={Math.min(y(item.mean), y(0))}
                            width={barW}
                            rx="2"
                            height={Math.abs(y(item.mean) - y(0))}
                            fill={item.mean < 0 ? ink.wrong : ink.correct}
                          />
                        ) : (
                          states.map((state) => {
                            const height = ((bottom - top) * item[state]) / item.n
                            offset -= height
                            return (
                              <rect
                                key={state}
                                x={x}
                                y={offset}
                                width={barW}
                                height={height}
                                fill={ink[state]}
                              />
                            )
                          })
                        )}
                        <text
                          x={mid(k)}
                          y={bottom + 16}
                          textAnchor="middle"
                          fontSize={item.q.voided ? 9.5 : 10.5}
                          fontWeight={k === position ? 730 : 480}
                          fill={k === position ? ink.dark : ink.muted}
                        >
                          {item.index + 1}
                          {item.q.voided ? '*' : ''}
                        </text>
                        <rect
                          className="ar-hit"
                          rx="3"
                          x={mid(k) - cell * 0.49}
                          y={top - 4}
                          width={cell * 0.98}
                          height={bottom - top + 25}
                          fill={hover === k ? '#143b4112' : 'transparent'}
                          role="button"
                          tabIndex={k === position ? 0 : -1}
                          aria-pressed={k === position}
                          aria-label={`Question ${item.index + 1}, ${item.correct} ${stateLabel.correct.toLowerCase()}, ${item.wrong} ${stateLabel.wrong.toLowerCase()}, ${item.blank} blank. Mean ${number(item.mean)} marks.`}
                          onClick={() => choose(item)}
                          onFocus={() => setHover(k)}
                          onBlur={() => setHover(undefined)}
                          onKeyDown={(e) => barKey(e, () => choose(item))}
                          onMouseEnter={() => setHover(k)}
                          onMouseLeave={() => setHover(undefined)}
                        />
                      </g>
                    )
                  })}
                  {tip && hover !== undefined && (
                    <Tip
                      x={mid(hover)}
                      y={bottom}
                      width={width}
                      height={h}
                      scrollX={left + (ref.current?.scrollLeft ?? 0)}
                      lines={[
                        'Question ' + (tip.index + 1) + (tip.q.voided ? ' · Voided' : ''),
                        stateLabel.correct +
                          ' ' +
                          percent(tip.correct, tip.n) +
                          ' · Blank ' +
                          percent(tip.blank, tip.n),
                        'Mean ' + number(tip.mean) + ' marks',
                      ]}
                    />
                  )}
                </Plot>
              </div>
            </div>
          </div>
          <div className="ar-shortcuts">
            {hardest.correct !== easiest.correct ? (
              <>
                <button onClick={() => choose(hardest)}>
                  Hardest <b>Q{hardest.index + 1}</b> · {percent(hardest.correct, hardest.n)}{' '}
                  {stateLabel.correct.toLowerCase()}
                </button>
                <button onClick={() => choose(easiest)}>
                  Easiest <b>Q{easiest.index + 1}</b> · {percent(easiest.correct, easiest.n)}{' '}
                  {stateLabel.correct.toLowerCase()}
                </button>
              </>
            ) : (
              !!scored.length && (
                <span>
                  {percent(hardest.correct, hardest.n)} {stateLabel.correct.toLowerCase()}{' '}
                  {scored.length > 1 ? 'on every scored question' : ''}
                </span>
              )
            )}
            {!!mostSkipped?.blank && (
              <button onClick={() => choose(mostSkipped)}>
                Most blanks <b>Q{mostSkipped.index + 1}</b> · {percent(mostSkipped.blank, mostSkipped.n)}
              </button>
            )}
          </div>
          {hasVoids && <small>{voidNote}</small>}
        </div>
        <aside className="ar-detail">
          <div className="ar-q-header">
            <strong>Q{i + 1}</strong>
            <span
              className="ar-answer-key"
              title={(written ? 'Written marks' : 'Correct answer') + ' · ' + key}
            >
              {written ? 'Written' : 'Key'} <b>{key}</b>
            </span>
            <div className="ar-tools">
              <button
                className="ar-icon"
                aria-label="Previous question"
                disabled={!position}
                onClick={() => choose(sorted[position - 1])}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="ar-icon"
                aria-label="Next question"
                disabled={position === sorted.length - 1}
                onClick={() => choose(sorted[position + 1])}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          {chosen.q.voided ? (
            <small>
              Voided · {chosen.q.voided === 'drop' ? 'Dropped from score' : 'Full credit for all'}
            </small>
          ) : (
            chosen.q.partial && (
              <small>Partial credit · {chosen.q.partial === 'subset' ? 'Correct subsets' : 'Balanced'}</small>
            )
          )}
          <div className="ar-q-summary">
            {states.map((state) => (
              <button
                key={state}
                disabled={!chosen[state]}
                title={'Show ' + stateLabel[state].toLowerCase() + ' responses'}
                onClick={() =>
                  pick(
                    paper.code + ' · Q' + (i + 1) + ' · ' + stateLabel[state],
                    list.filter((r) => outcome(chosen.q, r.script.answers[i] ?? '') === state)
                  )
                }
              >
                <span>{count(chosen[state])}</span> {stateLabel[state].toLowerCase()}
              </button>
            ))}
          </div>
          {multi && (
            <label className="ar-by-letter">
              <input type="checkbox" checked={perLetter} onChange={(e) => setPerLetter(e.target.checked)} />{' '}
              Count each letter separately
            </label>
          )}
          <div
            className={'ar-option-list' + (numeric || (multi && !perLetter) ? ' ar-combinations' : '')}
            ref={answers}
          >
            {breakdown.slice(0, showCount).map(({ value, rows, correct }) => (
              <button
                key={value}
                disabled={!rows.length}
                className={correct ? 'ar-option ar-key' : 'ar-option'}
                aria-label={`${paper.code} Q${i + 1} ${value || 'Blank'}, ${rows.length} pupils${correct ? (written ? ', full marks' : ', in answer key') : ''}`}
                onClick={() =>
                  pick(
                    paper.code +
                      ' · Q' +
                      (i + 1) +
                      ' · ' +
                      (multi && perLetter && value ? 'Includes ' : '') +
                      (value || 'Blank'),
                    rows
                  )
                }
              >
                <span title={value || 'Blank'}>
                  {value || 'Blank'}
                  {correct && <Check size={12} />}
                </span>
                <i>
                  <i style={{ width: (100 * rows.length) / list.length + '%' }} />
                </i>
                <b>{count(rows.length)}</b>
                <small>{percent(rows.length, list.length)}</small>
              </button>
            ))}
            {showCount < breakdown.length && (
              <button className="ar-action" onClick={() => setShowCount((n) => n + 40)}>
                More responses ({count(breakdown.length - showCount)})
              </button>
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}
