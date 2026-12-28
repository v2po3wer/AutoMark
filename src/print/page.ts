import { PDFDocument, PageSizes, rgb } from 'pdf-lib'
import type { PDFPage, PDFFont, PDFImage, RGB } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { fontBytes } from '../core/fonts'
import type { Preset } from '../core/types'
import type { Layer } from './design'
import { printableImage } from './images'

type Face = Layer['font']
type Anchor = Layer['align']
type Format = {
  font?: Face
  size?: number
  colour?: string
  align?: Anchor
  width?: number
}
export const [W, H] = PageSizes.A4
export const ink = '#16191E'
export const muted = '#4D5964'
export const rule = '#C9D0D6'

const palette = new Map<string, RGB>()
export function colour(s: string): RGB {
  if (!/^#[\da-f]{6}$/i.test(s)) return rgb(0, 0, 0)
  const cached = palette.get(s)
  if (cached) return cached
  const val = parseInt(s.slice(1), 16)
  const c = rgb((val >> 16) / 255, ((val >> 8) & 255) / 255, (val & 255) / 255)
  palette.set(s, c)
  return c
}

/** Mix a fraction of the foreground into a paper colour. */
export function tint(s: string, strength: number, background = '#FFFFFF') {
  const a = colour(s),
    b = colour(background)
  const mix = (x: number, y: number) =>
    Math.round((x * strength + (1 - strength) * y) * 255)
      .toString(16)
      .padStart(2, '0')
  return '#' + mix(a.red, b.red) + mix(a.green, b.green) + mix(a.blue, b.blue)
}
export function dark(s: string) {
  const c = colour(s)
  return 0.299 * c.red + 0.587 * c.green + 0.114 * c.blue > 0.54 ? tint(s, 0.44, ink) : s
}

export function lineText(s: string) {
  return s
    .normalize('NFC')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

type Faces = Record<Face, PDFFont>
type Point = [number, number]

/** Fonts, crest and reusable backgrounds are embedded just once across a batch. */
export class PrintJob {
  private widths = new Map<string, number>()
  private images = new Map<string, PDFImage>()
  private coverage = new Map<Face, Set<number>>()
  private fallback: Promise<void>[] = []
  private constructor(
    readonly pdf: PDFDocument,
    readonly preset: Preset,
    readonly fonts: Faces,
    readonly logo?: PDFImage
  ) {}
  static async create(preset: Preset) {
    const pdf = await PDFDocument.create()
    pdf.setTitle([preset.name, preset.season].filter(Boolean).join(' '))
    pdf.setAuthor(preset.organisation || preset.name)
    pdf.setProducer('AutoMark')
    pdf.setCreator('AutoMark')
    pdf.registerFontkit(fontkit)
    const faces: Face[] = ['serif', 'serifBold', 'sans', 'sansBold', 'italic']
    const entries = await Promise.all(
      faces.map(async (face) => [
        face,
        await pdf.embedFont(await fontBytes(face), { subset: true, features: { liga: false, kern: false } }),
      ])
    )
    const logo = preset.logo ? await embed(preset.logo, pdf) : undefined
    return new PrintJob(pdf, preset, Object.fromEntries(entries) as Faces, logo)
  }
  async image(data: string, reuse = false) {
    const cached = reuse ? this.images.get(data) : undefined
    if (cached) return cached
    const pic = await embed(data, this.pdf)
    if (reuse) this.images.set(data, pic)
    return pic
  }
  page(landscape = false) {
    return new Sheet(this, this.pdf.addPage(landscape ? [H, W] : [W, H]))
  }
  width(s: string, face: Face, size: number) {
    const key = face + '|' + s
    if (!this.widths.has(key)) this.widths.set(key, this.fonts[face].widthOfTextAtSize(s, 1))
    return this.widths.get(key)! * size
  }
  covers(s: string, face: Face) {
    if (/^[\x20-\x7E]*$/.test(s)) return true
    if (!this.coverage.has(face)) this.coverage.set(face, new Set(this.fonts[face].getCharacterSet()))
    const codes = this.coverage.get(face)!
    return Array.from(s).every((c) => codes.has(c.codePointAt(0)!))
  }
  // For a name outside the bundled fonts, let the desktop's installed fonts shape
  // the complete string instead of writing .notdef glyphs into the pupil's copy.
  systemText(
    page: PDFPage,
    s: string,
    x: number,
    baseline: number,
    face: Face,
    size: number,
    align: Anchor,
    limit: number,
    tone: string
  ) {
    if (typeof document === 'undefined')
      throw new Error('Open the desktop app to print text outside the bundled fonts. Check “' + s + '”.')
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('A desktop font is required to print “' + s + '”.')
    const setFont = () =>
      (ctx.font =
        (face === 'italic' ? 'italic ' : '') +
        (face.endsWith('Bold') ? 'bold ' : '') +
        size * 4 +
        'px ' +
        (face.startsWith('sans') ? 'Arial, sans-serif' : '"Times New Roman", serif'))
    setFont()
    const width = Math.max(1, ctx.measureText(s).width)
    canvas.width = Math.ceil(Math.min(8192, width + size * 2))
    canvas.height = Math.ceil(size * 6)
    setFont()
    ctx.fillStyle = tone
    ctx.fillText(s, size, size * 4.4, canvas.width - size * 2)
    const factor = Math.min(1 / 4, limit / canvas.width)
    this.fallback.push(
      this.pdf.embedPng(canvas.toDataURL()).then((img) => {
        const w = img.width * factor
        const left = x - (align === 'center' ? w / 2 : align === 'right' ? w : 0)
        page.drawImage(img, {
          x: left,
          y: page.getHeight() - baseline - (img.height - size * 4.4) * factor,
          width: w,
          height: img.height * factor,
        })
      })
    )
  }
  /** Paint glyphs from system fonts before scaling or embedding a completed page. */
  async flushText() {
    await Promise.all(this.fallback.splice(0))
  }
  async finish() {
    if (!this.pdf.getPageCount())
      throw new Error(
        'None of the selected pupils has a matching document. Check the selection and award rules.'
      )
    await this.flushText()
    return this.pdf.save({ addDefaultPage: false, objectsPerTick: 120 })
  }
}

async function embed(data: string, pdf: PDFDocument) {
  if (!printableImage(data))
    throw new Error('An image is damaged or too large. Use a JPEG or PNG of up to 24 megapixels.')
  if (data.startsWith('data:image/jpeg;base64,') || data.startsWith('data:image/jpg;base64,'))
    return pdf.embedJpg(data)
  if (data.startsWith('data:image/png;base64,')) return pdf.embedPng(data)
  throw new Error('A print image could not be read. Use a JPEG or PNG file.')
}

/** Positions are PDF points measured from the top left. Text uses a baseline. */
export class Sheet {
  readonly w: number
  readonly h: number
  constructor(
    readonly job: PrintJob,
    readonly page: PDFPage
  ) {
    this.w = page.getWidth()
    this.h = page.getHeight()
  }
  text(value: string, x: number, y: number, settings: Format = {}) {
    const s = lineText(value)
    if (!s) return
    const { font = 'sans', size = 11, colour: tone = ink, align = 'left', width = this.w } = settings
    const actual = Math.min(size, width / Math.max(0.0001, this.job.width(s, font, 1)))
    if (!this.job.covers(s, font)) {
      this.job.systemText(this.page, s, x, y, font, size, align, width, tone)
      return
    }
    const length = this.job.width(s, font, actual)
    const left = x - (align === 'center' ? length / 2 : align === 'right' ? length : 0)
    this.page.drawText(s, {
      x: left,
      y: this.h - y,
      font: this.job.fonts[font],
      size: actual,
      color: colour(tone),
    })
  }
  /** Keep normal names on their original baseline. Use the spare height in the
   * name area before reducing a long name to small print. */
  personName(
    value: string,
    x: number,
    y: number,
    format: { font: Face; size: number; width: number; align?: Anchor }
  ) {
    const name = lineText(value)
    const { font, width } = format
    if (this.job.width(name, font, font === 'italic' ? 16 : 12) <= width) return this.text(name, x, y, format)
    const letters = Array.from(name)
    for (const count of [2, 3]) {
      const lines: string[] = []
      let start = 0
      for (let i = 1; i < count; i++) {
        const mid = Math.round((i * letters.length) / count)
        let cut = mid
        // Prefer a word boundary near the midpoint, keeping both lines legible
        // even when a surname is longer than the other names combined.
        for (let d = 0; d < letters.length / (count * 3); d++) {
          if (letters[mid - d] === ' ') {
            cut = mid - d
            break
          }
          if (letters[mid + d] === ' ') {
            cut = mid + d
            break
          }
        }
        lines.push(letters.slice(start, cut).join('').trim())
        start = cut
      }
      lines.push(letters.slice(start).join('').trim())
      const units = Math.max(...lines.map((s) => this.job.width(s, font, 1)))
      const size = Math.min(count === 3 ? 10 : font === 'italic' ? 17 : 14, width / units)
      if (count === 2 && size < 9.5) continue
      const step = size * 1.16
      lines.forEach((s, i) => this.text(s, x, y + 4 - (count - i - 1) * step, { ...format, size }))
      break
    }
  }
  line(x: number, y: number, endX: number, endY: number, tone = rule, thickness = 0.6) {
    this.page.drawLine({
      start: { x, y: this.h - y },
      end: { x: endX, y: this.h - endY },
      thickness,
      color: colour(tone),
    })
  }
  box(x: number, y: number, width: number, height: number, tone: string) {
    this.page.drawRectangle({ x, y: this.h - y - height, width, height, color: colour(tone) })
  }
  polygon(points: Point[], tone: string) {
    this.page.drawSvgPath('M ' + points.map(([x, y]) => x + ' ' + y).join(' L ') + ' Z', {
      x: 0,
      y: this.h,
      color: colour(tone),
    })
  }
  circle(x: number, y: number, size: number, tone: string) {
    this.page.drawCircle({ x, y: this.h - y, size, color: colour(tone) })
  }
  image(img: PDFImage, x: number, y: number, w: number, h: number) {
    const { width, height } = img.scaleToFit(w, h)
    this.page.drawImage(img, { x: x + (w - width) / 2, y: this.h - y - (h + height) / 2, width, height })
  }
  crest(x: number, y: number, side: number) {
    if (this.job.logo) this.image(this.job.logo, x, y, side, side)
  }
  wrap(text: string, font: Face, size: number, width: number): string[] {
    const lines: string[] = []
    for (const part of text.trim().split(/\r?\n/)) {
      let line = ''
      for (const token of lineText(part).split(' ')) {
        if (line && this.job.width(line + ' ' + token, font, size) > width) {
          lines.push(line)
          line = ''
        }
        line += (line ? ' ' : '') + token
      }
      lines.push(line)
    }
    return lines
  }
  block(text: string, x: number, y: number, width: number, height: number, format: Format = {}) {
    const { font = 'sans', size = 11 } = format
    let pt = size
    let lines: string[] = []
    let leading = 0
    // Keep an explicit paragraph break in editable invitation copy. Collapse
    // excessive blank lines when a custom template would overflow its box.
    const normalized = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n')
    for (; pt >= 7; pt -= 0.25) {
      lines = this.wrap(normalized, font, pt, width)
      leading = lines.reduce((n, l) => n + (l ? 1 : 0.54), 0)
      if ((leading - 1) * pt * 1.28 + pt <= height) break
    }
    if (pt < 7) {
      pt = 7
      lines = this.wrap(lineText(text), font, pt, width)
      leading = lines.length
    }
    const step = Math.min(pt * 1.48, (height - pt) / Math.max(1, leading - 1))
    if (leading > 1 && step < pt)
      throw new Error('The text is too long to print. Shorten it in document design.')
    let baseline = y + pt
    for (const line of lines) {
      this.text(line, x, baseline, { ...format, size: pt, width })
      baseline += step * (line ? 1 : 0.54)
    }
  }
}
