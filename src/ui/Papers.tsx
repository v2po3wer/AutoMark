import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Expand, FileDown, ImagePlus, LoaderCircle, Plus, Trash2 } from 'lucide-react'
import type { Paper, Preset } from '../core/types'
import { isNumeric, updateConflicts, writtenConflict, changeResponseMode } from '../core/response'
import { recordIssue, sheetConflict } from '../sheets/issue'
import { pageFrame } from '../sheets/geometry'
import { checkPreset } from '../core/archive'
import { filename, loadUrl } from '../core/io'
import { maxScore, letters, scoringSummary } from '../core/scoring'
import { pdfPreview } from '../core/render'
import { newPaper, newQuestion, uid } from '../data/presets'
import { makeSheets } from '../scan'
import { paperTag } from '../scan/routing'
import {
  Header,
  Labeled,
  Modal,
  NoticeBox,
  PaperTabs,
  Tabs,
  errorText,
  inputFile,
  useDesk,
  useDirty,
} from './common'
import { KeyEditor, ScoringEditor, FieldsEditor } from './questions'
import './papers.css'

function proof(preset: Preset) {
  try {
    const clean = checkPreset(preset)
    return { clean, error: '' }
  } catch (e) {
    return { error: errorText(e) }
  }
}
const tabs = [
  ['paper', 'Paper'],
  ['key', 'Answer key'],
  ['scoring', 'Scoring'],
  ['fields', 'Pupil fields'],
  ['branding', 'Heading'],
] as const
function resize(paper: Paper, n: number, options: number): Partial<Paper> {
  const allowed = letters(options)
  const questions = Array.from({ length: n }, (_, i) => {
    if (!paper.questions[i] && numericTemplate(paper)) {
      const { voided, ...example } = paper.questions.at(-1)!
      const start = changeResponseMode(newQuestion(), example.mode)
      return { ...example, correct: start.correct }
    }
    const q = paper.questions[i] ?? newQuestion()
    if (isNumeric(q)) return q
    return { ...q, correct: [...q.correct].filter((c) => allowed.includes(c)).join('') || 'A' }
  })
  return {
    questions,
    options,
    scoring: paper.scoring
      ? { ...paper.scoring, best: paper.scoring.best ? Math.min(n, paper.scoring.best) : null }
      : undefined,
  }
}
function numericTemplate(paper: Paper) {
  const first = paper.questions[0]
  return isNumeric(first) && paper.questions.every((q) => q.mode === first.mode)
}
function Dimensions({
  paper,
  edit,
  locked,
}: {
  paper: Paper
  edit: (patch: Partial<Paper>) => void
  locked: boolean
}) {
  const [length, setLength] = useState(String(paper.questions.length))
  const [reduce, ask] = useState<{ n: number; options: number }>()
  useEffect(() => setLength(String(paper.questions.length)), [paper.questions.length])
  function request(n: number, opts: number) {
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      setLength(String(paper.questions.length))
      return
    }
    if (n === paper.questions.length && paper.options === opts) {
      setLength(String(n))
      return
    }
    const allowed = letters(opts)
    if (
      n < paper.questions.length ||
      paper.questions.some((q) => !isNumeric(q) && [...q.correct].some((c) => !allowed.includes(c)))
    )
      ask({ n, options: opts })
    else edit(resize(paper, n, opts))
  }
  const cancel = () => {
    ask(undefined)
    setLength(String(paper.questions.length))
  }
  return (
    <div className="two">
      <Labeled label="Questions" hint="1–100 questions per sheet">
        <input
          className="input"
          type="number"
          step={1}
          min={1}
          max={100}
          disabled={locked}
          value={length}
          onChange={(e) => setLength(e.target.value)}
          onBlur={() => request(Number(length), paper.options)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // Blur can immediately focus the confirmation's Close button.
              // Consume the same key before it also activates that button.
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
        />
      </Labeled>
      <Labeled
        label="Options per question"
        hint={paper.questions.some(isNumeric) ? 'Applies to multiple choice only.' : undefined}
      >
        <select
          disabled={locked}
          className="input"
          value={paper.options}
          onChange={(e) => request(paper.questions.length, +e.target.value)}
        >
          {Array.from({ length: 9 }, (_, i) => i + 2).map((o) => (
            <option key={o} value={o}>
              {o} &nbsp; (A–{letters(o).at(-1)})
            </option>
          ))}
        </select>
      </Labeled>
      {reduce && (
        <Modal
          title="Resize this paper?"
          onClose={cancel}
          actions={
            <>
              <button className="btn" onClick={cancel}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  edit(resize(paper, reduce.n, reduce.options))
                  ask(undefined)
                }}
              >
                Resize
              </button>
            </>
          }
        >
          <p>
            This will remove questions or key letters outside the new range. Empty multiple-choice keys will
            reset to A. Check the key before applying the changes.
          </p>
        </Modal>
      )}
    </div>
  )
}
export default function Papers() {
  const desk = useDesk()
  const { project, update, go, nav, run, save, exportPreset, notify } = desk
  const [draft, setDraft] = useState<Preset>(project.preset)
  const [active, setActive] = useState(nav.id || draft.papers[0].id)
  const [tab, setTab] = useState<(typeof tabs)[number][0]>(
    tabs.find(([key]) => key === nav.tab)?.[0] ?? 'paper'
  )
  const [image, setImage] = useState(''),
    [renderError, setRenderError] = useState('')
  const [loading, setLoading] = useState(true),
    [large, zoom] = useState(false),
    [remove, askRemove] = useState(false)
  const dirty = draft !== project.preset
  useDirty(dirty)
  const paper = draft.papers.find((p) => p.id === active) || draft.papers[0]
  const size = paper.sheet?.size ?? 'a4'
  const frame = pageFrame(paper.sheet)
  const stock =
    size === 'custom'
      ? frame.w + ' × ' + frame.h + ' mm'
      : size === 'letter'
        ? 'US Letter'
        : size.toUpperCase()
  const hasScans = project.scripts.some((s) => s.paperId === paper.id)
  const issued = Object.hasOwn(project.issuedSheets ?? {}, paper.id)
  const locked = issued || hasScans || project.roster.some((r) => r.paperId === paper.id)
  const { clean, error } = useMemo(() => proof(draft), [draft])
  const blocked = useMemo(
    () => (clean ? sheetConflict(project, clean) || writtenConflict(project, clean) : ''),
    [clean, project]
  )
  const existing = project.preset.papers.find((p) => p.id === paper.id)
  const changedLayout = !!existing && paperTag(existing) !== paperTag(paper)
  const revisedMarks =
    issued &&
    existing &&
    (JSON.stringify(existing.scoring) !== JSON.stringify(paper.scoring) ||
      paper.questions.some((q, i) => {
        const previous = existing.questions[i]
        return (
          previous &&
          (previous.right !== q.right ||
            previous.wrong !== q.wrong ||
            previous.blank !== q.blank ||
            previous.partial !== q.partial ||
            previous.voided !== q.voided)
        )
      }))
  function change(patch: Partial<Preset>) {
    setDraft((d) => ({ ...d, ...patch }))
  }
  function edit(patch: Partial<Paper>) {
    change({ papers: draft.papers.map((p) => (p === paper ? { ...p, ...patch } : p)) })
  }
  function add(clone: boolean) {
    let n = draft.papers.length + 1
    while (draft.papers.some((p) => p.code === 'P' + n)) n++
    const next = clone
      ? { ...structuredClone(paper), code: 'P' + n, id: uid(), title: (paper.title + ' copy').slice(0, 120) }
      : newPaper(n)
    change({ papers: [...draft.papers, next] })
    setActive(next.id)
    setTab('paper')
  }
  function removePaper() {
    const papers = draft.papers.filter((p) => p.id !== paper.id)
    const adjust = (rules: Preset['awards']) =>
      rules
        .filter((r) => r.paperIds.length !== 1 || r.paperIds[0] !== paper.id)
        .map((r) => ({ ...r, paperIds: r.paperIds.filter((id) => id !== paper.id) }))
    const tieBreaks = draft.tieBreaks?.filter((t) => t.paperId !== paper.id)
    change({
      papers,
      awards: adjust(draft.awards),
      rounds: adjust(draft.rounds),
      tieBreaks,
      ties: tieBreaks?.length ? draft.ties : 'share',
    })
    setActive(papers[0].id)
    setTab('paper')
    askRemove(false)
  }
  function apply() {
    if (!clean || blocked || renderError) return
    const now = desk.current()
    const issue = sheetConflict(now, clean) || writtenConflict(now, clean)
    if (issue) return notify(issue, 'error')
    const sameName = now.name === [now.preset.name, now.preset.season].filter(Boolean).join(' ')
    const name = sameName ? [clean.name, clean.season].filter(Boolean).join(' ').slice(0, 120) : now.name
    let scripts
    try {
      scripts = updateConflicts(now, clean)
    } catch (error) {
      return notify(
        error instanceof Error ? error.message : 'Review pending scripts before changing these rules.',
        'error'
      )
    }
    const reopened = scripts.filter((s, i) => s !== now.scripts[i]).length
    update(
      { preset: clean, name, scripts },
      'Updated competition setup and answer keys.' + (reopened ? ' Sent ' + reopened + ' for review.' : '')
    )
    setDraft(clean)
    notify(
      reopened
        ? 'Changes applied. ' +
            reopened +
            (reopened === 1 ? ' script needs' : ' scripts need') +
            ' a fresh check.'
        : scripts.length
          ? 'Changes applied and scripts re-marked.'
          : 'Paper settings applied.'
    )
  }
  async function logo() {
    const f = (await inputFile('image/png,image/jpeg'))[0]
    if (!f) return
    if (!['image/png', 'image/jpeg'].includes(f.type) || f.size > 2900000) {
      notify('Use a PNG or JPEG under 2.9 MB.', 'error')
      return
    }
    try {
      const data = await loadUrl(f),
        im = new Image()
      im.src = data
      await im.decode()
      if (im.width * im.height > 20000000) throw new Error()
      change({ logo: data })
    } catch {
      notify('Choose a valid logo up to 20 megapixels.', 'error')
    }
  }
  useEffect(() => {
    let stale = false
    setRenderError('')
    if (!clean) {
      setLoading(false)
      setImage('')
      return
    }
    setLoading(true)
    const timer = setTimeout(
      () =>
        void (async () => {
          try {
            const chosen = clean.papers.find((v) => v.id === paper.id)!
            const png = await pdfPreview(await makeSheets(clean, [{ paper: chosen }]), 1, 1050)
            if (!stale) setImage(png)
          } catch (e) {
            if (!stale) {
              setRenderError(errorText(e))
              setImage('')
            }
          } finally {
            if (!stale) setLoading(false)
          }
        })(),
      280
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [paper.id, clean])
  function download(all: boolean) {
    if (!clean || dirty || issue) return
    const list = all ? clean.papers : clean.papers.filter((p) => p.id === paper.id)
    void run('Preparing blank answer sheets', async () => {
      const saved = await save(
        (all ? 'All papers' : filename(paper.code)) + ' answer sheet' + (all ? 's' : '') + '.pdf',
        await makeSheets(
          clean,
          list.map((paper) => ({ paper }))
        )
      )
      if (saved) recordIssue(desk, list)
    })
  }
  const issue = error || blocked || renderError
  return (
    <>
      <Header sub="Set the answer key and print a distinct sheet for each paper.">
        <button className="btn" disabled={dirty} onClick={exportPreset}>
          <FileDown /> Export preset
        </button>
        {dirty ? (
          <button className="btn primary" disabled={!clean || !!issue} onClick={apply}>
            <Check /> Apply changes
          </button>
        ) : (
          <button className="btn primary" disabled={!!issue} onClick={() => download(true)}>
            <Download /> All sheets
          </button>
        )}
      </Header>
      <div className="paper-select split wrap">
        <PaperTabs papers={draft.papers} value={paper.id} onChange={setActive} all={false} />
        <div className="actions">
          <button className="btn small" disabled={draft.papers.length >= 100} onClick={() => add(true)}>
            <Copy /> Duplicate
          </button>
          <button className="btn small" disabled={draft.papers.length >= 100} onClick={() => add(false)}>
            <Plus /> Add paper
          </button>
        </div>
      </div>
      <div className="setup-space">
        <div className="stack">
          <div className="paper-section">
            <Tabs value={tab} onChange={setTab} list={tabs} />
          </div>
          {!!locked && ['paper', 'fields', 'key'].includes(tab) && (
            <NoticeBox>
              Layout controls are locked because this paper has{' '}
              {hasScans ? 'scripts' : issued ? 'issued sheets' : 'registered pupils'}. Duplicate the paper to
              change its layout. Keys and marks remain editable.
            </NoticeBox>
          )}
          {changedLayout && !locked && (
            <NoticeBox type="warn">
              The printed code will change. Reprint this paper after applying your changes.
            </NoticeBox>
          )}
          {revisedMarks && (
            <NoticeBox type="warn">
              Previously issued sheets may show different marks. Applying these changes will use the revised
              scheme for every script on this paper.
            </NoticeBox>
          )}
          {issue && <NoticeBox type="warn">{issue}</NoticeBox>}
          {tab === 'paper' && (
            <div className="card padded stack" key={paper.id}>
              <div className="split">
                <h2>Paper details</h2>
                <button
                  className="icon-btn delete"
                  disabled={locked || draft.papers.length < 2}
                  onClick={() => askRemove(true)}
                  title="Remove paper"
                  aria-label="Remove paper"
                >
                  <Trash2 />
                </button>
              </div>
              <Labeled label="Paper title">
                <input
                  className="input"
                  value={paper.title}
                  maxLength={120}
                  onChange={(e) => edit({ title: e.target.value })}
                />
              </Labeled>
              <div className="two">
                <Labeled label="Paper code" hint="Unique within this project">
                  <input
                    className="input"
                    maxLength={18}
                    disabled={locked}
                    value={paper.code}
                    onChange={(e) => edit({ code: e.target.value })}
                  />
                </Labeled>
                <Labeled label="Year or cohort">
                  <input
                    className="input"
                    value={paper.year}
                    maxLength={40}
                    onChange={(e) => edit({ year: e.target.value })}
                    placeholder="Optional"
                  />
                </Labeled>
              </div>
              <Dimensions paper={paper} edit={edit} locked={locked} />
              <Labeled label="Printed instructions">
                <textarea
                  className="input"
                  maxLength={320}
                  rows={3}
                  value={paper.instructions}
                  onChange={(e) => edit({ instructions: e.target.value })}
                />
              </Labeled>
              <div className="split">
                <small>
                  {numericTemplate(paper)
                    ? paper.questions[0].mode === 'written'
                      ? 'Added questions use the last written maximum.'
                      : 'Added integer questions start with a key of 0.'
                    : 'New questions start with A as the key.'}{' '}
                  Choose response types in Answer key.
                </small>
                <button className="link" onClick={() => setTab('key')}>
                  Edit answer key →
                </button>
              </div>
            </div>
          )}
          {tab === 'key' && <KeyEditor key={paper.id} paper={paper} edit={edit} locked={locked} />}
          {tab === 'scoring' && (
            <ScoringEditor
              key={paper.id}
              paper={paper}
              papers={draft.papers}
              applyPapers={(papers) => change({ papers })}
              edit={edit}
              locked={locked}
            />
          )}
          {tab === 'fields' && <FieldsEditor key={paper.id} paper={paper} edit={edit} locked={locked} />}
          {tab === 'branding' && (
            <div className="card padded stack">
              <h2>Competition heading</h2>
              <small>Shared by every paper and document in this project.</small>
              <Labeled label="Competition name">
                <input
                  className="input"
                  value={draft.name}
                  maxLength={120}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </Labeled>
              <Labeled label="Edition or season">
                <input
                  className="input"
                  value={draft.season}
                  maxLength={32}
                  onChange={(e) => change({ season: e.target.value })}
                />
              </Labeled>
              <Labeled label="Organisation">
                <input
                  className="input"
                  value={draft.organisation}
                  maxLength={120}
                  onChange={(e) => change({ organisation: e.target.value })}
                />
              </Labeled>
              <div className="row gap12">
                {draft.logo && <img className="brand-proof" src={draft.logo} alt="Competition logo" />}
                <button className="btn" onClick={logo}>
                  <ImagePlus /> Choose logo
                </button>
                {draft.logo && (
                  <button
                    className="icon-btn delete"
                    aria-label="Remove logo"
                    onClick={() => change({ logo: undefined })}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            </div>
          )}
          {dirty && (
            <div className="sticky-save">
              <span className="grow">
                {issue
                  ? 'Fix the highlighted issue'
                  : project.scripts.length
                    ? 'Scores will be recalculated'
                    : 'Unapplied changes'}
              </span>
              <button
                className="btn small"
                onClick={() => {
                  setDraft(project.preset)
                  setActive(existing?.id || project.preset.papers[0].id)
                  setTab('paper')
                }}
              >
                Discard
              </button>
              <button className="btn primary small" disabled={!clean || !!issue} onClick={apply}>
                Apply changes
              </button>
            </div>
          )}
        </div>
        <div className="card proof">
          <div className="split proof-top">
            <div>
              <b>{stock} preview</b>
              <small>
                {paper.code} · {paper.questions.length} questions · {maxScore(paper)} marks
              </small>
            </div>
            <button className="icon-btn" disabled={!image} title="Enlarge preview" onClick={() => zoom(true)}>
              <Expand />
            </button>
          </div>
          <div className="proof-paper">
            {image && (
              <button onClick={() => zoom(true)} aria-label="View full sheet">
                <img alt={'Preview of ' + paper.code + ' answer sheet'} src={image} />
              </button>
            )}
            {loading && (
              <span className="proof-load">
                <LoaderCircle className="spin" />
              </span>
            )}
            {!image && !loading && <small>Check the paper settings to see a preview.</small>}
          </div>
          <div className="proof-foot">
            <button className="btn" disabled={dirty || !!issue} onClick={() => download(false)}>
              <Download /> Save {paper.code}
            </button>
            <button className="btn quiet" disabled={dirty} onClick={() => go('register')}>
              Named sheets →
            </button>
            <button className="btn quiet" disabled={dirty} onClick={() => go('sheets', paper.id)}>
              Sheet designer →
            </button>
          </div>
          {scoringSummary(paper) && <small className="proof-note">{scoringSummary(paper)}</small>}
        </div>
      </div>
      {large && (
        <Modal title={paper.code + ' · ' + stock + ' print preview'} width={820} onClose={() => zoom(false)}>
          <img className="full-sheet" alt={paper.title} src={image} />
        </Modal>
      )}
      {remove && (
        <Modal
          title={'Remove ' + paper.code + '?'}
          onClose={() => askRemove(false)}
          actions={
            <>
              <button className="btn" onClick={() => askRemove(false)}>
                Cancel
              </button>
              <button className="btn danger" onClick={removePaper}>
                Remove paper
              </button>
            </>
          }
        >
          <p>
            Remove the paper and rules that apply only to it from this draft. Choose Apply changes to save
            your edits.
          </p>
        </Modal>
      )}
    </>
  )
}
