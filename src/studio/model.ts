/** A studio design contains layout and merge instructions only. Recipients are
 * always resolved against the current project, never copied into a template. */
import { z } from 'zod'
import { printableImage } from '../print/images'

export const kinds = {
  certificate: 'Certificate',
  report: 'Results slip',
  invitation: 'Invitation',
  letter: 'Family letter',
  labels: 'Envelope labels',
  register: 'Attendance register',
  seating: 'Seating list',
  checklist: 'Distribution checklist',
  order: 'Award list',
  staff: 'Staff summary',
  houses: 'House standings',
} as const
export type StudioKind = keyof typeof kinds
export type PrintSlot = 'report' | 'certificate' | 'invitation'
export const attachable = (kind: StudioKind): kind is PrintSlot =>
  kind === 'report' || kind === 'certificate' || kind === 'invitation'
export const usesList = (kind: StudioKind) =>
  ['register', 'seating', 'checklist', 'order', 'staff', 'houses'].includes(kind)
export const canUseRegister = (kind: StudioKind) => ['register', 'seating', 'labels'].includes(kind)
export const sourceHint = (kind: StudioKind) => {
  switch (kind) {
    case 'certificate':
    case 'order':
      return 'Award recipients'
    case 'invitation':
      return 'One per invitation'
    case 'staff':
      return 'Paper averages'
    case 'houses':
      return 'Configured house points'
    case 'register':
    case 'seating':
    case 'labels':
      return 'Register or marked scripts'
    default:
      return 'Scored scripts'
  }
}

const ref = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,90}$/)
  .refine((value) => !['__proto__', 'prototype', 'constructor'].includes(value))
const hex = z.string().regex(/^#[a-f0-9]{6}$/i)
const tint = z.union([z.enum(['ink', 'accent', 'paper', 'wash', 'muted']), hex])
const mm = z.number().min(0).max(297)
const field = z
  .string()
  .min(1)
  .max(96)
  .regex(/^[^{}\r\n]*$/)
const image = z
  .string()
  .max(4_000_000)
  .regex(/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/)
  .refine(printableImage, 'Use a printable JPEG or PNG.')
const when = z
  .object({
    token: field,
    op: z.enum(['exists', 'missing', 'is', 'isNot']),
    value: z.string().max(160),
  })
  .strict()

export const shapeChoices = ['box', 'outline', 'band', 'medal', 'circle'] as const
export const fonts = {
  sans: 'Sans',
  sansBold: 'Sans bold',
  serif: 'Serif',
  serifBold: 'Serif bold',
  italic: 'Serif italic',
}
const column = z
  .object({
    token: field,
    title: z.string().trim().min(1).max(40),
    parts: z.number().int().min(1).max(12),
  })
  .strict()
const common = {
  x: mm,
  y: mm,
  w: mm.min(1),
  h: mm.min(1),
  colour: tint,
  when: when.optional(),
}
const blockSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...common,
      type: z.literal('text'),
      text: z.string().max(3000),
      font: z.enum(['sans', 'sansBold', 'serif', 'serifBold', 'italic']),
      size: z.number().min(7).max(112),
      align: z.enum(['left', 'center', 'right']),
    })
    .strict(),
  z.object({ ...common, type: z.literal('image'), data: image }).strict(),
  z.object({ ...common, type: z.literal('logo') }).strict(),
  z.object({ ...common, type: z.literal('shape'), shape: z.enum(shapeChoices) }).strict(),
  z
    .object({
      ...common,
      type: z.literal('table'),
      columns: z.array(column).min(1).max(8),
      rowHeight: z.number().min(7).max(22),
    })
    .strict(),
])
export type Block = z.infer<typeof blockSchema>
export type TextBlock = Extract<Block, { type: 'text' }>
export type ListBlock = Extract<Block, { type: 'table' }>
export type Ink = Block['colour']
export type Bounds = Pick<Block, 'x' | 'y' | 'w' | 'h'>
export const mmPoint = 72 / 25.4
/** Labels use a 2 x 7 cutting grid with 9 mm and 15.5 mm unprinted margins. */
export function pageMM(kind: StudioKind, landscape: boolean) {
  return kind === 'labels' ? { w: 96, h: 38 } : landscape ? { w: 297, h: 210 } : { w: 210, h: 297 }
}
const design = z
  .object({
    id: ref,
    title: z.string().trim().min(1).max(90),
    kind: z.enum(Object.keys(kinds) as [StudioKind, ...StudioKind[]]),
    landscape: z.boolean(),
    ink: hex,
    paper: hex,
    accent: hex,
    awardColour: z.boolean(),
    blocks: z.array(blockSchema).min(1).max(56),
    /** Omit to keep this design separate from Print & email. */
    use: z.object({ paperId: ref.optional(), ruleId: ref.optional() }).strict().optional(),
  })
  .strict()
export type Layout = z.infer<typeof design>
export const designSchema = design.superRefine((t, ctx) => {
  function invalid(message: string) {
    ctx.addIssue({ code: 'custom', message })
  }
  const bounds = pageMM(t.kind, t.landscape)
  if (t.kind === 'labels' && t.landscape) invalid('The label grid is portrait.')
  if (t.blocks.some((b) => b.x + b.w > bounds.w + 0.001 || b.y + b.h > bounds.h + 0.001))
    invalid('Keep every item inside the page.')
  const tables = t.blocks.filter((b) => b.type === 'table')
  if (tables.length !== (usesList(t.kind) ? 1 : 0))
    invalid('A list design needs one table. Other designs must not contain tables.')
  if (tables.some((b) => b.when || b.w < 40 || b.h < 2 * b.rowHeight))
    invalid('The table needs space for headings and at least one visible row.')
  if (t.blocks.reduce((n, b) => n + (b.type === 'image' ? b.data.length : 0), 0) > 8_000_000)
    invalid('Reduce the artwork in this design.')
  if (t.use && (!attachable(t.kind) || (t.kind === 'report' && t.use.ruleId)))
    invalid('This design cannot be applied to those documents.')
})
export const sameScope = (a: Layout, b: Layout) =>
  !!a.use && !!b.use && a.kind === b.kind && a.use.paperId === b.use.paperId && a.use.ruleId === b.use.ruleId
export const studioSchema = z
  .object({ templates: z.array(designSchema).max(50) })
  .strict()
  .superRefine(({ templates }, ctx) => {
    const seen = new Set<string>()
    let bytes = 0
    for (const [i, t] of templates.entries()) {
      if (seen.has(t.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate studio identifier.' })
      seen.add(t.id)
      if (t.use && templates.slice(0, i).some((a) => sameScope(a, t)))
        ctx.addIssue({ code: 'custom', message: 'Multiple designs for the same recipients.' })
      for (const b of t.blocks) if (b.type === 'image') bytes += b.data.length
    }
    if (bytes > 32_000_000)
      ctx.addIssue({ code: 'custom', message: 'Reduce the total studio artwork below 24 MB.' })
  })
export type StudioBook = z.infer<typeof studioSchema>
export function selectDesign(
  book: StudioBook | undefined,
  kind: PrintSlot,
  paperId: string,
  ruleId?: string
) {
  // Specific paper + rule wins, then rule, then paper, then the common layout.
  let choice: Layout | undefined,
    best = -1
  for (const t of book?.templates ?? []) {
    const use = t.use
    if (
      !use ||
      t.kind !== kind ||
      (use.paperId && use.paperId !== paperId) ||
      (use.ruleId && use.ruleId !== ruleId)
    )
      continue
    const priority = Number(!!use.paperId) + Number(!!use.ruleId) * 2
    if (priority > best) {
      best = priority
      choice = t
    }
  }
  return choice
}
export function keepDesign(book: StudioBook | undefined, draft: Layout) {
  // Replacing a scope switches off the older design but never deletes it.
  const templates = book?.templates ?? []
  const found = templates.some((t) => t.id === draft.id)
  const next = templates.map((t) => {
    if (t.id === draft.id) return draft
    return sameScope(t, draft) ? { ...t, use: undefined } : t
  })
  if (!found) next.push(draft)
  const result = studioSchema.safeParse({ templates: next })
  if (!result.success) throw new Error(result.error.issues[0].message)
  return result.data
}
const portable = z
  .object({ format: z.literal('AutoMark Design'), version: z.literal(1), layout: designSchema })
  .strict()
export function packDesign(t: Layout) {
  const { use: _, ...layout } = designSchema.parse(t)
  return new TextEncoder().encode(JSON.stringify({ format: 'AutoMark Design', version: 1, layout }))
}
export const designLimit = 10_000_000
export function unpackDesign(bytes: Uint8Array): Layout {
  if (bytes.byteLength > designLimit) throw new Error('Choose a design under 10 MB.')
  try {
    const data = portable.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
    // Importing a design must never override active delivery settings or IDs.
    const { use: _, ...layout } = data.layout
    return { ...layout, id: crypto.randomUUID() }
  } catch {
    throw new Error('This design is damaged or unsupported. Choose a valid AutoMark .amdesign file.')
  }
}

const round = (v: number) => Math.round(v * 10) / 10
const clamp = (v: number, min: number, max: number) => round(Math.max(min, Math.min(v, max)))
/** Shared clipping and snapping for pointer drag, keyboard movement, inspector entry and rotation. */
export function position(
  t: Pick<Layout, 'kind' | 'landscape'>,
  b: Block,
  patch: Partial<Bounds>,
  snap = false
): Block {
  const page = pageMM(t.kind, t.landscape)
  const val = (v: number | undefined, current: number) =>
    v == null || !Number.isFinite(v) ? current : snap ? Math.round(v / 2) * 2 : v
  const w = clamp(val(patch.w, b.w), b.type === 'table' ? 40 : 1, page.w)
  const h = clamp(val(patch.h, b.h), b.type === 'table' ? 2 * b.rowHeight : 1, page.h)
  // Height and width can grow to the page edges before the item moves.
  const x = clamp(val(patch.x, b.x), 0, page.w - w)
  const y = clamp(val(patch.y, b.y), 0, page.h - h)
  return { ...b, x, y, w, h }
}
export function rotateLayout(t: Layout): Layout {
  if (t.kind === 'labels') return t
  const next = { ...t, landscape: !t.landscape }
  const before = pageMM(t.kind, t.landscape),
    after = pageMM(t.kind, next.landscape)
  const a = after.w / before.w,
    b = after.h / before.h
  next.blocks = t.blocks.map((block) =>
    position(next, block, { x: block.x * a, y: block.y * b, w: block.w * a, h: block.h * b })
  )
  return next
}
