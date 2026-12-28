import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ClipboardList, Plus } from 'lucide-react'
import { Labeled, Modal, NoticeBox, errorText, useDesk, useDirty } from '../ui/common'
import type { Question } from '../core/types'
import { letters } from '../core/scoring'
import { amendDefinition, createRound } from './actions'
import { sourcePool } from './link'
import { type Round, selectionSchema, roundFormat, roundMaximum } from './model'
import { Discard, Entrants, type Intake, startingIntake } from './Entrants'
import type { SaveRound } from './parts'
import {
  type Configuration,
  type Format,
  type QuestionDraft,
  draftOf,
  draftQuestion,
  formats,
  freshQuestion,
  initialQuestions,
  parseDefinition,
  pasteKeys,
} from './scheme'

const defaults: Record<Format, [count: string, points: string, help: string]> = {
  total: ['1', '50', 'Mark the scripts by hand, then enter one final score per candidate.'],
  written: ['6', '10', 'Record each human-awarded mark. Different questions can have different maxima.'],
  one: ['20', '1', 'Enter responses in the grid or print personalised sheets in a linked scanning project.'],
  integer: [
    '10',
    '1',
    'Enter whole-number responses. Choose the digit limits, signs and optional printed grids next.',
  ],
  mixed: ['10', '1', 'Combine multiple-choice responses, integers and manually awarded marks in one paper.'],
}

function Config({
  data,
  patch,
  existing,
  sourceId,
  source,
}: {
  data: Configuration
  patch: (v: Partial<Configuration>) => void
  existing?: Round
  sourceId?: string
  source: (id?: string) => void
}) {
  const { project } = useDesk()
  const rounds = project.progression?.rounds || []
  function choose(mode: Format) {
    const [count, points] = defaults[mode]
    patch({ mode, count, points })
  }
  const hasOptions = data.mode === 'one' || data.mode === 'mixed'
  return (
    <div className="stack">
      <div className="follow-title-line">
        <Labeled label="Round name">
          <input
            autoFocus
            className="input"
            maxLength={120}
            value={data.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </Labeled>
        <Labeled label="Date (optional)">
          <input
            type="date"
            className="input"
            value={data.date}
            onChange={(e) => patch({ date: e.target.value })}
          />
        </Labeled>
      </div>
      {!existing && (
        <>
          <Labeled
            label="Select entrants from"
            hint="Candidates keep their original identity as they progress. Only entrants with complete results are listed."
          >
            <select
              className="input"
              value={sourceId ?? ''}
              onChange={(e) => source(e.target.value || undefined)}
            >
              <option value="">Opening results · {project.name}</option>
              {rounds.map((r, i) => (
                <option key={r.id} value={r.id}>
                  {i + 1} · {r.title}
                  {r.confirmedAt ? '' : ' (provisional)'}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Assessment format" hint={defaults[data.mode][2]}>
            <select className="input" value={data.mode} onChange={(e) => choose(e.target.value as Format)}>
              {(Object.keys(formats) as Format[]).map((k) => (
                <option key={k} value={k}>
                  {formats[k]}
                </option>
              ))}
            </select>
          </Labeled>
          <div className="follow-controls">
            {data.mode !== 'total' && (
              <Labeled label="Number of questions">
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={data.count}
                  onChange={(e) => patch({ count: e.target.value })}
                />
              </Labeled>
            )}
            {hasOptions && (
              <Labeled label="Choice options">
                <select
                  className="input"
                  value={data.options}
                  onChange={(e) => patch({ options: Number(e.target.value) })}
                >
                  {Array.from({ length: 9 }, (_, i) => (
                    <option value={i + 2} key={i}>
                      {i + 2} · A–{letters(i + 2).at(-1)}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}
            <Labeled label={data.mode === 'total' ? 'Maximum total' : 'Default maximum per question'}>
              <input
                className="input"
                inputMode="decimal"
                value={data.points}
                onChange={(e) => patch({ points: e.target.value })}
              />
            </Labeled>
          </div>
        </>
      )}
      {existing && (
        <small>
          Question types and the number of questions are fixed to protect the entries and printed sheets.
          Editing a key or mark recalculates scores. Before importing from a scanning project, check both keys
          match.
        </small>
      )}
    </div>
  )
}

function Questions({
  questions,
  change,
  options,
  editing,
  totalOnly,
}: {
  questions: QuestionDraft[]
  change: (next: QuestionDraft[]) => void
  options: number
  editing: boolean
  totalOnly: boolean
}) {
  const [raw, paste] = useState('')
  const [problem, report] = useState('')
  const [scoreAll, applyAll] = useState(false)
  function update(i: number, p: Partial<QuestionDraft>) {
    change(questions.map((q, index) => (index === i ? { ...q, ...p } : q)))
  }
  function replace(i: number, q: QuestionDraft) {
    change(questions.map((v, index) => (index === i ? q : v)))
  }
  function applyKey() {
    try {
      change(pasteKeys(questions, raw))
      paste('')
      report('')
    } catch (e) {
      report(errorText(e))
    }
  }
  const first = questions[0]
  if (!first) return null
  if (totalOnly)
    return (
      <Labeled label="Maximum total">
        <input
          className="input"
          inputMode="decimal"
          value={first.right}
          onChange={(e) => update(0, { right: e.target.value })}
        />
      </Labeled>
    )
  const opt = letters(options).at(-1)
  return (
    <div className="stack tight">
      {questions.length > 1 && (
        <details className="follow-tools">
          <summary>Paste a key or repeat mark values</summary>
          <div className="stack tight">
            <small>
              Paste one value per question, separated by spaces. Use the maximum for a written question. For
              single-choice questions, a continuous string such as ABCAD also works.
            </small>
            <div className="row gap8">
              <input
                className="input"
                placeholder="Question values in order"
                aria-label="Paste question values"
                value={raw}
                onChange={(e) => paste(e.target.value)}
                maxLength={3000}
              />
              <button className="btn" onClick={applyKey} disabled={!raw.trim()}>
                Fill values
              </button>
            </div>
            {!!problem && (
              <p className="error" role="alert">
                {problem}
              </p>
            )}
            {scoreAll ? (
              <div className="row gap8 wrap">
                <span>
                  Copy Q1 marks{first.mode === 'integer' && !editing ? ' and digit settings' : ''} to all
                  questions of the same type?
                </span>
                <button className="btn small" onClick={() => applyAll(false)}>
                  Cancel
                </button>
                <button
                  className="btn small primary"
                  onClick={() => {
                    const { right, wrong, blank } = first
                    const int =
                      first.mode === 'integer' && !editing
                        ? {
                            integerGrid: first.integerGrid,
                            integerSigned: first.integerSigned,
                            integerDigits: first.integerDigits,
                          }
                        : {}
                    change(
                      questions.map((q) =>
                        q.mode === first.mode ? { ...q, right, wrong, blank, ...int } : q
                      )
                    )
                    applyAll(false)
                  }}
                >
                  Copy values
                </button>
              </div>
            ) : (
              <div>
                <button className="link" onClick={() => applyAll(true)}>
                  Repeat Q1 marks{first.mode === 'integer' && !editing ? ' and digit settings' : ''}
                </button>
              </div>
            )}
          </div>
        </details>
      )}
      <small>
        Enter a key for each auto-marked question. “One” accepts any one of the listed letters. “All” requires
        the entire set. Written questions take marks from a human.
      </small>
      <div className="follow-scroll follow-questions">
        <table className="follow-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>Type</th>
              <th>Answer</th>
              <th>Maximum</th>
              <th>Wrong</th>
              <th>Blank</th>
              <th>Scoring</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((q, i) => {
              const n = 'Q' + (i + 1),
                number = q.mode === 'integer',
                written = q.mode === 'written'
              return (
                <tr key={i}>
                  <th scope="row">{n}</th>
                  <td>
                    <select
                      className="input"
                      value={q.mode}
                      disabled={editing}
                      aria-label={n + ' type'}
                      onChange={(e) => replace(i, freshQuestion(e.target.value as Question['mode'], q.right))}
                    >
                      <option value="one">One</option>
                      <option value="all">All</option>
                      <option value="integer">Integer</option>
                      <option value="written">Written</option>
                    </select>
                  </td>
                  <td>
                    {written ? (
                      <small>Staff mark</small>
                    ) : (
                      <>
                        <input
                          className="input"
                          aria-label={n + ' answer'}
                          placeholder={number ? 'Integer' : 'A–' + opt}
                          value={q.correct}
                          onChange={(e) => update(i, { correct: e.target.value.toUpperCase() })}
                          maxLength={32}
                        />
                        {number && (
                          <div className="follow-inline-options">
                            <select
                              className="input"
                              aria-label={n + ' digits'}
                              disabled={editing}
                              value={q.integerDigits ?? 3}
                              onChange={(e) => update(i, { integerDigits: Number(e.target.value) })}
                            >
                              {Array.from({ length: 9 }, (_, n) => (
                                <option key={n} value={n + 1}>
                                  {n + 1} digit{n ? 's' : ''}
                                </option>
                              ))}
                            </select>
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={!!q.integerSigned}
                                disabled={editing}
                                aria-label={n + ' allow negative integers'}
                                onChange={(e) => update(i, { integerSigned: e.target.checked })}
                              />
                              Signed
                            </label>
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={!!q.integerGrid}
                                disabled={editing}
                                aria-label={n + ' digit grid'}
                                onChange={(e) => update(i, { integerGrid: e.target.checked })}
                              />
                              Digit grid
                            </label>
                          </div>
                        )}
                        {q.mode === 'all' && (
                          <div className="follow-inline-options">
                            <select
                              className="input"
                              aria-label={n + ' partial credit'}
                              value={q.partial ?? ''}
                              onChange={(e) =>
                                update(i, { partial: (e.target.value as Question['partial']) || undefined })
                              }
                            >
                              <option value="">Exact set</option>
                              <option value="subset">Subset</option>
                              <option value="balanced">Balanced</option>
                            </select>
                          </div>
                        )}
                      </>
                    )}
                  </td>
                  {(['right', 'wrong', 'blank'] as const).map((k) => (
                    <td key={k}>
                      {written && k !== 'right' ? (
                        <small>—</small>
                      ) : (
                        <input
                          className="input"
                          aria-label={n + ' ' + (k === 'right' ? 'maximum' : k)}
                          inputMode="decimal"
                          value={q[k]}
                          onChange={(e) => update(i, { [k]: e.target.value })}
                          maxLength={12}
                        />
                      )}
                    </td>
                  ))}
                  <td>
                    <select
                      className="input"
                      aria-label={n + ' scoring'}
                      value={q.voided ?? ''}
                      onChange={(e) =>
                        update(i, { voided: (e.target.value as Question['voided']) || undefined })
                      }
                    >
                      <option value="">As set</option>
                      <option value="drop">Drop</option>
                      <option value="credit">Full credit</option>
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {questions.some((q) => q.mode === 'integer') && (
        <small>
          Digit grids let a scanner read shaded digits. Otherwise a marker transcribes the number. Check the
          space available before issuing printed sheets.
        </small>
      )}
    </div>
  )
}

export function RoundSetup({
  original,
  invite,
  from,
  save,
  close,
}: {
  original?: Round
  invite?: string
  from?: string
  save: SaveRound
  close: () => void
}) {
  const { project, results } = useDesk()
  const rounds = project.progression?.rounds
  const chosenInvite = project.preset.rounds.find((r) => r.id === invite)
  const [sourceId, pick] = useState(invite ? undefined : from)
  const pool = useMemo(() => sourcePool(sourceId, rounds ?? [], results), [sourceId, rounds, results])
  const [data, config] = useState<Configuration>(() =>
    original
      ? draftOf(original)
      : {
          title: chosenInvite?.label || 'Round ' + ((rounds?.length ?? 0) + 2),
          date: '',
          options: 5,
          mode: 'total',
          count: '1',
          points: '50',
        }
  )
  const [cells, write] = useState<QuestionDraft[]>(() => original?.questions.map(draftQuestion) ?? [])
  const [before, remember] = useState<{ section: string; mode: Format }>()
  const [intake, choose] = useState<Intake>(() => startingIntake(pool, invite))
  const [step, next] = useState<'details' | 'questions' | 'entries'>(original ? 'questions' : 'details')
  const [error, report] = useState('')
  const [touched, touch] = useState(false)
  const [discard, ask] = useState(false)
  const [reset, replace] = useState(false)
  useDirty(touched)
  const sourceRound = rounds?.find((r) => r.id === sourceId)
  function cancel() {
    if (touched) ask(true)
    else close()
  }
  function change() {
    touch(true)
    report('')
  }
  function jump(stage: typeof step) {
    report('')
    next(stage)
  }
  const section = JSON.stringify([data.mode, data.count, data.points])
  function initial(replaceExisting = false) {
    if (!data.title.trim()) throw new Error('Enter a name for this round.')
    if (!pool.length) throw new Error('There are no ranked candidates in the selected source yet.')
    const fresh = initialQuestions(data)
    if (before && before.section !== section && before.mode !== 'total' && !replaceExisting) {
      replace(true)
      return
    }
    if (before?.section !== section || !cells.length) write(fresh)
    remember({ section, mode: data.mode })
    jump(data.mode === 'total' ? 'entries' : 'questions')
  }
  function proceed() {
    try {
      if (step === 'details') return initial()
      const d = parseDefinition(data, cells)
      if (original) save(amendDefinition(original, d))
      else if (step === 'questions') return jump('entries')
      else {
        if (!selectionSchema.safeParse(intake.rule).success)
          throw new Error('Check the entry rule and any rank or score limits.')
        if (!intake.picked.size) throw new Error('Choose at least one candidate.')
        save(createRound(d, sourceId, intake.rule, pool, intake.picked))
      }
      close()
    } catch (e) {
      report(errorText(e))
    }
  }
  const title = original
    ? 'Edit round'
    : step === 'details'
      ? 'Create follow-on round'
      : step === 'questions'
        ? 'Set questions and marks'
        : 'Choose entrants'
  return (
    <Modal
      title={title}
      width={step === 'details' ? 630 : 900}
      onClose={cancel}
      actions={
        <>
          {!original && step !== 'details' && (
            <button
              className="btn quiet"
              onClick={() => jump(step === 'questions' || data.mode === 'total' ? 'details' : 'questions')}
            >
              <ArrowLeft />
              Back
            </button>
          )}
          <button className="btn" onClick={cancel}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={proceed}
            disabled={step === 'entries' && !intake.picked.size}
          >
            {original ? (
              <>
                <Check />
                Save round
              </>
            ) : step === 'entries' ? (
              <>
                <Plus />
                Create round ({intake.picked.size})
              </>
            ) : (
              <>
                Continue <ArrowRight />
              </>
            )}
          </button>
        </>
      }
    >
      <div className="stack">
        {!original && (
          <div className="follow-stages" aria-label="Setup progress">
            <span className={step === 'details' ? 'current' : ''}>1 · Details</span>
            {data.mode !== 'total' && (
              <span className={step === 'questions' ? 'current' : ''}>2 · Questions</span>
            )}
            <span className={step === 'entries' ? 'current' : ''}>
              {data.mode === 'total' ? '2' : '3'} · Entrants
            </span>
          </div>
        )}
        {(step === 'details' || original) && (
          <Config
            data={data}
            patch={(v) => {
              change()
              config({ ...data, ...v })
            }}
            existing={original}
            sourceId={sourceId}
            source={(id) => {
              pick(id)
              change()
              choose(startingIntake(sourcePool(id, rounds ?? [], results)))
            }}
          />
        )}
        {step === 'questions' && (
          <Questions
            questions={cells}
            totalOnly={!!original?.totalOnly}
            change={(v) => {
              change()
              write(v)
            }}
            editing={!!original}
            options={data.options}
          />
        )}
        {step === 'entries' && (
          <>
            <Summary data={data} cells={cells} />
            <Entrants
              pool={pool}
              value={intake}
              onChange={(v) => {
                change()
                choose(v)
              }}
              sourceId={sourceId}
            />
          </>
        )}
        {!original && (!project.confirmed || (!!sourceRound && !sourceRound.confirmedAt)) && (
          <NoticeBox type="warn">
            The source results are provisional. You can prepare this round now. Review eligibility again once
            the earlier results are confirmed.
          </NoticeBox>
        )}
        {!!error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {discard && <Discard onKeep={() => ask(false)} onDiscard={close} />}
        {reset && (
          <Modal
            title="Reset question values?"
            width={440}
            onClose={() => replace(false)}
            actions={
              <>
                <button className="btn" onClick={() => replace(false)}>
                  Keep editing
                </button>
                <button
                  className="btn danger"
                  onClick={() => {
                    replace(false)
                    initial(true)
                  }}
                >
                  Reset questions
                </button>
              </>
            }
          >
            <p>
              Changing the format, count or default mark starts a fresh question list. Your unsaved key would
              be cleared.
            </p>
          </Modal>
        )}
      </div>
    </Modal>
  )
}
function Summary({ data, cells }: { data: Configuration; cells: QuestionDraft[] }) {
  try {
    const d = parseDefinition(data, cells)
    return (
      <div className="row gap12">
        <span className="glyph">
          <ClipboardList />
        </span>
        <div>
          <h3>{d.title}</h3>
          <small>
            {roundFormat(d)} · {d.totalOnly ? 'Single total' : d.questions.length + ' questions'} ·{' '}
            {roundMaximum(d)} marks
          </small>
        </div>
      </div>
    )
  } catch (e) {
    return (
      <div className="error" role="alert">
        {errorText(e)}
      </div>
    )
  }
}
