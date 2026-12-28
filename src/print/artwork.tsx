import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FileImage, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { loadUrl } from '../core/io'
import { openPDF, pdfPreview } from '../core/render'
import type { FormKind, Layer, Template } from './design'
import { templateLimit } from './design'
import { inferLayers } from './forms'

async function printedPage(bytes: Uint8Array, n: number) {
  const doc = await openPDF(bytes)
  try {
    const page = await doc.getPage(n)
    const original = page.getViewport({ scale: 1 })
    const scale = 3508 / Math.max(original.width, original.height)
    if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid page size.')
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    try {
      // Disable live annotations so saved form entries are absent from all copies.
      await page.render({ canvas, viewport, background: 'white', annotationMode: 0 }).promise
      const layers = inferLayers(await page.getAnnotations(), original)
      return { url: canvas.toDataURL('image/png'), layers }
    } finally {
      page.cleanup()
      canvas.width = 0
      canvas.height = 0
    }
  } finally {
    await doc.destroy()
  }
}

const initialLayer = (
  text: string,
  y: number,
  size: number,
  font: Layer['font'] = 'serif',
  width = 70
): Layer => ({
  text,
  y,
  size,
  font,
  width,
  x: (100 - width) / 2,
  align: 'center',
  colour: '#17181C',
})

function starter(kind: FormKind): Layer[] {
  return kind === 'certificate'
    ? [initialLayer('{{name}}', 49, 33, 'italic', 62), initialLayer('{{award}}', 61, 20, 'sansBold')]
    : [
        initialLayer('{{name}}', 24, 23, 'italic'),
        initialLayer('{{date}}', 38, 14),
        initialLayer('{{time}}', 43, 14),
        initialLayer('{{venue}}', 48, 14),
      ]
}

type Imported = { bytes: Uint8Array; name: string; pages: number }

/**
 * Only the selected printed page is retained. Browser rendering removes links,
 * scripts, form actions, unrelated pages and camera metadata from the file.
 */
async function background(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  if (!img.naturalWidth || !img.naturalHeight) throw new Error('This image is empty.')
  const aspect = img.naturalWidth / img.naturalHeight
  if (aspect > 4 || aspect < 0.25) throw new Error('Choose a page with proportions closer to A4.')
  const scale = Math.min(1, 3508 / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('This image could not be prepared for print.')
  try {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    let image = canvas.toDataURL('image/png')
    if (image.length > 1_000_000) image = canvas.toDataURL('image/jpeg', 0.965)
    if (image.length > templateLimit) image = canvas.toDataURL('image/jpeg', 0.86)
    if (image.length > templateLimit)
      throw new Error('The background is too detailed. Use an image under 6 MB.')
    return { image, landscape: aspect >= 1 }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export function Artwork({
  kind,
  scope,
  template,
  apply,
  remove,
}: {
  kind: FormKind
  scope: string
  template?: Template
  apply: (v: Template) => void
  remove: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [pending, setPending] = useState<Imported>()
  const [page, setPage] = useState(1)
  const [thumb, setThumb] = useState('')
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const applyRef = useRef(apply)
  const sourceRef = useRef(template)
  useEffect(() => {
    applyRef.current = apply
    sourceRef.current = template
  }, [apply, template])
  useEffect(() => {
    if (!pending) return
    let cancelled = false
    setThumb('')
    setError('')
    const handle = setTimeout(() => {
      pdfPreview(pending.bytes, page, 380)
        .then((url) => {
          if (!cancelled) setThumb(url)
        })
        .catch((e) => {
          if (!cancelled) setError(e.message)
        })
    }, 110)
    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [pending, page])

  async function save(url: string, filename: string, layers?: Layer[]) {
    const pic = await background(url)
    if (!alive.current) return
    applyRef.current({
      kind,
      scope,
      filename: filename.slice(0, 280),
      ...pic,
      layers: sourceRef.current?.layers ?? (layers?.length ? layers : starter(kind)),
    })
    setPending(undefined)
    setConfirm(false)
  }
  async function importPage(bytes: Uint8Array, n: number, name: string) {
    const pic = await printedPage(bytes, n)
    await save(pic.url, name, pic.layers)
  }
  async function choose(file?: File) {
    if (!file) return
    setBusy(true)
    setError('')
    setConfirm(false)
    try {
      if (file.size > 36_000_000) throw new Error('Use an image or PDF smaller than 36 MB.')
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const doc = await openPDF(bytes)
        const pages = doc.numPages
        await doc.destroy()
        if (!alive.current) return
        if (!pages) throw new Error('This PDF contains no pages.')
        if (pages > 1) {
          setPage(1)
          setPending({ bytes, name: file.name, pages })
        } else await importPage(bytes, 1, file.name)
      } else if (['image/jpeg', 'image/png'].includes(file.type)) {
        await save(await loadUrl(file), file.name)
      } else throw new Error('Choose a PDF, PNG or JPEG file.')
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'Could not open this background.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  async function usePage() {
    if (!pending) return
    setBusy(true)
    setError('')
    try {
      await importPage(pending.bytes, page, pending.name + ' · p. ' + page)
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'Could not read this page.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return (
    <div className="pd-art">
      <input
        ref={ref}
        type="file"
        accept=".png,.jpg,.jpeg,.pdf"
        hidden
        onChange={(e) => {
          void choose(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      {pending ? (
        <div className="pd-picker">
          <strong>{pending.name}</strong>
          <div className="pd-thumb">
            {thumb ? (
              <img alt="Selected background" src={thumb} />
            ) : !error ? (
              <LoaderCircle className="pd-spin" size={18} />
            ) : null}
          </div>
          <div className="pd-tools">
            <button
              type="button"
              className="pd-icon"
              aria-label="Previous background page"
              disabled={busy || page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <span>Page</span>
            <input
              aria-label="Background page number"
              type="number"
              min={1}
              max={pending.pages}
              step={1}
              value={page}
              disabled={busy}
              onChange={(e) => setPage(Math.min(pending.pages, Math.max(1, Math.floor(+e.target.value))))}
            />
            <span>of {pending.pages}</span>
            <button
              type="button"
              className="pd-icon"
              aria-label="Next background page"
              disabled={busy || page >= pending.pages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="pd-row">
            <button
              type="button"
              className="pd-action"
              disabled={busy}
              onClick={() => {
                setPending(undefined)
                setError('')
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="pd-action strong"
              disabled={busy || !thumb}
              onClick={() => void usePage()}
            >
              {busy ? 'Preparing…' : 'Use page'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {template && (
            <div className="pd-filename">
              <FileImage size={16} />
              <span title={template.filename}>{template.filename}</span>
              <button
                type="button"
                className="pd-icon"
                aria-label="Remove background"
                disabled={busy}
                onClick={() => setConfirm(true)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          )}
          {confirm ? (
            <>
              <span className="pd-help">Remove this background and all its text boxes?</span>
              <div className="pd-row">
                <button type="button" className="pd-action" onClick={() => setConfirm(false)}>
                  Keep
                </button>
                <button
                  type="button"
                  className="pd-action danger"
                  onClick={() => {
                    setConfirm(false)
                    remove()
                  }}
                >
                  Remove
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="pd-action" disabled={busy} onClick={() => ref.current?.click()}>
              {busy ? <LoaderCircle size={15} className="pd-spin" /> : <Upload size={15} />}
              {busy ? 'Preparing…' : template ? 'Replace background' : 'Upload background'}
            </button>
          )}
          {!template && (
            <span className="pd-help">
              Use a PDF page, PNG or JPEG. Recognised form fields become movable text boxes.
            </span>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="pd-alert">
          {error}
        </div>
      )}
    </div>
  )
}

export const fontLabels: Record<Layer['font'], string> = {
  serif: 'Serif',
  serifBold: 'Serif bold',
  italic: 'Serif italic',
  sans: 'Sans',
  sansBold: 'Sans bold',
}

export function clamp(n: number, min: number, max: number) {
  return Math.round(Math.max(min, Math.min(max, n)) * 10) / 10
}

export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  change,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  change: (n: number) => void
}) {
  const [typed, setTyped] = useState<string>()
  return (
    <label className="pd-label">
      {label}
      <input
        type="number"
        value={typed ?? value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const s = e.currentTarget.value
          setTyped(s)
          if (s !== '' && Number.isFinite(+s) && +s >= min && +s <= max) change(clamp(+s, min, max))
        }}
        onBlur={() => {
          if (typed !== undefined && typed !== '' && Number.isFinite(+typed)) change(clamp(+typed, min, max))
          setTyped(undefined)
        }}
      />
    </label>
  )
}

export function ColourField({
  value,
  change,
  label = 'Accent colour',
}: {
  value: string
  change: (v: string) => void
  label?: string
}) {
  return (
    <label className="pd-colour">
      {label}
      <span>{value.toUpperCase()}</span>
      <input type="color" value={value} onChange={(e) => change(e.currentTarget.value)} />
    </label>
  )
}

export function Layers({
  template,
  index,
  setIndex,
  change,
  values,
}: {
  template: Template
  index: number
  setIndex: (n: number) => void
  change: (t: Template) => void
  values: Record<string, string>
}) {
  const input = useRef<HTMLInputElement>(null)
  const current = template.layers[index]
  const update = (patch: Partial<Layer>) =>
    change({ ...template, layers: template.layers.map((l, i) => (i === index ? { ...l, ...patch } : l)) })
  return (
    <>
      <div className="pd-section">
        <div className="pd-heading">
          <strong>Text boxes</strong>
          <button
            type="button"
            className="pd-link"
            disabled={template.layers.length >= 32}
            onClick={() => {
              const next = initialLayer('{{score}}', Math.min(96, current.y + 7), 16)
              change({ ...template, layers: [...template.layers, next] })
              setIndex(template.layers.length)
            }}
          >
            + Add text
          </button>
        </div>
        <div className="pd-tools">
          <select
            aria-label="Active text box"
            value={index}
            onChange={(e) => setIndex(+e.currentTarget.value)}
          >
            {template.layers.map((box, i) => (
              <option key={i} value={i}>
                {i + 1} · {box.text.slice(0, 54) || 'Empty text box'}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="pd-icon"
            aria-label="Remove text box"
            disabled={template.layers.length <= 1}
            onClick={() => {
              change({ ...template, layers: template.layers.filter((_, i) => i !== index) })
              setIndex(Math.max(0, index - 1))
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
        <input
          ref={input}
          aria-label="Box text"
          value={current.text}
          maxLength={280}
          onChange={(e) => update({ text: e.currentTarget.value })}
        />
        <select
          aria-label="Insert a field"
          value=""
          onChange={(e) => {
            const tag = '{{' + e.currentTarget.value + '}}'
            const start = input.current?.selectionStart ?? current.text.length,
              end = input.current?.selectionEnd ?? start
            const next = current.text.slice(0, start) + tag + current.text.slice(end)
            if (next.length <= 280) {
              update({ text: next })
              requestAnimationFrame(() => {
                input.current?.focus()
                input.current?.setSelectionRange(start + tag.length, start + tag.length)
              })
            }
          }}
        >
          <option value="" disabled>
            Insert a field…
          </option>
          {Object.keys(values).map((token) => (
            <option key={token} value={token}>
              {'{{' + token + '}}'}
              {values[token] ? ' · ' + values[token].slice(0, 32) : ''}
            </option>
          ))}
        </select>
        <div className="pd-row pd-font">
          <label className="pd-label">
            Typeface
            <select
              value={current.font}
              onChange={(e) => update({ font: e.currentTarget.value as Layer['font'] })}
            >
              {Object.entries(fontLabels).map(([v, title]) => (
                <option key={v} value={v}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <NumberField
            label="Size (pt)"
            value={current.size}
            min={6}
            max={88}
            change={(size) => update({ size })}
          />
        </div>
        <div className="pd-switch" role="group" aria-label="Alignment">
          {(['left', 'center', 'right'] as const).map((align) => (
            <button
              type="button"
              key={align}
              aria-pressed={align === current.align}
              onClick={() => update({ align })}
            >
              {align === 'left' ? 'Left' : align === 'center' ? 'Centre' : 'Right'}
            </button>
          ))}
        </div>
        <ColourField value={current.colour} change={(colour) => update({ colour })} label="Text colour" />
        <div className="pd-row pd-three">
          <NumberField
            label="Left %"
            value={current.x}
            min={0}
            max={96}
            step={0.1}
            change={(x) => update({ x, width: Math.min(current.width, 100 - x) })}
          />
          <NumberField
            label="Centre Y %"
            value={current.y}
            min={0}
            max={100}
            step={0.1}
            change={(y) => update({ y })}
          />
          <NumberField
            label="Width %"
            value={current.width}
            min={4}
            max={100}
            step={0.1}
            change={(width) => update({ width, x: Math.min(current.x, 100 - width) })}
          />
        </div>
        <span className="pd-help">
          Drag a box on the page or use the arrow keys to position it. Longer entries shrink to fit the width.
        </span>
      </div>
    </>
  )
}
