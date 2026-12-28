import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Contrast, Layers, Focus, Maximize, Minus, Plus } from 'lucide-react'
import type { Box, Script } from '../core/types'
import { Crop } from '../names/Crop'
import { Modal } from '../ui/common'
import './inspector.css'

type View = { scale: number; x: number; y: number }
const fit: View = { scale: 1, x: 0.5, y: 0 }
const zoom = (value: number) => Math.min(5, Math.max(1, value))

/** All adjustments are local to this view of the original scan. Zooming
 * keeps the centre of the viewed region in place. */
export function ScanInspector({
  script,
  area,
  caption,
  detail,
  close,
  overlay,
  initialOverlay = false,
  initialContrast = false,
  showKey = false,
  cropOnly = false,
}: {
  script: Script
  area?: Box
  caption?: string
  detail: boolean
  close: () => void
  overlay?: ReactNode
  cropOnly?: boolean
  showKey?: boolean
  initialOverlay?: boolean
  initialContrast?: boolean
}) {
  const target = area &&
    !cropOnly && { x: area.x + area.w / 2, y: area.y + area.h / 2, scale: zoom(0.9 / area.w) }
  const [view, setView] = useState(detail && target ? target : fit)
  const [contrast, setContrast] = useState(initialContrast)
  const [marks, setMarks] = useState(initialOverlay)
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number }>(undefined)
  function centre() {
    const el = frame.current
    if (el)
      el.scrollTo(
        el.scrollWidth * view.x - el.clientWidth / 2,
        el.scrollHeight * view.y - el.clientHeight / 2
      )
  }
  useLayoutEffect(() => {
    centre()
  }, [view])
  function adjust(by: number) {
    const el = frame.current
    if (!el) return
    setView({
      scale: zoom(view.scale + by),
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    })
  }
  return (
    <Modal title={(cropOnly ? caption : 'Scan') + ' · page ' + script.page} width={1100} onClose={close}>
      <div className="stack tight">
        <div className="split wrap inspector-toolbar">
          <div className="row gap4">
            <button
              type="button"
              className="icon-btn"
              disabled={view.scale <= 1}
              onClick={() => adjust(-0.5)}
              aria-label="Zoom out"
              title="Zoom out"
            >
              <Minus />
            </button>
            <b aria-live="polite">{Math.round(view.scale * 100)}%</b>
            <button
              type="button"
              className="icon-btn"
              disabled={view.scale >= 5}
              onClick={() => adjust(0.5)}
              aria-label="Zoom in"
              title="Zoom in"
            >
              <Plus />
            </button>
            <button type="button" className="btn small" onClick={() => setView({ ...fit })}>
              <Maximize />
              Fit width
            </button>
          </div>
          <div className="actions">
            {overlay && !cropOnly && (
              <button
                type="button"
                className="btn small"
                aria-pressed={marks}
                onClick={() => setMarks(!marks)}
              >
                <Layers />
                Overlay
              </button>
            )}
            {target && (
              <button type="button" className="btn small" onClick={() => setView({ ...target })}>
                <Focus />
                Centre on {caption}
              </button>
            )}
            <button
              type="button"
              className="btn small"
              aria-pressed={contrast}
              onClick={() => setContrast(!contrast)}
            >
              <Contrast />
              High contrast
            </button>
          </div>
        </div>
        <div
          className={'inspector-frame' + (cropOnly ? ' rv-only' : '')}
          tabIndex={0}
          role="region"
          aria-label="Scan view. Drag or use arrow keys to pan."
          ref={frame}
          onPointerDown={(e) => {
            if (e.button !== 0 || e.target === e.currentTarget) return
            const el = e.currentTarget
            drag.current = { x: el.scrollLeft + e.clientX, y: el.scrollTop + e.clientY }
            el.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
              e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY)
          }}
          onLostPointerCapture={() => {
            drag.current = undefined
          }}
        >
          <div style={{ width: view.scale * 100 + '%', position: 'relative' }}>
            {cropOnly && area ? (
              <div className={contrast ? 'high-contrast' : ''}>
                <Crop area={area} image={script.image} />
              </div>
            ) : (
              <img
                className={'full-sheet' + (contrast ? ' high-contrast' : '')}
                alt="Full scan"
                src={script.image}
                draggable={false}
                style={{ width: '100%' }}
                onLoad={centre}
              />
            )}
            {marks && !cropOnly && overlay}
          </div>
        </div>
        <div className="split wrap">
          <small>Drag or use arrow keys to move around the scan.</small>
          <small>
            {cropOnly
              ? 'Only this response is shown. Use Script view to open the full scan.'
              : marks && overlay
                ? showKey
                  ? '✓ Full · ~ Partial · × Wrong · ? Check · Dashed circles indicate the key.'
                  : 'Circles show current entries. Amber rows need checking.'
                : 'These settings affect the preview only.'}
          </small>
        </div>
      </div>
    </Modal>
  )
}
