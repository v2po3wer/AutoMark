import { useMemo, useState } from 'react'
import { ArrowLeft, FileDown, ImagePlus, Landmark, Redo2, Save, Shapes, Type, Undo2 } from 'lucide-react'
import {
  Header,
  Labeled,
  Modal,
  NoticeBox,
  Tabs,
  errorText,
  inputFile,
  useDesk,
  useDirty,
} from '../ui/common'
import { printableImage } from '../print/images'
import { rasterDimensions } from '../core/render'
import {
  attachable,
  designSchema,
  keepDesign,
  kinds,
  packDesign,
  pageMM,
  rotateLayout,
  sameScope,
  type Block,
  type Layout,
  type StudioBook,
} from './model'
import { palettes, words } from './templates'
import { dataFor, examples, initialSelection } from './records'
import { plansFor, preflight, studioFile, type Report } from './printing'
import { Inspector } from './Inspector'
import { Batch } from './Batch'
import { Canvas, PageSelector } from './Canvas'

type Desk = ReturnType<typeof useDesk>
export function replaceBook(desk: Desk, book: StudioBook, message: string) {
  const { preset } = desk.current()
  desk.update({ preset: { ...preset, designs: { ...preset.designs, studio: book } } }, message, false)
}

/** Only retain image pixels. In particular camera metadata and the source
 * filename must not follow a design from one competition into another. */
async function readImage(file: File) {
  if (file.size > 8_000_000) throw new Error('Choose a JPEG or PNG under 8 MB.')
  const { width, height, type } = rasterDimensions(new Uint8Array(await file.arrayBuffer()))
  const jpeg = type === 'image/jpeg'
  if ((!jpeg && type !== 'image/png') || width * height > 24_000_000)
    throw new Error('Choose a JPEG or PNG with up to 24 million pixels.')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This image cannot be opened. Choose a different JPEG or PNG.')
  })
  try {
    if (bitmap.width * bitmap.height > 24_000_000)
      throw new Error('Choose artwork with up to 24 million pixels.')
    const canvas = document.createElement('canvas')
    const largest = Math.max(bitmap.width, bitmap.height)
    const scale = Math.min(1, 2400 / largest)
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const paint = canvas.getContext('2d')
    if (!paint) throw new Error('This image cannot be opened.')
    paint.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9)
    if (!printableImage(data) || data.length > 4_000_000)
      throw new Error('Reduce the size of this artwork or choose a smaller JPEG.')
    return { data, ratio: bitmap.width / bitmap.height }
  } finally {
    bitmap.close()
  }
}

type Writer = { t: Layout; change: (t: Layout) => void; choose: (i: number) => void }
function Toolbar({ t, change, choose }: Writer) {
  const { run } = useDesk()
  const bounds = pageMM(t.kind, t.landscape)
  const full = t.blocks.length >= 56
  const width = Math.min(bounds.w * 0.65, 110)
  const side = t.kind === 'labels' ? 14 : 35
  const centre = (w: number, h: number) => ({
    x: Math.round((bounds.w - w) / 2),
    y: Math.round((bounds.h - h) / 2),
    w,
    h,
  })
  function add(b: Block) {
    choose(t.blocks.length)
    change({ ...t, blocks: [...t.blocks, b] })
  }
  async function upload() {
    const [file] = await inputFile('image/jpeg,image/png')
    if (!file) return
    await run('Preparing artwork', async () => {
      const { data, ratio } = await readImage(file)
      const w = Math.max(1, Math.round(Math.min(width, ratio * side * 2)))
      const h = Math.max(1, Math.round(Math.min(2 * side, w / ratio)))
      const b: Block = { type: 'image', ...centre(w, h), data, colour: 'ink' }
      const total = t.blocks.reduce((n, b) => (b.type === 'image' ? n + b.data.length : n), data.length)
      if (total > 8_000_000)
        throw new Error('There is too much artwork in this design. Choose a smaller image.')
      add(b)
    })
  }
  return (
    <div className="amds-toolbar" role="group" aria-label="Layout tools">
      <button
        className="btn small"
        disabled={full}
        onClick={() =>
          add({ ...words('New text', 0, 0, Math.round(width), 14, 14), ...centre(Math.round(width), 14) })
        }
      >
        <Type />
        Text
      </button>
      <button
        className="btn small"
        disabled={full}
        onClick={() => add({ type: 'shape', shape: 'box', colour: 'accent', ...centre(side, side) })}
      >
        <Shapes />
        Shape
      </button>
      <button className="btn small" disabled={full} onClick={() => void upload()}>
        <ImagePlus />
        Image
      </button>
      <button
        className="btn small"
        disabled={full}
        onClick={() => add({ type: 'logo', colour: 'ink', ...centre(side, side) })}
      >
        <Landmark />
        Logo
      </button>
      <span className="grow" />
      {t.kind !== 'labels' && (
        <select
          className="input"
          aria-label="Orientation"
          value={t.landscape ? '1' : '0'}
          onChange={() => change(rotateLayout(t))}
        >
          <option value="0">Portrait</option>
          <option value="1">Landscape</option>
        </select>
      )}
      <select
        className="input"
        aria-label="Colour palette"
        value={
          palettes.find((p) => p.ink === t.ink && p.paper === t.paper && p.accent === t.accent)?.name ?? ''
        }
        onChange={(e) => {
          const { ink, paper, accent } = palettes.find((p) => p.name === e.target.value)!
          change({ ...t, ink, paper, accent })
        }}
      >
        <option value="" disabled>
          Custom
        </option>
        {palettes.map((p) => (
          <option key={p.name}>{p.name}</option>
        ))}
      </select>
      {(['paper', 'ink', 'accent'] as const).map((k) => (
        <input
          key={k}
          type="color"
          className="amds-colour"
          aria-label={k + ' colour'}
          title={'Change ' + k + ' colour'}
          value={t[k]}
          onChange={(e) => change({ ...t, [k]: e.target.value })}
        />
      ))}
      {attachable(t.kind) && (
        <label className="check">
          <input
            type="checkbox"
            checked={t.awardColour}
            onChange={(e) => change({ ...t, awardColour: e.target.checked })}
          />
          Use {t.kind === 'invitation' ? 'round' : 'award'} colour
        </label>
      )}
      {full && <small>56 items used. Delete an item to add another.</small>}
    </div>
  )
}

function Assignment({
  t,
  change,
  stored,
  save,
}: {
  t: Layout
  change: (v: Layout) => void
  stored: boolean
  save: () => void
}) {
  const {
    project: { preset: p },
    go,
  } = useDesk()
  const rules = t.kind === 'invitation' ? p.rounds : p.awards
  const scope = t.use
  const conflict = p.designs.studio?.templates.find((v) => v.id !== t.id && sameScope(t, v))
  const label = t.kind === 'invitation' ? 'Invitation' : t.kind === 'certificate' ? 'Award' : 'Report'
  return (
    <div className="card padded stack amds-assignment">
      <h2>Use in Print &amp; email</h2>
      <p>
        {t.kind === 'report'
          ? 'For matching candidates this one-page slip replaces the standard full results report, including its answer breakdown.'
          : 'Use this design for matching ' +
            kinds[t.kind].toLowerCase() +
            's. Eligibility still comes from Awards & rounds.'}{' '}
        Other recipients keep their current designs.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={!!scope}
          onChange={(e) => change({ ...t, use: e.target.checked ? {} : undefined })}
        />
        Use this design in Print &amp; email
      </label>
      {scope && (
        <>
          <div className="amds-pair">
            <Labeled label="Paper">
              <select
                className="input"
                value={scope.paperId ?? ''}
                onChange={(e) => change({ ...t, use: { ...scope, paperId: e.target.value || undefined } })}
              >
                <option value="">All papers</option>
                {scope.paperId && !p.papers.some((v) => v.id === scope.paperId) && (
                  <option value={scope.paperId}>Removed paper</option>
                )}
                {p.papers.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} · {v.title}
                  </option>
                ))}
              </select>
            </Labeled>
            {t.kind !== 'report' && (
              <Labeled label={label}>
                <select
                  className="input"
                  aria-label={label}
                  value={scope.ruleId ?? ''}
                  onChange={(e) => change({ ...t, use: { ...scope, ruleId: e.target.value || undefined } })}
                >
                  <option value="">All {label.toLowerCase()}s</option>
                  {scope.ruleId && !rules.some((v) => v.id === scope.ruleId) && (
                    <option value={scope.ruleId}>Removed rule</option>
                  )}
                  {rules.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}
          </div>
          {!!conflict && (
            <NoticeBox type="warn">
              Saving switches off “{conflict.title}” for the same selection. Its layout remains in the
              library.
            </NoticeBox>
          )}
          <small>
            Most specific wins. A paper and rule together take priority, then the rule, then the paper, then
            the general design. Filters in Print &amp; check only apply to direct output from this editor.
          </small>
        </>
      )}
      <div className="row gap8">
        <button className="btn primary" disabled={stored} onClick={save}>
          Save design
        </button>
        <button className="btn" disabled={!stored} onClick={() => go('delivery')}>
          Open Print &amp; email
        </button>
      </div>
      <small>
        Saving changes the next print run. It never sends a message or updates files already prepared.
      </small>
    </div>
  )
}

type View = 'layout' | 'batch' | 'assign'
type Proposal = { t: Layout; report?: Report; count: number; prior?: Layout; project: Desk['project'] }
const focusIndex = (t: Layout) =>
  Math.max(
    0,
    t.blocks.findIndex((b) => b.type === 'table' || (b.type === 'text' && b.text.includes('{{name}}')))
  )

export function Editor({ initial, saved, close }: { initial: Layout; saved: boolean; close: () => void }) {
  const desk = useDesk()
  const { project, results, current, run, save, notify } = desk
  const p = project.preset
  const [timeline, setTimeline] = useState({ past: [] as Layout[], now: initial, future: [] as Layout[] })
  const { past, now: t, future } = timeline
  const [baseline, markSaved] = useState<Layout | undefined>(saved ? initial : undefined)
  const [leaving, leave] = useState(false)
  const [exporting, exportFile] = useState(false)
  const [proposal, propose] = useState<Proposal>()
  const [view, tab] = useState<View>('layout')
  const [selected, choose] = useState(() => focusIndex(initial))
  const [page, selectPage] = useState(0)
  const [selection, select] = useState(() => ({
    ...initialSelection(initial.kind, project),
    paper: initial.use?.paperId ?? '',
    rule: initial.use?.ruleId ?? '',
  }))
  const index = Math.min(t.blocks.length - 1, Math.max(0, selected))
  const stored = t === baseline
  const dirty = t !== (baseline ?? initial)
  useDirty(dirty)

  // Resolving the whole cohort only depends on the document type and the
  // selection. Typing in a text box must not re-sort thousands of records.
  const kind = t.kind
  const data = useMemo(
    () => dataFor({ kind }, project, results, selection),
    [kind, project, results, selection]
  )
  const table = t.blocks.find((b) => b.type === 'table')
  const pages = useMemo(
    () => plansFor(p, t, data, selection.dividers),
    [p, kind, table, data, selection.dividers]
  )
  const editing = useMemo(() => {
    const list = pages.filter((v) => !v.divider)
    if (!list.length) {
      const packet = examples(p, kind)
      list.push(
        ...plansFor(
          p,
          t,
          { packets: [packet], messages: [], count: packet.rows.length, roster: false },
          false
        )
      )
    }
    return kind === 'labels'
      ? list.flatMap((v) => v.panels.map((panel) => ({ group: v.group, panels: [panel] })))
      : list
  }, [p, pages, kind, table])
  const row = Math.min(page, editing.length - 1)
  const entries: readonly (readonly [View, string])[] = attachable(kind)
    ? [
        ['layout', 'Layout'],
        ['batch', 'Print & check'],
        ['assign', 'Print & email'],
      ]
    : [
        ['layout', 'Layout'],
        ['batch', 'Print & check'],
      ]

  function change(next: Layout) {
    setTimeline({ past: [...past.slice(-59), t], now: next, future: [] })
  }
  function undo() {
    if (!past.length) return
    setTimeline({ past: past.slice(0, -1), now: past[past.length - 1], future: [t, ...future] })
  }
  function redo() {
    if (!future.length) return
    setTimeline({ past: [...past, t], now: future[0], future: future.slice(1) })
  }
  function commit(next: Layout, snapshot: Desk['project']) {
    propose(undefined)
    try {
      if (current() !== snapshot) throw new Error('The project has changed. Review the design and try again.')
      const book = keepDesign(snapshot.preset.designs.studio, next)
      replaceBook(
        desk,
        book,
        next.use ? 'Saved and selected a studio design for Print & email' : 'Saved a studio design'
      )
      const stored = book.templates.find((v) => v.id === next.id)
      if (!stored || current().preset.designs.studio !== book) return
      markSaved(stored)
      setTimeline({ ...timeline, now: stored })
      notify('Saved ' + stored.title + '.')
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }
  function store() {
    const result = designSchema.safeParse(t)
    if (!result.success) {
      notify(!t.title.trim() ? 'Enter a design name.' : result.error.issues[0].message, 'error')
      return
    }
    if (!t.use && !baseline?.use) {
      commit(result.data, project)
      return
    }
    void run('Checking the print selection', async (progress) => {
      const next = result.data
      const prior = p.designs.studio?.templates.find((v) => v.id !== t.id && sameScope(v, t))
      if (!next.use) {
        propose({ t: next, count: 0, project })
        return
      }
      const { paperId, ruleId } = next.use
      const rule = (t.kind === 'invitation' ? p.rounds : p.awards).find((v) => v.id === ruleId)
      if ((paperId && !p.papers.some((v) => v.id === paperId)) || (ruleId && !rule))
        throw new Error('Choose an existing paper and rule in Print & email.')
      if (paperId && rule?.paperIds.length && !rule.paperIds.includes(paperId))
        throw new Error('That rule is unavailable for the selected paper.')
      const eligible = dataFor(next, project, results, {
        ...initialSelection(t.kind, project),
        paper: paperId ?? '',
        rule: ruleId ?? '',
      })
      const all = plansFor(p, next, eligible, false)
      const report = all.length
        ? await preflight(p, next, all, (i, n) => progress('Checked ' + i + ' of ' + n + ' pages'))
        : undefined
      propose({ t: next, report, count: eligible.count, prior, project })
    })
  }
  function portable() {
    exportFile(false)
    void run('Saving design', async () => {
      if (!designSchema.safeParse(t).success)
        throw new Error('Check the design name and item settings before exporting.')
      await save(studioFile(t, '', 'amdesign'), packDesign(t))
    })
  }
  return (
    <div className="amds-root">
      <Header
        title="Design studio"
        sub={kinds[kind] + (stored ? ' · Saved' : dirty ? ' · Unsaved changes' : ' · New design')}
      >
        <button className="btn" onClick={() => (dirty ? leave(true) : close())}>
          <ArrowLeft />
          Library
        </button>
        <button className="btn" onClick={() => exportFile(true)}>
          <FileDown />
          Export design
        </button>
        <button className="btn primary" disabled={stored} onClick={store}>
          <Save />
          Save design
        </button>
      </Header>
      <div className="amds-editor">
        <div className="amds-editHead">
          <input
            aria-label="Design name"
            className="input grow"
            value={t.title}
            placeholder="Design name"
            maxLength={90}
            onChange={(e) => change({ ...t, title: e.target.value })}
          />
          <div className="row gap4">
            <button
              className="icon-btn"
              title="Undo design edit"
              aria-label="Undo design edit"
              disabled={!past.length}
              onClick={undo}
            >
              <Undo2 />
            </button>
            <button
              className="icon-btn"
              title="Redo design edit"
              aria-label="Redo design edit"
              disabled={!future.length}
              onClick={redo}
            >
              <Redo2 />
            </button>
          </div>
          <Tabs<View> list={entries} label="Design workflow" value={view} onChange={tab} />
        </div>
        {view === 'layout' ? (
          <>
            <Toolbar t={t} change={change} choose={choose} />
            <div className="amds-body">
              <div className="amds-stage">
                <PageSelector pages={editing} page={row} select={selectPage} />
                <Canvas
                  preset={p}
                  t={t}
                  page={editing[row]}
                  edit={{ index, choose, change }}
                  watermark={
                    !data.count ? 'FICTIONAL PREVIEW' : project.confirmed || data.roster ? '' : 'PROVISIONAL'
                  }
                />
                <small>
                  {!data.count
                    ? 'No matching entries. These fictional examples cannot be printed.'
                    : 'Use Print & check to choose the ' +
                      (data.roster ? 'register entries' : 'recipients') +
                      ' and order.'}{' '}
                  Text wraps and reduces to a minimum of 7 pt.
                </small>
              </div>
              <Inspector
                preset={p}
                t={t}
                index={index}
                choose={choose}
                change={change}
                roster={data.roster}
              />
            </div>
          </>
        ) : view === 'batch' ? (
          <Batch
            t={t}
            value={selection}
            set={(v) => {
              selectPage(0)
              select(v)
            }}
            pages={pages}
            data={data}
            stored={stored}
            onStore={store}
          />
        ) : (
          <Assignment t={t} stored={stored} change={change} save={store} />
        )}
      </div>
      {leaving && (
        <Modal
          title="Discard design changes?"
          onClose={() => leave(false)}
          actions={
            <>
              <button className="btn" onClick={() => leave(false)}>
                Stay here
              </button>
              <button className="btn danger" onClick={close}>
                Discard changes
              </button>
            </>
          }
        >
          <p>Unsaved edits to this design will be lost.</p>
        </Modal>
      )}
      {exporting && (
        <Modal
          title="Export reusable design?"
          onClose={() => exportFile(false)}
          actions={
            <>
              <button className="btn" onClick={() => exportFile(false)}>
                Cancel
              </button>
              <button className="btn primary" onClick={portable}>
                Export design
              </button>
            </>
          }
        >
          <p>
            This .amdesign file contains text, field names, colours and embedded artwork. Review these for
            private details and signatures. Resolved results, recipient names from fields and Print &amp;
            email settings stay out of the file.
          </p>
        </Modal>
      )}
      {proposal && (
        <Modal
          title={proposal.t.use ? 'Apply to Print & email?' : 'Stop using this design?'}
          onClose={() => propose(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => propose(undefined)}>
                Back to design
              </button>
              <button
                className="btn primary"
                disabled={!!proposal.report?.errors}
                onClick={() => commit(proposal.t, proposal.project)}
              >
                Confirm and save
              </button>
            </>
          }
        >
          <div className="stack">
            {proposal.t.use ? (
              <p>
                {proposal.count} eligible documents in the selected scope.{' '}
                {t.kind === 'report' ? 'These slips take the place of full results reports. ' : ''}
                {proposal.prior ? 'This switches off “' + proposal.prior.title + '”. ' : ''}More specific
                active designs keep priority.
              </p>
            ) : (
              <p>
                Print &amp; email will use the next matching layout or the standard design. This copy stays in
                the library.
              </p>
            )}
            {proposal.t.use && !proposal.count && (
              <NoticeBox type="warn">
                No current recipients. Check all pages again when results are available.
              </NoticeBox>
            )}
            {!!proposal.report?.errors && (
              <NoticeBox type="warn">
                Correct {proposal.report.errors} failed checks before applying.{' '}
                {proposal.report.issues.find((v) => v.stop)?.message}
              </NoticeBox>
            )}
            {!!proposal.report?.warnings && (
              <NoticeBox type="warn">
                {proposal.report.warnings} warnings. {proposal.report.issues.find((v) => !v.stop)?.message}{' '}
                Check the final print preview.
              </NoticeBox>
            )}
            <small>No messages will be sent.</small>
          </div>
        </Modal>
      )}
    </div>
  )
}
