import type { Result, Rule } from '../core/types'
import { eventFor, findTemplate, merge, mergeValues, yearText } from './design'
import type { Template, Layer } from './design'
import { dark, ink, lineText, Sheet, tint } from './page'
import type { PrintJob } from './page'

/** Text boxes use a left edge and a vertical centre, in percentages of an A4 page. */
export function layerBounds(layer: Layer, landscape: boolean) {
  const pageHeight = landscape ? 595.28 : 841.89
  const height = (125 * layer.size) / pageHeight
  const width = Math.min(layer.width, 100 - layer.x)
  return { x: layer.x, y: Math.max(height / 2, Math.min(layer.y, 100 - height / 2)), width, height }
}

export async function overlay(job: PrintJob, template: Template, values: Record<string, string>) {
  const p = job.page(template.landscape)
  p.image(await job.image(template.image, true), 0, 0, p.w, p.h)
  for (const layer of template.layers) {
    const b = layerBounds(layer, template.landscape)
    const offset = layer.align === 'center' ? 0.5 : layer.align === 'right' ? 1 : 0
    const text = merge(layer.text, values)
    const width = (b.width * p.w) / 100
    const size = Math.min(layer.size, width / Math.max(0.0001, job.width(lineText(text), layer.font, 1)))
    const x = ((b.x + offset * b.width) * p.w) / 100
    const baseline = (b.y * p.h) / 100 + size * 0.33
    p.text(text, x, baseline, { ...layer, width, size })
  }
}

// A tessellated ribbon leaves the rest of the page clear for text and logos.
function facets(p: Sheet, tone: string) {
  const count = p.w > p.h ? 7 : 10
  const side = p.h / count
  for (let i = 0; i < count; i++) {
    const y = side * i
    const a = i % 2 ? 0 : side
    const b = side - a
    p.polygon(
      [
        [0, y],
        [side, y],
        [a, y + side],
      ],
      tint(tone, i % 2 ? 0.45 : 0.82)
    )
    p.polygon(
      [
        [b, y],
        [0, y + side],
        [side, y + side],
      ],
      tint(tone, i % 2 ? 0.24 : 0.6)
    )
  }
}

function frame(p: Sheet, tone: string) {
  for (const [d, weight] of [
    [20, 1.3],
    [24, 0.38],
  ]) {
    p.line(d, d, p.w - d, d, tone, weight)
    p.line(d, p.h - d, p.w - d, p.h - d, tone, weight)
    p.line(d, d, d, p.h - d, tone, weight)
    p.line(p.w - d, d, p.w - d, p.h - d, tone, weight)
  }
  const x = p.w / 2
  for (const y of [22, p.h - 22]) {
    p.box(x - 14, y - 4, 28, 8, '#FFFFFF')
    p.polygon(
      [
        [x - 8, y],
        [x, y - 3.5],
        [x + 8, y],
        [x, y + 3.5],
      ],
      tone
    )
  }
}

/** Balance the two title lines by measured width, with a preference for a natural word break. */
function heading(
  p: Sheet,
  title: string,
  x: number,
  first: number,
  gap: number,
  width: number,
  pt: number,
  colour: string
) {
  const s = lineText(title).toLocaleUpperCase('en-GB')
  const words = s.split(' ')
  const measure = (v: string) => p.job.width(v, 'serifBold', 1)
  let lines = [s]
  let best = Infinity
  if (words.length > 1 && measure(s) * pt > width * 0.95)
    for (let i = 1; i < words.length; i++) {
      const parts = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
      const score = Math.max(...parts.map(measure))
      if (score < best) {
        best = score
        lines = parts
      }
    }
  const actual = Math.min(pt, width / Math.max(0.001, ...lines.map(measure)))
  const y = first + (lines.length === 1 ? gap * 0.55 : 0)
  lines.forEach((v, i) =>
    p.text(v, x, y + i * gap, { font: 'serifBold', size: actual, width, align: 'center', colour })
  )
}

function presentation(r: Result) {
  const level = yearText(r.paper.year) || r.paper.title
  const award = r.certificate!.label
  const ending = level ? ' in ' + level : ''
  if (award === 'Participation') return 'For earning a Participation Award' + ending
  if (['Gold', 'Silver', 'Bronze'].includes(award)) return 'For achieving a ' + award + ' Award' + ending
  return [award, level].filter(Boolean).join('  ·  ')
}

function awardLine(p: Sheet, s: string, key: string, x: number, y: number, width: number) {
  const text = lineText(s)
  const index = text.indexOf(key)
  if (index < 0 || !key || !p.job.covers(text, 'sans')) {
    p.text(text, x, y, { align: 'center', size: 20, width })
    return
  }
  const left = text.slice(0, index),
    right = text.slice(index + key.length)
  const start = p.job.width(left, 'sans', 1),
    mid = p.job.width(key, 'sansBold', 1),
    end = p.job.width(right, 'sans', 1)
  const units = start + mid + end
  const size = Math.min(20.3, width / units)
  const origin = x - size * units * 0.5
  p.text(left, origin, y, { size })
  p.text(key, origin + size * start, y, { font: 'sansBold', size })
  const space = right.startsWith(' ') ? p.job.width(' ', 'sans', size) : 0
  p.text(right, origin + size * (start + mid) + space, y, { size })
}

export async function certificate(job: PrintJob, r: Result) {
  if (!r.certificate) return
  const d = job.preset.designs
  const values = mergeValues(job.preset, r)
  const template = findTemplate(d, 'certificate', r.certificate.id, r.paper.id)
  if (template) return overlay(job, template, values)
  const c = d.certificate
  const p = job.page(true)
  const classic = c.style === 'classic'
  const tone = c.ruleColour ? r.certificate.color : c.colour
  const x = classic ? p.w / 2 : 448
  if (classic) {
    frame(p, tone)
    if (job.logo) p.crest(x - 40, 39, 80)
    else p.text(job.preset.organisation, x, 85, { font: 'serif', size: 18, align: 'center', width: 620 })
    heading(p, merge(c.title, values), x, 155, 42, 665, 35, dark(tone))
  } else {
    facets(p, c.ruleColour ? tint(tone, 0.67) : tone)
    p.crest(670, 18, 126)
    heading(p, merge(c.title, values), job.logo ? 412 : 455, 119, 63, job.logo ? 487 : 565, 57.5, ink)
  }
  p.text(merge(c.lead, values), x, 240, { size: 15.5, align: 'center', width: 570 })
  p.personName(r.student, x, 301, { font: 'italic', size: 37, align: 'center', width: 493 })
  p.line(x - 253, 324, x + 253, 324, '#64666B', 0.78)
  awardLine(p, c.line.trim() ? merge(c.line, values) : presentation(r), r.certificate.label, x, 363, 570)
  p.text(c.date, x, 392, { font: 'italic', size: 15, align: 'center', width: 410 })
  const signers = c.signers.filter((a) => a.name.trim() || a.role.trim())
  signers.forEach((a, i) => {
    const centre = signers.length === 1 ? x : (classic ? x - 137 : 385) + i * 273
    p.line(centre - 74, 462, centre + 74, 462, '#64666B', 0.72)
    p.text(a.name.toUpperCase(), centre, 482, { size: 15, font: 'sansBold', align: 'center', width: 218 })
    p.text(a.role.toUpperCase(), centre, a.name ? 500 : 482, {
      size: 11.5,
      font: 'sansBold',
      align: 'center',
      width: 215,
    })
  })
}

export async function invitation(job: PrintJob, r: Result, round: Rule) {
  const d = job.preset.designs
  const values = mergeValues(job.preset, r, round)
  const template = findTemplate(d, 'invitation', round.id, r.paper.id)
  if (template) return overlay(job, template, values)
  const c = d.invitation
  const event = eventFor(d, round.id, r.paper.id)
  const p = job.page()
  const classic = c.style === 'classic'
  const x = classic ? p.w / 2 : 322
  const left = classic ? 58 : 105
  const right = classic ? p.w - 58 : 539
  const width = right - left
  if (classic) {
    frame(p, c.colour)
    if (job.logo) p.crest(x - 30, 33, 60)
    else p.text(job.preset.organisation, x, 72, { font: 'serif', size: 14, align: 'center', width: width })
    heading(p, merge(event.title, values), x, 120, 31, width, 27, dark(c.colour))
  } else {
    facets(p, c.colour)
    p.crest(467, 21, 98)
    heading(p, merge(event.title, values), job.logo ? 290 : x, 91, 45, job.logo ? 324 : 392, 41, ink)
  }
  p.text('An invitation for', x, 181, { align: 'center', size: 14 })
  p.personName(r.student, x, 217, { font: 'italic', size: 28, align: 'center', width: 373 })
  p.line(x - 192, 232, x + 192, 232, '#60646C', 0.65)
  p.block(merge(event.message, values), x, 247, width + 3, 47, { size: 13.6, align: 'center' })
  const item = (label: string, value: string, y: number) => {
    p.text(label, left, y, { font: 'sansBold', size: 11.5, width: 78 })
    p.text(value, left + 87, y - 1, { font: 'serif', size: 15.2, width: width - 92 })
    p.line(left + 85, y + 6, right, y + 6, '#7B7F84', 0.55)
  }
  item('DATE', event.date, 331)
  item('TIME', event.time, 370)
  item('VENUE', event.venue, 409)
  const instructions = merge(event.instructions, values).trim()
  if (instructions) {
    p.text('What to expect', left, 465, { font: 'sansBold', size: 17 })
    p.block(instructions, left, 478, width, 121, { size: 12.9 })
  }
  p.text('Please let us know if you can attend', left, instructions ? 634 : 526, {
    font: 'sansBold',
    size: 17,
    width,
  })
  item('REPLY TO', event.replyTo, instructions ? 671 : 574)
  item('REPLY BY', event.replyBy, instructions ? 710 : 613)
  p.text(merge(event.host, values), x, 772, {
    font: 'sansBold',
    size: 14.5,
    align: 'center',
    width: width - 34,
  })
  p.text(job.preset.organisation, x, 792, { size: 11.5, align: 'center', width: width - 34 })
}
