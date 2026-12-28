import { geometry, inOrder } from '../sheets/geometry'
import type { Box, Field, Paper, Question } from '../core/types'

/**
 * All printed dimensions use PDF points, with the origin at top left. The same
 * geometry drives printing, measurement and the review crops. Keep it independent
 * of the answer key so corrections never invalidate already printed scripts.
 */
export const PAGE = { width: (210 * 72) / 25.4, height: (297 * 72) / 25.4 }
export const ANCHOR = { inset: 28, side: 16 }
export const STRIP = { bits: 80, step: 3.25, height: 6.4 }
export const stripLeft = (PAGE.width - STRIP.bits * STRIP.step) / 2
export const stripY = [ANCHOR.inset, PAGE.height - ANCHOR.inset]
export const MARGIN = 42
export const BODY = PAGE.width - 2 * MARGIN
export const BOTTOM = 762
export const LABELS = 'ABCDEFGHIJ'
export type Point = { x: number; y: number }
export type Bubble = Point & { radius: number; value: string }
export type FieldRow = Box & { field: Field; labelWidth: number; bubbles: Bubble[]; optionsWidth: number[] }
export type AnswerRow = Box & {
  index: number
  /** Letter choices only. Written and integer rows leave this empty. */
  bubbles: Bubble[]
  /** Optional sign first, then one array per digit from most to least significant. */
  grid?: Bubble[][]
}
export type Block = {
  x: number
  width: number
  numberWidth: number
  rows: AnswerRow[]
  step: number
}
export type PagePlan = {
  fields: FieldRow[]
  fieldHeight: number
  detailsTop: number
  instructionTop: number
  instructionBottom: number
  headingTop: number
  gridTop: number
  blocks: Block[]
  answers: AnswerRow[]
}

// Conservative advance widths for labels. The printer fits the actual font
// within these allowances, so machines with different installed fonts agree.
function textWidth(text: string, size: number): number {
  let em = 0
  for (const c of text) {
    if ('ilI1.: /()'.includes(c)) em += 0.38
    else if ('MW@%mw'.includes(c) || c.charCodeAt(0) > 1024) em += 0.99
    else if (c.toUpperCase() === c) em += 0.74
    else em += 0.57
  }
  return em * size
}

type FieldSpec = {
  field: Field
  labelWidth: number
  options: number[][]
  min: number
}
function fieldSpec(field: Field): FieldSpec {
  const labelWidth = Math.max(29, Math.min(126, textWidth(field.label, 11.3) + 12))
  if (field.kind === 'text') return { field, labelWidth, options: [[]], min: BODY }
  if (
    field.options.length < 2 ||
    field.options.some((v) => !v.trim()) ||
    new Set(field.options).size !== field.options.length
  )
    throw new Error(`“${field.label}” needs at least two different, non-empty choices.`)
  const options: number[][] = [[]]
  let used = 0
  for (const value of field.options) {
    const width = 25 + Math.max(7.5, textWidth(value, 10.8))
    if (width > BODY - labelWidth)
      throw new Error(`Shorten the choices for “${field.label}” to fit the sheet.`)
    if (used + width > BODY - labelWidth) {
      options.push([])
      used = 0
    }
    options[options.length - 1].push(width)
    used += width
  }
  return { field, labelWidth, options, min: options.length > 1 ? BODY : labelWidth + used }
}

function details(paper: Paper, compact: boolean) {
  const specs = inOrder(paper.fields.length, paper.sheet?.fieldOrder).map((i) => fieldSpec(paper.fields[i]))
  const groups: FieldSpec[][] = []
  const gap = 22
  for (const spec of specs) {
    const prev = groups[groups.length - 1]
    if (prev?.length === 1 && prev[0].min + spec.min + gap <= BODY) prev.push(spec)
    else groups.push([spec])
  }
  const lines = groups.reduce((sum, g) => sum + g[0].options.length, 0)
  const normalHeight = lines <= 3 ? 35 : lines <= 5 ? 30 : 26
  const fieldHeight =
    paper.sheet?.density === 'large' ? 39 : compact ? (lines <= 3 ? 30 : lines === 4 ? 25 : 22) : normalHeight
  const detailsTop = 138 + (paper.sheet?.fieldOffset ?? 0)
  const fields: FieldRow[] = []
  let y = detailsTop
  for (const group of groups) {
    const extra = (BODY - (group.length - 1) * gap - group.reduce((sum, s) => sum + s.min, 0)) / group.length
    let x = MARGIN
    for (const { field, labelWidth, options, min } of group) {
      const w = min + extra
      const bubbles: Bubble[] = []
      const optionsWidth: number[] = []
      for (let line = 0; line < options.length; line++) {
        const widths = options[line]
        const spare = w - labelWidth - widths.reduce((sum, n) => sum + n, 0)
        const pad = Math.min(34, spare / Math.max(1, widths.length))
        let left = x + labelWidth
        for (const width of widths) {
          bubbles.push({
            x: left + 7,
            y: y + (line + 0.5) * fieldHeight,
            radius: 6.25,
            value: field.options[bubbles.length],
          })
          optionsWidth.push(width - 21)
          left += width + pad
        }
      }
      fields.push({ x, y, w, h: fieldHeight * options.length, field, labelWidth, bubbles, optionsWidth })
      x += w + gap
    }
    y += group[0].options.length * fieldHeight
  }
  return {
    fields,
    fieldHeight,
    detailsTop,
    instructionTop: (lines ? y + 6 : 119) + (paper.sheet?.instructionOffset ?? 0),
  }
}

function split(count: number, columns: number): number[] {
  // Prefer five-question groups when the last column still has enough questions.
  const balanced = Math.ceil(count / columns)
  const rounded = Math.ceil(balanced / 5) * 5
  const target = count - rounded * (columns - 1) >= rounded * 0.6 ? rounded : balanced
  const result: number[] = []
  for (let i = 0; i < columns; i++) result.push(Math.min(target, count - i * target))
  return result
}

export function plan(paper: Paper): PagePlan {
  const view = geometry(paper) ? flexible(paper) : pagePlan(paper, false)
  validateItems(paper, view)
  return view
}

function pagePlan(paper: Paper, compact: boolean): PagePlan {
  const { options, questions } = paper
  if (!Number.isInteger(options) || options < 2 || options > 10)
    throw new Error('Choose between 2 and 10 answer options.')
  if (questions.length < 1 || questions.length > 100) throw new Error('Choose between 1 and 100 questions.')
  const ids = new Set(paper.fields.map((field) => field.id))
  if (ids.size !== paper.fields.length)
    throw new Error('Every student field must have a different identifier.')
  const info = details(paper, compact)
  // Two lines plus a rule legend always fit. Do not let instruction text,
  // score changes or answer mode move the circles after a paper is printed.
  const instructionBottom = info.instructionTop + 43
  const headingTop = instructionBottom + 14
  const gridTop = headingTop + 39
  const count = questions.length
  const maxColumns = options >= 8 ? 3 : 4
  let columns = Math.min(maxColumns, count <= 15 ? 1 : count <= 40 ? 2 : count <= 72 ? 3 : 4)
  while (columns < maxColumns && (BOTTOM - gridTop) / split(count, columns)[0] < 15.3) columns++
  if (compact) columns = Math.min(count, maxColumns)
  const lengths = compact
    ? Array.from({ length: columns }, (_, i) => Math.floor(count / columns) + (i < count % columns ? 1 : 0))
    : split(count, columns)
  const gutter = columns === 2 ? 30 : 13
  const width =
    columns === 1
      ? Math.min(BODY, Math.max(278, 48 + options * 50))
      : (BODY - (columns - 1) * gutter) / columns
  const firstX = columns === 1 ? (PAGE.width - width) / 2 : MARGIN
  const numberWidth = columns === 1 ? 41 : columns === 2 ? 32 : 23
  const step = (width - numberWidth - 3) / options
  const rowsMax = lengths[0]
  const breaks = Math.floor((rowsMax - 1) / 5)
  const groupGap = compact ? 1.5 : rowsMax <= 18 ? 4 : 2
  const pitch = Math.min(columns === 1 ? 34 : 30, (BOTTOM - gridTop - groupGap * breaks) / rowsMax)
  if (pitch < 11.8 || lengths.some((n) => n < 1)) {
    // At the 100 × 10 limit, compact fields and evenly balanced columns
    // preserve space for up to five full-width information rows.
    if (!compact) return pagePlan(paper, true)
    throw new Error(
      'These fields and questions do not fit on one A4 sheet. Shorten the choice lists or remove a few fields.'
    )
  }
  const radius = Math.min(7.5, pitch * 0.319, step * 0.352)
  const blocks: Block[] = [],
    answers: AnswerRow[] = []
  for (let col = 0; col < columns; col++) {
    const x = firstX + col * (width + gutter)
    const rows: AnswerRow[] = []
    for (let n = 0; n < lengths[col]; n++) {
      const y = gridTop + n * pitch + Math.floor(n / 5) * groupGap
      const bubbles = Array.from({ length: options }, (_, i) => ({
        x: x + numberWidth + (i + 0.5) * step,
        y: y + pitch / 2,
        radius,
        value: LABELS[i],
      }))
      const row = { x, y, w: width, h: pitch, index: answers.length, bubbles }
      rows.push(row)
      answers.push(row)
    }
    blocks.push({ x, width, numberWidth, rows, step })
  }
  return { ...info, instructionBottom, headingTop, gridTop, blocks, answers }
}

function fractional({ x, y, w, h }: Box): Box {
  return { x: x / PAGE.width, y: y / PAGE.height, w: w / PAGE.width, h: h / PAGE.height }
}

export function layout(paper: Paper): { answers: Box[]; fields: Record<string, Box> } {
  const view = plan(paper)
  return {
    answers: view.answers.map(fractional),
    fields: Object.fromEntries(view.fields.map((row) => [row.field.id, fractional(row)])),
  }
}

/** Where it is safe to place a note, divider, etc. The scoring table is
 * optional. The PDF writer suppresses it when a note occupies that space.
 */
export function freeSpace(box: Box, view: PagePlan, other: Box[] = []) {
  if (box.x < MARGIN || box.y < 110 || box.x + box.w > PAGE.width - MARGIN || box.y + box.h > BOTTOM)
    return false
  const reserved: Box[] = [
    { x: MARGIN, y: view.instructionTop, w: BODY, h: view.instructionBottom - view.instructionTop },
    {
      x: MARGIN,
      y: view.fields.length ? view.detailsTop - 22 : 106,
      w: BODY,
      h: view.fields.length ? Math.max(...view.fields.map((f) => f.y + f.h)) - view.detailsTop + 22 : 13,
    },
    ...view.blocks.map((b) => ({
      x: b.x,
      y: b.rows[0].y - 39,
      w: b.width,
      h: b.rows.at(-1)!.y + b.rows.at(-1)!.h - b.rows[0].y + 40,
    })),
    ...other,
  ]
  return !reserved.some(
    (area) =>
      area.x < box.x + box.w + 4 &&
      area.x + area.w + 4 > box.x &&
      area.y < box.y + box.h + 4 &&
      area.y + area.h + 4 > box.y
  )
}
function validateItems(paper: Paper, view: PagePlan) {
  const items = paper.sheet?.items ?? []
  for (const [i, item] of items.entries()) {
    if (!freeSpace(item, view, items.slice(0, i)))
      throw new Error(
        'Move or remove ' +
          (item.kind === 'line' ? 'divider' : 'note') +
          ' ' +
          (i + 1) +
          '. Keep a gap from other items, answers and scanner marks.'
      )
  }
}

function units(q: Question) {
  if (q.mode !== 'integer') return 1
  const digits = q.integerDigits ?? 3
  if (!Number.isInteger(digits) || digits < 1 || digits > 9) throw new Error('Choose 1 to 9 integer digits.')
  return q.integerGrid ? digits + Number(!!q.integerSigned) + 1 : 1
}

/** Split contiguous questions into non-empty columns. Minimise the heaviest
 * column before drawing so no integer grid is ever split over two columns.
 */
function balance(weights: number[], count: number) {
  const sum = [0]
  for (const w of weights) sum.push(sum[sum.length - 1] + w)
  let low = Math.max(...weights),
    high = sum[weights.length]
  while (low < high) {
    const cap = Math.floor((low + high) / 2)
    let groups = 1,
      used = 0
    for (const weight of weights) {
      if (used + weight > cap) {
        groups++
        used = 0
      }
      used += weight
    }
    if (groups > count) low = cap + 1
    else high = cap
  }
  const spans: number[] = []
  let i = 0
  for (let c = 0; c < count; c++) {
    const start = i
    while (i < weights.length - (count - 1 - c) && sum[i + 1] - sum[start] <= low) i++
    spans.push(i - start)
  }
  return spans
}

/** Version 2 frame for mixed questions and customised layouts. The classic
 * planner above is intentionally preserved for previously issued sheets.
 */
function flexible(paper: Paper): PagePlan {
  const { questions, options, sheet: d } = paper
  if (!Number.isInteger(options) || options < 2 || options > 10)
    throw new Error('Choose between 2 and 10 answer options.')
  if (questions.length < 1 || questions.length > 100) throw new Error('Choose between 1 and 100 questions.')
  if (new Set(paper.fields.map((f) => f.id)).size !== paper.fields.length)
    throw new Error('Every student field must have a different identifier.')
  const weights = questions.map(units)
  const total = weights.reduce((a, b) => a + b, 0)
  const letter = questions.some((q) => q.mode === 'one' || q.mode === 'all')
  const numeric = questions.some((q) => (q.mode === 'integer' && !q.integerGrid) || q.mode === 'written')
  const grid = questions.some((q) => q.mode === 'integer' && q.integerGrid)
  const large = d?.density === 'large'
  const compact = d?.density === 'compact'
  const gutter = d?.gutter ?? 14
  const frame = BODY * ((d?.width ?? 100) / 100)
  const origin = MARGIN + ((BODY - frame) * (d?.align ?? 50)) / 100
  const layouts: PagePlan[] = []
  const preference = total <= 15 ? 1 : total <= 40 ? 2 : total <= 72 ? 3 : 4
  for (const dense of compact || large ? [compact] : [false, true]) {
    const info = details(paper, dense)
    const instructionBottom = info.instructionTop + 43
    const headingTop = instructionBottom + 14
    const gridTop = headingTop + 39
    for (let count = 1; count <= Math.min(questions.length, 4); count++) {
      if (d?.columns && count !== d.columns) continue
      const width = (frame - (count - 1) * gutter) / count
      const numberWidth = large ? 36 : count <= 2 ? 32 : 23
      const step = (width - numberWidth - 3) / options
      const gridStart = large ? 52 : 38
      const spacing = (width - gridStart - 3) / 10
      if (
        (letter && step < (large ? 17 : 10.7)) ||
        (grid && spacing < (large ? 16 : 10.7)) ||
        (numeric && width - numberWidth < (large ? 142 : 94))
      )
        continue
      const spans = balance(weights, count)
      const order = inOrder(count, d?.order)
      const maxPitch = large ? 43 : compact ? 21 : grid ? 23 : 32
      let pitch = maxPitch,
        idx = 0
      for (const [c, n] of spans.entries()) {
        const height = weights.slice(idx, idx + n).reduce((a, b) => a + b, 0)
        pitch = Math.min(pitch, (BOTTOM - 1 - gridTop - (d?.offsets?.[c] ?? 0)) / height)
        idx += n
      }
      if (pitch < (large ? 23 : numeric ? 17 : grid ? 13.5 : 11.8)) continue
      const cap = large ? 10 : 7.5
      const radius = Math.min(cap, pitch * 0.319, step * 0.352)
      const digitRadius = Math.min(cap, pitch * 0.319, spacing * 0.352)
      const answers: AnswerRow[] = [],
        blocks: Block[] = []
      for (const [c, length] of spans.entries()) {
        const x = origin + order.indexOf(c) * (width + gutter)
        const rows: AnswerRow[] = []
        let y = gridTop + (d?.offsets?.[c] ?? 0)
        for (let n = 0; n < length; n++) {
          const index = answers.length
          const q = questions[index]
          const row: AnswerRow = { x, y, w: width, h: weights[index] * pitch, index, bubbles: [] }
          if (q.mode === 'integer' && q.integerGrid) {
            row.grid = Array.from({ length: weights[index] - 1 }, (_, r) => {
              const sign = r === 0 && q.integerSigned
              return Array.from({ length: sign ? 2 : 10 }, (_, digit) => ({
                x: x + gridStart + (sign ? (digit ? 6.5 : 2.5) : digit + 0.5) * spacing,
                y: y + (r + 1.5) * pitch,
                value: sign ? (digit ? '-' : '+') : String(digit),
                radius: digitRadius,
              }))
            })
          } else if (q.mode === 'all' || q.mode === 'one') {
            row.bubbles = Array.from({ length: options }, (_, i) => ({
              x: x + numberWidth + (i + 0.5) * step,
              y: y + pitch / 2,
              value: LABELS[i],
              radius,
            }))
          }
          rows.push(row)
          answers.push(row)
          y += row.h
        }
        blocks.push({ x, width, numberWidth, rows, step })
      }
      const view = { ...info, instructionBottom, headingTop, gridTop, blocks, answers }
      if (count === preference || d?.columns) return view
      layouts.push(view)
    }
    if (layouts.length) break
  }
  if (!layouts.length)
    throw new Error(
      'The selected layout cannot fit safely on one sheet. Try automatic columns, less spacing' +
        (grid ? ', fewer digit grids or integer boxes.' : ', or fewer fields or questions.')
    )
  return layouts.sort(
    (a, b) => Math.abs(a.blocks.length - preference) - Math.abs(b.blocks.length - preference)
  )[0]
}
