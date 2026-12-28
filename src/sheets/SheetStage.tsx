import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Expand, Grid3X3, Magnet, Minus, Plus } from 'lucide-react'
import type { Box, Paper } from '../core/types'
import { plan, type PagePlan } from '../scan/layout'
import { errorText } from '../ui/common'
import { pageFrame } from './geometry'
import { clamp, moveTo, protectedZone, zones, type Part, type Zone } from './edit'

type Props = {
  paper: Paper
  view: PagePlan
  image: string
  part: Part
  enabled: boolean
  locked: boolean
  choose: (item: Part) => void
  replace: (paper: Paper) => void
  problem: (text: string) => void
}

type Tracking = { zone: Zone; x: number; y: number; px: number; pointer: number }
type Ghost = { box: Box; error?: string }
const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
function position(box: Box, frame: ReturnType<typeof pageFrame>): CSSProperties {
  const { x, y, width, height, scale } = frame
  return {
    left: ((x + box.x * scale) * 100) / width + '%',
    top: ((y + box.y * scale) * 100) / height + '%',
    width: (box.w * scale * 100) / width + '%',
    height: (box.h * scale * 100) / height + '%',
  }
}

/** The preview is rendered from the same PDF that is saved. The button
 * overlays are only controls. They never alter pixels sent to the scanner. */
export function SheetStage({ paper, view, image, part, choose, replace, problem, enabled, locked }: Props) {
  const frame = pageFrame(paper.sheet)
  const all = useMemo(() => zones(paper, view), [paper, view])
  const [snap, setSnap] = useState(true)
  const [guides, setGuides] = useState(true)
  const [zoom, setZoom] = useState(100)
  const [available, resize] = useState({ w: 480, h: 650 })
  const canvas = useRef<HTMLDivElement>(null)
  const paperRef = useRef<HTMLDivElement>(null)
  const track = useRef<Tracking | undefined>(undefined)
  const [ghost, setGhost] = useState<Ghost>()
  const selected = all.find((z) => z.key === part)
  const canMove = (z: Zone) => enabled && z.move !== 'none' && (!locked || !protectedZone(z.key))
  const viewport = Math.max(200, Math.min(available.w - 38, ((available.h - 36) * frame.w) / frame.h))
  const width = (viewport * zoom) / 100
  useEffect(() => {
    const el = canvas.current!
    const observer = new ResizeObserver(([entry]) =>
      resize({ w: entry.contentRect.width, h: entry.contentRect.height })
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  function start(e: PointerEvent<HTMLButtonElement>, zone: Zone) {
    if (!enabled || !e.isPrimary || e.button !== 0) return
    choose(zone.key)
    if (!canMove(zone)) return
    const px = (paperRef.current!.getBoundingClientRect().width * frame.scale) / frame.width
    track.current = { zone, px, x: e.clientX, y: e.clientY, pointer: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function stop() {
    track.current = undefined
    setGhost(undefined)
  }
  function move(zone: Zone, dx: number, dy: number, commit: boolean, keyboard = false) {
    const next = moveTo(paper, view, zone, dx, dy, keyboard)
    try {
      const nextView = plan(next)
      if (commit) {
        if (next !== paper) replace(next)
      } else {
        const target = zones(next, nextView).find((z) => z.key === zone.key)
        setGhost({ box: target?.box ?? zone.box })
      }
    } catch (e) {
      if (commit) problem(errorText(e))
      else setGhost({ box: { ...zone.box, x: zone.box.x + dx, y: zone.box.y + dy }, error: errorText(e) })
    }
  }
  function pointer(e: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const t = track.current
    if (!t || e.pointerId !== t.pointer) return
    if (commit) stop()
    if (!canMove(t.zone)) return
    const step = snap ? 6 : 1
    const dx = Math.round((e.clientX - t.x) / (t.px * step)) * step
    const dy = Math.round((e.clientY - t.y) / (t.px * step)) * step
    if (Math.hypot(e.clientX - t.x, e.clientY - t.y) < 4 || (!dx && !dy)) {
      setGhost(undefined)
      return
    }
    move(t.zone, dx, dy, commit)
  }
  const hint = !selected
    ? 'Select an area to edit it, or drag it to move it.'
    : !canMove(selected)
      ? 'Use the settings to edit this area.'
      : selected.move === 'order'
        ? 'Drag onto another field to reorder. Arrow keys move one place.'
        : selected.move === 'y'
          ? 'Drag up or down, or use the arrow keys to adjust the spacing.'
          : selected.move === 'x'
            ? 'Drag left or right, or use the arrow keys to align.'
            : 'Drag to move or use the arrow keys. Hold Shift for a larger step.'
  return (
    <section className="sd-stage" aria-label="Sheet canvas">
      <div className="sd-tools">
        <div className="row gap4">
          <button
            className="icon-btn"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoom <= 60}
            onClick={() => setZoom(clamp(zoom - 20, 60, 280))}
          >
            <Minus />
          </button>
          <button
            className="bare sd-scale"
            aria-label="Fit page"
            title="Fit page"
            onClick={() => setZoom(100)}
          >
            {zoom}%
          </button>
          <button
            className="icon-btn"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoom >= 280}
            onClick={() => setZoom(clamp(zoom + 20, 60, 280))}
          >
            <Plus />
          </button>
          <button
            className="icon-btn"
            aria-label="Fit width"
            title="Fit width"
            onClick={() => setZoom(clamp(Math.floor((100 * (available.w - 38)) / viewport), 60, 280))}
          >
            <Expand />
          </button>
        </div>
        <div className="row gap4">
          <button
            className="sd-tool"
            aria-label="Show design guides"
            title="Show design guides"
            aria-pressed={guides}
            onClick={() => setGuides(!guides)}
          >
            <Grid3X3 />
            <span>Guides</span>
          </button>
          <button
            className="sd-tool"
            aria-label="Snap to grid"
            title="Snap moves to the six-point grid"
            aria-pressed={snap}
            onClick={() => setSnap(!snap)}
          >
            <Magnet />
            <span>Snap</span>
          </button>
        </div>
      </div>
      <div className="sd-bed" ref={canvas}>
        <div className="sd-mat" style={{ width }}>
          <div
            className={'sd-paper' + (guides ? ' sd-guides' : '')}
            ref={paperRef}
            style={{ aspectRatio: frame.w + '/' + frame.h }}
          >
            <img draggable={false} src={image} alt={'PDF preview of ' + paper.code + ' · ' + paper.title} />
            {all.map((z) => (
              <button
                type="button"
                key={z.key}
                className={'sd-hit sd-move-' + (canMove(z) ? z.move : 'none')}
                style={position(z.box, frame)}
                aria-disabled={!enabled}
                title={z.label}
                aria-label={'Edit ' + z.label}
                aria-pressed={part === z.key}
                onClick={() => enabled && choose(z.key)}
                onPointerDown={(e) => start(e, z)}
                onPointerMove={(e) => pointer(e, false)}
                onPointerUp={(e) => pointer(e, true)}
                onPointerCancel={stop}
                onLostPointerCapture={stop}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    stop()
                    return
                  }
                  if (!Object.hasOwn(arrows, e.key)) return
                  if (!enabled) {
                    e.preventDefault()
                    return
                  }
                  if (!canMove(z)) return
                  const [x, y] = arrows[e.key]
                  const step = e.shiftKey ? 12 : snap ? 6 : 1
                  e.preventDefault()
                  choose(z.key)
                  move(z, x * step, y * step, true, true)
                }}
              />
            ))}
            {ghost && (
              <span
                className={'sd-ghost' + (ghost.error ? ' sd-invalid' : '')}
                style={position(ghost.box, frame)}
              />
            )}
            {!enabled && <span className="sd-stale">Previous preview</span>}
          </div>
        </div>
      </div>
      <div className="sd-foot">
        <span className="mono">
          {frame.w} × {frame.h} mm
        </span>
        <small className={ghost?.error ? 'error' : ''}>{ghost?.error ?? hint}</small>
      </div>
    </section>
  )
}
