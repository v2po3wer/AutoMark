import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  Grid2X2,
  LoaderCircle,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { Preset } from '../core/types'
import { pdfPreview } from '../core/render'
import { Modal, errorText } from '../ui/common'
import { pageMM, position, type Block, type Layout } from './model'
import { previewBytes, type PageSpec } from './printing'
import { shown } from './records'
import { itemTitle } from './Inspector'

type Raster = { key: PageSpec; image: string; warnings: string[]; watermark: string }
function useRaster(preset: Preset, t: Layout, page: PageSpec, single: boolean, watermark: string) {
  const [source, setSource] = useState<Raster>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    const timer = setTimeout(() => {
      async function load() {
        const { bytes, problems } = await previewBytes(preset, t, page, single, watermark)
        if (!active) return
        const image = await pdfPreview(bytes, 1, 1260)
        if (active)
          setSource({
            key: page,
            image,
            watermark,
            warnings: [...problems]
              .sort((a, b) => Number(b.stop) - Number(a.stop))
              .map((p) => (p.block == null ? '' : 'Item ' + (p.block + 1) + ' · ') + p.message),
          })
      }
      void load()
        .catch((e) => {
          if (active) {
            setError(errorText(e))
            setSource(undefined)
          }
        })
        .finally(() => {
          if (active) setBusy(false)
        })
    }, 165)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [preset, t, page, single, watermark])
  return { source, error, busy }
}
type Drag = { id: number; startX: number; startY: number; original: Block; current: Block; resize: boolean }
export type Editing = { index: number; choose: (i: number) => void; change: (t: Layout) => void }
function Handles({ t, page, edit, snap }: { t: Layout; page: PageSpec; edit: Editing; snap: boolean }) {
  const bounds = pageMM(t.kind, t.landscape)
  const host = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag>()
  const { index, choose, change } = edit
  function commit(i: number, b: Block) {
    change({ ...t, blocks: t.blocks.map((v, n) => (n === i ? b : v)) })
  }
  function dragged(e: PointerEvent<HTMLButtonElement>, d: Drag) {
    const rect = host.current!.getBoundingClientRect()
    const dx = ((e.clientX - d.startX) * bounds.w) / rect.width,
      dy = ((e.clientY - d.startY) * bounds.h) / rect.height
    if (Math.abs(dx) + Math.abs(dy) < 0.15) return d.original
    const { x, y, w, h } = d.original
    return position(
      t,
      d.original,
      d.resize ? { w: w + dx, h: h + dy } : { x: x + dx, y: y + dy },
      snap && !e.altKey
    )
  }
  return (
    <div
      ref={host}
      className={'amds-handles' + (snap ? ' snapping' : '')}
      style={{
        backgroundSize: (100 * 10) / bounds.w + '% ' + (100 * 10) / bounds.h + '%',
      }}
    >
      {t.blocks.map((b, i) => {
        const active = drag?.id === i
        const { x, y, w, h } = active ? drag.current : b
        const visible = shown(b, page.panels[0].row.values)
        if (!visible && i !== index) return null
        return (
          <button
            key={i}
            type="button"
            aria-label={'Position item ' + (i + 1) + ' · ' + itemTitle(b)}
            aria-pressed={index === i}
            className={
              'amds-handle' +
              (active ? ' moving' : '') +
              (visible ? '' : ' hidden-item') +
              (b.type === 'shape' && (b.shape === 'outline' || b.w * b.h > bounds.w * bounds.h * 0.35)
                ? ' decoration'
                : '')
            }
            style={{
              left: (100 * x) / bounds.w + '%',
              top: (100 * y) / bounds.h + '%',
              width: (100 * w) / bounds.w + '%',
              height: (100 * h) / bounds.h + '%',
            }}
            onClick={() => choose(i)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
              e.preventDefault()
              const n = e.shiftKey ? 5 : e.ctrlKey ? 0.1 : 1
              const dx = e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0,
                dy = e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0
              choose(i)
              commit(i, position(t, b, e.altKey ? { w: w + dx, h: h + dy } : { x: x + dx, y: y + dy }))
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.preventDefault()
              e.currentTarget.setPointerCapture(e.pointerId)
              e.currentTarget.focus({ preventScroll: true })
              choose(i)
              setDrag({
                id: i,
                resize: e.target !== e.currentTarget,
                startX: e.clientX,
                startY: e.clientY,
                original: b,
                current: b,
              })
            }}
            onPointerMove={(e) => {
              if (active) setDrag({ ...drag, current: dragged(e, drag) })
            }}
            onPointerUp={(e) => {
              if (active) {
                const next = dragged(e, drag)
                if (next !== drag.original) commit(i, next)
              }
              setDrag(undefined)
            }}
            onPointerCancel={() => setDrag(undefined)}
          >
            {index === i && <span aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}

export function Canvas({
  preset,
  t,
  page,
  edit,
  watermark = '',
  stale = false,
}: {
  preset: Preset
  t: Layout
  page: PageSpec
  edit?: Editing
  watermark?: string
  stale?: boolean
}) {
  const [zoom, setZoom] = useState(1)
  const [snap, setSnap] = useState(false)
  const [modal, setModal] = useState(false)
  const { source, error, busy } = useRaster(preset, t, page, !!edit, watermark)
  const w = edit ? pageMM(t.kind, t.landscape) : pageMM('report', t.landscape)
  // Moving between recipients must immediately clear the previous pupil's page.
  const safe = source?.key === page && source.watermark === watermark ? source : undefined
  const hidden = edit && !shown(t.blocks[edit.index], page.panels[0].row.values)
  const canOpen = safe && !busy && !error
  return (
    <div className="amds-preview">
      <div className="amds-matTools">
        <span>{edit && t.kind === 'labels' ? 'Label' : t.landscape ? 'A4 landscape' : 'A4 portrait'}</span>
        {busy && <LoaderCircle className="spin" size={14} aria-label="Preparing PDF preview" />}
        <span className="grow" />
        {edit && (
          <button
            type="button"
            className="icon-btn"
            title="Show a 10 mm grid and snap every 2 mm"
            aria-label="Grid and snap"
            aria-pressed={snap}
            onClick={() => setSnap(!snap)}
          >
            <Grid2X2 />
          </button>
        )}
        <button
          className="icon-btn"
          aria-label="Zoom out"
          disabled={zoom <= 1}
          onClick={() => setZoom(zoom - 0.25)}
        >
          <ZoomOut />
        </button>
        <button title="Fit page" aria-label="Fit page" onClick={() => setZoom(1)}>
          {zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%'}
        </button>
        <button
          className="icon-btn"
          aria-label="Zoom in"
          disabled={zoom >= 3}
          onClick={() => setZoom(zoom + 0.25)}
        >
          <ZoomIn />
        </button>
        <button
          className="icon-btn"
          aria-label="Enlarge studio preview"
          disabled={!canOpen}
          onClick={() => setModal(true)}
        >
          <Expand />
        </button>
      </div>
      <div className="amds-surface">
        <div
          className="amds-page"
          aria-busy={busy}
          style={{
            aspectRatio: w.w + '/' + w.h,
            width: 'min(' + zoom * 100 + '%, ' + ((zoom * w.w) / w.h) * 78 + 'vh)',
          }}
        >
          {safe ? (
            <img src={safe.image} draggable={false} alt="Document print preview" />
          ) : (
            <small>{error ? 'Preview unavailable' : 'Preparing preview…'}</small>
          )}
          {edit && <Handles t={t} edit={edit} snap={snap} page={page} />}
        </div>
      </div>
      <div className="amds-canvasNote" role="status">
        {error ? (
          <span className="error">{error}</span>
        ) : hidden ? (
          'This item is hidden by its visibility rule on the selected page.'
        ) : stale ? (
          'Updating page…'
        ) : safe?.warnings.length ? (
          <details>
            <summary>
              {safe.warnings[0]}
              {safe.warnings.length > 1 ? ' (+' + (safe.warnings.length - 1) + ')' : ''}
            </summary>
            {safe.warnings.slice(1).map((v, n) => (
              <div key={n}>{v}</div>
            ))}
          </details>
        ) : edit ? (
          'Drag an item to move it. Drag the square to resize.'
        ) : (
          'The PDF uses these page dimensions.'
        )}
      </div>
      {modal && (
        <Modal title="Print preview" width={1070} onClose={() => setModal(false)}>
          {canOpen ? (
            <img className="amds-large" src={safe.image} alt="Enlarged studio print preview" />
          ) : (
            <p>Preparing preview…</p>
          )}
        </Modal>
      )}
    </div>
  )
}

export function PageSelector({
  pages,
  page,
  select,
}: {
  pages: PageSpec[]
  page: number
  select: (n: number) => void
}) {
  const [query, setQuery] = useState('')
  const labels = useMemo(
    () =>
      pages.map((p, i) => {
        if (p.divider) return i + 1 + ' · ' + p.group + ' · Divider'
        if (p.panels[0]?.table) return i + 1 + ' · ' + p.group + ' · ' + p.panels[0].table[0]?.label
        return i + 1 + ' · ' + p.panels[0]?.row.label
      }),
    [pages]
  )
  const subset = useMemo(() => {
    const q = query.trim().toLowerCase()
    return labels.flatMap((name, i) => {
      if (!q && pages.length > 300 && Math.abs(page - i) > 100 && i !== 0 && i !== pages.length - 1) return []
      if (
        q &&
        i !== page &&
        !name.toLowerCase().includes(q) &&
        !pages[i].panels.some(
          (p) =>
            p.row.label.toLowerCase().includes(q) || p.table?.some((r) => r.label.toLowerCase().includes(q))
        )
      )
        return []
      return [{ name, i }]
    })
  }, [labels, query, page, pages])
  const displayed = subset.slice(0, 300)
  if (!displayed.some((v) => v.i === page) && labels[page]) displayed.push({ i: page, name: labels[page] })
  return (
    <div className="amds-pageChoice">
      {pages.length > 12 && (
        <label className="amds-search">
          <Search size={14} />
          <input
            type="search"
            className="input"
            aria-label="Find preview page"
            value={query}
            placeholder="Find a page"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="row gap4 grow">
        <button
          className="icon-btn"
          aria-label="Previous document"
          onClick={() => select(page - 1)}
          disabled={page <= 0}
        >
          <ChevronLeft />
        </button>
        <select
          className="input grow"
          value={page}
          aria-label="Preview document"
          onChange={(e) => select(+e.target.value)}
        >
          {displayed.map((v) => (
            <option key={v.i} value={v.i}>
              {v.name}
            </option>
          ))}
        </select>
        <button
          className="icon-btn"
          aria-label="Next document"
          disabled={page >= pages.length - 1}
          onClick={() => select(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}

/** Keep previews bounded. A large batch needs just a few representative pages. */
export function GalleryPage({
  preset,
  t,
  page,
  label,
  onClick,
}: {
  preset: Preset
  t: Layout
  page: PageSpec
  label: string
  onClick: () => void
}) {
  const [image, setImage] = useState('')
  useEffect(() => {
    let active = true
    setImage('')
    void previewBytes(preset, t, page, false, 'PRIVATE PREVIEW')
      .then(({ bytes }) => (active ? pdfPreview(bytes, 1, 330) : ''))
      .then((url) => {
        if (active) setImage(url)
      })
      .catch(() => {
        if (active) setImage('')
      })
    return () => {
      active = false
    }
  }, [page, preset, t])
  return (
    <button className="amds-thumb" onClick={onClick}>
      {image ? <img src={image} alt="" /> : <span>Preview</span>}
      <span>{label}</span>
    </button>
  )
}
