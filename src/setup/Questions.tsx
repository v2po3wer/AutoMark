import { useState } from 'react'
import { Copy, LockKeyhole, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Paper, Question } from '../core/types'
import { letters, maxScore, numberText } from '../core/scoring'
import { Labeled, Modal, NoticeBox, errorText, useDirty } from '../ui/common'
import {
  answerTokens,
  blockDraft,
  buildBlock,
  formatName,
  formats,
  nextPaper,
  rangeLabel,
  sections,
  shapeLock,
  validateChoices,
  type BlockDraft,
  type Section,
} from './builder'
import { layoutError } from './checks'
import { sitting, withPaper, withSitting, withoutAddedPaper } from './draft'
import type { StepProps } from './Step'

function EditBlock({
  paper,
  range,
  locked,
  save,
  close,
}: {
  paper: Paper
  range?: Section
  locked: boolean
  save: (questions: Question[]) => void
  close: () => void
}) {
  useDirty(true)
  const [draft, set] = useState(() => blockDraft(paper, range))
  const { mode, start, remove, count, key, starter } = draft
  const select = (patch: Partial<BlockDraft>) => set({ ...draft, ...patch })
  const last = start + remove - 1
  const limit = 100 - paper.questions.length + remove
  const keys = answerTokens(mode, key, +count)
  const preview = (() => {
    try {
      const questions = buildBlock(paper, draft, locked)
      return { questions, problem: layoutError({ ...paper, questions }) }
    } catch (e) {
      return { error: errorText(e) }
    }
  })()
  const list = range ? Array.from({ length: range.end - range.start + 1 }, (_, i) => i + range.start) : []
  function subrange(first: number, end: number) {
    set(blockDraft(paper, { start: first, end, item: paper.questions[first] }))
  }
  const modified = !!range && paper.questions.slice(start, last + 1).some((q) => q.voided || q.partial)
  return (
    <Modal
      title={range ? 'Edit question range' : 'Add a question range'}
      onClose={close}
      width={600}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!preview.questions}
            onClick={() => {
              if (preview.questions) save(preview.questions)
            }}
          >
            {range ? 'Replace range' : 'Add to paper'}
          </button>
        </>
      }
    >
      <div className="stack sa-dialog">
        {range && list.length > 1 && (
          <div className="stack tight">
            <div className="sa-pair">
              <Labeled label="From question">
                <select
                  className="input"
                  value={start}
                  onChange={(e) => subrange(+e.target.value, Math.max(last, +e.target.value))}
                >
                  {list.map((i) => (
                    <option key={i} value={i}>
                      Q{i + 1}
                    </option>
                  ))}
                </select>
              </Labeled>
              <Labeled label="Through question">
                <select className="input" value={last} onChange={(e) => subrange(start, +e.target.value)}>
                  {list
                    .filter((i) => i >= start)
                    .map((i) => (
                      <option key={i} value={i}>
                        Q{i + 1}
                      </option>
                    ))}
                </select>
              </Labeled>
            </div>
            <small>
              Choose the range first. Changing the endpoints reloads the original values for that range.
            </small>
          </div>
        )}
        <div className="sa-wide-narrow">
          <Labeled label="Answer type">
            <select
              className="input"
              value={mode}
              disabled={locked}
              onChange={(e) => {
                const next = e.target.value as Question['mode']
                select({ mode: next, starter: false, key: mode === next ? key : '', points: '1' })
              }}
            >
              {Object.entries(formats).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label={range ? 'New count' : 'Count'}>
            <input
              className="input"
              inputMode="numeric"
              maxLength={3}
              disabled={locked}
              value={count}
              onChange={(e) => select({ count: e.target.value })}
            />
          </Labeled>
        </div>
        {mode === 'integer' && (
          <>
            <div className="sa-pair">
              <Labeled label="Maximum digits">
                <select
                  className="input"
                  value={draft.digits}
                  disabled={locked}
                  onChange={(e) => select({ digits: +e.target.value })}
                >
                  {Array.from({ length: 9 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </Labeled>
              <Labeled label="Sheet format">
                <select
                  className="input"
                  value={draft.grid ? 'grid' : 'box'}
                  disabled={locked}
                  onChange={(e) => select({ grid: e.target.value === 'grid' })}
                >
                  <option value="box">Box for transcription</option>
                  <option value="grid">Shaded digit grid</option>
                </select>
              </Labeled>
            </div>
            <label className="check">
              <input
                type="checkbox"
                disabled={locked}
                checked={draft.signed}
                onChange={(e) => select({ signed: e.target.checked })}
              />
              Allow negative answers
            </label>
            <small>
              {draft.grid
                ? 'Shade each digit, including leading zeros. ' +
                  (draft.signed ? 'Also shade the sign. ' : '') +
                  'A completely empty grid counts as blank.'
                : 'Staff transcribe the integer from the box. The key then scores the response.'}
            </small>
          </>
        )}
        {mode === 'written' ? (
          <Labeled
            label="Maximum mark for each question"
            hint={
              'Staff enter marks from zero to this maximum in Mark entry or Review. ' +
              (range?.item.mode === 'written' ? 'Leave empty to keep each existing maximum.' : '')
            }
          >
            <input
              className="input"
              inputMode="decimal"
              value={draft.points}
              maxLength={12}
              onChange={(e) => select({ points: e.target.value })}
            />
          </Labeled>
        ) : (
          <>
            <Labeled
              label="Answer key"
              hint={
                mode === 'integer'
                  ? 'Separate integers with spaces, commas or lines. Enter zero explicitly.'
                  : mode === 'all'
                    ? 'Separate questions with spaces. For example, AC BD ABC. Each answer requires the full set unless partial credit applies.'
                    : 'Separate questions with spaces. Use AC to accept either A or C on one question.'
              }
            >
              <textarea
                className="input mono"
                rows={3}
                disabled={starter}
                value={key}
                maxLength={3000}
                placeholder={
                  mode === 'integer' ? (draft.signed ? '12   −3   0' : '12   3   0') : 'A   B   C   D'
                }
                onChange={(e) => select({ key: e.target.value })}
              />
            </Labeled>
            <div className="split wrap">
              {!locked && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={starter}
                    onChange={(e) => select({ starter: e.target.checked })}
                  />
                  Use temporary {mode === 'integer' ? 'zeros' : 'A keys'} for this range
                </label>
              )}
              <small>{!starter && keys.length + ' of ' + count + ' keys'}</small>
            </div>
          </>
        )}
        {starter && (
          <NoticeBox type="warn">
            Set and independently check the actual key in Papers &amp; keys before marking.
          </NoticeBox>
        )}
        {modified && (
          <small>
            Cancellations remain at retained positions. Partial credit stays only on select-all questions.
          </small>
        )}
        {preview.error && (
          <p role="alert" className="error">
            {preview.error}
          </p>
        )}
        {preview.problem && (
          <NoticeBox type="warn">{preview.problem} You can adjust the draft afterwards.</NoticeBox>
        )}
        {preview.questions && (
          <div className="sa-impact" role="status">
            <b>
              {paper.code} · {preview.questions.length} questions ·{' '}
              {numberText(maxScore({ ...paper, questions: preview.questions }))} marks
            </b>
            <small>
              {range && remove !== +count
                ? 'Replaces ' +
                  rangeLabel({ start, end: last }) +
                  ' with ' +
                  count +
                  ' questions. Later questions move. Check any numbered tiebreaks.'
                : range
                  ? 'Replaces ' + rangeLabel({ start, end: last }) + ' in the draft.'
                  : 'Questions start at Q' + (start + 1) + '.'}
              {mode !== 'written' && ' Review points in Scoring.'}
            </small>
          </div>
        )}
        <small>Up to {limit} questions in this range, subject to the available sheet area.</small>
      </div>
    </Modal>
  )
}

export function Questions({ draft, paper, change, jump }: StepProps) {
  const { source, preset } = draft
  const linked = !!source.roundLink
  const lock = shapeLock(source, paper.id)
  const [edit, setEdit] = useState<{ range?: Section }>()
  const [remove, ask] = useState<'paper' | Section>()
  const [issue, error] = useState('')
  const [optionError, problem] = useState('')
  const [suggest, show] = useState(false)
  const layoutIssue = layoutError(paper)
  const t = sitting(draft, paper.id)
  const ranges = sections(paper)
  function patch(data: Partial<Paper>) {
    change(withPaper(draft, paper.id, data))
    problem('')
  }
  function add(copy: boolean) {
    const next = nextPaper(preset.papers, copy ? paper : undefined)
    const added = { ...draft, preset: { ...preset, papers: [...preset.papers, next] } }
    change(
      copy
        ? withSitting(
            { ...added, durations: { ...draft.durations, [next.id]: draft.durations[paper.id] ?? '' } },
            next.id,
            t
          )
        : added
    )
    jump('papers', next.id)
  }
  function discard() {
    if (remove === 'paper') {
      try {
        const next = withoutAddedPaper(draft, paper.id)
        change(next)
        jump('papers', next.preset.papers[0].id)
      } catch (e) {
        error(errorText(e))
      }
    } else if (remove)
      patch({ questions: paper.questions.filter((_, i) => i < remove.start || i > remove.end) })
    ask(undefined)
  }
  function standardInstructions() {
    const qs = paper.questions
    const parts = ['Use a dark pencil.']
    if (qs.some((q) => q.mode === 'one' || q.mode === 'all')) parts.push('Fill circles fully.')
    if (qs.some((q) => q.integerGrid))
      parts.push(
        'Shade all digits, including leading zeros' +
          (qs.some((q) => q.integerGrid && q.integerSigned) ? ', and the sign where shown' : '') +
          '.'
      )
    if (qs.some((q) => q.mode === 'integer' && !q.integerGrid))
      parts.push('Write integers clearly in the boxes.')
    if (qs.some((q) => q.mode === 'written')) parts.push('Leave mark boxes for staff.')
    return parts.join(' ')
  }
  const newDraft = !source.preset.papers.some((p) => p.id === paper.id)
  return (
    <div className="stack">
      <div className="card padded stack">
        <div className="split wrap">
          <h2>Paper details</h2>
          {!linked && (
            <div className="actions">
              {newDraft && (
                <button className="btn small" onClick={() => ask('paper')}>
                  <Trash2 /> Discard new paper
                </button>
              )}
              <button className="btn small" disabled={preset.papers.length >= 100} onClick={() => add(true)}>
                <Copy /> Duplicate
              </button>
              <button className="btn small" disabled={preset.papers.length >= 100} onClick={() => add(false)}>
                <Plus /> Add paper
              </button>
            </div>
          )}
        </div>
        {issue && (
          <p role="alert" className="error">
            {issue}
          </p>
        )}
        {lock && !linked && (
          <p className="row gap8">
            <LockKeyhole size={15} />
            {lock} Keys and scoring remain editable.
          </p>
        )}
        <div className="sa-wide-narrow">
          <Labeled label="Paper title">
            <input
              className="input"
              disabled={linked}
              required
              maxLength={120}
              value={paper.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </Labeled>
          <Labeled label="Unique paper code">
            <input
              className="input"
              disabled={!!lock || linked}
              required
              maxLength={18}
              value={paper.code}
              onChange={(e) => patch({ code: e.target.value })}
            />
          </Labeled>
        </div>
        <div className="sa-grid">
          <Labeled label="Year or group">
            <input
              className="input"
              placeholder="Optional"
              disabled={linked}
              maxLength={40}
              value={paper.year}
              onChange={(e) => patch({ year: e.target.value })}
            />
          </Labeled>
          <Labeled label="MCQ options">
            <select
              className="input"
              value={paper.options}
              disabled={!!lock || linked}
              onChange={(e) => {
                const options = +e.target.value
                const invalid = validateChoices(paper, options)
                if (invalid) return problem(invalid)
                patch({ options })
              }}
            >
              {Array.from({ length: 9 }, (_, i) => (
                <option key={i} value={i + 2}>
                  {i + 2} (A–{letters(i + 2).at(-1)})
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Start time" hint={'Leave empty for ' + (draft.plan.time || 'event start') + '.'}>
            <input
              className="input"
              type="time"
              value={t.time ?? ''}
              onChange={(e) => change(withSitting(draft, paper.id, { time: e.target.value || undefined }))}
            />
          </Labeled>
          <Labeled label="Minutes allowed" hint="Optional, up to 1,440.">
            <input
              className="input"
              inputMode="numeric"
              maxLength={5}
              placeholder="e.g. 60"
              value={draft.durations[paper.id] ?? ''}
              onChange={(e) =>
                change({ ...draft, durations: { ...draft.durations, [paper.id]: e.target.value } })
              }
            />
          </Labeled>
        </div>
        {optionError && (
          <p className="error" role="alert">
            {optionError}
          </p>
        )}
      </div>
      <section className="card">
        <div className="card-top wrap">
          <div>
            <h2>Question ranges</h2>
            <p>
              {paper.questions.length} questions · {numberText(maxScore(paper))} marks. Edit a range to change
              its keys or split it into different answer types.
            </p>
          </div>
          {!lock && !linked && (
            <button
              className="btn small"
              disabled={paper.questions.length === 100}
              onClick={() => setEdit({})}
            >
              <Plus /> Add range
            </button>
          )}
        </div>
        {ranges.map((r) => {
          const items = paper.questions.slice(r.start, r.end + 1)
          return (
            <div key={r.start} className="sa-section">
              <b className="accent">{rangeLabel(r)}</b>
              <div className="grow">
                <b>{formatName(r.item)}</b>
                <small className="mono">
                  {items
                    .map((q) => (q.mode === 'written' ? numberText(q.right) + ' pts' : q.correct))
                    .join('   ')}
                </small>
                {items.some((q) => q.voided) && <small>Includes cancelled or credited questions.</small>}
              </div>
              {!linked && (
                <div className="actions">
                  <button
                    className="btn small"
                    aria-label={'Edit ' + rangeLabel(r)}
                    onClick={() => setEdit({ range: r })}
                  >
                    <Pencil /> Edit
                  </button>
                  {!lock && ranges.length > 1 && (
                    <button
                      className="icon-btn delete"
                      aria-label={'Remove ' + rangeLabel(r)}
                      disabled={
                        !!paper.scoring?.best && paper.questions.length - items.length < paper.scoring.best
                      }
                      onClick={() => ask(r)}
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {layoutIssue && (
          <div className="card-bottom">
            <NoticeBox type="warn">
              {layoutIssue} If digit grids or extra fields need too much space, switch to integer boxes or
              shorten the paper.
            </NoticeBox>
          </div>
        )}
      </section>
      <div className="card padded stack tight">
        <Labeled label="Printed instructions" hint="Review these whenever you change the answer types.">
          <textarea
            className="input"
            disabled={linked}
            maxLength={400}
            rows={3}
            value={paper.instructions}
            onChange={(e) => patch({ instructions: e.target.value })}
          />
        </Labeled>
        {!linked && (
          <div className="actions">
            <button className="btn small" onClick={() => show(true)}>
              Suggest instructions
            </button>
          </div>
        )}
      </div>
      {suggest && (
        <Modal
          title="Replace printed instructions?"
          onClose={() => show(false)}
          actions={
            <>
              <button className="btn" onClick={() => show(false)}>
                Keep mine
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  patch({ instructions: standardInstructions() })
                  show(false)
                }}
              >
                Use suggestion
              </button>
            </>
          }
        >
          <p>{standardInstructions()}</p>
        </Modal>
      )}
      {edit && (
        <EditBlock
          paper={paper}
          range={edit.range}
          locked={!!lock}
          close={() => setEdit(undefined)}
          save={(questions) => {
            patch({ questions })
            setEdit(undefined)
          }}
        />
      )}
      {remove && (
        <Modal
          title={remove === 'paper' ? 'Discard this new paper?' : 'Remove ' + rangeLabel(remove) + '?'}
          onClose={() => ask(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => ask(undefined)}>
                Cancel
              </button>
              <button className="btn danger" onClick={discard}>
                {remove === 'paper' ? 'Discard paper' : 'Remove range'}
              </button>
            </>
          }
        >
          <p>
            {remove === 'paper'
              ? 'Remove ' + paper.title + ' from this draft.'
              : 'This removes the selected questions and their marks. Later questions move up. Check any numbered tiebreaks.'}
          </p>
        </Modal>
      )}
    </div>
  )
}
