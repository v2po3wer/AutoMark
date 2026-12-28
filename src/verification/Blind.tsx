import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Contrast, Focus } from 'lucide-react'
import { Modal, NoticeBox, useDirty } from '../ui/common'
import { layout } from '../scan/layout'
import { letters } from '../core/scoring'
import { normaliseResponse, responseHint } from '../core/response'
import type { SampleRow } from './sample'
import type { Paper } from '../core/types'

export type Entry = string | null | undefined
type Props = {
  paper: Paper
  row: SampleRow
  image: string
  questions: number[]
  submit: (values: Entry[]) => void
  cancel: () => void
}

export default function Blind({ paper, row, image, questions, submit, cancel }: Props) {
  const [index, setIndex] = useState(0)
  const [entries, setEntries] = useState<Entry[]>([])
  const [contrast, enhance] = useState(false)
  const [zoom, zoomIn] = useState(false)
  const [leaving, discard] = useState(false)
  const [message, warn] = useState('')
  const [failed, fail] = useState(false)
  const [loaded, load] = useState(false)
  const target = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const i = questions[index]
  const q = paper.questions[i]
  const value = entries[i]
  const [draft, type] = useState('')
  const numeric = q.mode === 'integer'
  const multiple = q.mode === 'all'
  const boxes = useMemo(() => layout(paper).answers, [paper])
  const area = boxes[i]
  const count = questions.filter((n) => entries[n] !== undefined).length
  const unsaved = numeric && draft !== (value ?? '')
  const finished = count === questions.length && !unsaved
  const dirty = !!count || unsaved
  useDirty(dirty)
  function leave() {
    if (dirty) discard(true)
    else cancel()
  }
  function focus() {
    if (field.current) {
      field.current.focus()
      field.current.select()
    } else target.current?.focus()
  }
  useEffect(() => {
    if (!leaving) focus()
  }, [index, leaving])
  function move(to: number, stored = entries) {
    if (to < 0 || to >= questions.length) return
    warn('')
    setIndex(to)
    type(paper.questions[questions[to]].mode === 'integer' ? (stored[questions[to]] ?? '') : '')
  }
  function choose(v: string | null, advance = true) {
    if (!loaded || failed) return
    warn('')
    const changed = entries.slice()
    changed[i] = v
    setEntries(changed)
    if (numeric) type(v ?? '')
    if (advance && index + 1 < questions.length) move(index + 1, changed)
    else if (advance) {
      const remaining = questions.findIndex((k) => changed[k] === undefined)
      if (remaining >= 0) move(remaining, changed)
    }
  }
  function letter(k: string) {
    if (!multiple) {
      choose(k)
      return
    }
    const selected = value || ''
    const next = selected.includes(k) ? selected.replace(k, '') : [...selected, k].sort().join('')
    if (next) choose(next, false)
    else {
      const changed = entries.slice()
      changed[i] = undefined
      setEntries(changed)
    }
  }
  function next() {
    if (!loaded || failed) return
    if (numeric && draft.trim()) {
      try {
        choose(normaliseResponse(q, draft))
      } catch {
        warn(responseHint(q) + '.')
      }
    } else if (value === undefined || unsaved) {
      warn('Choose a response, Blank or Unclear before continuing.')
    } else choose(value)
  }
  function keys(e: KeyboardEvent) {
    if (
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.nativeEvent.isComposing ||
      e.repeat ||
      leaving ||
      !loaded ||
      failed
    )
      return
    if (e.target instanceof HTMLButtonElement && ['Enter', ' '].includes(e.key)) return
    const c = e.key.toUpperCase()
    if (c === '?') choose(null)
    else if (c === ' ' && !numeric) choose('')
    else if (c === 'ENTER') next()
    else if (!numeric && letters(paper.options).includes(c)) letter(c)
    else if (c === 'ARROWLEFT' && !numeric && index > 0) move(index - 1)
    else return
    e.preventDefault()
  }
  return (
    <Modal title={'Second marking · Script ' + (row.n + 1)} width={810} onClose={leave}>
      <div className="stack vfy-blind" onKeyDown={keys}>
        <div className="split wrap">
          <div>
            <p className="kicker">{paper.code} · Blind transcription</p>
            <h2 aria-live="polite">Question {i + 1}</h2>
          </div>
          <div className="row wrap gap8">
            <button className="btn small" aria-pressed={contrast} onClick={() => enhance(!contrast)}>
              <Contrast />
              Contrast
            </button>
            <button className="btn small" aria-pressed={zoom} onClick={() => zoomIn(!zoom)}>
              <Focus />
              Enlarge
            </button>
          </div>
        </div>
        <div
          ref={target}
          tabIndex={0}
          role="group"
          aria-label="Answer area. Use the keyboard to record what you see."
          className="vfy-input"
        >
          <div className="vfy-scan">
            <div
              style={{
                width: zoom ? '150%' : '100%',
                maxWidth: numeric && !zoom ? '510px' : undefined,
                aspectRatio: String((area.w * 210) / (area.h * 297)),
              }}
            >
              <img
                src={image}
                alt={'Answer region for question ' + (i + 1)}
                draggable={false}
                onLoad={() => load(true)}
                onError={() => fail(true)}
                onContextMenu={(e) => e.preventDefault()}
                style={{
                  width: 100 / area.w + '%',
                  height: 100 / area.h + '%',
                  left: (-area.x * 100) / area.w + '%',
                  top: (-area.y * 100) / area.h + '%',
                  filter: contrast ? 'contrast(1.6)' : 'none',
                }}
              />
            </div>
          </div>
          {failed && (
            <NoticeBox type="warn">
              The scan could not be displayed. Check the saved project before continuing.
            </NoticeBox>
          )}
          <p className="vfy-hint">
            {numeric
              ? 'Enter the whole number shown. ' + responseHint(q) + '.'
              : multiple
                ? 'Select every visible mark. Press Enter to continue.'
                : 'Choose the marked letter to move forward. Space records a blank.'}{' '}
            Use ? for an unclear response.
          </p>
          <div className="row gap8 wrap vfy-choices">
            {numeric ? (
              <input
                className="input"
                aria-label={'Integer response for question ' + (i + 1)}
                autoComplete="off"
                maxLength={12}
                ref={field}
                inputMode={q.integerSigned ? 'text' : 'numeric'}
                value={draft}
                onChange={(e) => {
                  type(e.target.value)
                  warn('')
                }}
              />
            ) : (
              letters(paper.options).map((k) => (
                <button
                  key={k}
                  className="btn"
                  aria-pressed={!!value?.includes(k)}
                  disabled={failed || !loaded}
                  onClick={() => letter(k)}
                >
                  {k}
                </button>
              ))
            )}
            <button
              className="btn"
              aria-pressed={value === '' && !unsaved}
              disabled={failed || !loaded}
              onClick={() => choose('')}
            >
              Blank
            </button>
            <button
              className="btn"
              aria-pressed={value === null && !unsaved}
              disabled={failed || !loaded}
              onClick={() => choose(null)}
            >
              Unclear
            </button>
            {(numeric || multiple) && (
              <button className="btn primary" disabled={failed || !loaded} onClick={next}>
                Record
                <ArrowRight />
              </button>
            )}
          </div>
          {message && (
            <div className="error" role="alert">
              {message}
            </div>
          )}
        </div>
        <div className="split wrap">
          <div className="row gap8">
            <button className="btn small" disabled={!index || unsaved} onClick={() => move(index - 1)}>
              <ArrowLeft />
              Previous
            </button>
            <span aria-live="polite">
              {count} of {questions.length} entered
            </span>
            <button
              className="btn small"
              disabled={index >= questions.length - 1 || unsaved}
              onClick={() => move(index + 1)}
            >
              Next
              <ArrowRight />
            </button>
          </div>
          <small>Cancelled items and manual marks are omitted.</small>
        </div>
        <div className="vfy-numbers" aria-label="Your responses">
          {questions.map((n, j) => {
            const answer = entries[n]
            return (
              <button
                key={n}
                aria-label={
                  'Question ' +
                  (n + 1) +
                  ' · ' +
                  (answer === undefined ? 'Not entered' : answer === null ? 'Unclear' : answer || 'Blank')
                }
                aria-current={i === n ? 'step' : undefined}
                data-done={answer !== undefined}
                disabled={unsaved}
                onClick={() => move(j)}
              >
                <b>{n + 1}</b>
                <span>{answer === undefined ? '·' : answer === null ? '?' : answer || '–'}</span>
              </button>
            )
          })}
        </div>
        <div className="split wrap vfy-footer">
          <small>
            Only your entries appear here. Comparing records the check without changing any marks.
          </small>
          <div className="row gap8">
            <button className="btn" onClick={leave}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={!finished || failed || !loaded}
              onClick={() => submit(entries)}
            >
              <Check />
              Compare entries
            </button>
          </div>
        </div>
      </div>
      {leaving && (
        <Modal
          title="Discard this transcription?"
          onClose={() => discard(false)}
          actions={
            <>
              <button className="btn" onClick={() => discard(false)}>
                Keep working
              </button>
              <button className="btn danger" onClick={cancel}>
                Discard entries
              </button>
            </>
          }
        >
          <p>This script will remain in the sample. Previously submitted checks stay saved.</p>
        </Modal>
      )}
    </Modal>
  )
}
