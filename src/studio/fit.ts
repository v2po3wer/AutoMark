import type { Layout, Block, TextBlock, Ink, ListBlock } from './model'
import { mmPoint } from './model'
import type { Values, RecordRow } from './records'
import { known, shown } from './records'
import { lineText, dark, tint, type PrintJob } from '../print/page'

export type Problem = { message: string; stop: boolean; block?: number }
export type LineLayout = { lines: string[]; size: number; spacing: number; baseline: number; fits: boolean }
export type Stats = { problems: Problem[]; ratio: number; lines: Map<number, LineLayout> }
export function colourFor(t: Layout, colour: Ink, award?: string) {
  switch (colour) {
    case 'ink':
      return t.ink
    case 'paper':
      return t.paper
    case 'accent':
      return t.awardColour && award ? dark(award) : t.accent
    case 'wash':
      return tint(t.accent, 0.085, t.paper)
    case 'muted':
      return tint(t.ink, 0.72, t.paper)
    default:
      return colour
  }
}

function luminance(hex: string) {
  const values = [1, 3, 5]
    .map((n) => parseInt(hex.slice(n, n + 2), 16) / 255)
    .map((n) => (n < 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722
}
export function contrast(ink: string, paper: string) {
  const a = luminance(ink),
    b = luminance(paper)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Wrap at word boundaries. A line that cannot fit even at 7 pt is an error,
 * never a reason to cut off a surname, sign, or part of a score. */
export function fitText(
  job: PrintJob,
  text: string,
  font: TextBlock['font'],
  size: number,
  width: number,
  height: number
): LineLayout {
  const paragraphs = text
    .normalize('NFC')
    .trim()
    .split(/\r?\n/)
    .map((s) => lineText(s).split(' '))
  if (!text.trim()) return { lines: [], size, spacing: 0, baseline: 0, fits: true }
  const space = job.width(' ', font, 1)
  const wrap = (pt: number) => {
    const max = width / pt
    const lines: string[] = []
    let longest = 0
    for (const words of paragraphs) {
      let line = '',
        used = 0
      for (const word of words) {
        const units = job.width(word, font, 1)
        if (line && used + space + units > max) {
          lines.push(line)
          line = ''
          used = 0
        }
        if (used > 0) {
          line += ' '
          used += space
        }
        line += word
        used += units
        longest = Math.max(longest, used)
      }
      lines.push(line)
    }
    const spacing = pt * 1.22
    const span = spacing * lines.length
    const fits = longest * pt <= width + 0.001 && span <= height + 0.001
    const baseline = Math.max(0, (height - span) / 2) + pt * 0.92
    return { lines, size: pt, spacing, baseline, fits }
  }
  const full = wrap(size)
  if (full.fits) return full
  let lo = 28,
    hi = Math.floor(size * 4)
  let best = wrap(7)
  if (!best.fits) return best
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const next = wrap(mid / 4)
    if (next.fits) {
      lo = mid + 1
      best = next
    } else hi = mid - 1
  }
  return best
}

/** A literal value can contain braces. Parse the template once and never
 * interpret a resolved name, venue or custom field as a fresh instruction. */
function substitute(text: string, data: Values, problem: (message: string, stop: boolean) => void) {
  let unknown = false,
    total = text.length
  const output = text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, token: string) => {
    if (!Object.hasOwn(data, token)) {
      if (!unknown)
        problem('Unknown field “' + token.slice(0, 80) + '”. Select a field supported by this paper.', true)
      unknown = true
      return ''
    }
    const value = data[token]
    if (
      !value.trim() &&
      ['date', 'time', 'venue', 'code', 'replyBy', 'replyTo', 'award', 'round'].includes(token)
    )
      problem('The ' + token + ' field is blank.', false)
    total += value.length
    if (total > 12_000) return ''
    return value
  })
  if (total > 12_000)
    problem('The merged copy is too long. Shorten the text or split it over several items.', true)
  if (/[{}]{2}/.test(text.replace(/\{\{[^{}]+\}\}/g, ''))) problem('Fix the unmatched field braces.', true)
  return output.slice(0, 12000)
}
const over = (a: Block, b: Block) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const mask = (b: Block) => b.type === 'image' || (b.type === 'shape' && b.shape === 'box')
/** Same measurements and visibility conditions are used for live preview,
 * all-recipient checks and any PDF rendered through Print & email. */
export function inspect(job: PrintJob, t: Layout, record: RecordRow): Stats {
  const stats: Stats = { lines: new Map(), ratio: 1, problems: [] }
  let substantial = false
  const tags = new Set<string>()
  const signal = (message: string, stop: boolean, block?: number) => {
    if (stats.problems.length < 36 || (stop && !stats.problems.some((p) => p.stop)))
      stats.problems.push({ message, stop, block })
  }
  const active = t.blocks.map((b) => shown(b, record.values))
  const previously: Block[] = []
  for (const [i, b] of t.blocks.entries()) {
    if (b.when && !Object.hasOwn(record.values, b.when.token) && !b.when.token.startsWith('field.'))
      signal('The visibility field is unknown.', true, i)
    if (!active[i]) continue
    if (b.type === 'logo' && !job.logo)
      signal('The competition has no logo. Add one or remove the logo item.', true, i)
    if (mask(b) && previously.some((p) => over(b, p) > 0.98 * p.w * p.h))
      signal('This item covers earlier text. Move it behind the text.', b.type === 'shape', i)
    if (b.type !== 'text' && b.type !== 'table') continue
    if (b.type === 'text') {
      const output = substitute(b.text, record.values, (message, stop) => signal(message, stop, i))
      if (!output.trim()) continue
      for (const match of b.text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) tags.add(match[1])
      const fit = fitText(job, output, b.font, b.size, b.w * mmPoint, b.h * mmPoint)
      stats.lines.set(i, fit)
      stats.ratio = Math.min(stats.ratio, fit.size / b.size)
      if (!fit.fits) signal('Text is too long at 7 pt. Enlarge its box or shorten the copy.', true, i)
      else if (fit.size < Math.min(9, b.size))
        signal('Text becomes smaller than 9 pt. Inspect this page.', false, i)
      if (!job.covers(lineText(output), b.font))
        signal('Check the local font used for this spelling.', false, i)
      const last = t.blocks
        .slice(0, i)
        .findLast(
          (v, j) => active[j] && v.type === 'shape' && v.shape === 'box' && over(v, b) > 0.9 * b.w * b.h
        )
      if (
        contrast(
          colourFor(t, b.colour, record.accent),
          last ? colourFor(t, last.colour, record.accent) : t.paper
        ) < 2.5
      )
        signal('Check text contrast against the background.', false, i)
    }
    if (previously.some((p) => over(b, p) > 0.15 * Math.min(b.w * b.h, p.w * p.h)))
      signal('Content boxes overlap. Check the preview.', false, i)
    previously.push(b)
    substantial = true
  }
  if (!substantial) signal('This page would contain no text.', true)
  if (record.missingName) signal('This candidate has no recorded name. Review the script first.', true)
  if (['certificate', 'report', 'invitation', 'letter', 'labels'].includes(t.kind) && !tags.has('name'))
    signal('Add a visible Full name field to identify the recipient.', true)
  if (t.kind === 'certificate' && !tags.has('award'))
    signal('Add a visible Award field so this certificate names the earned award.', true)
  if (t.kind === 'invitation' && !tags.has('round'))
    signal('Add a visible Invitation field so this page names the round.', true)
  return stats
}

export function tableCells(job: PrintJob, b: ListBlock, row?: RecordRow) {
  const parts = b.columns.reduce((n, col) => n + col.parts, 0)
  const rowH = b.rowHeight * mmPoint
  let x = 0
  return b.columns.map((col) => {
    const width = (b.w * mmPoint * col.parts) / parts
    const offset = x
    x += width
    const writeIn = col.token === 'tick' || col.token === 'empty'
    const missing = !!row && !writeIn && !Object.hasOwn(row.values, col.token)
    const text = row ? known(row.values, col.token) : col.title
    return {
      offset,
      width,
      token: col.token,
      missing,
      fit: fitText(job, text, row ? 'sans' : 'sansBold', row ? 10 : 9, width - 9, rowH - 4),
    }
  })
}
