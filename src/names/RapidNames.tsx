import { useImports } from '../imports/ImportHost'
import { batchPrefix, nameBatch, type BatchMode } from './batch'
import type { Readings } from './readingQueue'
type StartMode = BatchMode | 'review'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Keyboard,
  ScanText,
  SkipForward,
  ZoomIn,
} from 'lucide-react'
import { NameSuggestion, useHandwriting } from '../handwriting/NameSuggestion'
import { ScanInspector } from '../review/ScanInspector'
import type { Reading } from '../handwriting/reader'
import { PreReadDialog, ReadingSidebar, type ReviewQueue } from './ReadingReview'
import { firstUnchecked, readingOrder, reviewResults, type ReadingFilter } from './readingQueue'
import { layout } from '../scan/layout'
import { SaveError } from '../workspace/SaveError'
import { Labeled, Modal, NoticeBox, useDesk, useDirty } from '../ui/common'
import { Crop } from './Crop'
import { nameField, nameQueue, recordName, sameName } from './entry'
import { resolvedByName } from './nameIssues'
import './rapidNames.css'

/** Freeze the queue order when opened, but always read the latest saved script.
 * This makes Previous safe even when the last pending script has been approved. */
export function RapidNames({
  disabled = false,
  inbox = false,
  shortcut = false,
}: {
  disabled?: boolean
  inbox?: boolean
  shortcut?: boolean
}) {
  const { project, history, restore, go } = useDesk()
  const imports = useImports()
  disabled = disabled || imports.busy
  const queue = useMemo(
    () => nameQueue(project),
    [project.scripts, project.preset, project.roster, project.retiredCodes]
  )
  const [session, start] = useState<{ ids: string[]; read: boolean; mode?: StartMode }>()
  const batchAction =
    inbox && (['undo', 'redo'] as const).find((dir) => history.peek(dir)?.label.startsWith(batchPrefix))
  const accepted = inbox ? project.scripts.filter((s) => s.autoName && s.status !== 'excluded') : []
  const scored = accepted.filter((s) => s.status !== 'pending')
  if (!queue.length && !session && !accepted.length && !batchAction) return null
  const open = (read: boolean, mode?: StartMode) => {
    if (disabled) return
    imports.stopNames()
    start({ ids: queue.map((s) => s.id), read, mode })
  }
  const locked = imports.busy ? 'Finish the current import first.' : 'Save or discard this correction first.'
  const buttons = (
    <>
      <button
        className={inbox ? 'btn read-name-button' : 'btn primary read-name-button'}
        onClick={() => open(true)}
        disabled={disabled}
        title={disabled ? locked : 'Read names offline and check each suggestion against the scan'}
      >
        <ScanText /> Read names from sheets
      </button>
      <button
        className="btn rapid-name-button"
        onClick={() => open(false)}
        disabled={disabled}
        title={disabled ? locked : 'Type names from the scans across all papers'}
      >
        <Keyboard /> Rapid name entry ({queue.length})
      </button>
    </>
  )
  return (
    <>
      {shortcut && !!queue.length && (
        <button className="btn" disabled={disabled} onClick={() => open(true)}>
          <ScanText /> Check names ({queue.length})
        </button>
      )}
      {inbox && (!!queue.length || !!accepted.length || batchAction) && (
        <div className="card stack name-choices">
          {!!queue.length && (
            <>
              <div className="split wrap">
                <h3>
                  {queue.length} {queue.length === 1 ? 'handwritten name' : 'handwritten names'} to read
                </h3>
                <small>Offline · Enhanced · Two passes</small>
              </div>
              <div className="actions wrap">
                <button className="btn primary" disabled={disabled} onClick={() => open(true, 'all')}>
                  <ScanText /> Read and accept all
                </button>
                <button className="btn" disabled={disabled} onClick={() => open(true, 'confident')}>
                  Accept confident readings
                </button>
                <button className="btn" disabled={disabled} onClick={() => open(true, 'review')}>
                  Review all
                </button>
              </div>
              <p>
                Accept all saves the best available spelling, even when uncertain. Confident readings leave
                doubtful names for you. Existing names and codes stay unchanged.
              </p>
              <div className="actions wrap">{buttons}</div>
            </>
          )}
          {(!!accepted.length || batchAction) && (
            <div className="actions wrap">
              {!!scored.length && (
                <button
                  className="btn"
                  onClick={() =>
                    go('awards', undefined, 'proof', {
                      filter: 'auto',
                      order: 'source',
                      paper: '',
                      query: '',
                    })
                  }
                >
                  Proofread auto-accepted names ({scored.length})
                </button>
              )}
              {scored.length < accepted.length && (
                <button
                  className="btn"
                  onClick={() => go('review', accepted.find((s) => s.status === 'pending')?.id)}
                >
                  Other checks ({accepted.length - scored.length})
                </button>
              )}
              {batchAction && (
                <button className="btn" disabled={disabled} onClick={() => restore(batchAction)}>
                  {batchAction === 'undo' ? 'Undo name batch' : 'Redo name batch'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {!shortcut && !inbox && !!queue.length && buttons}
      {session && (
        <NameSession
          mode={session.mode}
          ids={session.ids}
          auto={session.read}
          close={() => start(undefined)}
        />
      )}
    </>
  )
}

function NameSession({
  ids,
  auto,
  close,
  mode,
}: {
  mode?: StartMode
  ids: string[]
  auto: boolean
  close: () => void
}) {
  const { project, current: live, update, saveFailed, nav, history, restore, notify } = useDesk()
  const [preparing, prepare] = useState(!!mode)
  const [initial, setInitial] = useState(mode)
  const [summary, setSummary] = useState<{
    accepted: number
    pending: number
    uncertain: number
    left: number
    label: string
  }>()
  const [queue, setQueue] = useState<ReviewQueue>()
  const session = useHandwriting(auto, () => setQueue(undefined), useImports().nameCache)
  const onResult = useCallback((id: string, result: Reading) => {
    setQueue((old) => old && { ...old, results: new Map(old.results).set(id, result) })
  }, [])
  const lastVisited = useRef(0)
  const [pos, setPos] = useState(0)
  const [draft, setDraft] = useState<string>()
  const [confirmed, confirm] = useState(false)
  const [inspecting, inspect] = useState(false)
  const [leave, ask] = useState<{ to: number; filter: ReadingFilter }>()
  const input = useRef<HTMLInputElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const pages = useMemo(() => {
    const scripts = new Map(project.scripts.map((s) => [s.id, s]))
    const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
    return ids.map((id) => {
      const script = scripts.get(id)!
      const paper = papers.get(script.paperId)!
      const field = nameField(paper)!
      return { script, paper, field, saved: script.fields[field.id]?.trim() || '' }
    })
  }, [ids, project.scripts, project.preset])
  const visible = useMemo(
    () => (queue ? { ...queue, results: reviewResults(queue.results, queue.extra) } : undefined),
    [queue]
  )
  const order = useMemo(() => readingOrder(pages, visible?.results), [pages, visible?.results])
  const filter = queue?.filter || 'all'
  const list = order[filter]
  const index = list.indexOf(pos)
  const current = pages[pos]
  const text = draft ?? current?.saved ?? ''
  const edited = text.trim() !== (current?.saved || '')
  useDirty(edited)
  const tally = list.filter((i) => pages[i].saved).length
  const remaining = list.length - tally
  useEffect(() => {
    if (leave === undefined) {
      input.current?.focus()
      // Returning from “Keep editing” or changing filters on the same
      // sheet must not make the next keystroke replace a typed correction.
      if (draft === undefined) input.current?.select()
    }
  }, [pos, leave, preparing, filter])

  function changeFilter(view: ReadingFilter) {
    if (view !== filter) setQueue((old) => old && { ...old, filter: view })
  }
  function move(to: number, view = filter) {
    if (to < 0) return close()
    if (current) lastVisited.current = pos
    changeFilter(view)
    ask(undefined)
    setDraft(undefined)
    confirm(false)
    setPos(to)
  }
  function guard(to: number, view = filter) {
    if (to === pos) {
      changeFilter(view)
      return input.current?.focus()
    }
    if (edited) ask({ to, filter: view })
    else move(to, view)
  }

  function review(next: ReviewQueue) {
    const order = readingOrder(pages, reviewResults(next.results, next.extra))[next.filter]
    setQueue(next)
    setInitial(undefined)
    prepare(false)
    move(firstUnchecked(pages, order) ?? order[0])
  }
  function applyBatch(readings: Readings, choice: BatchMode) {
    const p = live()
    if (p.scripts !== project.scripts || p.preset !== project.preset || p.roster !== project.roster) {
      close()
      notify('These scripts changed. Start the reading again.', 'error')
      return
    }
    const { scripts, accepted, pending, uncertain } = nameBatch(p, readings, choice, session.smart)
    const label =
      batchPrefix + accepted + ' accepted, ' + uncertain + ' uncertain, ' + pending + ' with other checks.'
    if (accepted) {
      update({ scripts }, label)
      if (live().scripts !== scripts) {
        close()
        return
      }
    }
    setQueue({ results: readings, filter: 'all', extra: true })
    setInitial(undefined)
    prepare(false)
    setSummary({ accepted, pending, uncertain, left: pages.filter((x) => !x.saved).length - accepted, label })
  }
  if (preparing)
    return (
      <PreReadDialog
        session={session}
        pages={pages}
        previous={queue?.results}
        strict={queue?.extra}
        startMode={initial}
        close={close}
        review={review}
        accept={applyBatch}
      />
    )
  if (summary)
    return (
      <Modal
        title="Name reading complete"
        width={590}
        onClose={close}
        actions={
          <div className="actions wrap">
            {!!summary.accepted && nav.page === 'scan' && history.peek('undo')?.label === summary.label && (
              <button
                className="btn"
                onClick={() => {
                  close()
                  restore('undo')
                }}
              >
                Undo name batch
              </button>
            )}
            {!!summary.left && queue && (
              <button
                className="btn primary"
                onClick={() => {
                  setSummary(undefined)
                  review(queue)
                }}
              >
                Review remaining ({summary.left})
              </button>
            )}
            <button className={summary.left ? 'btn' : 'btn primary'} onClick={close}>
              Done
            </button>
          </div>
        }
      >
        <div className="stack tight">
          <SaveError />
          <h3>
            {summary.accepted} accepted · {summary.left} left to enter
          </h3>
          {!!summary.uncertain && (
            <p>
              {summary.uncertain} accepted with uncertain or repeated spellings. Use the Uncertain readings
              filter in Proofread names to check them.
            </p>
          )}
          {!!summary.pending && <p>{summary.pending} named scripts still need other checks in Review.</p>}
          {!!summary.accepted && (
            <p>
              Use Awards &amp; rounds → Proofread names to check scored scripts. Undo the whole batch before
              your next edit in this session.
            </p>
          )}
          {!!summary.left && (
            <p>
              Readings without a usable full name and any skipped suggestions stay available for manual entry.
            </p>
          )}
        </div>
      </Modal>
    )
  if (!current) {
    const pending = list.filter((i) => pages[i].saved && pages[i].script.status === 'pending').length
    const next = firstUnchecked(pages, order.all)
    const more = filter === 'flagged' && next !== undefined
    return (
      <Modal
        title={
          queue ? 'Review names' : session.settings.enabled ? 'Read names from sheets' : 'Rapid name entry'
        }
        width={more ? 690 : 560}
        onClose={close}
        actions={
          <div className="split rapid-actions">
            <button className="btn" onClick={() => move(lastVisited.current)}>
              <ArrowLeft /> Previous
            </button>
            <div className="actions">
              {remaining > 0 && (
                <button className="btn" onClick={() => move(firstUnchecked(pages, list)!)}>
                  Revisit skipped
                </button>
              )}
              {more && (
                <button className="btn primary" onClick={() => move(next, 'all')}>
                  Continue with all names
                </button>
              )}
              <button className={more ? 'btn' : 'btn primary'} onClick={close}>
                Done
              </button>
            </div>
          </div>
        }
      >
        <div className="stack tight">
          <SaveError />
          <h3 className="row gap8">
            {!saveFailed && <CheckCircle2 className="accent" size={19} />}
            {tally} of {list.length} {filter === 'flagged' ? 'flagged names' : 'names'}{' '}
            {saveFailed ? 'entered' : 'saved'}
          </h3>
          {!!remaining && <p>{remaining} skipped. You can enter these names later.</p>}
          {more && <p>Continue to check the other unsaved names, including any you skipped.</p>}
          {!!pending && (
            <p>
              {pending} named {pending === 1 ? 'script still needs' : 'scripts still need'} other checks in
              Review.
            </p>
          )}
        </div>
      </Modal>
    )
  }

  const { script, paper, field, saved } = current
  const area = layout(paper).fields[field.id]
  const duplicate = edited && sameName(project.scripts, script, field.id, text)
  const valid = !!text.trim() && text.trim().length <= 100 && (!duplicate || confirmed)
  const choices = paper.fields.filter((f) => f.kind === 'choice' && script.fields[f.id])
  const otherIssues = script.issues.some((i) => !resolvedByName(script, field, i))
  const following = queue ? firstUnchecked(pages, list.slice(index + 1)) : list[index + 1]
  const next = following ?? pages.length
  const last = following === undefined

  function edit(value: string) {
    confirm(false)
    setDraft(value)
  }
  function save() {
    // Only an untouched empty field can accept a suggestion. The first
    // displayed spelling is the one the operator saw when pressing Enter.
    const suggested =
      !text && draft === undefined
        ? options.current?.querySelector<HTMLButtonElement>('[data-reading="1"]')?.dataset.suggestion
        : undefined
    if (suggested && sameName(project.scripts, script, field.id, suggested)) {
      edit(suggested)
      return
    }
    if (!valid && !suggested) return
    if (edited || suggested) {
      const entered = recordName(project, script, paper, suggested || text)
      update(
        { scripts: project.scripts.map((s) => (s.id === script.id ? entered : s)) },
        'Entered name on ' +
          script.source +
          ' p. ' +
          script.page +
          (entered.status === 'pending' ? ' · further checks needed' : ' · reviewed')
      )
    }
    move(next)
  }

  return (
    <>
      <Modal
        title={
          queue ? 'Review names' : session.settings.enabled ? 'Read names from sheets' : 'Rapid name entry'
        }
        width={queue ? 1010 : 780}
        onClose={() => guard(-1)}
        actions={
          <div className="split rapid-actions">
            <button
              className="btn"
              disabled={index === 0}
              onClick={() => guard(list[index - 1])}
              title="Previous name (Alt + Left)"
            >
              <ArrowLeft /> Previous
            </button>
            <div className="actions">
              <button className="btn quiet" onClick={() => guard(next)} title="Skip this page (Alt + Right)">
                <SkipForward /> {saved ? 'Keep saved' : 'Skip'}
              </button>
              <button className="btn primary" disabled={!valid} onClick={save}>
                {last ? (filter === 'flagged' ? 'Finish flagged' : 'Finish') : 'Save & next'} <kbd>Enter</kbd>{' '}
                <ArrowRight />
              </button>
            </div>
          </div>
        }
      >
        <div className={queue ? 'reading-grid' : undefined}>
          {visible && (
            <ReadingSidebar
              pages={pages}
              order={order}
              current={pos}
              queue={visible}
              saveFailed={saveFailed}
              smart={session.smart}
              go={guard}
            />
          )}
          <div className="stack name-editor">
            <SaveError />
            <div className="stack tight">
              <div className="split" aria-live="polite">
                <b>
                  {filter === 'flagged' ? 'Flagged name' : 'Name'} {index + 1} of {list.length}
                </b>
                <small>
                  {tally} {saveFailed ? 'entered' : 'saved'} · {remaining} remaining
                </small>
              </div>
              <div className="rapid-progress">
                <div style={{ width: (tally / list.length) * 100 + '%' }} />
              </div>
            </div>
            <div className="rapid-preview">
              <div className="row gap8 rapid-source">
                <span className="pill neutral">{paper.code}</span>
                <FileText size={15} className="muted" />
                <span className="truncate grow" title={script.source}>
                  {script.source}
                </span>
                {script.studentCode && <b>Code #{script.studentCode}</b>}
                <b>Page {script.page}</b>
                <button
                  type="button"
                  className="link"
                  onClick={() => inspect(true)}
                  aria-label="Enlarge name on scan"
                >
                  <ZoomIn size={15} /> Enlarge
                </button>
              </div>
              <div
                className="rapid-image"
                onClick={() => inspect(true)}
                title="Enlarge or adjust the contrast"
              >
                <Crop key={script.id} image={script.image} area={area} />
              </div>
              {!!choices.length && (
                <div className="row gap16 wrap rapid-meta">
                  {choices.map((f) => (
                    <span key={f.id}>
                      {f.label} <b>{script.fields[f.id]}</b>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div
              ref={options}
              onKeyDown={(e) => {
                if (
                  e.key !== 'Enter' ||
                  !(e.target instanceof HTMLButtonElement) ||
                  e.target.dataset.reading !== '1'
                )
                  return
                e.preventDefault()
                if (
                  !e.nativeEvent.isComposing &&
                  !e.repeat &&
                  !e.ctrlKey &&
                  !e.altKey &&
                  !e.metaKey &&
                  !e.shiftKey
                )
                  save()
              }}
            >
              <NameSuggestion
                key={script.id}
                session={session}
                batch={!!queue}
                cached={visible?.results.get(script.id)}
                onResult={onResult}
                preRead={edited ? undefined : () => prepare(true)}
                script={script}
                paper={paper}
                onChoose={(name: string) => {
                  edit(name)
                  input.current?.focus()
                }}
              />
            </div>
            <Labeled
              label="Pupil name"
              extra="rapid-entry"
              hint={
                otherIssues
                  ? 'The name will be saved. Other checks stay in Review.'
                  : 'Saving confirms the name and approves this script if all other checks pass.'
              }
            >
              <input
                ref={input}
                className="input"
                placeholder="Type the name as written"
                value={text}
                autoComplete="off"
                spellCheck={false}
                maxLength={100}
                onChange={(e) => edit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === '2') {
                    // Copy only into an empty field. Never overwrite staff typing or save a suggestion.
                    e.preventDefault()
                    if (!text && !e.repeat)
                      options.current
                        ?.querySelector<HTMLButtonElement>('[data-reading="' + e.key + '"]')
                        ?.click()
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) save()
                  } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    e.preventDefault()
                    if (!e.repeat && (e.key === 'ArrowRight' || index > 0))
                      guard(e.key === 'ArrowRight' ? next : list[index - 1])
                  }
                }}
              />
            </Labeled>
            {duplicate && (
              <NoticeBox type="warn">
                This name also appears on {duplicate.source}, page {duplicate.page}.
                <label className="check rapid-check">
                  <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />I
                  checked that these are different pupils.
                </label>
              </NoticeBox>
            )}
            <small className="rapid-keys">
              <kbd>Enter</kbd> Accept first or save typed name &nbsp; · &nbsp;
              <kbd>Alt</kbd> <kbd>←</kbd> Previous &nbsp; · &nbsp; <kbd>Alt</kbd> <kbd>→</kbd> Skip &nbsp; ·
              &nbsp; <kbd>Esc</kbd> Close
            </small>
          </div>
        </div>
      </Modal>
      {inspecting && (
        <ScanInspector
          script={script}
          area={area}
          caption="name"
          detail
          close={() => {
            inspect(false)
            requestAnimationFrame(() => input.current?.focus())
          }}
        />
      )}
      {leave !== undefined && (
        <Modal
          title="Discard this edit?"
          onClose={() => ask(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => ask(undefined)}>
                Keep editing
              </button>
              <button className="btn danger" onClick={() => move(leave.to, leave.filter)}>
                Discard
              </button>
            </>
          }
        >
          <p>Only the current edit will be lost. Previously saved names stay in the project.</p>
        </Modal>
      )}
    </>
  )
}
