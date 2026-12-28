import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Check, Download, LoaderCircle } from 'lucide-react'
import { filename, saveBytes } from '../core/io'
import type { Result } from '../core/types'

export type PickRows = (label: string, rows: Result[]) => void
export const ink = {
  teal: '#0a7364',
  light: '#87c7b7',
  dark: '#064c44',
  pale: '#d9eee8',
  line: '#e3e9e9',
  muted: '#60727a',
  text: '#20363e',
  gold: '#bf741d',
  correct: '#138373',
  wrong: '#e5a056',
  blank: '#dce3e5',
}

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(440)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const measure = () => setWidth(Math.floor(node.clientWidth))
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

export function Plot({
  width,
  height,
  title,
  children,
}: {
  width: number
  height: number
  title: string
  children: ReactNode
}) {
  return (
    <svg
      className="ar-plot"
      data-plot=""
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={title}
      fill={ink.muted}
      fontFamily="Inter Variable, Arial, sans-serif"
      fontSize="11"
    >
      {children}
    </svg>
  )
}

export function Tip({
  x,
  y,
  width,
  height,
  lines,
  scrollX = 0,
  scrollY = 0,
}: {
  x: number
  y: number
  width: number
  height: number
  lines: string[]
  scrollX?: number
  scrollY?: number
}) {
  const w = Math.min(width - 4, Math.max(...lines.map((s) => s.length)) * 6.45 + 26),
    h = lines.length * 16 + 15
  const left = Math.round(Math.max(scrollX + 2, Math.min(x - w / 2, scrollX + width - w - 2)))
  const top = Math.max(
    scrollY + 2,
    Math.min(scrollY + height - h - 2, y - h - 8 > scrollY ? y - h - 8 : y + 8)
  )
  return (
    <g transform={`translate(${left}, ${top})`} pointerEvents="none" data-transient="">
      <rect width={w} height={h} rx={7} fill="#162d36" />
      {lines.map((line, i) => (
        <text
          key={i}
          x="11"
          y={19 + 16 * i}
          fontSize={Math.min(i ? 11 : 12, (w - 20) / (Math.max(line.length, 1) * 0.63))}
          fontWeight={i ? 450 : 640}
          fill={i ? '#d3e2e5' : 'white'}
        >
          {line}
        </text>
      ))}
    </g>
  )
}

/** Keep long plots keyboard navigable without inserting 100 tab stops. */
export function barKey(e: KeyboardEvent<SVGRectElement>, activate: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    activate()
    return
  }
  if (!['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  const bars = e.currentTarget.ownerSVGElement?.querySelectorAll<SVGRectElement>('.ar-hit')
  if (!bars?.length) return
  e.preventDefault()
  const index = [...bars].indexOf(e.currentTarget)
  let next = index + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1)
  if (e.key === 'Home') next = 0
  if (e.key === 'End') next = bars.length - 1
  bars[Math.max(0, Math.min(bars.length - 1, next))].focus()
}

async function png(svg: SVGSVGElement, title: string, subtitle: string, note: string) {
  const chart = svg.cloneNode(true) as SVGSVGElement
  chart.querySelectorAll('[data-transient],.ar-hit').forEach((el) => el.remove())
  const xml = new XMLSerializer().serializeToString(chart)
  const plotImage = new Image()
  plotImage.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
  await plotImage.decode()
  const width = Math.max(536, plotImage.naturalWidth + 68)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Chart image unavailable.')
  // Wrap context and captions so long competition and field labels remain legible.
  function lines(text: string) {
    ctx!.font = '13px "Inter Variable", Arial, sans-serif'
    const result: string[] = []
    for (const word of text.split(' ')) {
      if (!result.length || ctx!.measureText(result.at(-1) + ' ' + word).width > width - 68) result.push(word)
      else result[result.length - 1] += ' ' + word
    }
    return result
  }
  const context = lines(subtitle),
    footer = lines(note)
  const start = 72 + context.length * 19,
    end = start + plotImage.naturalHeight
  const height = end + 46 + footer.length * 19
  const pixelRatio = Math.min(3, 12000 / width, 12000 / height, Math.sqrt(40e6 / (width * height)))
  canvas.width = Math.ceil(width * pixelRatio)
  canvas.height = Math.ceil(height * pixelRatio)
  ctx.scale(pixelRatio, pixelRatio)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = ink.text
  ctx.font = 'bold 20px "Inter Variable", Arial, sans-serif'
  ctx.fillText(title, 34, 41, width - 68)
  ctx.fillStyle = ink.muted
  ctx.font = '13px "Inter Variable", Arial, sans-serif'
  context.forEach((s, i) => ctx.fillText(s, 34, 65 + i * 19, width - 68))
  ctx.drawImage(plotImage, (width - plotImage.naturalWidth) / 2, start)
  footer.forEach((s, i) => ctx.fillText(s, 34, end + 27 + i * 19, width - 68))
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The image could not be saved.')
  return new Uint8Array(await blob.arrayBuffer())
}

export function ChartSave({ title, context, note }: { title: string; context: string; note: string }) {
  return (
    <SaveButton
      label={'Save ' + title.toLowerCase() + ' as PNG'}
      icon={<Download size={16} />}
      save={async (button) => {
        const svg = button.closest('.ar-card')?.querySelector<SVGSVGElement>('svg[data-plot]')
        if (!svg) throw new Error('Chart not found.')
        const image = await png(svg, title, context, note)
        const file = filename(title + ' · ' + context).slice(0, 96) + '.png'
        return saveBytes(file, image)
      }}
    />
  )
}

export function SaveButton({
  label,
  icon,
  save,
}: {
  label: string
  icon: ReactNode
  save: (button: HTMLButtonElement) => Promise<boolean>
}) {
  const [state, setState] = useState<'ready' | 'busy' | 'saved' | 'error'>('ready')
  useEffect(() => {
    if (state === 'saved' || state === 'error') {
      const timer = setTimeout(() => setState('ready'), state === 'error' ? 7000 : 2500)
      return () => clearTimeout(timer)
    }
  }, [state])
  return (
    <span className="ar-save">
      <button
        className="ar-icon"
        aria-label={label}
        title={label}
        disabled={state === 'busy'}
        onClick={async (e) => {
          setState('busy')
          try {
            setState((await save(e.currentTarget)) ? 'saved' : 'ready')
          } catch {
            setState('error')
          }
        }}
      >
        {state === 'saved' ? (
          <Check size={16} />
        ) : state === 'busy' ? (
          <LoaderCircle className="ar-spin" size={16} />
        ) : (
          icon
        )}
      </button>
      {state === 'error' && (
        <span className="ar-error" role="alert">
          Could not save. Check the destination and try again.
        </span>
      )}
      {state === 'saved' && (
        <span className="ar-sr" role="status">
          File saved
        </span>
      )}
    </span>
  )
}
