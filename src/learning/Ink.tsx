import { useRef, useState, useEffect, type PointerEvent } from 'react'
import { useDesk } from '../ui/common'
import type { Stroke, Benchmark, Proof } from './schema'
import type { Round } from '../rounds/model'
import { fmt, mean } from './data'
type Point = [number, number]
const actions: Stroke['tool'][] = ['Pen', 'Highlight', 'Tick', 'Cross', 'Note', 'Arrow']
const keys = ['p', 'h', 't', 'x', 'n', 'a']
function location(e: PointerEvent<HTMLCanvasElement>): Point {
  const r = e.currentTarget.getBoundingClientRect()
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  return [clamp((e.clientX - r.x) / r.width), clamp((e.clientY - r.y) / r.height)]
}
export function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, ink: Stroke[]) {
  const ctx = canvas.getContext('2d')!,
    w = canvas.width,
    h = canvas.height
  ctx.drawImage(image, 0, 0, w, h)
  let counter = 0
  for (const s of ink) {
    ctx.save()
    const [[a, b]] = s.points,
      x = a * w,
      y = b * h,
      u = w * 0.013
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const color = s.private ? '#6741ac' : s.tool === 'Tick' ? '#007956' : '#c52239'
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = w * 0.0029
    ctx.beginPath()
    if (s.tool === 'Tick') {
      ctx.moveTo(x - u, y)
      ctx.lineTo(x - u * 0.2, y + u * 0.75)
      ctx.lineTo(x + u, y - u)
    } else if (s.tool === 'Cross') {
      ctx.moveTo(x - u, y - u)
      ctx.lineTo(x + u, y + u)
      ctx.moveTo(x + u, y - u)
      ctx.lineTo(x - u, y + u)
    } else if (s.tool === 'Note') {
      ctx.arc(x, y, u * 1.22, 0, 2 * Math.PI)
      ctx.fill()
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillStyle = 'white'
      ctx.font = 'bold ' + u * 1.4 + 'px sans-serif'
      ctx.fillText(String(++counter), x, y, u * 2)
    } else if (s.tool === 'Arrow') {
      const [p, q] = s.points.at(-1)!,
        dx = p * w,
        dy = q * h
      const angle = Math.atan2(dy - y, dx - x)
      ctx.moveTo(x, y)
      ctx.lineTo(dx, dy)
      for (const r of [-0.5, 0.5]) {
        ctx.moveTo(dx, dy)
        ctx.lineTo(dx - u * 1.6 * Math.cos(angle + r), dy - u * 1.6 * Math.sin(angle + r))
      }
    } else {
      if (s.tool === 'Highlight') {
        ctx.globalAlpha = 0.38
        ctx.lineWidth = w * 0.023
        ctx.strokeStyle = s.private ? '#a269ea' : '#ffbf00'
      }
      ctx.moveTo(x, y)
      ctx.lineTo(x + 0.01, y)
      for (const [u, v] of s.points) ctx.lineTo(u * w, v * h)
    }
    ctx.stroke()
    ctx.restore()
  }
}
export async function flatten(src: string, ink: Stroke[]) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  paint(
    canvas,
    image,
    ink.filter((s) => !s.private)
  )
  return canvas.toDataURL('image/jpeg', 0.92)
}
type PadProps = {
  pages: string[]
  indices: number[]
  bank: string
  ink: Stroke[]
  change: (s: Stroke[]) => void
  locked: boolean
}
export function Pad({ pages, indices, bank, ink, change, locked }: PadProps) {
  const { notify } = useDesk()
  const [pos, pick] = useState(0),
    [tool, select] = useState<Stroke['tool']>('Pen'),
    [zoom, scale] = useState(100),
    [note, edit] = useState(''),
    [hidden, staff] = useState(false),
    [redo, stash] = useState<Stroke[]>([]),
    [drawing, draft] = useState<Stroke>(),
    [image, ready] = useState<HTMLImageElement>()
  const canvas = useRef<HTMLCanvasElement>(null),
    page = indices[pos] ?? indices[0],
    source = pages[page]
  const marks = ink.filter((s) => s.page === page)
  useEffect(() => {
    let active = true
    ready(undefined)
    const img = new Image()
    img.onload = () => {
      if (active) ready(img)
    }
    img.src = source
    return () => {
      active = false
    }
  }, [source])
  useEffect(() => {
    const c = canvas.current
    if (c && image) {
      c.width = image.width
      c.height = image.height
      paint(c, image, drawing ? [...marks, drawing] : marks)
    }
  }, [image, ink, drawing, page])
  const undo = () => {
    if (!ink.length || locked) return
    stash([ink.at(-1)!, ...redo])
    change(ink.slice(0, -1))
  }
  const repeat = () => {
    if (!redo.length || locked) return
    change([...ink, redo[0]])
    stash(redo.slice(1))
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        locked ||
        e.altKey ||
        (e.target instanceof HTMLElement && e.target.closest('textarea,select,input,[contenteditable]'))
      )
        return
      const k = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') {
          e.preventDefault()
          if (e.shiftKey) repeat()
          else undo()
        }
        return
      }
      if (keys.includes(k)) {
        e.preventDefault()
        select(actions[keys.indexOf(k)])
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (!image || locked || e.button !== 0 || !e.isPrimary || drawing) return
    if (ink.length >= 500) return notify('This question already has 500 annotations.', 'error')
    if (tool === 'Note' && !note.trim())
      return notify('Enter or choose a comment before placing it.', 'error')
    e.currentTarget.setPointerCapture(e.pointerId)
    draft({ tool, page, text: tool === 'Note' ? note.trim() : '', points: [location(e)], private: hidden })
  }
  function move(e: PointerEvent<HTMLCanvasElement>, end = false) {
    if (!drawing || !e.isPrimary) return
    const s = { ...drawing }
    if (['Arrow', 'Pen', 'Highlight'].includes(s.tool)) s.points = [...s.points.slice(0, 1999), location(e)]
    if (end) {
      change([...ink, s])
      draft(undefined)
      stash([])
    } else draft(s)
  }
  return (
    <div className="lrbox inspad">
      <div className="lrbar">
        <label>
          Page
          <select value={pos} onChange={(e) => pick(+e.target.value)}>
            {indices.map((n, i) => (
              <option key={n} value={i}>
                {n + 1}
              </option>
            ))}
          </select>
        </label>
        <label>
          Zoom
          <input type="range" value={zoom} min="70" max="260" onChange={(e) => scale(+e.target.value)} />
        </label>
      </div>
      {!locked && (
        <>
          <div className="lrbar">
            {actions.map((a, i) => (
              <button
                key={a}
                className={'btn small ' + (tool === a ? 'primary' : '')}
                aria-pressed={tool === a}
                onClick={() => select(a)}
              >
                {a} · {keys[i].toUpperCase()}
              </button>
            ))}
            <button className="btn small" disabled={!ink.length} onClick={undo}>
              Undo
            </button>
            <button className="btn small" disabled={!redo.length} onClick={repeat}>
              Redo
            </button>
          </div>
          {tool === 'Note' && (
            <>
              <select
                aria-label="Comment stamp"
                value=""
                onChange={(e) => edit(e.target.value.slice(0, 320))}
              >
                <option value="">Choose a comment or symbol…</option>
                {[
                  ...bank.split('\n'),
                  '⇒ Justify this implication',
                  '≠ Check this equality',
                  '∴ State your conclusion',
                  '∀ Does this hold for every case?',
                  '∃ Give an example',
                  '√ Check the sign',
                ]
                  .filter(Boolean)
                  .map((t, i) => (
                    <option key={i}>{t}</option>
                  ))}
              </select>
              <label>
                Line comment
                <textarea maxLength={320} rows={2} value={note} onChange={(e) => edit(e.target.value)} />
              </label>
            </>
          )}
          <div className="lrbar">
            <label>
              <input type="checkbox" checked={hidden} onChange={(e) => staff(e.target.checked)} />
              Staff only · purple
            </label>
            <small>
              {hidden ? 'Hidden from returned work' : 'Visible on returned work'} · Save with mark
            </small>
          </div>
        </>
      )}
      <div className="lrviewer">
        <canvas
          ref={canvas}
          aria-label="Annotate proof page"
          style={{
            width: zoom + '%',
            maxWidth: 'none',
            touchAction: locked ? 'auto' : 'none',
            cursor: locked ? 'default' : 'crosshair',
          }}
          onPointerDown={start}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onPointerCancel={() => draft(undefined)}
        />
      </div>
      {marks
        .filter((s) => s.tool === 'Note')
        .map((s, i) => (
          <div key={i}>
            <b>
              {i + 1} · {s.private ? 'Staff' : 'Pupil'}
            </b>{' '}
            {s.text}
          </div>
        ))}
      {!locked && (
        <small>
          Use the letter on a tool or Ctrl+Z to undo. Drag on the scan to draw. Click to place a comment or
          tick.
        </small>
      )}
    </div>
  )
}
type StandardProps = {
  r: Round
  p: Proof
  save: (proof: Proof) => void
  idx: number
  pages: string[]
  routes: number[][]
}
export function Standards({ r, p, save, idx, pages, routes }: StandardProps) {
  const [create, mode] = useState(false),
    [chosen, select] = useState(''),
    [page, pick] = useState(-1),
    [crop, preview] = useState(''),
    [attempt, reveal] = useState<number>(),
    [stats, show] = useState(false)
  const [box, region] = useState([5, 16, 95, 94])
  const { notify } = useDesk(),
    locked = !!r.confirmedAt
  const standards = p.standards ?? [],
    test = standards.find((s) => s.id === chosen) ?? standards[0]
  const valid = pages.map((_, i) => i).filter((i) => routes[i]?.includes(idx + 1))
  const n = valid.includes(page) ? page : valid[0]
  const image = pages[n]
  useEffect(() => {
    let active = true
    preview('')
    if (!create || !image) return
    const img = new Image()
    img.onload = () => {
      if (!active) return
      const [left, top, right, bottom] = box
      if (right <= left || bottom <= top) return
      const width = ((right - left) * img.width) / 100,
        height = ((bottom - top) * img.height) / 100
      const c = document.createElement('canvas'),
        ratio = Math.min(1, 1150 / width, 1650 / height)
      c.width = width * ratio
      c.height = height * ratio
      if (c.width < 10 || c.height < 10) return
      c.getContext('2d')!.drawImage(
        img,
        (left * img.width) / 100,
        (top * img.height) / 100,
        width,
        height,
        0,
        0,
        c.width,
        c.height
      )
      preview(c.toDataURL('image/jpeg', 0.82))
    }
    img.src = image
    return () => {
      active = false
    }
  }, [create, image, box])
  return (
    <div className="lrbox">
      <h2>Marker standardisation</h2>
      <p>
        Use anonymous extracts to practise applying an agreed standard. Attempts never change a competitor’s
        mark.
      </p>
      <div className="lrbar">
        <button
          className={'btn ' + (!create ? 'primary' : '')}
          onClick={() => {
            mode(false)
            reveal(undefined)
            show(false)
          }}
        >
          Blind marking
        </button>
        {!locked && (
          <button className={'btn ' + (create ? 'primary' : '')} onClick={() => mode(true)}>
            Create example
          </button>
        )}
      </div>
      {create ? (
        <>
          <p>
            Choose the entrant and question in Mark proofs first. Crop out names, codes, marks and any other
            identifying details. Only the displayed extract is saved.
          </p>
          {image ? (
            <>
              <div className="lrbar">
                <label>
                  Page
                  <select value={n} onChange={(e) => pick(+e.target.value)}>
                    {valid.map((i) => (
                      <option value={i} key={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                {['Left', 'Top', 'Right', 'Bottom'].map((t, i) => (
                  <label key={t}>
                    {t} %
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={box[i]}
                      onChange={(e) =>
                        region(box.map((v, j) => (j === i ? Math.max(0, Math.min(100, +e.target.value)) : v)))
                      }
                    />
                  </label>
                ))}
              </div>
              {crop && <img className="inssample" alt="Anonymous extract preview" src={crop} />}
              <form
                className="lrbox"
                key={box.join('-') + '-' + n}
                onSubmit={(e) => {
                  e.preventDefault()
                  const fd = new FormData(e.currentTarget)
                  if (!crop || crop.length > 2000000 || standards.length >= 80)
                    return notify('Choose a smaller extract or remove an example.', 'error')
                  const entry: Benchmark = {
                    id: crypto.randomUUID(),
                    question: idx,
                    max: r.questions[idx].right,
                    expected: Number(fd.get('mark')),
                    rationale: String(fd.get('why')),
                    image: crop,
                    attempts: [],
                  }
                  save({ ...p, standards: [...standards, entry] })
                  mode(false)
                  select(entry.id)
                  show(false)
                  reveal(undefined)
                }}
              >
                <label>
                  Agreed Q{idx + 1} score
                  <input name="mark" type="number" required min={0} step="any" max={r.questions[idx].right} />
                </label>
                <label>
                  Reason for the score
                  <textarea name="why" required maxLength={2500} />
                </label>
                <label>
                  <input required type="checkbox" />I checked the crop and explanation for identifying
                  information.
                </label>
                <button disabled={!crop} className="btn primary">
                  Save anonymous example
                </button>
              </form>
            </>
          ) : (
            <p>No assigned page for this question. Select a scanned response in Mark proofs first.</p>
          )}
        </>
      ) : test ? (
        <>
          <div className="lrbar">
            <select
              aria-label="Anonymous example"
              value={test.id}
              onChange={(e) => {
                select(e.target.value)
                reveal(undefined)
                show(false)
              }}
            >
              {standards.map((s, i) => (
                <option value={s.id} key={s.id}>
                  Example {i + 1} · Q{s.question + 1} / {s.max}
                </option>
              ))}
            </select>
            <button className="btn" onClick={() => show(!stats)}>
              {stats ? 'Hide comparison' : 'Review consistency'}
            </button>
            {!locked && (
              <button
                className="btn"
                onClick={() => {
                  if (window.confirm('Remove this example and its calibration marks?')) {
                    save({ ...p, standards: standards.filter((s) => s.id !== test.id) })
                    reveal(undefined)
                  }
                }}
              >
                Remove example
              </button>
            )}
          </div>
          <img className="inssample" alt="Anonymous proof extract" src={test.image} />
          {attempt === undefined && !locked && !stats ? (
            <form
              key={test.id}
              className="lrbar"
              onSubmit={(e) => {
                e.preventDefault()
                const fd = new FormData(e.currentTarget),
                  mark = Number(fd.get('mark')),
                  marker = String(fd.get('marker')).trim()
                if (!marker || test.attempts.length >= 500)
                  return notify('Check the initials and number of attempts.', 'error')
                const a = { marker, mark, at: new Date().toISOString() }
                save({
                  ...p,
                  standards: standards.map((s) => (s === test ? { ...s, attempts: [...s.attempts, a] } : s)),
                })
                reveal(mark)
              }}
            >
              <label>
                Initials
                <input required maxLength={40} name="marker" />
              </label>
              <label>
                Your mark
                <input name="mark" type="number" step="any" min={0} max={test.max} required />
              </label>
              <button className="btn primary">Submit and compare</button>
            </form>
          ) : (
            <>
              <b>
                Agreed mark {test.expected} / {test.max}
                {attempt !== undefined
                  ? ' · Your mark ' + attempt + ' · Difference ' + fmt(attempt - test.expected)
                  : ''}
              </b>
              <p>{test.rationale}</p>
              {stats && (
                <>
                  <b>
                    {test.attempts.length} attempts · Mean absolute difference{' '}
                    {fmt(mean(test.attempts.map((a) => Math.abs(a.mark - test.expected))))}
                  </b>
                  {test.attempts.map((a, i) => (
                    <span key={i}>
                      {a.at.slice(0, 10)} · {a.marker} · {a.mark} / {test.max} ·{' '}
                      {a.mark === test.expected ? 'Agreed' : 'Review'}
                    </span>
                  ))}
                </>
              )}
              <button
                className="btn"
                onClick={() => {
                  reveal(undefined)
                  show(false)
                }}
              >
                Hide scores
              </button>
            </>
          )}
        </>
      ) : (
        <p>Create an example from a scanned proof to start.</p>
      )}
    </div>
  )
}
