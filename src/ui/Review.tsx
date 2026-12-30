import { savedReading } from '../handwriting/saved'
import { nameOptions } from '../handwriting/capitalise'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Eye,
  EyeOff,
  PanelsTopLeft,
  List,
  PenLine,
  ScanLine,
  FileScan,
  ListFilter,
  Link2,
  Redo2,
  Undo2,
  X,
} from 'lucide-react'
import type { Paper, RosterEntry, Script } from '../core/types'
import { identityWarning } from '../core/integrity'
import { readAgain } from '../core/batch'
import { checkScript } from '../names/checkScript'
import { isNumeric } from '../core/response'
import { AnswerControl, type Edit } from '../review/AnswerControl'
import {
  approvePage,
  deferPage,
  excludePage,
  matchesPaper,
  needsDecision,
  parseDraft,
  replacePage,
  restorePage,
  toggleLetter,
  validateResponses,
} from '../review/logic'
import { QuestionReview } from '../review/QuestionReview'
import { ScriptList } from '../review/ScriptList'
import { readResume, rememberReview } from '../review/resume'
import type { Hold } from '../review/decisions'
import {
  categories,
  checkLabel,
  issueKey,
  prioritiseIssues,
  reviewQueue,
  unassigned,
  type Check as ReviewCheck,
} from '../review/queue'
import { ScriptImage, type Preview } from '../review/ScriptImage'
import { RapidNames } from '../names/RapidNames'
import { nameField } from '../names/entry'
import { reviewIssues } from '../names/nameIssues'
import { letters, numberText, scoreOne, studentName } from '../core/scoring'
import {
  Empty,
  errorText,
  Header,
  Labeled,
  Modal,
  NoticeBox,
  SearchBox,
  Status,
  Tabs,
  nameOf,
  useDesk,
  useDirty,
} from './common'
import './review.css'

function PupilMatch({
  paper,
  s,
  choose,
  close,
}: {
  paper: Paper
  s: Script
  choose: (r: RosterEntry) => void
  close: () => void
}) {
  const { project } = useDesk()
  const [query, search] = useState('')
  const entries = project.roster.filter(
    (r) =>
      r.paperId === paper.id &&
      [r.name, r.code, ...Object.values(r.fields)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim())
  )
  const used = new Set(
    project.scripts
      .filter((t) => t.id !== s.id && t.status !== 'excluded' && t.paperId === s.paperId)
      .map((t) => t.studentCode)
  )
  return (
    <Modal title={'Match to ' + paper.code + ' register'} onClose={close} width={600}>
      <div className="stack">
        <SearchBox value={query} onChange={search} placeholder="Search name or code" />
        <small>
          Choosing a pupil copies the name, email and recorded fields. Check them against the scan before
          approving.
        </small>
        <div className="match-list">
          {entries.map((person) => (
            <button key={person.code} disabled={used.has(person.code)} onClick={() => choose(person)}>
              <span className="grow">
                <b>{person.name}</b>
                <small>
                  #{person.code} ·{' '}
                  {paper.fields
                    .filter((f) => f.kind === 'choice')
                    .map((f) => person.fields[f.id])
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              {used.has(person.code) ? <small>Already matched</small> : <ChevronRight size={16} />}
            </button>
          ))}
          {!entries.length && <p>No pupils found for this paper.</p>}
        </div>
      </div>
    </Modal>
  )
}
function Editor({
  source,
  next,
  updateDirty,
  buttonLabel,
  initialFocus,
  filter,
  preview,
  setPreview,
  blind,
}: {
  preview: Preview
  setPreview: (v: Preview) => void
  blind: boolean
  source: Script
  filter: ReviewCheck
  initialFocus?: string
  next: (s: Script) => void
  updateDirty: (v: boolean) => void
  buttonLabel: string
}) {
  const { project, run, notify, nav, go } = useDesk()
  const [opened, open] = useState(source)
  const [s, set] = useState(source)
  const assigned = project.preset.papers.find((p) => p.id === s.paperId)
  const excluded = source.status === 'excluded'
  const outdated = excluded && !matchesPaper(s, assigned)
  const paper = outdated ? undefined : assigned
  const proposed =
    paper &&
    !blind &&
    !excluded &&
    !s.review?.hold &&
    !s.email &&
    !s.registerName &&
    !project.roster.some((r) => r.code === s.studentCode) &&
    !project.retiredCodes?.includes(s.studentCode)
      ? savedReading(project.nameReadings, s, paper)
      : undefined
  const prompts = useMemo(() => {
    const items = [...reviewIssues(s, paper && nameField(paper))]
    if (s.status !== 'pending') {
      for (const flag of s.review?.flags || []) items.push({ kind: 'answer', ...flag })
    } else {
      for (const [question, q] of (paper?.questions ?? []).entries()) {
        if (
          (needsDecision(s, q, question) ||
            (opened.paperId === s.paperId && needsDecision(opened, q, question))) &&
          !items.some((f) => f.kind === 'answer' && f.question === question)
        )
          items.push({
            kind: 'answer',
            question,
            message:
              'Q' +
              (question + 1) +
              ' · Check the ' +
              (q.mode === 'written' ? 'written mark.' : 'integer answer.'),
          })
      }
    }
    return items
  }, [s, paper, opened])
  const visibleIssues = prioritiseIssues(prompts, filter, initialFocus)
  const fields = paper?.fields || []
  const flagged = [...new Set(prompts.map(issueKey))].filter((key) =>
    key.startsWith('q:') ? !!paper?.questions[Number(key.slice(2))] : fields.some((f) => f.id === key)
  )
  const pendingQs = new Set(flagged.filter((key) => key.startsWith('q:')).map((key) => Number(key.slice(2))))
  const [details, expand] = useState(
    !!identityWarning(project, paper, source) ||
      !source.studentCode ||
      source.issues.some((f) => ['identity', 'field', 'paper', 'registration', 'duplicate'].includes(f.kind))
  )
  const [match, matching] = useState(false)
  const [reassign, assign] = useState<Paper>()
  const [excluding, exclude] = useState(false)
  const [holding, hold] = useState<Hold>()
  const [checkedPage, checkPage] = useState(false)
  const [drafts, type] = useState<Record<number, string>>({})
  const [undo, remember] = useState<
    { answers: string[]; review: Script['review']; drafts: Record<number, string>; index: number }[]
  >([])
  const initialKey = useRef(initialFocus || flagged[0] || paper?.fields[0]?.id || 'q:0')
  const [focus, focusKey] = useState(initialKey.current)
  const [showAll, show] = useState(!pendingQs.size || source.status !== 'pending')
  const [reason, setReason] = useState(s.notes || '')
  const edits =
    reason !== (opened.notes || '') ||
    (s !== opened && Object.keys(s).some((key) => s[key as keyof Script] !== opened[key as keyof Script]))
  const stale = opened !== source
  const cleared = (i: number) =>
    drafts[i] !== undefined && !drafts[i].trim() && !s.review?.checked?.includes(i)
  const invalidIndex =
    paper?.questions.findIndex(
      (q, i) => drafts[i] !== undefined && (!!parseDraft(q, paper.options, drafts[i]).error || cleared(i))
    ) ?? -1
  function reset() {
    verify(false)
    checkPage(false)
    set(source)
    open(source)
    remember([])
    type({})
    focusKey(initialKey.current)
    setReason(source.notes || '')
  }
  useEffect(() => {
    if (stale && !edits) reset()
  }, [source])
  useEffect(() => {
    rememberReview(project.id, { id: s.id, focus })
  }, [s.id, focus, project.id])
  useDirty(edits)
  useEffect(() => {
    updateDirty(edits)
    return () => updateDirty(false)
  }, [edits, updateDirty])
  const conflict = identityWarning(project, paper, s)
  const [checked, verify] = useState(false)
  const unaligned = s.issues.some((issue) => issue.kind === 'registration')
  const draftError =
    (stale ? 'This page changed. Discard edits to load the latest version.' : '') ||
    (invalidIndex >= 0 ? 'Check the entry for Q' + (invalidIndex + 1) + '.' : '')
  const blocked =
    draftError ||
    checkScript(s, paper, project) ||
    (paper && validateResponses(s, paper)) ||
    (unaligned && !checkedPage ? 'Confirm the manually entered responses.' : '') ||
    (conflict && !checked ? 'Verify the pupil details before approving.' : '')
  const scored =
    paper && !blind && invalidIndex < 0 && !excluded && matchesPaper(s, paper) ? scoreOne(paper, s) : null
  const refs = useRef(new Map<string, HTMLElement>())
  const codeEntry = project.roster.find((r) => r.code === s.studentCode && r.paperId === s.paperId)
  const emailField = fields.find((f) => f.role === 'email')
  const goFocus = (key: string, focusInput = false) => {
    if (!key) {
      expand(true)
      return
    }
    const question = key.startsWith('q:') ? Number(key.slice(2)) : undefined
    if (question !== undefined && !paper?.questions[question]) return
    if (question !== undefined && !pendingQs.has(question)) show(true)
    if (question === undefined) expand(true)
    focusKey(key)
    requestAnimationFrame(() => {
      const row = refs.current.get(key)
      if (!row?.isConnected) return
      row.scrollIntoView({ block: 'nearest' })
      if (focusInput || document.activeElement?.closest('.rv-filters')) {
        const control =
          row.querySelector<HTMLInputElement>('.rv-entry') ??
          row.querySelector<HTMLElement>('.rv-q, input, select')
        control?.focus({ preventScroll: true })
        if (control instanceof HTMLInputElement && control.classList.contains('rv-entry')) control.select()
      }
    })
  }
  function step(direction: number) {
    if (!flagged.length) return
    const index = flagged.indexOf(focus)
    const start = index < 0 ? (direction > 0 ? -1 : 0) : index
    goFocus(flagged[(start + direction + flagged.length) % flagged.length], true)
  }
  useEffect(() => {
    if (initialFocus)
      goFocus(initialFocus, nav.tab === 'proof' || nav.tab === 'resume' || !!nav.tab?.startsWith('verify:'))
  }, [initialFocus])
  function change(patch: Partial<Script>) {
    if (patch.fields || 'email' in patch || 'studentCode' in patch) verify(false)
    set((old) => ({ ...old, ...patch }))
  }
  function field(id: string, value: string) {
    const f = fields.find((i) => i.id === id)
    const update: Partial<Script> = { fields: { ...s.fields, [id]: value } }
    if (f?.role === 'name') update.autoName = undefined
    if (f?.role === 'email') update.email = value
    change(update)
  }
  function link(r: RosterEntry) {
    const details = { ...s.fields }
    for (const f of fields) {
      const v = f.role === 'name' ? r.name : f.role === 'email' ? r.email : r.fields[f.id]
      if (v || f.role === 'email') details[f.id] = v || ''
    }
    change({
      autoName: undefined,
      studentCode: r.code,
      registerName: r.name,
      email: r.email,
      fields: details,
    })
    matching(false)
  }
  function unlink() {
    const next = { ...s.fields }
    if (emailField) next[emailField.id] = ''
    change({ studentCode: '', registerName: undefined, email: '', fields: next })
  }
  function edit(index: number, raw: string, action: Edit) {
    if (!paper || excluded) return
    const q = paper.questions[index]
    if (!q) return
    const parsed = parseDraft(q, paper.options, raw)
    if (!isNumeric(q) && parsed.error) return
    if (isNumeric(q))
      type((old) => {
        if (action !== 'restore') return { ...old, [index]: raw }
        const updated = { ...old }
        delete updated[index]
        return updated
      })
    remember((stack) => [...stack.slice(-29), { answers: s.answers, review: s.review, drafts, index }])
    const confirmed = new Set(s.review?.checked)
    if (
      action === 'blank' ||
      (!isNumeric(q) && action === 'choose') ||
      (parsed.value && action !== 'restore')
    )
      confirmed.add(index)
    else if (action === 'restore' && raw === opened.answers[index] && opened.review?.checked?.includes(index))
      confirmed.add(index)
    else confirmed.delete(index)
    change({
      answers: s.answers.map((v, i) => (i === index && parsed.value !== undefined ? parsed.value : v)),
      review: { ...s.review, checked: [...confirmed] },
    })
    checkPage(false)
    focusKey('q:' + index)
  }
  function undoAnswer() {
    const previous = undo.at(-1)
    if (!previous) return
    remember(undo.slice(0, -1))
    checkPage(false)
    type(previous.drafts)
    change({ answers: previous.answers, review: previous.review })
    goFocus('q:' + previous.index)
  }
  function advance(index: number, value: string) {
    if (!paper) return
    if (drafts[index] !== value || needsDecision(s, paper.questions[index], index))
      edit(index, value, 'choose')
    const nextIndex = paper.questions.findIndex(
      (q, i) => i > index && (showAll || pendingQs.has(i)) && isNumeric(q)
    )
    if (nextIndex >= 0) goFocus('q:' + nextIndex, true)
    else goFocus('q:' + index, true)
  }
  function approve() {
    if (blocked || !paper || excluded) {
      if (blocked) notify(blocked, 'error')
      return
    }
    try {
      next(approvePage(source, s, paper, reason))
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }
  function saveHold(kind: Hold) {
    if (draftError) return
    try {
      next(deferPage(source, kind, reason, s))
      hold(undefined)
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }
  function assignPaper(p: Paper) {
    assign(undefined)
    void run('Re-reading against ' + p.code, async () => {
      const newRead = await readAgain(s, p, project, 0)
      verify(false)
      type({})
      remember([])
      checkPage(false)
      set(newRead)
      show(true)
      expand(true)
      focusKey(p.fields[0]?.id || 'q:0')
    })
  }
  async function rotate() {
    const { imagePixels, jpeg } = await import('../core/render')
    change({ image: jpeg(await imagePixels(s.image, 1)) })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || excluded || e.defaultPrevented || e.isComposing) return
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        flagged.length &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
        (e.target as HTMLElement)?.tagName !== 'SELECT'
      ) {
        e.preventDefault()
        if (!e.repeat) step(e.key === 'ArrowDown' ? 1 : -1)
        return
      }
      const target = e.target as HTMLElement
      if (target !== document.body && !target.closest('.review-grid')) return
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'z' &&
        !e.shiftKey &&
        !/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)
      ) {
        e.preventDefault()
        if (!e.repeat) undoAnswer()
        return
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!e.repeat) approve()
        return
      }
      if (
        /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        !focus.startsWith('q:') ||
        !paper
      )
        return
      const n = Number(focus.slice(2))
      const q = paper.questions[n]
      if (!q) return
      if (!e.repeat && !isNumeric(q) && letters(paper.options).includes(e.key.toUpperCase())) {
        e.preventDefault()
        edit(n, toggleLetter(q, s.answers[n] || '', e.key.toUpperCase()), 'choose')
      }
      if (e.key === 'Backspace' || e.key === 'Delete' || (e.key === ' ' && target.matches('.rv-q'))) {
        e.preventDefault()
        edit(n, '', 'blank')
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        goFocus(
          'q:' + Math.max(0, Math.min(paper.questions.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1))),
          true
        )
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="review-grid">
      <ScriptImage
        s={s}
        paper={paper}
        focus={focus}
        select={(k) => goFocus(k, true)}
        preview={preview}
        setPreview={setPreview}
        blind={blind}
        invalidIndex={invalidIndex}
        flagged={flagged}
        step={step}
        rotate={() => void run('Rotating scan', rotate)}
      />
      <div className="rv-form">
        <div className="card review-details">
          <div className="split rv-toolbar">
            <div className="row gap8 grow">
              <Status s={source} />
              <b className="truncate">{studentName(paper, s)}</b>
            </div>
            <select
              aria-label="Assign paper"
              disabled={excluded}
              className="input compact"
              value={paper?.id || ''}
              onChange={(e) => {
                const p = project.preset.papers.find((v) => v.id === e.target.value)
                if (p) paper ? assign(p) : assignPaper(p)
              }}
            >
              <option disabled value="">
                Set paper
              </option>
              {project.preset.papers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                </option>
              ))}
            </select>
          </div>
          {(s.review?.hold || s.issues.some((f) => f.kind === 'duplicate')) && (
            <div className="split wrap rv-hold">
              <strong>
                {s.review?.hold === 'rescan'
                  ? 'Rescan requested'
                  : s.review?.hold === 'later'
                    ? 'Revisit later'
                    : 'Possible duplicate'}
              </strong>
              <button className="link" onClick={() => go('scan', s.id, 'compare')}>
                Compare scans
              </button>
            </div>
          )}
          {stale && (
            <NoticeBox
              type="warn"
              action={
                <button className="btn small" onClick={reset}>
                  Reload page
                </button>
              }
            >
              A newer version is available. Reloading discards the edits on this page.
            </NoticeBox>
          )}
          {!!prompts.length && (
            <div className={'issue-list ' + (source.status === 'pending' ? '' : 'resolved')}>
              {visibleIssues.map((issue, i) => (
                <button
                  key={i}
                  aria-current={focus && focus === issueKey(issue) ? 'true' : undefined}
                  onClick={() => goFocus(issueKey(issue))}
                >
                  {source.status === 'reviewed' ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}
                  <span>{issue.message}</span>
                </button>
              ))}
            </div>
          )}
          {paper && (
            <>
              <div className={'identity-box ' + (!details ? 'collapsed' : '')}>
                <div className="split">
                  {!details ? (
                    <div className="compact-id grow">
                      <b>{s.studentCode ? '#' + s.studentCode : 'Pupil details'}</b>
                      {fields
                        .filter((f) => f.kind === 'choice')
                        .map((f) => (
                          <span key={f.id}>
                            {f.label} {s.fields[f.id] || '—'}
                          </span>
                        ))}
                    </div>
                  ) : (
                    <h3>Pupil details</h3>
                  )}
                  <div className="row gap12">
                    {details && !excluded && !!project.roster.length && (
                      <button className="link" onClick={() => matching(true)}>
                        <Link2 />
                        {s.studentCode ? 'Change match' : 'Match register'}
                      </button>
                    )}
                    <button className="link" onClick={() => expand(!details)}>
                      {details ? 'Hide' : excluded ? 'Show details' : 'Edit details'}
                    </button>
                  </div>
                </div>
                {details && (
                  <>
                    {!!s.studentCode && (
                      <div className="split assigned-name">
                        <span className="truncate" title={codeEntry?.name}>
                          #{s.studentCode} {codeEntry ? '· ' + codeEntry.name : '· Printed code only'}
                        </span>
                        <span className="row gap8">
                          {codeEntry && !excluded && (
                            <button className="link" onClick={() => link(codeEntry)}>
                              Use register
                            </button>
                          )}
                          <button
                            className="icon-btn"
                            disabled={excluded}
                            title="Unlink candidate and email"
                            onClick={unlink}
                          >
                            <X />
                          </button>
                        </span>
                      </div>
                    )}
                    <div className="identity-grid">
                      {fields.map((f) => (
                        <div
                          key={f.id}
                          ref={(el) => {
                            if (el) refs.current.set(f.id, el)
                          }}
                          className={
                            'rv-field ' +
                            (f.kind === 'text' ? 'long ' : '') +
                            (focus === f.id ? 'selected' : '')
                          }
                        >
                          <Labeled label={f.label + (f.required ? ' *' : '')}>
                            {f.kind === 'text' ? (
                              <input
                                className="input"
                                disabled={excluded}
                                maxLength={f.role === 'name' ? 100 : 180}
                                value={s.fields[f.id] || ''}
                                onFocus={() => focusKey(f.id)}
                                onChange={(e) => field(f.id, e.target.value)}
                              />
                            ) : (
                              <select
                                className="input"
                                disabled={excluded}
                                value={s.fields[f.id] || ''}
                                onFocus={() => focusKey(f.id)}
                                onChange={(e) => field(f.id, e.target.value)}
                              >
                                <option value="">Select…</option>
                                {f.options.map((o) => (
                                  <option key={o}>{o}</option>
                                ))}
                              </select>
                            )}
                          </Labeled>
                          {f.role === 'name' && proposed && !s.fields[f.id] && (
                            <div className="row gap8 wrap">
                              {nameOptions(proposed.readings, true).map((name) => (
                                <button
                                  type="button"
                                  className="link"
                                  key={name}
                                  onClick={() => field(f.id, name)}
                                >
                                  Use “{name}”
                                </button>
                              ))}
                              {proposed.flag && <small className="gold">{proposed.flag}</small>}
                            </div>
                          )}
                        </div>
                      ))}
                      {!emailField && (
                        <Labeled label="Email (optional)" extra="long">
                          <input
                            className="input"
                            disabled={excluded}
                            maxLength={254}
                            value={s.email}
                            type="email"
                            placeholder="Pupil email"
                            onChange={(e) => change({ email: e.target.value })}
                          />
                        </Labeled>
                      )}
                    </div>
                  </>
                )}
              </div>
              {conflict && !excluded && (
                <div className="rv-verify">
                  <NoticeBox type="warn">
                    <b>{conflict}</b>
                    <label className="check">
                      <input type="checkbox" checked={checked} onChange={(e) => verify(e.target.checked)} />I
                      checked the name{s.email ? ' and address (' + s.email + ')' : ''} against the scan and
                      school records.
                    </label>
                  </NoticeBox>
                </div>
              )}
              <div className="rv-answers">
                <div className="split">
                  <h3>Responses</h3>
                  {!!pendingQs.size && (
                    <Tabs
                      value={showAll ? 'all' : 'flags'}
                      onChange={(key) => {
                        show(key === 'all')
                        if (
                          key === 'flags' &&
                          (!focus.startsWith('q:') || !pendingQs.has(Number(focus.slice(2))))
                        ) {
                          const first = flagged.find((key) => key.startsWith('q:'))
                          if (first) goFocus(first)
                        }
                      }}
                      list={[
                        ['flags', 'Flagged (' + pendingQs.size + ')'],
                        ['all', 'All ' + paper.questions.length],
                      ]}
                    />
                  )}
                </div>
                {paper.questions.some(isNumeric) && (
                  <p className="multi-hint">
                    Enter each integer as written and each mark as awarded. Enter 0 for zero or choose Blank
                    for no answer.
                  </p>
                )}
                {!!pendingQs.size &&
                  s.issues.some((f) => f.kind === 'answer' && f.message.includes('More than one')) && (
                    <p className="multi-hint">
                      On a one-answer question, keep multiple marks to score it wrong, select one letter to
                      correct it or clear the row for a blank.
                    </p>
                  )}
                {paper.questions.map((q, i) => {
                  const key = 'q:' + i
                  if (!showAll && pendingQs.size && !pendingQs.has(i)) return null
                  return (
                    <div
                      key={key}
                      onFocus={() => focusKey(key)}
                      className={
                        'answer-line ' + (focus === key ? 'hot ' : '') + (pendingQs.has(i) ? 'marked' : '')
                      }
                      ref={(el) => {
                        if (el) refs.current.set(key, el)
                      }}
                    >
                      <button
                        className="rv-q"
                        title={'Inspect question ' + (i + 1)}
                        onClick={() => goFocus(key)}
                      >
                        {i + 1}
                        {q.mode === 'all' ? '*' : ''}
                      </button>
                      <AnswerControl
                        question={q}
                        options={paper.options}
                        index={i}
                        waiting={needsDecision(s, q, i) || cleared(i)}
                        raw={drafts[i] ?? s.answers[i] ?? ''}
                        ink={s.ink?.[i]}
                        original={s.rawAnswers?.[i]}
                        disabled={excluded}
                        onEdit={(raw, action) => edit(i, raw, action)}
                        onNext={(value) => advance(i, value)}
                      />
                    </div>
                  )
                })}
                <small>
                  {paper.questions.some((q) => !isNumeric(q)) && (
                    <>A–{letters(paper.options).at(-1)} mark · </>
                  )}
                  Del clears · ↑↓ questions · Alt+←→ scripts · Ctrl+Enter approves
                  {paper.questions.some((q) => q.mode === 'all') ? ' · * Select all' : ''}
                </small>
              </div>
              {unaligned && !excluded && (
                <div className="rv-verify">
                  <NoticeBox type="warn">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={checkedPage}
                        onChange={(e) => checkPage(e.target.checked)}
                      />{' '}
                      The page could not be aligned. I have checked every response against the original.
                    </label>
                  </NoticeBox>
                </div>
              )}
              <div className="rv-notes">
                <Labeled label="Review note">
                  <input
                    className="input"
                    disabled={excluded}
                    placeholder="Optional reason for a change"
                    value={reason}
                    maxLength={1000}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Labeled>
              </div>
            </>
          )}
          {outdated && (
            <div className="padded">
              <NoticeBox type="warn">
                Restore this page to the queue, then choose a paper. The saved responses need checking against
                the current layout.
              </NoticeBox>
            </div>
          )}
          {!paper && !outdated && (
            <div className="padded">
              <p>
                Select a paper to read against its layout. If the corners are missing, turn the scan upright
                first and enter the answers manually. You can also exclude a page that is not an answer sheet.
              </p>
            </div>
          )}
        </div>
        <div className="review-actions card">
          {blocked && !excluded ? (
            <small className="gold">{blocked}</small>
          ) : (
            source.status === 'pending' &&
            prompts.length > 1 && (
              <small>Check all {prompts.length} flags before approving this script.</small>
            )
          )}
          <div className="split wrap">
            <div className="row gap6">
              {blind && <small title="The key and total are hidden">Blind</small>}
              {scored && (
                <b>
                  {numberText(scored.score)} / {scored.maximum}
                </b>
              )}
              {undo.length > 0 && (
                <button
                  className="icon-btn"
                  aria-label="Undo response edit"
                  title="Undo response edit (Ctrl+Z)"
                  onClick={undoAnswer}
                >
                  <Undo2 />
                </button>
              )}
              {edits && (
                <button className="icon-btn" title="Discard edits" onClick={reset}>
                  <X />
                </button>
              )}
            </div>
            <div className="actions">
              {excluded ? (
                <button className="btn primary" onClick={() => next(restorePage(source, paper))}>
                  <Redo2 /> Restore to queue
                </button>
              ) : (
                <>
                  <button
                    className="icon-btn"
                    aria-label="Revisit later"
                    title="Revisit later or request a rescan"
                    disabled={stale}
                    onClick={() => hold('later')}
                  >
                    <Clock3 />
                  </button>
                  <button
                    className="btn quiet delete"
                    disabled={stale}
                    onClick={() => exclude(true)}
                    title="Exclude from results"
                  >
                    <Ban /> Exclude
                  </button>
                  <button
                    className="btn primary"
                    disabled={!!blocked}
                    onClick={approve}
                    title="Approve changes (Ctrl+Enter)"
                  >
                    <Check />
                    {buttonLabel}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      {match && paper && <PupilMatch s={s} paper={paper} choose={link} close={() => matching(false)} />}
      {reassign && (
        <Modal
          title={'Re-read as ' + reassign.code + '?'}
          onClose={() => assign(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => assign(undefined)}>
                Cancel
              </button>
              <button className="btn primary" onClick={() => assignPaper(reassign)}>
                Re-read
              </button>
            </>
          }
        >
          <p>
            AutoMark will re-read the current image using this paper’s layout. This replaces any unsaved
            edits. Verify every response before approving.
          </p>
        </Modal>
      )}
      {holding && (
        <Modal
          title="Keep this script pending"
          width={480}
          onClose={() => hold(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => hold(undefined)}>
                Cancel
              </button>
              <button className="btn primary" disabled={!!draftError} onClick={() => saveHold(holding)}>
                {holding === 'later' ? <Clock3 /> : <ScanLine />}
                {holding === 'later' ? 'Revisit later' : 'Request rescan'}
              </button>
            </>
          }
        >
          <div className="stack">
            <Tabs<Hold>
              label="Reason for deferral"
              value={holding}
              onChange={hold}
              list={[
                ['later', 'Revisit later'],
                ['rescan', 'Needs a rescan'],
              ]}
            />
            <p>
              {holding === 'later'
                ? 'Find this page again with the Revisit later filter.'
                : 'Import the new scan in Scan inbox. Use the Rescan requested filter and Compare scans to choose which copy to keep.'}{' '}
              This script stays out of results until approved.
            </p>
            {draftError ? (
              <NoticeBox type="warn">{draftError} Fix the entry or discard your edits first.</NoticeBox>
            ) : (
              s !== opened && (
                <NoticeBox>
                  Your changes will be saved, including the note. You can finish checking the script later.
                </NoticeBox>
              )
            )}
            <Labeled label="Review note">
              <input
                className="input"
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Labeled>
          </div>
        </Modal>
      )}
      {excluding && (
        <Modal
          title="Exclude this script?"
          onClose={() => exclude(false)}
          actions={
            <button className="btn danger" onClick={() => next(excludePage(source, reason))}>
              Exclude from results
            </button>
          }
        >
          <p>
            The scan will stay in the inbox. It will have no score, rank or documents until restored and
            approved.
          </p>
          {s !== opened && (
            <NoticeBox type="warn">
              Only the note will be saved. Your other unsaved edits will be discarded.
            </NoticeBox>
          )}
          <div style={{ marginTop: 16 }}>
            <Labeled label="Reason (optional)">
              <input
                className="input"
                value={reason}
                maxLength={1000}
                onChange={(e) => setReason(e.target.value)}
              />
            </Labeled>
          </div>
        </Modal>
      )}
    </div>
  )
}
export default function Review() {
  const { project, pending, go, nav, update, notify, dirty, current: latest } = useDesk()
  const resume = useRef(nav.tab === 'resume' ? readResume(project) : undefined).current
  const [preview, setPreview] = useState<Preview>('original')
  const [blind, setBlind] = useState(!!nav.tab?.startsWith('verify:'))
  const [rail, showRail] = useState(() => window.innerWidth >= 1350)
  const [revision, bump] = useState(0)
  const [grid, compare] = useState(!!resume?.grid)
  const returning =
    nav.tab === 'scan' ||
    nav.tab === 'results' ||
    nav.tab === 'marking' ||
    nav.tab === 'proof' ||
    nav.tab?.startsWith('verify:')
  const [focus, initial] = useState<string | undefined>(
    resume?.focus ?? (nav.tab?.match(/^(?:q|verify):(\d{1,2})$/) ? 'q:' + nav.tab.split(':')[1] : undefined)
  )
  function returnToSource(id?: string) {
    if (nav.tab === 'proof') go('awards', id, 'proof', nav.proof)
    else if (nav.tab === 'results' || nav.tab === 'scan') go(nav.tab)
    else if (nav.tab === 'marking') go('marking', id)
    else if (nav.tab?.startsWith('verify:')) go('verification', id, 'sample')
  }
  const [active, select] = useState(nav.id ?? resume?.id)
  const [all, browse] = useState(() =>
    resume ? project.scripts.find((s) => s.id === resume.id)?.status !== 'pending' : !!nav.id || !pending
  )
  const [done, finished] = useState(false)
  const [changed, updateDirty] = useState(false)
  const [leaving, leave] = useState<() => void>()
  const scripts = project.scripts
  const papers = project.preset.papers
  const [paperId, choosePaper] = useState('')
  const [check, chooseCheck] = useState<ReviewCheck>('all')
  const filtered = !!paperId || check !== 'all'
  const queue = useMemo(
    () => reviewQueue(scripts, papers, paperId, check, all),
    [scripts, papers, paperId, check, all]
  )
  const list = queue.list
  const index = Math.max(
    0,
    list.findIndex((s) => s.id === active)
  )
  const current = list[index]
  const offset = Math.max(0, Math.min(index - 99, list.length - 201))
  function showQuestionGrid() {
    checkLeave(() => {
      initial(readResume(project)?.focus)
      compare(true)
      document.getElementById('canvas')?.scrollTo(0, 0)
    })
  }
  function checkLeave(fn: () => void) {
    if (changed) leave(() => fn)
    else fn()
  }
  function fromList(id: string) {
    const list = document.querySelector('.rv-script-list')
    if (list && getComputedStyle(list).position === 'absolute') showRail(false)
    jump(id)
  }
  function jump(id?: string) {
    if (!id || id === current?.id) return
    checkLeave(() => {
      select(id)
      initial(undefined)
      document.getElementById('canvas')?.scrollTo(0, 0)
    })
  }
  function changeView(showAll: boolean, newPaper = '', newCheck: ReviewCheck = 'all') {
    if (!done && showAll === all && paperId === newPaper && check === newCheck) return
    checkLeave(() => {
      initial(undefined)
      choosePaper(newPaper)
      chooseCheck(newCheck)
      browse(showAll)
      finished(false)
      select(undefined)
      document.getElementById('canvas')?.scrollTo(0, 0)
    })
  }
  useEffect(() => {
    function navigate(e: KeyboardEvent) {
      if (
        grid ||
        done ||
        !e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        document.querySelector('dialog[open]')
      )
        return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        if (!e.repeat && current) jump(list[index + (e.key === 'ArrowRight' ? 1 : -1)]?.id)
      }
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  })
  function next(s: Script) {
    const previous = current
    const action =
      s.review?.hold === 'rescan'
        ? 'Rescan requested for'
        : s.review?.hold === 'later'
          ? 'Deferred'
          : s.status === 'excluded'
            ? 'Excluded'
            : s.status === 'reviewed'
              ? 'Reviewed'
              : 'Restored'
    const changed = s.answers.flatMap((v, i) =>
      v !== previous.answers[i] ? ['Q' + (i + 1) + ' ' + (previous.answers[i] || '–') + '→' + (v || '–')] : []
    )
    const delta = changed.length ? ' · ' + changed.join(', ') : ''
    try {
      update(
        { scripts: replacePage(latest(), previous, s) },
        (action + ' ' + s.source + ' p. ' + s.page + delta).slice(0, 1900)
      )
      if (latest().scripts.find((page) => page.id === s.id) !== s) return
    } catch (e) {
      notify(errorText(e), 'error')
      return
    }
    dirty(false)
    updateDirty(false)
    initial(undefined)
    bump((n) => n + 1)
    if (returning) {
      // Current approval is committed. Navigate after the editor clears its dirty flag.
      finished(true)
    } else if ((!all || s.review?.hold) && list.length <= 1) {
      finished(true)
    } else {
      const item = list[index + 1] || list[0]
      select(item?.id)
      notify(action + ' · ' + nameOf(project, s))
    }
    document.getElementById('canvas')?.scrollTo(0, 0)
  }
  useEffect(() => {
    if (done && returning) returnToSource(active ?? nav.id)
  }, [done])
  if (!scripts.length)
    return (
      <>
        <Header />
        <Empty
          icon={<FileScan />}
          heading="No scripts yet"
          text="Import scanned PDFs to start checking names and responses."
        >
          <button className="btn primary" onClick={() => go('scan')}>
            Open scan inbox
          </button>
        </Empty>
      </>
    )
  if (grid)
    return (
      <QuestionReview
        initial={current}
        question={focus?.startsWith('q:') ? Number(focus.slice(2)) : undefined}
        back={(s, q) => {
          compare(false)
          if (!s) return
          choosePaper('')
          chooseCheck('all')
          browse(s.status !== 'pending')
          select(s.id)
          initial(q !== undefined ? 'q:' + q : undefined)
          finished(false)
          document.getElementById('canvas')?.scrollTo(0, 0)
        }}
      />
    )
  if (done || !current)
    return (
      <div className="review">
        <Header>
          <RapidNames />
          <button className="btn" onClick={showQuestionGrid}>
            <PanelsTopLeft />
            By question
          </button>
        </Header>
        <Empty
          icon={<CheckCheck />}
          heading={
            pending ? (filtered ? 'No more scripts in this group' : 'Changes saved') : 'Review complete'
          }
          text={
            pending
              ? pending + (pending === 1 ? ' script still needs review.' : ' scripts still need review.')
              : 'Every included script now has a score. Review the results before confirming awards.'
          }
        >
          <div className="actions">
            <button className="btn" onClick={() => changeView(true)}>
              Browse all scripts
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (pending) changeView(false)
                else go('results')
              }}
            >
              {pending ? (filtered ? 'Show remaining scripts' : 'Continue review') : 'View results'}
              <ArrowRight />
            </button>
          </div>
        </Empty>
      </div>
    )
  return (
    <div className="review">
      <Header
        sub={
          filtered && !all
            ? list.length + ' of ' + pending + ' pending · Check the whole script before approval.'
            : pending + ' pending · ' + scripts.length + ' scripts in project'
        }
      >
        {!returning && (
          <button className="btn" onClick={showQuestionGrid} title="Compare one question across scripts">
            <PanelsTopLeft />
            By question
          </button>
        )}
        <RapidNames disabled={changed} />
        {nav.tab === 'proof' ? (
          <button
            type="button"
            className="btn"
            onClick={() => go('awards', current?.id ?? nav.id, 'proof', nav.proof)}
          >
            <ArrowLeft /> Back to names
          </button>
        ) : nav.tab === 'marking' || nav.tab?.startsWith('verify:') ? (
          <button className="btn" onClick={() => returnToSource(current.id)}>
            <ArrowLeft />
            Back to {nav.tab === 'marking' ? 'mark entry' : 'verification'}
          </button>
        ) : nav.tab === 'results' || nav.tab === 'scan' ? (
          <button className="btn" onClick={() => go(nav.tab === 'scan' ? 'scan' : 'results')}>
            <ArrowLeft /> Back to {nav.tab === 'scan' ? 'inbox' : 'results'}
          </button>
        ) : (
          <Tabs
            value={all ? 'all' : 'pending'}
            onChange={(v) => {
              if ((v === 'all') !== all) changeView(v === 'all')
            }}
            list={[
              ['pending', 'Needs review (' + pending + ')'],
              ['all', 'All scripts'],
            ]}
          />
        )}
        <button className="btn" onClick={() => go('results')}>
          Results <ArrowRight />
        </button>
      </Header>
      <div className="rv-queue">
        <button
          className="icon-btn"
          aria-label="Script list"
          title="Show or hide the script list"
          aria-pressed={rail}
          onClick={() => showRail(!rail)}
        >
          <List />
        </button>
        {!returning && (
          <div className="rv-filters">
            <ListFilter size={17} aria-hidden="true" />
            {(papers.length > 1 || queue.paperCounts.has(unassigned)) && (
              <select
                className="input"
                aria-label="Filter by paper"
                value={paperId}
                onChange={(e) => {
                  const id = e.target.value
                  const keep = check === 'all' || reviewQueue(scripts, papers, id, check, all).list.length > 0
                  changeView(all, id, keep ? check : 'all')
                }}
              >
                <option value="">All papers ({all ? scripts.length : pending})</option>
                {papers.map((p) => (
                  <option key={p.id} value={p.id} disabled={!queue.paperCounts.has(p.id)}>
                    {p.code} ({queue.paperCounts.get(p.id) || 0})
                  </option>
                ))}
                {queue.paperCounts.has(unassigned) && (
                  <option value={unassigned}>Unassigned ({queue.paperCounts.get(unassigned)})</option>
                )}
              </select>
            )}
            <select
              className="input"
              aria-label="Filter by issue or question"
              value={check}
              onChange={(e) => changeView(all, paperId, e.target.value as ReviewCheck)}
            >
              <option value="all">All checks ({queue.counts.get('all') || 0})</option>
              <optgroup label="By issue">
                {(Object.keys(categories) as (keyof typeof categories)[])
                  .filter((key) => key !== 'all' && queue.counts.has(key))
                  .map((key) => (
                    <option key={key} value={key}>
                      {categories[key]} ({queue.counts.get(key)})
                    </option>
                  ))}
              </optgroup>
              {!!queue.questions.length && (
                <optgroup label="By flagged question">
                  {queue.questions.map((key) => (
                    <option key={key} value={key}>
                      {checkLabel(key)} ({queue.counts.get(key)})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {filtered && (
              <button
                className="icon-btn"
                title="Clear review filters"
                aria-label="Clear review filters"
                onClick={() => changeView(all)}
              >
                <X />
              </button>
            )}
          </div>
        )}
        <div className="split review-nav">
          <select
            aria-label="Select script"
            className="input"
            value={current.id}
            onChange={(e) =>
              jump(
                e.target.value === '__prev__'
                  ? list[offset - 1]?.id
                  : e.target.value === '__next__'
                    ? list[offset + 201]?.id
                    : e.target.value
              )
            }
          >
            {offset > 0 && <option value="__prev__">Earlier scripts…</option>}
            {list.slice(offset, offset + 201).map((s, i) => (
              <option key={s.id} value={s.id}>
                {offset + i + 1} · {nameOf(project, s)} ·{' '}
                {project.preset.papers.find((p) => p.id === s.paperId)?.code || 'Unknown'} · {s.source} p.{' '}
                {s.page}
              </option>
            ))}
            {offset + 201 < list.length && <option value="__next__">Later scripts…</option>}
          </select>
          <div className="actions">
            <button
              className="icon-btn"
              disabled={index === 0}
              title="Previous script"
              aria-label="Previous script"
              aria-keyshortcuts="Alt+ArrowLeft"
              onClick={() => jump(list[index - 1]?.id)}
            >
              <ChevronLeft />
            </button>
            <span aria-live="polite">
              {index + 1} / {list.length}
            </span>
            <button
              className="icon-btn"
              disabled={index === list.length - 1}
              title="Next script"
              aria-label="Next script"
              aria-keyshortcuts="Alt+ArrowRight"
              onClick={() => jump(list[index + 1]?.id)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <button
          type="button"
          aria-pressed={blind}
          className="btn small rv-blind"
          onClick={() => {
            if (preview === 'key') setPreview('overlay')
            setBlind(!blind)
          }}
          title="Hide answer keys and scores while reviewing"
          aria-label="Blind mode"
        >
          {blind ? <EyeOff /> : <Eye />}
          <span>Blind mode</span>
        </button>
      </div>
      <div className={'rv-workspace' + (rail ? ' with-list' : '')}>
        {rail && (
          <ScriptList
            list={list}
            project={project}
            index={index}
            onClose={() => showRail(false)}
            onChoose={fromList}
          />
        )}
        {current.manual ? (
          <section className="card empty stack">
            <div className="big-ico">
              <PenLine />
            </div>
            <h2>{nameOf(project, current)}</h2>
            <p>
              {current.absent
                ? 'Recorded as absent.'
                : current.unmarked?.length
                  ? current.unmarked.length + ' unmarked questions.'
                  : 'Entered by hand.'}{' '}
              Use Mark entry to check responses and attendance for this record.
            </p>
            <button className="btn primary" onClick={() => go('marking', current.id, 'review')}>
              Open mark entry <ArrowRight />
            </button>
          </section>
        ) : (
          <Editor
            key={[current.id, revision, all, paperId, check].join('|')}
            filter={check}
            preview={preview}
            setPreview={setPreview}
            blind={blind}
            initialFocus={
              nav.tab === 'proof'
                ? project.preset.papers
                    .find((p) => p.id === current.paperId)
                    ?.fields.find((f) => f.role === 'name')?.id
                : (focus ?? queue.focus.get(current.id))
            }
            source={current}
            next={next}
            updateDirty={updateDirty}
            buttonLabel={
              all
                ? 'Save review'
                : list.length === 1
                  ? filtered && pending > 1
                    ? 'Finish group'
                    : 'Finish review'
                  : 'Approve & next'
            }
          />
        )}
      </div>
      {leaving && (
        <Modal
          title="Discard this correction?"
          onClose={() => leave(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => leave(undefined)}>
                Keep editing
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  leaving()
                  leave(undefined)
                }}
              >
                Discard
              </button>
            </>
          }
        >
          <p>Approve this script to keep the current changes.</p>
        </Modal>
      )}
    </div>
  )
}
