import type { Script } from '../core/types'
import { divided } from '../scan/routing'
import { inside, nameBoxes } from '../scan/nameBoxes'
import { PAGE, type FieldRow } from '../scan/layout'
import { readStrip } from './strip'

/** PDF points to image pixels. The two margins preserve the original Classic
 * view and allow the specialist models to see letters close to the rule. */
export function nameRegion(
  box: Pick<FieldRow, 'x' | 'y' | 'w' | 'h' | 'labelWidth'>,
  width: number,
  height: number
) {
  const x = width / PAGE.width,
    y = height / PAGE.height
  const left = Math.round((box.x + box.labelWidth + 1) * x)
  const top = Math.round((box.y + 0.5) * y)
  const line = box.y + box.h / 2 + Math.min(11, box.h / 2 - 0.8)
  return {
    left,
    top,
    width: Math.round((box.x + box.w - 1) * x) - left,
    height: Math.floor((line - 0.3) * y) - top,
    classicHeight: Math.floor((line - 1.6) * y) - top,
  }
}

/** The extra bottom rows cannot turn a blank or a printed rule into a name.
 * If the extended view picks up the line, keep the original ink bounds. */
export function fieldViews(
  image: Pick<ImageData, 'width' | 'height' | 'data'>,
  classicHeight = image.height
) {
  const { width, height, data } = image
  if (!Number.isInteger(classicHeight) || classicHeight < 1 || classicHeight > height)
    throw new Error('Invalid name area.')
  const classic = readStrip({
    width,
    height: classicHeight,
    data: data.subarray(0, width * classicHeight * 4),
  })
  if (!classic) return
  const full = classicHeight === height ? classic : readStrip(image)
  const specialist =
    full && full.w <= classic.w * 1.25 && full.w >= classic.w * 0.85 && full.h >= classic.h * 0.85
      ? full
      : classic
  return { classic, specialist }
}

export function nameRegions(
  row: FieldRow,
  script: Pick<Script, 'nameLayout'>,
  width: number,
  height: number
) {
  if (!divided(row.field) || script.nameLayout === 'single') return [nameRegion(row, width, height)]
  const sx = width / PAGE.width,
    sy = height / PAGE.height
  return nameBoxes(row).map((box) => {
    const inner = inside(box)
    const left = Math.round(inner.x * sx),
      top = Math.round(inner.y * sy)
    const bottom = Math.floor((box.y + box.h - 0.8) * sy)
    return {
      left,
      top,
      width: Math.round((inner.x + inner.w) * sx) - left,
      height: bottom - top,
      classicHeight: Math.floor((inner.y + inner.h) * sy) - top,
    }
  })
}
