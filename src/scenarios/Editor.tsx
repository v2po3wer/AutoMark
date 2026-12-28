import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { Paper, Preset, Question, Rule, Scoring, TieBreak } from '../core/types'
import { describeRule, letters, normaliseAnswer, standardScoring } from '../core/scoring'
import { responseHint, responseLabel } from '../core/response'
import { Labeled, Modal, errorText } from '../ui/common'
import {
  changeQuestion,
  changeScoring,
  changeThreshold,
  changeTies,
  questionValues,
  removePenalties,
  ruleLabels,
} from './rules'
import type { Edit } from './model'

export type EditTarget = Edit['kind'] | 'penalties'
const editorNames = {
  question: 'Change a question',
  scoring: 'Adjust scoring',
  threshold: 'Change a boundary',
  ties: 'Set tiebreaks',
  penalties: 'Remove penalties',
} as const
type EditorProps = {
  target: EditTarget
  initial?: Edit
  preferred?: string
  preset: Preset
  proposed: Preset
  onSubmit: (edits: Edit[]) => void
  close: () => void
}
function value(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim()
}
function numeric(form: FormData, key: string, optional: true): number | null
function numeric(form: FormData, key: string, optional?: false): number
function numeric(form: FormData, key: string, optional = false) {
  const text = value(form, key)
  if (!text && optional) return null
  if (!text || !Number.isFinite(Number(text))) throw new Error('Use a number in each required field.')
  return Number(text)
}

function Field({
  label,
  name,
  n,
  max = 10000,
  min = -10000,
  optional = false,
  whole = false,
  hint,
}: {
  label: string
  name: string
  n: number | null
  max?: number
  min?: number
  optional?: boolean
  whole?: boolean
  hint?: string
}) {
  return (
    <Labeled label={label} hint={hint}>
      <input
        type="number"
        className="input"
        name={name}
        defaultValue={n ?? ''}
        required={!optional}
        min={min}
        max={max}
        step={whole ? 1 : 'any'}
        placeholder={optional ? 'None' : undefined}
        aria-label={label}
      />
    </Labeled>
  )
}
type Submit = (form: FormData) => Edit[]
function EditForm({
  children,
  submit,
  accept,
}: {
  children: ReactNode
  submit: Submit
  accept: (edits: Edit[]) => void
}) {
  const [warning, warn] = useState('')
  function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const changes = submit(new FormData(event.currentTarget))
      if (!changes.length) throw new Error('There are no penalties to remove on the selected papers.')
      accept(changes)
    } catch (error) {
      warn(errorText(error))
    }
  }
  return (
    <form id="scenario-edit" className="stack" onSubmit={finish} onChange={() => warn('')}>
      {children}
      {warning && (
        <p className="error" role="alert">
          {warning}
        </p>
      )}
    </form>
  )
}
function Keys({ question: q, options }: { question: Question; options: number }) {
  const [key, setKey] = useState(q.correct)
  if (q.mode === 'written') return null
  if (q.mode === 'integer')
    return (
      <Labeled label="Integer answer" hint={responseHint(q)}>
        <input
          name="key"
          aria-label="Integer answer"
          className="input"
          type="text"
          maxLength={10}
          required
          defaultValue={q.correct}
        />
      </Labeled>
    )
  return (
    <div className="sc2-key">
      <span>Answer key</span>
      <div role="group" aria-label="Scenario answer key">
        {letters(options).map((letter) => (
          <button
            type="button"
            key={letter}
            aria-pressed={key.includes(letter)}
            onClick={() =>
              setKey(key.includes(letter) ? key.replace(letter, '') : normaliseAnswer(key + letter))
            }
          >
            {letter}
          </button>
        ))}
      </div>
      <input type="hidden" name="key" value={key} />
      <small>
        {q.mode === 'all'
          ? 'Candidates must select all the marked letters.'
          : 'Accept any one of these answers.'}
      </small>
    </div>
  )
}
function questionEdit(form: FormData, base: Paper, proposed: Paper, index: number) {
  const q = proposed.questions[index]
  const action = value(form, 'action')
  if (action === 'drop' || action === 'credit')
    return changeQuestion(base, index, { ...questionValues(q), voided: action })
  const partial = value(form, 'partial')
  const changes = questionValues(q)
  changes.voided = undefined
  changes.right = numeric(form, 'right')
  if (q.mode !== 'written') {
    changes.correct = value(form, 'key')
    changes.wrong = numeric(form, 'wrong')
    changes.blank = numeric(form, 'blank')
    if (q.mode === 'all')
      changes.partial = partial === 'balanced' || partial === 'subset' ? partial : undefined
  }
  return changeQuestion(base, index, changes)
}
function QuestionFields({ q, options }: { q: Question; options: number }) {
  const [action, setAction] = useState<string>(q.voided ?? 'score')
  return (
    <>
      <Labeled label="Proposed treatment">
        <select
          name="action"
          value={action}
          className="input"
          aria-label="Proposed treatment"
          onChange={(e) => setAction(e.target.value)}
        >
          <option value="score">{q.mode === 'written' ? 'Use awarded marks' : 'Mark against the key'}</option>
          <option value="drop">Drop this question</option>
          <option value="credit">Give everyone full credit</option>
        </select>
      </Labeled>
      {action === 'score' ? (
        <>
          <Keys question={q} options={options} />
          {q.mode === 'written' ? (
            <Field
              name="right"
              label="Maximum mark"
              n={q.right}
              min={0.0001}
              hint="Marks already awarded stay as entered. The maximum must cover every recorded mark."
            />
          ) : (
            <div className="sc2-fields">
              <Field name="right" label="Correct" n={q.right} />
              <Field name="wrong" label="Incorrect" n={q.wrong} />
              <Field name="blank" label="Blank" n={q.blank} />
            </div>
          )}
          {q.mode === 'all' && (
            <Labeled label="Partial credit">
              <select className="input" name="partial" defaultValue={q.partial ?? ''}>
                <option value="">No partial credit</option>
                <option value="subset">Correct subsets only</option>
                <option value="balanced">Each extra choice cancels a correct choice</option>
              </select>
            </Labeled>
          )}
          <small>Use up to four decimal places for marks.</small>
        </>
      ) : (
        <small>
          {action === 'drop'
            ? 'This question contributes no marks to the score or the paper maximum.'
            : 'Every candidate earns ' + q.right + ' on this question, including blank responses.'}{' '}
          Original responses are preserved.
        </small>
      )}
    </>
  )
}
function scoringEdit(form: FormData, base: Paper) {
  return changeScoring(base, {
    start: numeric(form, 'start'),
    floor: numeric(form, 'floor', true),
    ceiling: numeric(form, 'ceiling', true),
    scale: numeric(form, 'scale'),
    rounding: value(form, 'rounding') as Scoring['rounding'],
    step: numeric(form, 'step'),
    best: numeric(form, 'best', true),
  })
}
function ScoringFields({ paper }: { paper: Paper }) {
  const scoring = paper.scoring ?? standardScoring
  return (
    <>
      <div className="sc2-fields">
        <Field name="start" label="Starting points" n={scoring.start} />
        <Field name="floor" label="Minimum total" n={scoring.floor} optional />
        <Field name="ceiling" label="Maximum total" n={scoring.ceiling} optional />
        <Field
          name="best"
          label="Best N questions"
          min={1}
          max={paper.questions.length}
          n={scoring.best}
          whole
          optional
        />
        <Field name="scale" label="Multiplier" min={Number.MIN_VALUE} max={1000} n={scoring.scale} />
        <Field name="step" label="Rounding step" min={0.0001} max={10000} n={scoring.step} />
      </div>
      <Labeled label="Rounding">
        <select className="input" name="rounding" defaultValue={scoring.rounding}>
          <option value="none">Keep the exact score</option>
          <option value="nearest">Round to the nearest step</option>
          <option value="up">Round up</option>
          <option value="down">Round down</option>
        </select>
      </Labeled>
      <small>
        Leave a limit or Best N empty to remove it. The paper uses the best marks first, adds starting points,
        multiplies and rounds, then applies the limits.
      </small>
    </>
  )
}
function thresholdValues(form: FormData, rule: Rule) {
  const top = value(form, 'top')
  return top
    ? { min: Number((100 - numeric(form, 'top')).toFixed(8)), max: rule.max }
    : { min: numeric(form, 'min'), max: numeric(form, 'max', true) }
}
function ThresholdFields({ rule }: { rule: Rule }) {
  const strict = rule.by === 'percentile' && rule.policy?.strictPercentile
  const bounds =
    rule.by === 'rank'
      ? { min: 1, max: Number.MAX_SAFE_INTEGER, whole: true }
      : rule.by === 'percentile'
        ? { min: 0, max: 100 }
        : { min: -1e9, max: 1e9 }
  const prefix = rule.by === 'rank' ? 'rank' : rule.by === 'percentile' ? 'percentile' : 'score'
  return (
    <>
      <p className="sc2-preview-hint">{describeRule(rule)}</p>
      {strict && (rule.max === 100 || rule.max === null) ? (
        <Field
          name="top"
          label="Top percentage"
          min={0.0000001}
          max={100}
          n={Number((100 - rule.min).toFixed(8))}
          hint="Before boundary tie policies, a fractional number of recipients rounds up."
        />
      ) : (
        <div className="sc2-fields sc2-two">
          <Field
            name="min"
            label={'Lower ' + prefix + (strict ? ' (exclusive)' : '')}
            n={rule.min}
            {...bounds}
          />
          <Field name="max" label={'Upper ' + prefix} n={rule.max} optional {...bounds} />
        </div>
      )}
      <small>
        This changes the limits wherever this rule applies. Existing eligibility, group and tie policies stay
        in place. The first matching certificate wins.
      </small>
    </>
  )
}

const tieOptions: Record<TieBreak['kind'], string> = {
  last: 'Correct in final questions',
  highest: 'Highest question solved',
  rarest: 'Rarest question solved',
  correct: 'Most correct answers',
  errors: 'Fewest wrong answers',
  countback: 'Marks from last to first',
  order: 'Question priority',
  range: 'Correct in a range',
  rangeMarks: 'Marks in a range',
}

function readTies(form: FormData, base: Preset, proposed: Preset) {
  const ties = value(form, 'policy') as Preset['ties']
  if (ties === 'share') return changeTies(base, { ties, tieBreaks: proposed.tieBreaks ?? [] })
  const rows = form.getAll('kind')
  const tieBreaks = rows.map((raw, i): TieBreak => {
    const kind = String(raw) as TieBreak['kind']
    const paperId = value(form, 'scope' + i) || undefined
    const from = numeric(form, 'from' + i)
    const to = numeric(form, 'to' + i)
    if (kind !== 'order') return { kind, paperId, from, to }
    const list = value(form, 'order' + i).split(/[,\s]+/g)
    if (list.some((n) => !/^\d{1,3}$/.test(n)))
      throw new Error('List priority questions as numbers separated by commas or spaces.')
    return { kind, paperId, from, to, order: list.map(Number) }
  })
  return changeTies(base, { ties, tieBreaks })
}
function TiesFields({ proposed }: { proposed: Preset }) {
  const [policy, setPolicy] = useState(proposed.ties)
  const uid = useRef(100)
  const [list, setList] = useState(() => (proposed.tieBreaks ?? []).map((t, key) => ({ t, key })))
  function move(i: number, by: number) {
    const next = list.slice()
    const [entry] = next.splice(i, 1)
    next.splice(i + by, 0, entry)
    setList(next)
  }
  function patch(i: number, values: Partial<TieBreak>) {
    setList(list.map((row, k) => (k === i ? { ...row, t: { ...row.t, ...values } } : row)))
  }
  return (
    <>
      <Labeled label="Equal scores">
        <select
          className="input"
          aria-label="Equal scores"
          name="policy"
          value={policy}
          onChange={(e) => setPolicy(e.target.value as Preset['ties'])}
        >
          <option value="share">Share equal ranks</option>
          <option value="all">Break ties at every rank</option>
          <option value="first">Break first place only</option>
        </select>
      </Labeled>
      {policy === 'share' ? (
        <small>Existing tiebreaks remain inactive. Candidates with equal marks share their rank.</small>
      ) : (
        <>
          <small>
            Rules are considered from top to bottom. Ties left after the last rule share a rank. Each paper
            uses only its own active questions.
          </small>
          {list.map(({ t, key }, i) => {
            const range = t.kind === 'range' || t.kind === 'rangeMarks'
            return (
              <fieldset key={key} className="sc2-tie">
                <legend>Priority {i + 1}</legend>
                <div className="sc2-controls">
                  <select
                    className="input"
                    aria-label={'Tiebreak ' + (i + 1)}
                    value={t.kind}
                    name="kind"
                    onChange={(e) => patch(i, { kind: e.target.value as TieBreak['kind'] })}
                  >
                    {Object.entries(tieOptions).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="icon-btn"
                    type="button"
                    onClick={() => move(i, -1)}
                    disabled={!i}
                    aria-label={'Move tiebreak ' + (i + 1) + ' up'}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    className="icon-btn"
                    type="button"
                    onClick={() => move(i, 1)}
                    disabled={i === list.length - 1}
                    aria-label={'Move tiebreak ' + (i + 1) + ' down'}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    className="icon-btn delete"
                    type="button"
                    onClick={() => setList(list.filter((r) => r.key !== key))}
                    aria-label={'Remove tiebreak ' + (i + 1)}
                  >
                    <Trash2 />
                  </button>
                </div>
                <div className="sc2-fields">
                  <Labeled label="Scope">
                    <select
                      className="input"
                      name={'scope' + i}
                      value={t.paperId ?? ''}
                      onChange={(e) => patch(i, { paperId: e.target.value || undefined })}
                    >
                      <option value="">Every paper</option>
                      {proposed.papers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code}
                        </option>
                      ))}
                    </select>
                  </Labeled>
                  {!range && <input type="hidden" name={'from' + i} value={t.from} />}
                  {!range && t.kind !== 'last' && <input type="hidden" name={'to' + i} value={t.to} />}
                  {range && (
                    <Field name={'from' + i} label="From question" min={1} max={100} n={t.from} whole />
                  )}
                  {(range || t.kind === 'last') && (
                    <Field
                      name={'to' + i}
                      label={range ? 'To question' : 'Final questions'}
                      min={1}
                      max={100}
                      n={t.to}
                      whole
                    />
                  )}
                  {t.kind === 'order' && (
                    <Labeled label="Questions in priority order" extra="sc2-order">
                      <input
                        className="input"
                        required
                        name={'order' + i}
                        defaultValue={(t.order ?? []).join(', ')}
                        placeholder="5, 3, 4"
                        maxLength={500}
                      />
                    </Labeled>
                  )}
                </div>
              </fieldset>
            )
          })}
          <button
            type="button"
            className="btn"
            disabled={list.length >= 20}
            onClick={() => setList([...list, { t: { kind: 'correct', from: 1, to: 1 }, key: uid.current++ }])}
          >
            <Plus /> Add tiebreak
          </button>
        </>
      )}
    </>
  )
}

export function Editor({ target, initial, preferred, preset, proposed, onSubmit, close }: EditorProps) {
  const selected = initial && 'paperId' in initial ? initial.paperId : preferred
  const [paperId, selectPaper] = useState(() =>
    target === 'penalties' ? '' : (preset.papers.find((p) => p.id === selected)?.id ?? preset.papers[0].id)
  )
  const [index, selectQuestion] = useState(initial?.kind === 'question' ? initial.index : 0)
  const [ruleId, selectRule] = useState(
    initial?.kind === 'threshold' ? initial.ruleId : (preset.awards[0]?.id ?? preset.rounds[0]?.id)
  )
  const paper = proposed.papers.find((p) => p.id === paperId)
  const base = preset.papers.find((p) => p.id === paperId)
  const labelForRule = ruleLabels([...preset.awards, ...preset.rounds])
  const rule = proposed.awards.find((r) => r.id === ruleId) ?? proposed.rounds.find((r) => r.id === ruleId)
  const group = preset.awards.some((r) => r.id === ruleId) ? 'awards' : 'rounds'
  const validRule = Boolean(rule) || target !== 'threshold'
  function submit(form: FormData): Edit[] {
    if (target === 'ties') return [readTies(form, preset, proposed)]
    if (target === 'threshold' && rule)
      return [
        changeThreshold(
          group,
          preset[group].find((r) => r.id === ruleId)!,
          thresholdValues(form, rule)
        ),
      ]
    if (target === 'penalties') return removePenalties(preset, proposed, paperId)
    if (!base || !paper) throw new Error('Select an existing paper.')
    if (target === 'scoring') return [scoringEdit(form, base)]
    return [questionEdit(form, base, paper, index)]
  }
  const choosePaper = target === 'question' || target === 'scoring' || target === 'penalties'
  const title = editorNames[target]
  return (
    <Modal
      title={title}
      onClose={close}
      width={610}
      actions={
        <>
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          {validRule && (
            <button className="btn primary" type="submit" form="scenario-edit">
              Update preview
            </button>
          )}
        </>
      }
    >
      <section className="stack sc2-editor">
        {choosePaper && (
          <div className={'sc2-fields ' + (target === 'question' ? 'sc2-two' : 'sc2-one')}>
            <Labeled label="Paper">
              <select
                aria-label="Scenario paper"
                className="input"
                disabled={!!initial}
                value={paperId}
                onChange={(e) => {
                  selectPaper(e.target.value)
                  selectQuestion(0)
                }}
              >
                {target === 'penalties' && <option value="">All papers</option>}
                {proposed.papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.title}
                  </option>
                ))}
              </select>
            </Labeled>
            {target === 'question' && paper && (
              <Labeled label="Question">
                <select
                  aria-label="Scenario question"
                  className="input"
                  value={index}
                  disabled={!!initial}
                  onChange={(e) => selectQuestion(Number(e.target.value))}
                >
                  {paper.questions.map((q, i) => (
                    <option key={i} value={i}>
                      Q{i + 1} ·{' '}
                      {q.voided === 'drop'
                        ? 'Dropped'
                        : q.voided === 'credit'
                          ? 'Full credit'
                          : q.mode === 'written'
                            ? 'Written · ' + q.right + ' marks'
                            : responseLabel(q) + ' · ' + q.correct}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}
          </div>
        )}
        {target === 'threshold' &&
          (rule ? (
            <Labeled label="Certificate or invitation">
              <select
                className="input"
                aria-label="Certificate or invitation"
                disabled={!!initial}
                value={ruleId}
                onChange={(e) => selectRule(e.target.value)}
              >
                {proposed.awards.map((r) => (
                  <option value={r.id} key={r.id}>
                    Certificate · {labelForRule(r)}
                  </option>
                ))}
                {proposed.rounds.map((r) => (
                  <option value={r.id} key={r.id}>
                    Invitation · {labelForRule(r)}
                  </option>
                ))}
              </select>
            </Labeled>
          ) : (
            <p>No certificate or invitation rules are available. Check Awards &amp; rounds.</p>
          ))}
        {validRule && (
          <EditForm key={[target, paperId, index, ruleId].join('/')} submit={submit} accept={onSubmit}>
            {target === 'question' && paper && (
              <QuestionFields q={paper.questions[index]} options={paper.options} />
            )}
            {target === 'scoring' && paper && <ScoringFields paper={paper} />}
            {target === 'threshold' && rule && <ThresholdFields rule={rule} />}
            {target === 'ties' && <TiesFields proposed={proposed} />}
            {target === 'penalties' && (
              <p>
                Set negative marks for wrong or blank responses to zero on the selected papers. Dropped and
                full-credit questions stay unchanged.
              </p>
            )}
          </EditForm>
        )}
      </section>
    </Modal>
  )
}
