import { useMemo, useState } from 'react'
import { ArrowRight, Copy, FileUp, Files, MonitorPlay, Plus, Trash2 } from 'lucide-react'
import { Header, inputFile, Modal, Tabs, useDesk } from '../ui/common'
import { colourFor } from './fit'
import {
  designLimit,
  kinds,
  pageMM,
  sourceHint,
  unpackDesign,
  usesList,
  type Layout,
  type StudioKind,
} from './model'
import { starter } from './templates'
import { Editor, replaceBook } from './Editor'
import { Presentation } from './PresentationView'
import './studio.css'

/** Library miniatures show structure and colours without merging a pupil or
 * decoding every saved photo. The editable canvas uses the actual PDF. */
function Miniature({ t }: { t: Layout }) {
  const bounds = pageMM(t.kind, t.landscape)
  return (
    <div className="amds-miniature">
      <svg
        aria-hidden="true"
        viewBox={'0 0 ' + bounds.w + ' ' + bounds.h}
        style={{ aspectRatio: bounds.w + '/' + bounds.h, background: t.paper }}
      >
        {t.blocks.map((b, i) => {
          const { x, y, w, h } = b
          const fill = colourFor(t, b.colour)
          if (b.type === 'shape') {
            if (b.shape === 'band')
              return (
                <path
                  key={i}
                  fill={fill}
                  d={
                    'M' +
                    x +
                    ' ' +
                    y +
                    'h' +
                    w +
                    'l' +
                    -w * 0.63 +
                    ' ' +
                    h * 0.63 +
                    'l' +
                    w * 0.35 +
                    ' ' +
                    h * 0.37 +
                    'H' +
                    x +
                    'Z'
                  }
                />
              )
            if (b.shape === 'circle' || b.shape === 'medal')
              return (
                <g key={i}>
                  <circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) / 2} fill={fill} />
                  {b.shape === 'medal' && (
                    <circle
                      cx={x + w / 2}
                      cy={y + h / 2}
                      r={Math.min(w, h) * 0.38}
                      fill="none"
                      stroke={t.paper}
                      strokeWidth={1.5}
                    />
                  )}
                </g>
              )
            return (
              <rect
                key={i}
                x={x}
                y={y}
                width={w}
                height={h}
                fill={b.shape === 'outline' ? 'none' : fill}
                stroke={fill}
              />
            )
          }
          if (b.type === 'table')
            return (
              <g key={i}>
                <rect x={x} y={y} width={w} height={b.rowHeight} fill={fill} />
                {Array.from({ length: Math.floor(h / b.rowHeight) }, (_, n) => (
                  <rect
                    key={n}
                    x={x}
                    y={y + (n + 1) * b.rowHeight - 1.5}
                    width={w}
                    height={1.5}
                    opacity={0.65}
                    fill={fill}
                  />
                ))}
              </g>
            )
          if (b.type === 'text') {
            const title = b.text.includes('{{name}}')
              ? 'Alex Morgan'
              : b.text.includes('{{award}}')
                ? 'Award'
                : b.text
            const sz = Math.min(h * 0.85, b.size * 0.4)
            const tx = b.align === 'center' ? x + w / 2 : b.align === 'right' ? x + w : x
            if (sz >= 8 && title.length <= 29 && !/[{}]/.test(title))
              return (
                <text
                  key={i}
                  x={tx}
                  y={y + h / 2 + sz * 0.34}
                  fill={fill}
                  fontSize={Math.min(sz, (1.6 * w) / title.length)}
                  fontWeight="600"
                  fontFamily="serif"
                  textAnchor={b.align === 'center' ? 'middle' : b.align === 'left' ? 'start' : 'end'}
                >
                  {title}
                </text>
              )
            const length = Math.min(w, sz * Math.min(35, b.text.length) * 0.56)
            const n = Math.max(1, Math.min(4, Math.floor(h / (sz * 1.65)), Math.ceil(b.text.length / 45)))
            return (
              <g key={i}>
                {Array.from({ length: n }, (_, j) => (
                  <rect
                    key={j}
                    x={b.align === 'center' ? tx - length / 2 : b.align === 'left' ? tx : tx - length}
                    y={y + h / 2 + (j - (n - 1) / 2) * sz * 1.5 - sz * 0.25}
                    width={length}
                    height={sz * 0.5}
                    fill={fill}
                    opacity={0.78}
                    rx={0.8}
                  />
                ))}
              </g>
            )
          }
          return <rect key={i} x={x} y={y} width={w} height={h} fill={t.accent} opacity={0.33} rx={1} />
        })}
      </svg>
    </div>
  )
}

function DesignCard({
  t,
  saved,
  open,
  remove,
  duplicate,
}: {
  t: Layout
  saved: boolean
  open: () => void
  remove?: () => void
  duplicate?: () => void
}) {
  return (
    <article className="amds-template">
      <button
        className="amds-templateMain"
        onClick={open}
        aria-label={(saved ? 'Edit ' : 'Create ') + t.title}
      >
        <Miniature t={t} />
        <div className="amds-name">
          <div>
            <strong>{t.title}</strong>
            <small>{saved ? kinds[t.kind] + (t.use ? ' · In Print & email' : '') : sourceHint(t.kind)}</small>
          </div>
          {saved ? <ArrowRight size={16} /> : <Plus size={16} />}
        </div>
      </button>
      {saved && (
        <div className="amds-templateTools">
          <button className="btn small quiet" onClick={duplicate}>
            <Copy />
            Duplicate
          </button>
          <button
            className="icon-btn"
            title="Delete design"
            aria-label={'Delete ' + t.title}
            onClick={remove}
          >
            <Trash2 />
          </button>
        </div>
      )}
    </article>
  )
}

type Category = 'all' | 'personal' | 'lists'
type Draft = { t: Layout; saved: boolean }
export default function Studio() {
  const desk = useDesk()
  const { project, nav, go, notify, run } = desk
  const templates = project.preset.designs.studio?.templates ?? []
  const [draft, setDraft] = useState<Draft | undefined>(() => {
    const t = templates.find((v) => v.id === nav.id)
    return t ? { t, saved: true } : undefined
  })
  const [presentation, present] = useState(nav.tab === 'present')
  const [deleting, remove] = useState<Layout>()
  const [category, filter] = useState<Category>('all')
  const starters = useMemo(
    () => [
      starter('certificate'),
      starter('certificate', true),
      ...(Object.keys(kinds) as StudioKind[]).filter((k) => k !== 'certificate').map((k) => starter(k)),
    ],
    []
  )
  function open(t: Layout, saved = false) {
    setDraft({ t, saved })
    document.getElementById('canvas')?.scrollTo(0, 0)
  }
  async function importDesign() {
    const [file] = await inputFile('.amdesign')
    if (!file) return
    await run('Opening design', async () => {
      if (file.size > designLimit) throw new Error('Choose a design under 10 MB.')
      const t = unpackDesign(new Uint8Array(await file.arrayBuffer()))
      open(t)
      notify('Imported a private copy. Check fields and artwork before saving.', 'info')
    })
  }
  function erase(t: Layout) {
    const current = desk.current().preset.designs.studio?.templates ?? []
    if (!current.includes(t)) return notify('The library has changed. Try again.', 'error')
    replaceBook(desk, { templates: current.filter((v) => v.id !== t.id) }, 'Removed studio design')
    remove(undefined)
  }
  function matches(t: Layout) {
    return category === 'all' || (category === 'lists') === usesList(t.kind)
  }
  if (presentation)
    return (
      <div className="amds-root">
        <Presentation close={() => present(false)} />
      </div>
    )
  if (draft)
    return <Editor key={draft.t.id} initial={draft.t} saved={draft.saved} close={() => setDraft(undefined)} />
  return (
    <div className="amds-root">
      <Header title="Design studio" sub="Design, personalise and check a whole print run.">
        <button className="btn" onClick={() => go('designs')}>
          <Files />
          Documents
        </button>
        <button className="btn" onClick={() => void importDesign()}>
          <FileUp />
          Import design
        </button>
        <button className="btn primary" onClick={() => present(true)}>
          <MonitorPlay />
          Presentation
        </button>
      </Header>
      <div className="amds-library">
        {!!templates.length && (
          <section>
            <div className="amds-sectionHead">
              <h2>Saved in this competition</h2>
              <small>{templates.length} / 50</small>
            </div>
            <div className="amds-grid">
              {templates.map((t) => (
                <DesignCard
                  key={t.id}
                  t={t}
                  saved
                  open={() => open(t, true)}
                  duplicate={() =>
                    open({
                      ...t,
                      id: crypto.randomUUID(),
                      use: undefined,
                      title: t.title.slice(0, 80) + ' copy',
                    })
                  }
                  remove={() => remove(t)}
                />
              ))}
            </div>
          </section>
        )}
        <section>
          <div className="amds-sectionHead">
            <h2>Start a design</h2>
            <Tabs<Category>
              label="Design types"
              value={category}
              list={[
                ['all', 'All'],
                ['personal', 'Personal documents'],
                ['lists', 'Lists & summaries'],
              ]}
              onChange={filter}
            />
          </div>
          <div className="amds-grid">
            {starters.filter(matches).map((t) => (
              <DesignCard
                key={t.id}
                t={t}
                saved={false}
                open={() => open({ ...t, id: crypto.randomUUID() })}
              />
            ))}
          </div>
        </section>
        <small>
          Choose a starter or import an .amdesign file. Save in this competition or export a reusable copy.
          Standard designs remain available in Documents.
        </small>
      </div>
      {deleting && (
        <Modal
          title="Delete design?"
          onClose={() => remove(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => remove(undefined)}>
                Cancel
              </button>
              <button className="btn danger" onClick={() => erase(deleting)}>
                Delete design
              </button>
            </>
          }
        >
          <p>
            Remove “{deleting.title}” from this competition?{' '}
            {deleting.use
              ? 'Print & email will fall back to the next matching layout or the standard design.'
              : ''}{' '}
            Existing PDF files will stay unchanged.
          </p>
        </Modal>
      )}
    </div>
  )
}
