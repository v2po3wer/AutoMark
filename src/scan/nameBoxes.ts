import type { Box } from '../core/types'

/** In PDF points. Blank forms keep the same details row and answer geometry.
 * Labels sit outside the recognition regions. The surname has extra space. */
export function nameBoxes(row: Box) {
  const gap = 12
  const label = [63, 56]
  const available = row.w - label[0] - label[1] - gap
  const first = available * 0.46
  const top = row.y + 1
  const bottom = row.y + row.h / 2 + Math.min(11, row.h / 2 - 0.8)
  const part = (title: string, x: number, labelWidth: number, w: number) => ({
    title,
    labelX: x,
    labelWidth,
    x: x + labelWidth,
    y: top,
    w,
    h: bottom - top,
  })
  return [
    part('First name', row.x, label[0], first),
    part('Surname', row.x + label[0] + first + gap, label[1], available - first),
  ] as const
}

/** Keep printed edges out of ink detection even after registration and JPEG compression. */
export function inside(box: Box) {
  return { x: box.x + 2, y: box.y + 1.7, w: box.w - 4, h: box.h - 3.4 }
}
