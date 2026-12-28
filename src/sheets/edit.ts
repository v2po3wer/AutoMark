import type { Box, Paper } from '../core/types'
import { BODY, freeSpace, MARGIN, PAGE, type PagePlan } from '../scan/layout'
import { inOrder } from './geometry'
import type { SheetDesign, SheetItem } from './design'

export type Part =
  | 'page'
  | 'heading'
  | 'logo'
  | 'details'
  | 'instructions'
  | `field-${number}`
  | `block-${number}`
  | `item-${number}`
export type Zone = { key: Part; label: string; box: Box; move: 'xy' | 'x' | 'y' | 'order' | 'none' }
export function partIndex(part: Part) {
  return Number(part.split('-')[1] ?? 0)
}
export const baseDesign: SheetDesign = { version: 2 }
export function change(p: Paper, patch: Partial<SheetDesign>): Paper {
  return { ...p, sheet: { ...baseDesign, ...p.sheet, ...patch } }
}
export function editItem(p: Paper, id: number, item: Partial<SheetItem>) {
  return change(p, { items: p.sheet?.items?.map((x, i) => (i === id ? { ...x, ...item } : x)) })
}
export function place(p: Paper, view: PagePlan, kind: SheetItem['kind']): SheetItem {
  const existing = p.sheet?.items ?? []
  if (existing.length >= 10) throw new Error('You can add up to ten notes and dividers to one sheet.')
  const text = kind === 'text'
  // Start below the answers. Try shorter widths, then the free corners.
  const lower = Math.ceil(Math.max(...view.answers.map((r) => r.y + r.h)) + 12)
  for (const w of text ? [248, 192, 130] : [510, 250, 145]) {
    const h = text ? 32 : 6
    const xs = [MARGIN, Math.floor(PAGE.width - MARGIN - w), Math.floor((PAGE.width - w) / 2)]
    for (const start of [lower, 110]) {
      for (let y = start; y + h <= 762; y += 4)
        for (const x of xs) {
          if (freeSpace({ x, y, w, h }, view, existing)) {
            return {
              kind,
              x,
              y,
              w,
              h,
              text: text ? 'Add your note here' : '',
              size: 11,
              bold: false,
              align: 'left',
            }
          }
        }
    }
  }
  throw new Error('There is no clear space. Try Compact spacing or move an existing item.')
}

export function zones(p: Paper, v: PagePlan): Zone[] {
  const d = p.sheet
  const parts: Zone[] = [
    { key: 'heading', label: 'Heading', box: { x: MARGIN + 74, y: 38, w: BODY - 148, h: 64 }, move: 'x' },
    ...(d?.logo === 'none'
      ? []
      : [
          {
            key: 'logo',
            label: 'Logo',
            box: { x: d?.logo === 'right' ? PAGE.width - MARGIN - 61 : MARGIN - 3, y: 36, w: 64, h: 64 },
            move: 'x',
          } as Zone,
        ]),
    {
      key: 'instructions',
      label: 'Instructions',
      box: { x: MARGIN, y: v.instructionTop, w: BODY, h: v.instructionBottom - v.instructionTop },
      move: 'y',
    },
  ]
  if (v.fields.length)
    parts.push({
      key: 'details',
      label: 'Candidate details',
      box: { x: MARGIN, y: v.detailsTop - 22, w: BODY, h: 22 },
      move: 'y',
    })
  for (const row of v.fields)
    parts.push({
      key: `field-${p.fields.findIndex((f) => f.id === row.field.id)}`,
      label: row.field.label,
      box: row,
      move: v.fields.length > 1 ? 'order' : 'none',
    })
  v.blocks.forEach(({ x, width, rows }, i) => {
    const first = rows[0],
      last = rows.at(-1)!
    const y = first.y - 39
    parts.push({
      key: `block-${i}`,
      label:
        first === last
          ? 'Question ' + (first.index + 1)
          : 'Questions ' + (first.index + 1) + '–' + (last.index + 1),
      box: { x, y, w: width, h: last.y + last.h - y + 1 },
      move: v.blocks.length > 1 || (d?.width && d.width !== 100) ? 'xy' : 'y',
    })
  })
  d?.items?.forEach((item, i) =>
    parts.push({
      key: `item-${i}`,
      label: (item.kind === 'text' ? 'Note ' : 'Divider ') + (i + 1),
      box: item,
      move: 'xy',
    })
  )
  return parts
}
export function protectedZone(key: Part) {
  return key === 'details' || key === 'instructions' || key.startsWith('block-') || key.startsWith('field-')
}
export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

export function reorder(list: number[], index: number, position: number) {
  const from = list.indexOf(index),
    to = clamp(position, 0, list.length - 1)
  if (from === -1 || from === to) return list
  const next = list.slice()
  next.splice(from, 1)
  next.splice(to, 0, index)
  return next
}

export function moveTo(p: Paper, v: PagePlan, z: Zone, dx: number, dy: number, keyboard = false): Paper {
  const d = p.sheet
  const key = z.key
  const i = partIndex(key)
  if (key === 'logo') {
    return dx && (!keyboard ? Math.abs(dx) > BODY / 4 : true)
      ? change(p, { logo: dx > 0 ? 'right' : 'left' })
      : p
  }
  if (key === 'heading') {
    const aligns = ['left', 'center', 'right'] as const
    return dx
      ? change(p, {
          headingAlign: aligns[clamp(aligns.indexOf(d?.headingAlign ?? 'center') + Math.sign(dx), 0, 2)],
        })
      : p
  }
  if (key === 'instructions')
    return dy ? change(p, { instructionOffset: clamp((d?.instructionOffset ?? 0) + dy, 0, 140) }) : p
  if (key === 'details') return dy ? change(p, { fieldOffset: clamp((d?.fieldOffset ?? 0) + dy, 0, 140) }) : p
  if (key.startsWith('item-')) {
    const item = d?.items?.[i]
    if (!item) return p
    return editItem(p, i, {
      x: clamp(item.x + dx, MARGIN, Math.floor(PAGE.width - MARGIN - item.w)),
      y: clamp(item.y + dy, 110, 762 - item.h),
    })
  }
  if (key.startsWith('field-')) {
    const list = inOrder(v.fields.length, d?.fieldOrder)
    const pos = list.indexOf(i)
    const x = z.box.x + z.box.w / 2 + dx,
      y = z.box.y + z.box.h / 2 + dy
    const target = keyboard
      ? pos + Math.sign(dy || dx)
      : v.fields.findIndex((f) => f.x <= x && x <= f.x + f.w && f.y <= y && y <= f.y + f.h)
    const next = reorder(list, i, target === -1 ? pos : target)
    return next === list ? p : change(p, { fieldOrder: next })
  }
  if (key.startsWith('block-')) {
    const list = inOrder(v.blocks.length, d?.order)
    const from = list.indexOf(i)
    const shift = keyboard ? Math.sign(dx) : Math.round(dx / (z.box.w + (d?.gutter ?? 14)))
    const order = reorder(list, i, from + shift)
    const patch: Partial<SheetDesign> = {}
    if (order !== list) patch.order = order
    else if (dx && d?.width && d.width < 100 && v.blocks.length === 1) {
      patch.align = clamp(Math.round((d.align ?? 50) + (dx * 100) / (BODY * (1 - d.width / 100))), 0, 100)
    }
    if (dy && (order === list || Math.abs(dy) > 16)) {
      const offsets = Array.from({ length: list.length }, (_, n) => d?.offsets?.[n] ?? 0)
      offsets[i] = clamp(offsets[i] + dy, 0, 450)
      patch.offsets = offsets
    }
    if (Object.keys(patch).length) return change(p, patch)
  }
  return p
}
