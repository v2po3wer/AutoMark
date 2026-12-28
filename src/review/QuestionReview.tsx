import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Contrast,
  FileScan,
  Layers,
  ListChecks,
  Undo2,
  ZoomIn,
} from 'lucide-react'
import { isNumeric, responseHint } from '../core/response'
import { letters } from '../core/scoring'
import type { Paper, Script } from '../core/types'
import { Crop } from '../names/Crop'
import { layout } from '../scan/layout'
import { Empty, errorText, Header, useDesk, useDirty } from '../ui/common'
import { AnswerControl, type Edit } from './AnswerControl'
import { issueFor, canCompare, confirmResponse, parseDraft, replacePage, toggleLetter } from './logic'
import { byQuestion, nextPending, remainingByQuestion, type Selection } from './questionSet'
import { rememberReview } from './resume'
import { ScanInspector } from './ScanInspector'
import './questions.css'

type Draft = { script: Script; text: string; blank: boolean }
type Preview = { script: Script; detail: boolean }
const pageSize = 6

function startAt(
  scripts: Script[],
  papers: Paper[],
  script?: Script,
  preferred?: number
): { paperId: string; index: number; active: number; selection: Selection } {
  const paper = papers.find((p) => p.id === script?.paperId) ?? papers[0]
  const remaining = remainingByQuestion(scripts, paper)
  const index =
    preferred !== undefined && paper.questions[preferred]
      ? preferred
      : Math.max(
          0,
          remaining.findIndex((v) => v > 0)
        )
  const flagged = byQuestion(scripts, paper, index, 'flagged')
  const selection: Selection =
    flagged.rows.length && !(script && preferred === index && !flagged.rows.some((s) => s.id === script.id))
      ? 'flagged'
      : 'all'
  const rows = selection === 'flagged' ? flagged.rows : byQuestion(scripts, paper, index, 'all').rows
  const prior = rows.findIndex((s) => s.id === script?.id)
  return { paperId: paper.id, index, active: prior >= 0 ? prior : (flagged.waiting[0] ?? 0), selection }
}

export function QuestionReview({
  initial,
  question,
  back,
}: {
  initial?: Script
  question?: number
  back: (script?: Script, question?: number) => void
}) {
  const { project, update, current, notify, go } = useDesk()
  const {
    scripts,
    preset: { papers },
  } = project
  const [{ paperId, index, active, selection }, select] = useState(() =>
    startAt(scripts, papers, initial, question)
  )
  const paper = papers.find((p) => p.id === paperId) ?? papers[0]
  const q = paper.questions[index]
  const area = useMemo(() => layout(paper).answers[index], [paper, index])
  const [preview, inspect] = useState<Preview>()
  const [contrast, setContrast] = useState(false)
  const [draft, edit] = useState<Draft>()
  const [showReaders, show] = useState(false)
  const [last, setLast] = useState('')
  useDirty(!!draft)
  const counts = useMemo(() => remainingByQuestion(scripts, paper), [scripts, paper])
  const { rows, waiting, fullPage, eligible } = useMemo(
    () => byQuestion(scripts, paper, index, selection),
    [scripts, paper, index, selection]
  )
  const selected = Math.min(active, Math.max(0, rows.length - 1))
  const chosen = rows[selected]
  const start = Math.floor(selected / pageSize) * pageSize
  const visible = rows.slice(start, start + pageSize)
  const refs = useRef(new Map<number, HTMLElement>())
  const awaitFocus = useRef<number | undefined>(undefined)
  const numbers = useMemo(() => new Map(scripts.map((s, i) => [s.id, i + 1])), [scripts])
  const readDraft = draft && parseDraft(q, paper.options, draft.text)
  const stale = draft && draft.script !== chosen
  const changed = !!draft

  useEffect(() => {
    if (chosen) rememberReview(project.id, { id: chosen.id, focus: 'q:' + index, grid: true })
  }, [project.id, chosen, index])

  function move(i: number, focus = false) {
    if (changed || !rows[i]) return
    if (focus) awaitFocus.current = i
    select({ paperId: paper.id, index, selection, active: i })
  }
  useEffect(() => {
    if (awaitFocus.current === undefined) return
    const card = refs.current.get(awaitFocus.current)
    awaitFocus.current = undefined
    if (!card) return
    const field = card.querySelector<HTMLInputElement>('.rv-entry')
    ;(field ?? card).focus({ preventScroll: true })
    field?.select()
    card.scrollIntoView({ block: 'nearest' })
  })
  function choosePaper(id: string) {
    const target = papers.find((p) => p.id === id)
    if (!target || changed) return
    setLast('')
    select(startAt(scripts, [target]))
  }
  function chooseQuestion(i: number) {
    if (!paper.questions[i] || changed) return
    const next = startAt(scripts, [paper], undefined, i)
    setLast('')
    select(selection === 'flagged' ? next : { ...next, selection, active: 0 })
  }
  function setChoice(s: Script, i: number, text: string, action: Edit) {
    if (draft && draft.script !== s) return
    select({ paperId: paper.id, index, selection, active: i })
    edit({ script: s, text, blank: action === 'blank' || (!isNumeric(q) && !text) })
    setLast('')
  }
  function discard() {
    edit(undefined)
    setLast('')
  }
  function save(s: Script, i: number) {
    if (draft && draft.script !== s) return
    if (!draft && s.review?.checked?.includes(index) && !waiting.includes(i)) return
    const input = draft?.text ?? s.answers[index]
    if (isNumeric(q) && !input.trim() && !draft?.blank) {
      notify('Choose Blank to confirm an unanswered question. Enter 0 for a zero mark.', 'info')
      return
    }
    try {
      const latest = current()
      const changed = confirmResponse(latest, s, index, input)
      const label = 'Q' + (index + 1) + ' · ' + s.source + ' p. ' + s.page
      const before = s.answers[index] || 'Blank',
        after = changed.answers[index] || 'Blank'
      const action = before === after ? 'Checked ' + after : before + ' → ' + after
      update({ scripts: replacePage(latest, s, changed) }, label + ' · ' + action)
      if (current().scripts.find((page) => page.id === s.id) !== changed) return
      const destination = nextPending(i, waiting) ?? Math.min(rows.length - 1, i + 1)
      edit(undefined)
      setLast(
        'Saved script ' +
          numbers.get(s.id) +
          ' · ' +
          action +
          (changed.status === 'pending' ? ' · other checks remain' : '')
      )
      awaitFocus.current = destination
      select({ paperId: paper.id, index, selection, active: destination })
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }
  function shortcut(e: React.KeyboardEvent<HTMLElement>, s: Script, i: number, text: string) {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.altKey ||
      e.shiftKey ||
      e.metaKey ||
      e.ctrlKey ||
      e.repeat ||
      (draft && draft.script !== s)
    )
      return
    const control = e.target as HTMLElement
    if (e.key === 'Escape' && draft) {
      e.preventDefault()
      discard()
      return
    }
    if (
      e.key === 'Enter' &&
      (control.tagName !== 'BUTTON' || (draft && control.matches('.key-letter, .rv-blank')))
    ) {
      e.preventDefault()
      save(s, i)
      return
    }
    if (control.tagName === 'INPUT') return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      if (!draft) move(i + (e.key === 'ArrowLeft' ? -1 : 1), true)
    }
    if (e.key === 'Delete' || e.key === 'Backspace' || (e.key === ' ' && control.tagName !== 'BUTTON')) {
      e.preventDefault()
      setChoice(s, i, '', 'blank')
    }
    if (!isNumeric(q) && letters(paper.options).includes(e.key.toUpperCase())) {
      e.preventDefault()
      setChoice(s, i, toggleLetter(q, text, e.key.toUpperCase()), 'choose')
    }
  }
  const nextQuestion = nextPending(
    index,
    counts.flatMap((count, n) => (count > 0 ? [n] : []))
  )
  return (
    <div className="review rv-grid-page">
      <Header sub="Compare the same question on one paper. Check each answer individually.">
        <button className="btn" disabled={changed} onClick={() => back(chosen, index)}>
          <FileScan />
          Script view
        </button>
        <button
          className="btn primary"
          disabled={changed || nextQuestion === undefined}
          onClick={() => nextQuestion !== undefined && chooseQuestion(nextQuestion)}
        >
          Next flagged question <ArrowRight />
        </button>
      </Header>
      <div className="card rv-comparison-bar">
        <div className="split wrap">
          <div className="row gap8 wrap">
            <select
              className="input compact"
              aria-label="Paper for side-by-side review"
              value={paper.id}
              disabled={changed}
              onChange={(e) => choosePaper(e.target.value)}
            >
              {papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.title}
                </option>
              ))}
            </select>
            <select
              className="input compact"
              aria-label="Question to compare"
              value={index}
              disabled={changed}
              onChange={(e) => chooseQuestion(Number(e.target.value))}
            >
              {paper.questions.map((item, i) => (
                <option key={i} value={i}>
                  Q{i + 1}
                  {item.mode === 'integer' ? ' · Integer' : item.mode === 'written' ? ' · Written' : ''}
                  {item.voided ? ' · Cancelled' : ''}
                  {counts[i] ? ' · ' + counts[i] + ' to check' : ''}
                </option>
              ))}
            </select>
            <div className="tabs" role="group" aria-label="Which responses to compare">
              {(
                [
                  ['flagged', 'Flagged'],
                  ['all', 'All scans'],
                  ['changed', 'Corrections'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  disabled={changed}
                  aria-pressed={selection === key}
                  onClick={() => {
                    select({ paperId, index, selection: key, active: 0 })
                    setLast('')
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="row gap4">
            <button className="btn small" aria-pressed={contrast} onClick={() => setContrast(!contrast)}>
              <Contrast />
              Contrast
            </button>
            <button className="btn small" aria-pressed={showReaders} onClick={() => show(!showReaders)}>
              <Layers />
              Reader details
            </button>
          </div>
        </div>
        <div className="split wrap">
          <small>
            <b>Q{index + 1}</b> · {responseHint(q)}. The grid hides names, scores and the answer key.
          </small>
          <b className="accent">{counts[index]} to check</b>
        </div>
        {fullPage > 0 && (
          <small>
            {fullPage} {fullPage === 1 ? 'page needs' : 'pages need'} a paper or alignment check in Script
            view.
          </small>
        )}
        {stale && (
          <div className="split">
            <b className="error">This page changed. Discard the draft and check again.</b>
            <button className="btn" onClick={discard}>
              Discard draft
            </button>
          </div>
        )}
      </div>
      {rows.length ? (
        <>
          <div className="rv-comparison-nav split wrap">
            <span role="status">
              {draft
                ? 'Confirm this answer or discard the edit to move on.'
                : last || 'Select a card. Use ← → to move, Enter to confirm and Esc to undo an edit.'}
            </span>
            <div className="row gap8">
              <button
                className="icon-btn"
                aria-label="Previous responses"
                disabled={changed || start === 0}
                onClick={() => move(start - pageSize, true)}
              >
                <ChevronLeft />
              </button>
              <b>
                {start + 1}–{start + visible.length} of {rows.length}
              </b>
              <button
                className="icon-btn"
                aria-label="Next responses"
                disabled={changed || start + pageSize >= rows.length}
                onClick={() => move(start + pageSize, true)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          <section className="rv-cards" aria-label={'Responses for question ' + (index + 1)}>
            {visible.map((s, k) => {
              const i = start + k
              const active = draft?.script === s
              const locked = changed && !active
              const text = active ? draft.text : s.answers[index]
              const waitingHere = waiting.includes(i)
              const checked = s.review?.checked?.includes(index)
              const hint = issueFor(s, index)
              const ready =
                (!active || !readDraft?.error) && (!isNumeric(q) || !!text.trim() || (active && draft.blank))
              return (
                <article
                  key={s.id}
                  className={
                    'card rv-compare-card' + (i === selected ? ' selected' : '') + (active ? ' editing' : '')
                  }
                  aria-label={'Script ' + numbers.get(s.id) + ', page ' + s.page}
                  tabIndex={locked ? -1 : 0}
                  ref={(el) => {
                    if (el) refs.current.set(i, el)
                    else refs.current.delete(i)
                  }}
                  onKeyDown={(e) => shortcut(e, s, i, text)}
                  onFocus={() => {
                    if (!changed && i !== selected) move(i)
                  }}
                >
                  <div className="split">
                    <button
                      className="link"
                      type="button"
                      disabled={changed}
                      onClick={() => back(s, index)}
                      title="Open this response in Script view"
                    >
                      <FileScan size={15} />
                      Script {numbers.get(s.id)} · p. {s.page}
                    </button>
                    <span className={'pill ' + (waitingHere ? 'pending' : checked ? 'reviewed' : 'neutral')}>
                      {waitingHere ? 'Check' : checked ? 'Checked' : 'Read'}
                    </span>
                  </div>
                  <button
                    className={'rv-comparison-crop' + (contrast ? ' contrast' : '')}
                    type="button"
                    title="Enlarge only this response"
                    aria-label={'Enlarge response ' + numbers.get(s.id)}
                    onClick={() => inspect({ script: s, detail: true })}
                  >
                    <Crop area={area} image={s.image} />
                    <ZoomIn size={16} />
                  </button>
                  {showReaders && (
                    <div className="rv-grid-details">
                      {hint && <small className={waitingHere ? 'gold' : ''}>{hint}</small>}
                      {(!isNumeric(q) || q.integerGrid) && (
                        <>
                          {s.rawAnswers && (
                            <small>
                              Ink <b>{s.rawAnswers[index] || '–'}</b>
                            </small>
                          )}
                          {s.optical && (
                            <small>
                              Shape <b>{s.optical.answers[index] || '–'}</b>
                            </small>
                          )}
                        </>
                      )}
                      {s.review?.hold && (
                        <small className="gold">
                          {s.review.hold === 'rescan' ? 'Rescan requested' : 'Revisit later'}
                        </small>
                      )}
                    </div>
                  )}
                  <div className="answer-line">
                    <AnswerControl
                      question={q}
                      index={index}
                      options={paper.options}
                      raw={text}
                      waiting={
                        isNumeric(q) && !text.trim() && !(active && draft.blank) && (waitingHere || active)
                      }
                      ink={showReaders ? s.ink?.[index] : undefined}
                      disabled={locked}
                      onEdit={(value, action) => setChoice(s, i, value, action)}
                      onNext={() => save(s, i)}
                    />
                  </div>
                  <div className="split">
                    {active ? (
                      <button type="button" className="link" onClick={discard}>
                        <Undo2 />
                        Discard edit
                      </button>
                    ) : (
                      <small>
                        {s.status === 'pending' && !waitingHere
                          ? 'Other checks remain'
                          : s.review?.hold
                            ? 'On hold'
                            : 'Q' + (index + 1)}
                      </small>
                    )}
                    <button
                      type="button"
                      className={'btn small ' + (active || waitingHere ? 'primary' : '')}
                      disabled={locked || !ready || !!stale || (!!checked && !waitingHere && !active)}
                      onClick={() => save(s, i)}
                    >
                      <Check />
                      {active ? 'Save answer' : checked && !waitingHere ? 'Checked' : 'Confirm'}
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        </>
      ) : (
        <Empty
          icon={<ListChecks />}
          heading={eligible ? 'No matching responses' : 'No aligned scans for this paper'}
          text={
            eligible
              ? 'Try another question or compare all the scanned responses.'
              : 'Use Script view to check the paper and position of each scan. Enter unscanned work in Mark entry.'
          }
        >
          {eligible ? (
            <button
              className="btn primary"
              disabled={changed}
              onClick={() => select({ paperId, index, selection: 'all', active: 0 })}
            >
              Show all scans
            </button>
          ) : (
            <button className="btn" onClick={() => go('marking')}>
              Mark entry
            </button>
          )}
        </Empty>
      )}
      {preview && canCompare(preview.script, paper) && (
        <ScanInspector
          script={preview.script}
          area={area}
          caption={'Question ' + (index + 1)}
          detail={preview.detail}
          close={() => inspect(undefined)}
          initialContrast={contrast}
          cropOnly
        />
      )}
    </div>
  )
}
