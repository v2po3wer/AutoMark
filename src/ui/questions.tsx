import { KeyCheck } from '../workspace/KeyCheck'
import { addFormField } from '../core/form'
import { useState } from 'react'
import { CopyScoring, ScoreExamples } from './CopyScoring'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { Field, Paper, Question, Scoring } from '../core/types'
import { letters, normaliseAnswer, numberText, standardScoring } from '../core/scoring'
import {
  changeResponseMode,
  isNumeric,
  normaliseResponse,
  responseHint,
  validKey,
  maximumDraft,
  validMaximum,
} from '../core/response'
import { uid } from '../data/presets'
import { Labeled, Modal, NoticeBox, Numeric, useDesk } from './common'

type EditorProps = { paper: Paper; edit: (patch: Partial<Paper>) => void; locked: boolean }
function WrittenMaximum({
  value,
  label,
  edit,
}: {
  value: number
  label?: string
  edit: (v: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  return (
    <input
      className="input numeric"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      aria-invalid={!validMaximum(value)}
      value={draft ?? String(value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const text = e.currentTarget.value
        setDraft(text)
        edit(maximumDraft(text))
      }}
      onBlur={() => {
        if (validMaximum(value)) setDraft(undefined)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}
export function ScoringEditor({
  paper,
  edit,
  papers,
  applyPapers,
}: EditorProps & { papers: Paper[]; applyPapers: (papers: Paper[]) => void }) {
  const s = paper.scoring || standardScoring
  function patch(changes: Partial<Scoring>) {
    edit({ scoring: { ...s, ...changes } })
  }
  const last = paper.questions.length
  const [from, setFrom] = useState(1),
    [to, setTo] = useState(last)
  const [values, setValues] = useState(paper.questions[0])
  const [alter, setAlter] = useState(false)
  const groups: { start: number; end: number; value: Question }[] = []
  for (const [index, q] of paper.questions.entries()) {
    const group = groups.at(-1),
      v = group?.value
    if (
      group &&
      v?.right === q.right &&
      v.wrong === q.wrong &&
      v.blank === q.blank &&
      (v.mode === 'written') === (q.mode === 'written')
    )
      group.end = index + 1
    else groups.push({ start: index + 1, end: index + 1, value: q })
  }
  const selected = paper.questions.slice(from - 1, to)
  const hasWritten = selected.some((q) => q.mode === 'written')
  const writtenOnly = hasWritten && selected.every((q) => q.mode === 'written')
  const allowed = from <= to && (!hasWritten || validMaximum(values.right))
  function apply() {
    if (!allowed) return
    edit({
      questions: paper.questions.map((q, i) =>
        i + 1 >= from && i + 1 <= to
          ? {
              ...q,
              right: values.right,
              wrong: q.mode === 'written' ? 0 : values.wrong,
              blank: q.mode === 'written' ? 0 : values.blank,
            }
          : q
      ),
    })
    setAlter(false)
  }
  const enabled = (name: 'floor' | 'ceiling' | 'best', label: string, fallback: number) => (
    <div className="scorer-option">
      <label className="check">
        <input
          type="checkbox"
          checked={s[name] !== null}
          onChange={(e) => patch({ [name]: e.target.checked ? fallback : null })}
        />
        {label}
      </label>
      {s[name] !== null && (
        <Numeric
          value={s[name] as number}
          aria-label={label}
          min={name === 'best' ? 1 : -10000}
          max={name === 'best' ? last : 10000}
          step={name === 'best' ? 1 : 'any'}
          onNumber={(v) => patch({ [name]: v })}
        />
      )}
    </div>
  )
  return (
    <div className="stack">
      <div className="card">
        <div className="card-top wrap">
          <h2>Question marks</h2>
          <div className="actions">
            <CopyScoring papers={papers} paper={paper} apply={applyPapers} />
            <button
              className="btn small"
              onClick={() => {
                setFrom(1)
                setTo(last)
                setValues(paper.questions[0])
                setAlter(true)
              }}
            >
              Edit range
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table className="table bands">
            <thead>
              <tr>
                <th>Questions</th>
                <th>Full credit</th>
                <th>Wrong</th>
                <th>Blank</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {groups.map(({ start, end, value }) => (
                <tr key={start}>
                  <td>
                    <b>{start === end ? start : start + '–' + end}</b>
                    {value.mode === 'written' && <small> · Written</small>}
                  </td>
                  <td className="accent">
                    {value.right > 0 ? '+' : ''}
                    {value.right}
                  </td>
                  <td>{value.mode === 'written' ? '–' : value.wrong}</td>
                  <td>{value.blank}</td>
                  <td>
                    <button
                      className="link"
                      onClick={() => {
                        setFrom(start)
                        setTo(end)
                        setValues(value)
                        setAlter(true)
                      }}
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card padded stack">
        <div className="split">
          <h2>Paper total</h2>
          <button className="link" onClick={() => edit({ scoring: undefined })}>
            <RotateCcw /> Reset total rules
          </button>
        </div>
        <ScoreExamples paper={paper} />
        <div className="score-quick">
          <button className="btn small" onClick={() => patch({ start: 15 })}>
            Start with 15
          </button>
          <button className="btn small" onClick={() => patch({ floor: 0 })}>
            No negative totals
          </button>
        </div>
        <div className="two">
          <Labeled label="Starting points">
            <Numeric value={s.start} onNumber={(start) => patch({ start })} />
          </Labeled>
          <Labeled label="Score multiplier">
            <Numeric value={s.scale} min={0.0001} max={1000} onNumber={(scale) => patch({ scale })} />
          </Labeled>
        </div>
        <div>
          {enabled('best', 'Count only the best N questions', Math.max(1, last - 5))}
          {enabled('floor', 'Minimum total', 0)}
          {enabled('ceiling', 'Maximum total', 100)}
        </div>
        <div className="two">
          <Labeled label="Rounding">
            <select
              className="input"
              value={s.rounding}
              onChange={(e) => patch({ rounding: e.target.value as Scoring['rounding'] })}
            >
              <option value="none">Keep original value</option>
              <option value="nearest">Nearest increment</option>
              <option value="up">Round up</option>
              <option value="down">Round down</option>
            </select>
          </Labeled>
          <Labeled label="Increment" hint="Use 1 for whole numbers or 0.5 for halves.">
            <Numeric
              value={s.step}
              min={0.0001}
              disabled={s.rounding === 'none'}
              onNumber={(step) => patch({ step })}
            />
          </Labeled>
        </div>
        <small>
          First count question marks, then add starting points, multiply, round and apply the limits. Exact
          halves round away from zero. Partial credit is set in the answer key.
        </small>
      </div>
      {alter && (
        <Modal
          title="Edit scoring range"
          onClose={() => setAlter(false)}
          actions={
            <>
              <button className="btn" onClick={() => setAlter(false)}>
                Cancel
              </button>
              <button className="btn primary" disabled={!allowed} onClick={apply}>
                Set marks
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="two">
              <Labeled label="First question">
                <Numeric value={from} min={1} max={last} step={1} onNumber={setFrom} />
              </Labeled>
              <Labeled label="Last question">
                <Numeric value={to} min={1} max={last} step={1} onNumber={setTo} />
              </Labeled>
            </div>
            <div className={writtenOnly ? 'stack' : 'three'}>
              {(['right', 'wrong', 'blank'] as const).map(
                (mark, i) =>
                  (!writtenOnly || mark === 'right') && (
                    <Labeled key={mark} label={[hasWritten ? 'Full credit' : 'Correct', 'Wrong', 'Blank'][i]}>
                      {mark === 'right' && hasWritten ? (
                        <WrittenMaximum
                          value={values.right}
                          edit={(right) => setValues({ ...values, right })}
                        />
                      ) : (
                        <Numeric value={values[mark]} onNumber={(v) => setValues({ ...values, [mark]: v })} />
                      )}
                    </Labeled>
                  )
              )}
            </div>
            {hasWritten && (
              <small className={validMaximum(values.right) ? '' : 'error'}>
                Written questions need a positive maximum up to 10,000 with up to four decimal places.
                Wrong-answer and blank penalties only apply to other question types.
              </small>
            )}
            <small>
              {!writtenOnly && 'Use a minus sign for penalties. '}These marks replace the existing values from
              Q{from} to Q{to}, including both ends.
            </small>
          </div>
        </Modal>
      )}
    </div>
  )
}
function IntegerSettings({
  question: q,
  change,
  locked = false,
  prefix,
}: {
  question: Question
  change: (patch: Partial<Question>) => void
  locked?: boolean
  prefix: string
}) {
  return (
    <div className="integer-settings stack tight">
      <div className="row gap12 wrap">
        <Labeled label="Digits">
          <select
            className="input"
            aria-label={prefix + ' digits'}
            disabled={locked}
            value={q.integerDigits ?? 3}
            onChange={(e) => change({ integerDigits: Number(e.target.value) })}
          >
            {Array.from({ length: 9 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </Labeled>
        <label className="check">
          <input
            type="checkbox"
            checked={!!q.integerSigned}
            disabled={locked}
            onChange={(e) => change({ integerSigned: e.target.checked })}
          />
          Allow negatives
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!!q.integerGrid}
            disabled={locked}
            onChange={(e) => change({ integerGrid: e.target.checked })}
          />
          Digit grid
        </label>
      </div>
      <small>
        {responseHint(q)}.{' '}
        {q.integerGrid
          ? 'For automatic reading, shade every digit including leading zeros' +
            (q.integerSigned ? ' and choose a sign.' : '.')
          : 'Pupils write the number. Staff transcribe it from the scan or enter it in Mark entry.'}
      </small>
    </div>
  )
}

// Keep the original keystrokes while editing. An incomplete number must block
// applying the draft rather than leaving a previously valid key in force.
function integerDraft(q: Question, text: string) {
  try {
    return normaliseResponse(q, text)
  } catch {
    return text
  }
}

function IntegerKey({
  question: q,
  index,
  write,
}: {
  question: Question
  index: number
  write: (text: string) => void
}) {
  const [draft, set] = useState<string>()
  return (
    <div className="integer-key">
      <input
        className="input"
        type="text"
        autoComplete="off"
        spellCheck={false}
        aria-label={'Q' + (index + 1) + ' integer answer'}
        aria-invalid={!validKey(q, 10)}
        value={draft ?? q.correct}
        placeholder="Answer"
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          set(e.target.value)
          write(e.target.value)
        }}
        onBlur={() => set(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
      />
      <small>
        {q.integerGrid ? 'Grid' : 'Write'} · {q.integerSigned ? '± ' : ''}
        {q.integerDigits ?? 3} {(q.integerDigits ?? 3) === 1 ? 'digit' : 'digits'}
      </small>
    </div>
  )
}

function BulkTypes({
  items,
  close,
  apply,
}: {
  items: Question[]
  close: () => void
  apply: (questions: Question[]) => void
}) {
  const last = items.length
  const [from, first] = useState(1)
  const [to, end] = useState(last)
  const [kind, choose] = useState<Question['mode']>('integer')
  const [sample, edit] = useState(changeResponseMode(items[0], 'integer'))
  const selected = items.slice(from - 1, to)
  const reset = selected.filter(
    (q) => q.mode !== kind && (isNumeric(q) || kind === 'integer' || kind === 'written')
  ).length
  function convert(q: Question) {
    const changed = changeResponseMode(q, kind)
    if (kind !== 'integer') return changed
    const updated = {
      ...changed,
      integerDigits: sample.integerDigits ?? 3,
      integerSigned: !!sample.integerSigned,
      integerGrid: !!sample.integerGrid,
    }
    return { ...updated, correct: integerDraft(updated, updated.correct) }
  }
  return (
    <Modal
      title="Set question types"
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={from > to}
            onClick={() => {
              apply(items.map((q, i) => (i + 1 >= from && i + 1 <= to ? convert(q) : q)))
              close()
            }}
          >
            Update draft
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="two">
          <Labeled label="First question">
            <Numeric value={from} min={1} max={last} step={1} onNumber={first} />
          </Labeled>
          <Labeled label="Last question">
            <Numeric value={to} min={1} max={last} step={1} onNumber={end} />
          </Labeled>
        </div>
        <Labeled label="Response type">
          <select className="input" value={kind} onChange={(e) => choose(e.target.value as Question['mode'])}>
            <option value="one">Multiple choice · one selection</option>
            <option value="all">Multiple choice · shade all</option>
            <option value="integer">Integer answer</option>
            <option value="written">Written · staff enter marks</option>
          </select>
        </Labeled>
        {kind === 'integer' && (
          <IntegerSettings
            prefix="Integer"
            question={sample}
            change={(patch) => edit({ ...sample, ...patch })}
          />
        )}
        {kind === 'written' && (
          <p>
            Set each maximum in Answer key or use Scoring to set a range. Staff enter marks from zero to that
            maximum, including fractions of a mark.
          </p>
        )}
        {!!reset && (
          <NoticeBox type="warn">
            {reset} {reset === 1 ? 'question will change type.' : 'questions will change type.'}{' '}
            {kind === 'written'
              ? 'Existing keys and penalties on those questions will be cleared. A non-positive maximum will become 1.'
              : 'Their new keys will start at ' +
                (kind === 'integer' ? '0' : 'A') +
                '. Check the values before applying changes.'}
          </NoticeBox>
        )}
        {kind === 'one' && selected.some((q) => q.mode === 'all' && q.partial) && (
          <small>Partial-credit rules are cleared when switching to a single selection.</small>
        )}
        {from > to && <small className="error">Choose the questions in ascending order.</small>}
      </div>
    </Modal>
  )
}

export function KeyEditor({ paper, edit, locked }: EditorProps) {
  const [expanded, expand] = useState(-1)
  const [bulk, showBulk] = useState(false)
  const [allowAlternatives, alternatives] = useState(new Set<number>())
  const items = paper.questions
  const opts = letters(paper.options)
  const numeric = items.some(isNumeric)
  const mode = (i: number) =>
    items[i].mode !== 'one'
      ? items[i].mode
      : items[i].correct.length > 1 || allowAlternatives.has(i)
        ? 'any'
        : 'one'
  function replace(index: number, question: Question) {
    edit({ questions: items.map((q, i) => (index === i ? question : q)) })
  }
  function change(index: number, patch: Partial<Question>) {
    const q = { ...items[index], ...patch }
    replace(index, q.mode === 'integer' ? { ...q, correct: integerDraft(q, q.correct) } : q)
  }
  function toggle(index: number, letter: string) {
    const { correct } = items[index]
    change(index, {
      correct:
        mode(index) === 'one'
          ? letter
          : correct.includes(letter)
            ? correct.replace(letter, '')
            : normaliseAnswer(correct + letter),
    })
  }
  function switchType(i: number, selected: Question['mode'] | 'any') {
    const q = items[i]
    if (locked && (isNumeric(q) || selected === 'integer' || selected === 'written')) return
    const next = new Set(allowAlternatives)
    if (selected === 'any') next.add(i)
    else next.delete(i)
    alternatives(next)
    const converted = changeResponseMode(q, selected === 'any' ? 'one' : selected)
    replace(i, selected === 'one' ? { ...converted, correct: converted.correct.slice(0, 1) } : converted)
    if (isNumeric(converted)) {
      expand(i)
      requestAnimationFrame(() =>
        document
          .getElementById('answer-row-' + i)
          ?.querySelector<HTMLInputElement>('.keys input')
          ?.focus()
      )
    } else if (isNumeric(q)) expand(-1)
  }
  return (
    <div className="card key-card">
      <div className="card-top wrap">
        <h2>Answer key</h2>
        <KeyCheck
          paper={paper}
          apply={(answers) => edit({ questions: items.map((q, i) => ({ ...q, correct: answers[i] })) })}
          locate={(index) => {
            expand(index)
            requestAnimationFrame(() => {
              const row = document.getElementById('answer-row-' + index)
              row?.scrollIntoView({ block: 'center' })
              row?.querySelector<HTMLElement>('.keys input, .keys button')?.focus({ preventScroll: true })
            })
          }}
        />
      </div>
      <div className="key-explain">
        <b>One</b> accepts one letter, <b>Any of</b> accepts one of several letters and <b>All</b> requires
        the full set. Choose <b>Integer</b> for a whole number or <b>Written</b> to enter marks yourself.
        Click points to edit scoring and question settings.
      </div>
      <div className="bulk-modes wrap">
        {items.some((q) => !isNumeric(q)) && (
          <>
            <span>{numeric ? 'Set multiple choice' : 'Set all questions'}</span>
            {(['one', 'all'] as const).map((mode) => (
              <button
                key={mode}
                className="btn small"
                onClick={() => {
                  alternatives(new Set())
                  edit({ questions: items.map((q) => (isNumeric(q) ? q : changeResponseMode(q, mode))) })
                }}
              >
                {mode === 'one' ? 'One answer' : 'Shade all'}
              </button>
            ))}
          </>
        )}
        {!locked && (
          <button className="btn small" onClick={() => showBulk(true)}>
            Set by range
          </button>
        )}
      </div>
      {bulk && !locked && (
        <BulkTypes
          items={items}
          close={() => showBulk(false)}
          apply={(questions) => {
            alternatives(new Set())
            expand(-1)
            edit({ questions })
          }}
        />
      )}
      {items.map((q, i) => (
        <div id={'answer-row-' + i} className={'key-line ' + (expanded === i ? 'open' : '')} key={i}>
          <div className="key-main">
            <span className="qno">{i + 1}</span>
            <div className="keys">
              {q.mode === 'integer' ? (
                <IntegerKey question={q} index={i} write={(correct) => change(i, { correct })} />
              ) : q.mode === 'written' ? (
                <label className="written-key">
                  <span>Maximum</span>
                  <WrittenMaximum
                    label={'Q' + (i + 1) + ' maximum mark'}
                    value={q.right}
                    edit={(right) => change(i, { right })}
                  />
                </label>
              ) : (
                opts.map((c) => (
                  <button
                    key={c}
                    className="key-letter"
                    aria-label={'Q' + (i + 1) + ' ' + c}
                    aria-pressed={q.correct.includes(c)}
                    onClick={() => toggle(i, c)}
                  >
                    {c}
                  </button>
                ))
              )}
            </div>
            <select
              className="key-mode"
              aria-label={'Q' + (i + 1) + ' response rule'}
              value={mode(i)}
              disabled={locked && isNumeric(q)}
              onChange={(e) => switchType(i, e.target.value as Question['mode'] | 'any')}
            >
              <option value="one">One</option>
              <option value="any">Any of</option>
              <option value="all">All</option>
              <option value="integer" disabled={locked}>
                Integer
              </option>
              <option value="written" disabled={locked}>
                Written
              </option>
            </select>
            <button
              className="key-points"
              title="Edit question marks"
              aria-label={'Q' + (i + 1) + ' marks and settings'}
              aria-expanded={expanded === i}
              onClick={() => expand(expanded === i ? -1 : i)}
            >
              {q.voided
                ? q.voided === 'drop'
                  ? 'Dropped'
                  : 'Credit'
                : q.partial
                  ? 'Partial'
                  : q.mode === 'written'
                    ? 'Details'
                    : numberText(q.right) + (Math.abs(q.right) === 1 ? ' pt' : ' pts')}
              {expanded === i ? <ChevronUp /> : <ChevronDown />}
            </button>
          </div>
          {!validKey(q, paper.options) && (
            <small className="error">
              {q.mode === 'written'
                ? 'Set a positive maximum up to 10,000 with up to four decimal places.'
                : q.mode === 'integer'
                  ? responseHint(q) + '.'
                  : 'Select at least one key letter.'}
            </small>
          )}
          {expanded === i && (
            <div className="key-detail stack">
              {q.mode === 'integer' && (
                <IntegerSettings
                  prefix={'Q' + (i + 1)}
                  question={q}
                  locked={locked}
                  change={(patch) => change(i, patch)}
                />
              )}
              {q.mode === 'written' ? (
                <small>
                  Staff mark written work and enter the awarded points in Mark entry or Review. Use up to four
                  decimal places. An explicit zero counts as an attempt. Full marks count as correct.
                </small>
              ) : (
                <div className="three">
                  {(['right', 'wrong', 'blank'] as const).map((mark, n) => (
                    <Labeled key={mark} label={['Correct', 'Wrong', 'Blank'][n]}>
                      <Numeric value={q[mark]} onNumber={(v) => change(i, { [mark]: v })} />
                    </Labeled>
                  ))}
                </div>
              )}
              <Labeled label="Question status">
                <select
                  className="input"
                  value={q.voided || ''}
                  onChange={(e) => change(i, { voided: (e.target.value || undefined) as Question['voided'] })}
                >
                  <option value="">Mark normally</option>
                  <option value="drop">Drop question for everyone</option>
                  <option value="credit">Give everyone full credit</option>
                </select>
              </Labeled>
              {q.mode === 'all' && !q.voided && (
                <Labeled
                  label="Partial credit"
                  hint={
                    q.partial
                      ? 'Award the fraction of correct selections earned between the blank and correct marks. No net correct selections earns the wrong mark.'
                      : 'Any missing or extra selection earns the wrong mark.'
                  }
                >
                  <select
                    className="input"
                    value={q.partial || ''}
                    onChange={(e) =>
                      change(i, { partial: (e.target.value || undefined) as Question['partial'] })
                    }
                  >
                    <option value="">Exact match only</option>
                    <option value="subset">Proportional if no extras</option>
                    <option value="balanced">Each extra cancels one correct selection</option>
                  </select>
                </Labeled>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
function ChoiceInput({ choices, onChange }: { choices: string[]; onChange: (s: string[]) => void }) {
  const [v, set] = useState(choices.join(', '))
  return (
    <Labeled label="Choices, separated by commas">
      <input
        className="input"
        value={v}
        onChange={(e) => {
          set(e.target.value)
          onChange(e.target.value.split(',').map((s) => s.trim()))
        }}
      />
    </Labeled>
  )
}
export function FieldsEditor({ paper, edit, locked }: EditorProps) {
  const { notify } = useDesk()
  function change(i: number, f: Partial<Field>) {
    edit({ fields: paper.fields.map((v, n) => (n === i ? { ...v, ...f } : v)) })
  }
  function move(i: number, by: number) {
    const fields = paper.fields.slice()
    const a = fields.splice(i, 1)[0]
    fields.splice(i + by, 0, a)
    edit({ fields })
  }
  function add(kind: 'text' | 'choice') {
    if (paper.fields.length >= 12) {
      notify('Up to 12 pupil fields can be configured if space permits.', 'info')
      return
    }
    const field: Field = {
      id: uid(),
      kind,
      role: 'other',
      label: kind === 'text' ? 'Text field' : 'Group',
      required: true,
      options: kind === 'choice' ? ['A', 'B', 'C'] : [],
    }
    edit({ fields: [...paper.fields, field] })
  }
  return (
    <div className="stack">
      <NoticeBox>
        For handwritten names, set a text field to Name. Staff can check offline suggestions or type the name.
        Shaded choices are read automatically. If pupil email addresses use a form letter, add Form and edit
        the choices before printing. A register is optional.
      </NoticeBox>
      {!locked && paper.fields.length < 12 && !paper.fields.some((f) => /^form$/i.test(f.label.trim())) && (
        <div className="actions">
          <button className="btn" onClick={() => edit({ fields: addFormField(paper.fields) })}>
            <Plus /> Add form letters
          </button>
          <small>Starts with A–E. Edit the list to suit your school.</small>
        </div>
      )}
      {paper.fields.map((f, i) => (
        <div key={f.id} className="card padded stack">
          <div className="split">
            <h3>
              {f.kind === 'text' ? 'Text field' : 'Choice field'} {i + 1}
            </h3>
            <div className="row gap4">
              <button
                className="icon-btn"
                title="Move up"
                disabled={locked || i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon-btn"
                title="Move down"
                disabled={locked || i === paper.fields.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="icon-btn delete"
                title="Remove field"
                disabled={locked}
                onClick={() => edit({ fields: paper.fields.filter((item) => item !== f) })}
              >
                <Trash2 />
              </button>
            </div>
          </div>
          <div className="two">
            <Labeled
              label={f.role === 'name' && f.splitName ? 'Label for pre-filled names' : 'Printed label'}
            >
              <input
                disabled={locked}
                maxLength={54}
                className="input"
                value={f.label}
                onChange={(e) => change(i, { label: e.target.value })}
              />
            </Labeled>
            {f.kind === 'text' ? (
              <Labeled label="Use as">
                <select
                  className="input"
                  disabled={locked}
                  value={f.role}
                  onChange={(e) =>
                    change(i, {
                      role: e.target.value as Field['role'],
                      splitName: e.target.value === 'name' || undefined,
                    })
                  }
                >
                  <option value="name">Name</option>
                  <option value="email">Email</option>
                  <option value="other">Other text</option>
                </select>
              </Labeled>
            ) : (
              <div className="field">
                <span>Input type</span>
                <div className="input muted">Shade one option</div>
              </div>
            )}
          </div>
          {f.kind === 'choice' &&
            (locked ? (
              <small>{f.options.join(' · ')}</small>
            ) : (
              <ChoiceInput choices={f.options} onChange={(options) => change(i, { options })} />
            ))}
          <label className="check">
            <input
              type="checkbox"
              disabled={locked}
              checked={f.required}
              onChange={(e) => change(i, { required: e.target.checked })}
            />{' '}
            Require a response
          </label>
          {f.kind === 'text' && f.role === 'name' && (
            <label className="check">
              <input
                type="checkbox"
                disabled={locked}
                checked={!!f.splitName}
                onChange={(e) => change(i, { splitName: e.target.checked })}
              />
              Separate First name and Surname boxes on blank sheets
            </label>
          )}
          {f.kind === 'text' && f.role === 'name' && (
            <label className="check">
              <input
                type="checkbox"
                checked={f.blockCapitals !== false}
                onChange={(e) => change(i, { blockCapitals: e.target.checked })}
              />{' '}
              Ask pupils to write their full name in BLOCK CAPITALS on blank sheets
            </label>
          )}
        </div>
      ))}
      <div className="actions">
        <button disabled={locked} className="btn" onClick={() => add('text')}>
          <Plus /> Text field
        </button>
        <button className="btn" disabled={locked} onClick={() => add('choice')}>
          <Plus /> Choice field
        </button>
      </div>
    </div>
  )
}
