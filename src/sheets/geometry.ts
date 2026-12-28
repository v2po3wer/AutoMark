import type { Paper } from '../core/types'
import type { SheetDesign } from './design'

export const printSizes = { a4: [210, 297], a3: [297, 420], letter: [215.9, 279.4] } as const

/** Change the stock size by positioning one intact calibrated frame on the page.
 * The printed corner squares always have the same relationship to every ring.
 */
export function pageFrame(d?: SheetDesign) {
  const [w, h] =
    d?.size === 'custom' && d.custom
      ? [d.custom.width, d.custom.height]
      : printSizes[d?.size === 'custom' ? 'a4' : (d?.size ?? 'a4')]
  const scale = Math.min(w / 210, h / 297)
  const pt = 72 / 25.4
  return {
    w,
    h,
    scale,
    width: w * pt,
    height: h * pt,
    x: ((w - 210 * scale) * pt) / 2,
    y: ((h - 297 * scale) * pt) / 2,
  }
}

export function inOrder(count: number, preferred?: readonly number[]) {
  const order = (preferred ?? []).filter((i) => i < count)
  for (let i = 0; i < count; i++) if (!order.includes(i)) order.push(i)
  return order
}

/** Version 2 geometry inputs in a fixed order. Do not add typography,
 * scoring or the answer key here. Old single/multiple choice papers without
 * a physical change keep their exact version 1 tag and planning algorithm.
 */
export function geometry(paper: Paper) {
  const d = paper.sheet
  const offset = d?.offsets?.slice() ?? []
  while (offset.length && !offset.at(-1)) offset.pop()
  const fields = inOrder(paper.fields.length, d?.fieldOrder)
  const columns = inOrder(4, d?.order)
  const layoutChange = !!(
    d?.columns ||
    (d?.density && d.density !== 'regular') ||
    (d?.gutter != null && d.gutter !== 14) ||
    (d?.width != null && d.width !== 100) ||
    offset.length ||
    columns.some((id, i) => id !== i) ||
    fields.some((id, i) => id !== i) ||
    d?.fieldOffset ||
    d?.instructionOffset
  )
  if (!layoutChange && !paper.questions.some((q) => q.mode === 'integer' || q.mode === 'written')) return
  return [
    2,
    d?.density ?? 'regular',
    d?.columns ?? 0,
    d?.gutter ?? 14,
    d?.width ?? 100,
    (d?.width ?? 100) === 100 ? 50 : (d?.align ?? 50),
    offset,
    columns,
    fields,
    d?.fieldOffset ?? 0,
    d?.instructionOffset ?? 0,
    paper.questions.map((q) =>
      q.mode === 'integer'
        ? ['i', q.integerDigits ?? 3, !!q.integerSigned, !!q.integerGrid]
        : q.mode === 'written'
          ? 'w'
          : 'm'
    ),
  ]
}
