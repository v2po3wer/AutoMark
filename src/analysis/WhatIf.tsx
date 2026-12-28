import { useContext, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, ChevronLeft, ChevronRight, Download, Eye, RotateCcw } from 'lucide-react'
import type { Paper, Preset, Result } from '../core/types'
import {
  describeRule,
  letters,
  normaliseAnswer,
  scoringSummary,
  standardScoring,
  total,
} from '../core/scoring'
import { responseHint } from '../core/response'
import { filename, saveBytes } from '../core/io'
import { Desk, Labeled, Modal, SearchBox, Tabs, errorText } from '../ui/common'
import { count, marks } from './metrics'
import { compareTrial, comparisonCSV, initialTrial } from './scoreTrial'
import type { Comparison, Trial } from './scoreTrial'
import './whatIf.css'

const filters = [
  ['all', 'All pupils'],
  ['changed', 'Any change'],
  ['score', 'Score changed'],
  ['rank', 'Rank changed'],
  ['certificate', 'Certificate changed'],
  ['rounds', 'Round changed'],
] as const
const pageSize = 25

function Movement({
  before,
  after,
  lowerBetter = false,
}: {
  before: string | number | null
  after: string | number | null
  lowerBetter?: boolean
}) {
  const format = (v: typeof before) => (typeof v === 'number' ? marks(v) : (v ?? '—'))
  if (before === after) return <>{format(before)}</>
  const down =
    typeof before === 'number' && typeof after === 'number' && (lowerBetter ? before < after : before > after)
  return (
    <span className="wi-move">
      <span>{format(before)}</span> <ArrowRight size={13} aria-label="becomes" />{' '}
      <strong className={down ? 'wi-down' : ''}>{format(after)}</strong>
    </span>
  )
}

function QuestionTrial({
  paper,
  trial,
  edit,
}: {
  paper: Paper
  trial: Trial
  edit: (patch: Partial<Trial>) => void
}) {
  const selected = trial.question
  const q = selected && paper.questions[selected.index]
  return (
    <>
      <Labeled label="Change one question">
        <select
          className="input"
          aria-label="Change one question"
          value={selected?.index ?? ''}
          onChange={(e) => {
            if (!e.target.value) return edit({ question: undefined })
            const index = Number(e.target.value)
            const original = paper.questions[index]
            edit({
              question: {
                index,
                action: original.voided === 'drop' ? 'credit' : 'drop',
                answer: original.correct,
              },
            })
          }}
        >
          <option value="">Keep all questions</option>
          {paper.questions.map((item, i) => (
            <option key={i} value={i}>
              Q{i + 1} ·{' '}
              {item.voided === 'drop'
                ? 'Dropped'
                : item.voided === 'credit'
                  ? 'Full credit'
                  : item.mode === 'written'
                    ? 'Written · ' + marks(item.right) + ' marks'
                    : 'Key ' + item.correct}
            </option>
          ))}
        </select>
      </Labeled>
      {selected && q && (
        <>
          <Labeled label={'Trial rule for Q' + (selected.index + 1)}>
            <select
              className="input"
              aria-label={'Trial rule for Q' + (selected.index + 1)}
              value={selected.action}
              onChange={(e) =>
                edit({ question: { ...selected, action: e.target.value as typeof selected.action } })
              }
            >
              <option value="drop">Drop this question</option>
              <option value="credit">Give everyone full credit</option>
              {q.mode !== 'written' && <option value="key">Change the answer key</option>}
            </select>
          </Labeled>
          {selected.action === 'key' && q.mode === 'integer' ? (
            <Labeled label="Trial integer key" hint={responseHint(q)}>
              <input
                type="text"
                className="input"
                value={selected.answer}
                maxLength={10}
                aria-label="Trial integer key"
                onChange={(event) => edit({ question: { ...selected, answer: event.target.value } })}
              />
            </Labeled>
          ) : selected.action === 'key' ? (
            <div>
              <div className="wi-answers" role="group" aria-label="Trial answer key">
                {letters(paper.options).map((letter) => {
                  const pressed = selected.answer.includes(letter)
                  return (
                    <button
                      key={letter}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => {
                        const answer = pressed
                          ? selected.answer.replace(letter, '')
                          : normaliseAnswer(selected.answer + letter)
                        edit({ question: { ...selected, answer } })
                      }}
                    >
                      {letter}
                    </button>
                  )
                })}
              </div>
              <small>
                {q.mode === 'all'
                  ? 'All selected letters are required. Existing partial credit rules still apply.'
                  : 'Any one selected letter is correct.'}
              </small>
            </div>
          ) : (
            <small>
              {selected.action === 'drop'
                ? 'This question is excluded from scoring.'
                : 'Even blank responses earn ' + marks(q.right) + '.'}
            </small>
          )}
        </>
      )}
    </>
  )
}

function Impact({ comparison }: { comparison: Comparison }) {
  const { rows } = comparison
  const [query, search] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all')
  const [page, setPage] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const matching = useMemo(() => {
    const word = query.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (filter === 'all' || r[filter]) &&
        (!word || (r.before.student + ' ' + r.before.script.studentCode).toLowerCase().includes(word))
    )
  }, [rows, filter, query])
  const pages = Math.ceil(matching.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * pageSize
  async function download() {
    setSaving(true)
    setError(false)
    try {
      await saveBytes(
        filename('What-if preview ' + rows[0].before.paper.code + '.csv'),
        comparisonCSV(comparison, matching)
      )
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <div className="wi-tools">
        <SearchBox
          value={query}
          onChange={(s) => {
            search(s)
            setPage(0)
          }}
          placeholder="Pupil or code"
        />
        <select
          className="input"
          aria-label="Filter pupil changes"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as typeof filter)
            setPage(0)
          }}
        >
          {filters.map(([id, label]) => (
            <option key={id} value={id}>
              {label} ({count(id === 'all' ? rows.length : rows.filter((r) => r[id]).length)})
            </option>
          ))}
        </select>
        <button
          className="btn small"
          disabled={!matching.length || saving}
          title="Export all matches, including pupil names and trial rules"
          onClick={download}
        >
          <Download /> Preview CSV
        </button>
      </div>
      {error && <small role="alert">Could not save this preview. Check the destination and try again.</small>}
      <div className="wi-table" key={current + '-' + filter + '-' + query}>
        <table aria-label="Pupil impact">
          <thead>
            <tr>
              <th>Pupil</th>
              <th>Score</th>
              <th>Rank</th>
              <th>Certificate</th>
              <th>Next rounds</th>
            </tr>
          </thead>
          <tbody>
            {matching.slice(start, start + pageSize).map(({ before, after }) => {
              const s = before.script
              const invitations = (r: Result) => r.invites.map((i) => i.label).join(', ') || null
              return (
                <tr key={s.id}>
                  <th scope="row">
                    {before.student}
                    <small title={s.source + ' · page ' + s.page}>
                      {s.studentCode ? 'ID ' + s.studentCode : 'p' + s.page + ' · ' + s.source}
                    </small>
                  </th>
                  <td>
                    <Movement before={before.score} after={after.score} />
                  </td>
                  <td>
                    <Movement before={before.rank} after={after.rank} lowerBetter />
                  </td>
                  <td>
                    <Movement
                      before={before.certificate?.label ?? null}
                      after={after.certificate?.label ?? null}
                    />
                  </td>
                  <td>
                    <Movement before={invitations(before)} after={invitations(after)} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!matching.length && (
          <div className="wi-empty">
            {query ? 'No matching pupils.' : 'No pupils match this change.'}{' '}
            <button
              className="link"
              onClick={() => {
                search('')
                setFilter('all')
                setPage(0)
              }}
            >
              Show all pupils
            </button>
          </div>
        )}
      </div>
      <div className="wi-paging">
        <small>
          {matching.length
            ? count(start + 1) +
              '–' +
              count(Math.min(start + pageSize, matching.length)) +
              ' of ' +
              count(matching.length) +
              ' · Current rank order'
            : 'No matching pupils'}
        </small>
        {pages > 1 && (
          <div>
            <button
              className="icon-btn"
              disabled={!current}
              aria-label="Previous pupils"
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon-btn"
              disabled={current >= pages - 1}
              aria-label="Next pupils"
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
    </>
  )
}

function Boundaries({ comparison }: { comparison: Comparison }) {
  if (!comparison.boundaries.length)
    return (
      <div className="wi-empty">
        Set certificate or round rules for this paper in Awards &amp; rounds to compare who qualifies.
      </div>
    )
  return (
    <>
      <small>
        Cut-offs show the lowest score among actual recipients. Pupils on the same score may qualify
        differently after tiebreaks.
      </small>
      <div className="wi-table">
        <table aria-label="Award cut-offs">
          <thead>
            <tr>
              <th>Award or round</th>
              <th>Rule</th>
              <th>Recipients</th>
              <th>Cut-off</th>
              <th>Membership</th>
            </tr>
          </thead>
          <tbody>
            {comparison.boundaries.map(({ rule, type, before, after, joined, left }) => (
              <tr key={type + rule.id}>
                <th scope="row">
                  {rule.label}
                  <small>{type}</small>
                </th>
                <td>{describeRule(rule)}</td>
                <td>
                  <Movement before={before.count} after={after.count} />
                </td>
                <td>
                  <Movement before={before.lowest} after={after.lowest} />
                </td>
                <td>
                  {joined || left ? (
                    <>
                      {count(joined)} in · {count(left)} out
                    </>
                  ) : (
                    'Unchanged'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        — means no recipients. The first matching certificate wins. A pupil can qualify for several rounds.
      </small>
    </>
  )
}

function Summary({ comparison }: { comparison: Comparison }) {
  const [tab, setTab] = useState<'pupils' | 'awards'>('pupils')
  const { rows } = comparison
  const mean = (key: 'before' | 'after') => marks(total(rows.map((r) => r[key].score)) / rows.length)
  const score = rows.filter((r) => r.score)
  const rank = rows.filter((r) => r.rank)
  const better = score.filter((r) => r.after.score > r.before.score).length
  const up = rank.filter((r) => r.after.rank < r.before.rank).length
  const awards = rows.filter((r) => r.certificate || r.rounds)
  return (
    <section className="wi-preview">
      <div className="wi-stats" aria-live="polite">
        <div>
          <b>Score changes</b>
          <strong>{count(score.length)}</strong>
          <small>
            {count(better)} higher · {count(score.length - better)} lower
          </small>
        </div>
        <div>
          <b>Rank changes</b>
          <strong>{count(rank.length)}</strong>
          <small>
            {count(up)} up · {count(rank.length - up)} down
          </small>
        </div>
        <div>
          <b>Pupils changing awards</b>
          <strong>{count(awards.length)}</strong>
          <small>
            Certificates {count(rows.filter((r) => r.certificate).length)} · Rounds{' '}
            {count(rows.filter((r) => r.rounds).length)}
          </small>
        </div>
      </div>
      <div className="wi-totals">
        <b>
          Current <ArrowRight size={13} /> Trial
        </b>
        <span>
          Mean <Movement before={mean('before')} after={mean('after')} />
        </span>
        <span>
          Maximum <Movement before={rows[0].before.maximum} after={rows[0].after.maximum} />
        </span>
      </div>
      <Tabs
        label="Comparison view"
        list={[
          ['pupils', 'Pupil impact'],
          ['awards', 'Award cut-offs'],
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'pupils' ? <Impact comparison={comparison} /> : <Boundaries comparison={comparison} />}
    </section>
  )
}

function TrialEditor({ preset, paper, results }: { preset: Preset; paper: Paper; results: Result[] }) {
  const [trial, setTrial] = useState(() => initialTrial(paper))
  const [input, setInput] = useState(String(trial.start))
  const defaults = initialTrial(paper)
  const edit = (patch: Partial<Trial>) => setTrial({ ...trial, ...patch })
  const { comparison, error } = useMemo(() => {
    try {
      return { comparison: compareTrial(preset, paper, results, trial) }
    } catch (err) {
      return { error: errorText(err) }
    }
  }, [preset, paper, results, trial])
  const other = scoringSummary({
    ...paper,
    scoring: { ...(paper.scoring ?? standardScoring), start: 0, floor: null },
  })
  return (
    <div className="wi-layout">
      <section className="wi-controls">
        <div className="split">
          <h3>Trial settings</h3>
          <button
            type="button"
            className="link"
            onClick={() => {
              setTrial(defaults)
              setInput(String(defaults.start))
            }}
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
        <Labeled label={'Starting points · currently ' + marks(defaults.start)}>
          <input
            className="input"
            type="number"
            step="any"
            min={-10000}
            max={10000}
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              edit({ start: e.target.valueAsNumber })
            }}
          />
        </Labeled>
        <Labeled label="Minimum total">
          <select
            className="input"
            aria-label="Minimum total"
            value={trial.floor ?? ''}
            onChange={(e) => edit({ floor: e.target.value === '' ? null : Number(e.target.value) })}
          >
            <option value="">No minimum</option>
            <option value="0">0 · No negative scores</option>
            {defaults.floor !== null && defaults.floor !== 0 && (
              <option value={defaults.floor}>{marks(defaults.floor)} · Current</option>
            )}
          </select>
        </Labeled>
        <Labeled label="Tiebreak">
          <select
            className="input"
            aria-label="Tiebreak"
            value={trial.ties}
            onChange={(e) => edit({ ties: e.target.value as Trial['ties'] })}
          >
            <option value="current">
              {preset.ties === 'share' || !preset.tieBreaks?.some((t) => !t.paperId || t.paperId === paper.id)
                ? 'Current · shared ranks'
                : 'Keep existing rules'}
            </option>
            <option value="share">Share equal ranks</option>
            <option value="last">Most correct in final {Math.min(5, paper.questions.length)}</option>
            <option value="highest">Highest question solved</option>
            <option value="rarest">Rarest question solved</option>
            <option value="correct">Most correct answers</option>
            <option value="errors">Fewest wrong answers</option>
            <option value="countback">Count back from last question</option>
          </select>
        </Labeled>
        {trial.ties !== 'current' && trial.ties !== 'share' && (
          <label className="check">
            <input
              type="checkbox"
              checked={trial.firstOnly}
              onChange={(e) => edit({ firstOnly: e.target.checked })}
            />
            Break first-place ties only
          </label>
        )}
        <QuestionTrial paper={paper} trial={trial} edit={edit} />
        <small className="wi-hint">
          {other ? 'Still in effect · ' + other : 'Other marking rules stay in effect.'}
        </small>
      </section>
      {comparison?.rows.length ? (
        <Summary comparison={comparison} />
      ) : (
        <div role="alert" className="wi-empty">
          {error || 'No scored scripts for this paper.'}
        </div>
      )}
    </div>
  )
}

export function WhatIf({
  preset,
  results,
  paper,
  close,
}: {
  preset: Preset
  results: Result[]
  paper?: Paper
  close: () => void
}) {
  const desk = useContext(Desk)
  const counts = new Map<string, number>()
  for (const row of results) counts.set(row.paper.id, (counts.get(row.paper.id) ?? 0) + 1)
  const [id, select] = useState(paper?.id ?? preset.papers.find((p) => counts.get(p.id))?.id)
  const active = preset.papers.find((p) => p.id === id)
  if (!active) return null
  const size = counts.get(active.id) ?? 0
  return createPortal(
    <Modal title="What-if scoring" width={1110} onClose={close}>
      <div className="wi-top">
        <select
          className="input"
          aria-label="Paper to compare"
          value={id}
          onChange={(e) => select(e.target.value)}
        >
          {preset.papers.map((p) => (
            <option key={p.id} value={p.id} disabled={!counts.get(p.id)}>
              {p.code} · {p.title}
            </option>
          ))}
        </select>
        <span>
          <Eye size={16} /> <b>Preview only</b> · {count(size)} scored {size === 1 ? 'script' : 'scripts'} on
          this paper, regardless of Results filters.
        </span>
      </div>
      <TrialEditor key={id} preset={preset} paper={active} results={results} />
      <div className="wi-guide">
        Closing this preview discards the trial.{' '}
        {desk && (
          <button
            type="button"
            className="link"
            onClick={() => {
              close()
              desk.go('scenarios', active.id)
            }}
          >
            Open Scenarios
          </button>
        )}{' '}
        {desk
          ? 'to build and save a new comparison with multiple changes.'
          : 'Edit the live rules in Papers & keys or Awards & rounds.'}
      </div>
    </Modal>,
    document.body
  )
}
