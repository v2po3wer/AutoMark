import type { PDFPageProxy } from 'pdfjs-dist'
import type { Layer } from './design'

const tokens: Record<string, string> = {
  name: 'name',
  recipient: 'name',
  pupil: 'name',
  student: 'name',
  studentname: 'name',
  fullname: 'name',
  date: 'date',
  time: 'time',
  venue: 'venue',
  location: 'venue',
  replyto: 'replyTo',
  replyby: 'replyBy',
  award: 'award',
  score: 'score',
  rank: 'rank',
  year: 'year',
  paper: 'paper',
  round: 'round',
  competition: 'competition',
  season: 'season',
  organisation: 'organisation',
}
export type FormWidget = {
  fieldType?: string
  fieldName?: string
  textAlignment?: number
  rect: number[]
  defaultAppearanceData?: { fontSize?: number; fontName?: string }
}
const clamp = (n: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, n)) * 100) / 100

type View = Pick<ReturnType<PDFPageProxy['getViewport']>, 'width' | 'height' | 'convertToViewportRectangle'>

function fieldFont(name: string): Layer['font'] {
  if (/It|Italic|Oblique/i.test(name)) return 'italic'
  const bold = /bold|^HeBo$|^TiBo$/i.test(name)
  if (/Helv|Sans|Arial|^HeBo$/i.test(name)) return bold ? 'sansBold' : 'sans'
  return bold ? 'serifBold' : 'serif'
}
/**
 * Recognise common PDF form names including fields prefixed with a year or award.
 * Nothing entered in the original form is read as pupil data.
 */
export function inferLayers(annotations: FormWidget[], v: View) {
  const landscape = v.width >= v.height
  const factor = Math.min((landscape ? 841.89 : 595.28) / v.width, (landscape ? 595.28 : 841.89) / v.height)
  const scaleX = (factor / (landscape ? 841.89 : 595.28)) * 100,
    scaleY = (factor / (landscape ? 595.28 : 841.89)) * 100
  const offsetX = (100 - v.width * scaleX) / 2,
    offsetY = (100 - v.height * scaleY) / 2
  const layers: Layer[] = []
  for (const a of annotations) {
    if (a.fieldType !== 'Tx' || !a.fieldName || a.rect?.length !== 4 || !a.rect.every(Number.isFinite))
      continue
    const name = a.fieldName
      .split(/[._]/)
      .pop()!
      .toLowerCase()
      .replace(/[^a-z]/g, '')
    if (!Object.hasOwn(tokens, name)) continue
    const [x0, y0, x1, y1] = v.convertToViewportRectangle(a.rect)
    const w = Math.abs(x1 - x0),
      h = Math.abs(y1 - y0)
    if (w < 2 || h < 2) continue
    const text = '{{' + tokens[name] + '}}'
    const align = a.textAlignment === 1 ? 'center' : a.textAlignment === 2 ? 'right' : 'left'
    const fontName = a.defaultAppearanceData?.fontName || ''
    const font = fieldFont(fontName)
    const sourceSize = a.defaultAppearanceData?.fontSize || Math.min(h * 0.6, 24)
    const x = clamp(offsetX + (Math.min(x0, x1) + 2) * scaleX, 0, 96)
    const width = clamp((w - 4) * scaleX, 4, 100 - x)
    const y = clamp(offsetY + (y0 + y1) * 0.5 * scaleY, 0, 100)
    layers.push({
      text,
      x,
      y,
      width,
      align,
      font,
      colour: '#17181C',
      size: clamp(sourceSize * factor, 6, 88),
    })
    if (layers.length === 32) break
  }
  return layers
}
