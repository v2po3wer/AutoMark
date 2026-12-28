import { ChevronLeft, ChevronRight, Expand, LoaderCircle, X } from 'lucide-react'
import { PDFDocument } from 'pdf-lib'
import { useEffect, useRef, useState } from 'react'
import type { Preset, Result } from '../core/types'
import { pdfPreview } from '../core/render'
import { renderBundle } from './index'
import { layerBounds } from './awards'
import { clamp } from './artwork'
import type { Kind, Template } from './design'

type EditorState = {
  template: Template
  index: number
  setIndex: (idx: number) => void
  apply: (next: Template) => void
}

function Handles({ template, index, setIndex, apply }: EditorState) {
  const box = useRef<HTMLDivElement>(null)
  type Drag = {
    i: number
    startX: number
    startY: number
    originX: number
    originY: number
    x: number
    y: number
  }
  const [drag, setDrag] = useState<Drag>()
  const patch = (i: number, x: number, y: number) => {
    const layers = template.layers.map((l, n) => (n === i ? { ...l, x, y } : l))
    apply({ ...template, layers })
  }
  return (
    <div ref={box} className="pd-handles">
      {template.layers.map((layer, i) => {
        const b = layerBounds(layer, template.landscape)
        const active = drag?.i === i
        return (
          <button
            type="button"
            key={i}
            aria-label={'Move text ' + (i + 1) + ' · ' + layer.text}
            className={'pd-handle' + (index === i ? ' selected' : '') + (active ? ' dragging' : '')}
            style={{
              left: (active ? drag.x : b.x) + '%',
              top: (active ? drag.y : b.y) - b.height / 2 + '%',
              width: b.width + '%',
              height: b.height + '%',
            }}
            onFocus={() => setIndex(i)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
              e.preventDefault()
              const step = e.shiftKey ? 1 : 0.1
              const x = clamp(
                b.x + step * ((e.key === 'ArrowRight' ? 1 : 0) - (e.key === 'ArrowLeft' ? 1 : 0)),
                0,
                100 - b.width
              )
              const y = clamp(
                b.y + step * ((e.key === 'ArrowDown' ? 1 : 0) - (e.key === 'ArrowUp' ? 1 : 0)),
                b.height / 2,
                100 - b.height / 2
              )
              patch(i, x, y)
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              setIndex(i)
              setDrag({ i, startX: e.clientX, startY: e.clientY, originX: b.x, originY: b.y, x: b.x, y: b.y })
            }}
            onPointerMove={(e) => {
              if (!active || !box.current) return
              const { width, height } = box.current.getBoundingClientRect()
              const x = clamp(drag.originX + (100 * (e.clientX - drag.startX)) / width, 0, 100 - b.width)
              const y = clamp(
                drag.originY + (100 * (e.clientY - drag.startY)) / height,
                b.height / 2,
                100 - b.height / 2
              )
              setDrag({ ...drag, x, y })
            }}
            onPointerUp={() => {
              if (active && (drag.x !== drag.originX || drag.y !== drag.originY)) patch(i, drag.x, drag.y)
              setDrag(undefined)
            }}
            onPointerCancel={() => setDrag(undefined)}
          >
            <span>{i + 1}</span>
          </button>
        )
      })}
    </div>
  )
}

type PreviewProps = {
  preset: Preset
  sample: Result
  allResults: Result[]
  kind: Kind
  edit?: EditorState
  selectPupil: (id: string) => void
  pupils: Result[]
  simulated: boolean
  missing: string
}

export function Preview({
  preset,
  sample,
  allResults,
  kind,
  edit,
  selectPupil,
  pupils,
  simulated,
  missing,
}: PreviewProps) {
  const [busy, setBusy] = useState(true)
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [total, setTotal] = useState(1)
  const [page, setPage] = useState(1)
  const dialog = useRef<HTMLDialogElement>(null)
  const scope = edit?.template.scope
  // Debounce keystrokes. Keep the generation and rasterisation under one
  // cancellation guard so a slow previous pupil cannot replace the preview.
  useEffect(() => {
    let cancelled = false
    setBusy(true)
    setError('')
    const handle = setTimeout(() => {
      void (async () => {
        try {
          const bytes = await renderBundle(preset, [sample], allResults, [kind])
          if (cancelled) return
          const count = kind === 'report' ? (await PDFDocument.load(bytes)).getPageCount() : 1
          if (cancelled) return
          const selected = Math.min(count, page)
          setTotal(count)
          if (selected !== page) {
            setPage(selected)
            return
          }
          const url = await pdfPreview(bytes, selected, 1440)
          if (!cancelled) {
            setSource(url)
            setBusy(false)
          }
        } catch (e) {
          if (!cancelled) {
            setError((e as Error).message)
            setBusy(false)
            setSource('')
            setTotal(1)
          }
        }
      })()
    }, 185)
    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [preset, sample, allResults, kind, page])
  useEffect(() => {
    setSource('')
    setPage(1)
  }, [kind, scope, sample.script.id])
  const landscape = edit ? edit.template.landscape : kind === 'certificate'
  const pages =
    total > 1 ? (
      <div className="pd-tools pd-count">
        <button
          className="pd-icon"
          type="button"
          aria-label="Previous preview page"
          disabled={busy || page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        <span>
          Page {page} of {total}
        </span>
        <button
          className="pd-icon"
          type="button"
          aria-label="Next preview page"
          disabled={busy || page >= total}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    ) : null
  return (
    <div className="pd-preview">
      <div className="pd-sticky">
        <div className="pd-preview-header">
          <span className="pd-kicker">Preview</span>
          {pupils.length > 1 ? (
            <select
              aria-label="Preview pupil"
              value={sample.script.id}
              onChange={(e) => selectPupil(e.currentTarget.value)}
            >
              {pupils.map((r) => (
                <option key={r.script.id} value={r.script.id}>
                  {r.student} · {r.paper.code}
                </option>
              ))}
            </select>
          ) : (
            <strong>{sample.student}</strong>
          )}
          {busy && <LoaderCircle className="pd-spin" aria-label="Updating page" size={17} />}
          <button
            type="button"
            className="pd-icon"
            aria-label="Enlarge preview"
            disabled={!source || busy}
            title="Enlarge preview"
            onClick={() => dialog.current?.showModal()}
          >
            <Expand size={16} />
          </button>
        </div>
        {simulated && (
          <div className="pd-notice">This design uses a sample assignment. It won’t change results.</div>
        )}
        {missing && (
          <div className="pd-alert" role="alert">
            {missing} is unavailable on this paper. It will print as a blank.
          </div>
        )}
        <div className="pd-mat">
          {error ? (
            <div className="pd-alert" role="alert">
              {error}
            </div>
          ) : (
            <div className={'pd-page' + (landscape ? ' landscape' : '')} aria-busy={busy}>
              {source ? (
                <img alt="Print preview" src={source} draggable={false} />
              ) : (
                <div className="pd-preparing">Preparing page…</div>
              )}
              {source && edit && <Handles {...edit} />}
            </div>
          )}
        </div>
        <div className="pd-captions">
          <span>A4 {landscape ? 'landscape' : 'portrait'}</span>
          {pages}
        </div>
      </div>
      <dialog ref={dialog} className="pd-zoom" aria-label="Enlarged print preview">
        <div className="pd-zoom-header">
          <strong>Print preview</strong>
          {pages}
          <button
            type="button"
            className="pd-icon"
            aria-label="Close preview"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        {source && <img alt="Enlarged print preview" src={source} />}
      </dialog>
    </div>
  )
}
