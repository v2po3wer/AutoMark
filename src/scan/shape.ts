import { grey, type Circle } from './alignment'
import type { Pixels } from './registration'

export type Shape = {
  filled: boolean
  trace: boolean
  tick: boolean
  outside: 'line' | 'loop' | undefined
}

// A fixed lattice makes connected regions comparable across different
// bubble radii. The empty margin bounds the component walk.
const size = 19
const mid = (size - 1) / 2
const points = Array.from({ length: size * size }, (_, i) => {
  const x = (i % size) - mid,
    y = Math.floor(i / size) - mid
  const square = x * x + y * y
  return { i, x, y, square }
}).filter((p) => p.square <= 64)
const neighbours = [-size - 1, -size, -size + 1, -1, 1, size - 1, size, size + 1]
const angles = Array.from({ length: 48 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 24),
  y: Math.sin((i * Math.PI) / 24),
}))

/**
 * Look outside the printed ring for a further outline or a pen stroke
 * extending well beyond opposite edges. Neither is safe evidence of an
 * intended selection. Ignore isolated incidental strokes beside a circle.
 */
function outsideMark(p: Pixels, c: Circle, cutoff: number, bits: Uint8Array): Shape['outside'] {
  const { x, y, r } = c
  const near = r + Math.max(3.2, r * 0.2)
  const far = r + Math.max(4.8, r * 0.38)
  let extent = 0
  const arcs = [0, 0, 0, 0]
  for (let i = 0; i < 48; i++) {
    const { x: u, y: v } = angles[i]
    const a = grey(p, x + near * u, y + near * v) < cutoff
    const b = grey(p, x + far * u, y + far * v) < cutoff
    if (a || b || grey(p, x + (near + far) * 0.5 * u, y + (near + far) * 0.5 * v) < cutoff) {
      extent++
      arcs[Math.floor(i / 12)]++
    }
    bits[i] = Number(a && b)
  }
  if (extent >= 18 && arcs.every((n) => n >= 2)) return 'loop'
  for (let i = 0; i < 24; i++) {
    if (bits[i] && (bits[24 + i] || bits[i + 23] || bits[(i + 25) % 48])) return 'line'
  }
}

/** One connected region with two arms, a low corner and rising right edge.
 * A second, native-resolution check in the density pass is required too.
 * X marks are intentionally excluded as they might be cancellations.
 */
function tick(points: Uint16Array, count: number) {
  if (count < 14 || count > 61) return false
  let left = 8,
    right = -8,
    top = 8,
    bottom = -8
  const limits = Array.from({ length: 17 }, () => ({ low: 8, high: -8 }))
  for (let n = 0; n < count; n++) {
    const i = points[n]
    const u = (i % size) - mid,
      v = Math.floor(i / size) - mid
    left = Math.min(left, u)
    right = Math.max(right, u)
    top = Math.min(top, v)
    bottom = Math.max(bottom, v)
    const x = limits[u + 8]
    x.low = Math.min(x.low, v)
    x.high = Math.max(x.high, v)
  }
  if (left > -4 || right < 4 || top > -3 || bottom < 2 || bottom >= 8) return false
  const centre = (x: number) => (limits[x + 8].low + limits[x + 8].high) / 2
  const start = centre(left),
    end = centre(right)
  if (start < -3.5 || start > 1.5 || end > -2 || end > start - 1.5) return false
  let corner = left
  for (let x = left; x <= right; x++) {
    const column = limits[x + 8]
    if (column.high - column.low > 4 || column.high < column.low) return false
    if (centre(x) > centre(corner)) corner = x
  }
  if (corner < -4 || corner > 1 || corner - left < 2 || right - corner < 5) return false
  const peak = centre(corner)
  if (peak - start < 2.3 || peak - end < 4.5) return false
  for (let x = left; x <= right; x++) {
    const expected =
      x <= corner
        ? start + ((peak - start) * (x - left)) / (corner - left)
        : peak + ((end - peak) * (x - corner)) / (right - corner)
    if (Math.abs(centre(x) - expected) > 1.4) return false
  }
  return true
}

/**
 * An alternative to average ink density. Binarise against locally measured
 * outer paper, flood-fill connected strokes and require the dominant region
 * to occupy the centre and all four quadrants. A small or faint component
 * stays available for review even if it cannot make the mean dark enough.
 * No mark or score from the density reader is passed into this function.
 */
export function shapeProbe(p: Pixels, black: number) {
  const mask = new Uint8Array(size * size)
  const queue = new Uint16Array(size * size)
  const bits = new Uint8Array(48)
  const paper = new Uint8Array(16)
  return (c: Circle, acceptTick: boolean): Shape => {
    const { x, y, r } = c
    for (let i = 0; i < paper.length; i++) {
      const direction = angles[i * 3]
      paper[i] = grey(p, x + direction.x * (r + 3.2), y + direction.y * (r + 3.2))
    }
    paper.sort()
    const white = paper[11]
    const contrast = Math.max(38, white - black)
    const dark = white - Math.max(15, 0.22 * contrast)
    const weak = white - Math.max(11, 0.092 * contrast)
    const residue = white - Math.max(11, 0.066 * contrast)
    const spacing = Math.min(r * 0.71, Math.max(r * 0.51, r - 3.1)) / 8
    let area = 0,
      core = 0,
      trace = 0,
      faintCore = 0,
      residueCore = 0
    for (const pt of points) {
      const value = grey(p, x + spacing * pt.x, y + spacing * pt.y)
      if (pt.square <= 25 && value < residue) residueCore++
      if (value < weak) {
        trace++
        if (pt.square <= 25) faintCore++
      }
      if (value < dark) {
        mask[pt.i] = 1
        area++
        if (pt.square <= 25) core++
      }
    }

    let largest = 0,
      supported = 0,
      centred = false
    if (area)
      for (const pt of points) {
        if (!mask[pt.i]) continue
        let count = 1
        queue[0] = pt.i
        mask[pt.i] = 0
        const quadrants = [0, 0, 0, 0]
        let inside = false
        for (let i = 0; i < count; i++) {
          const index = queue[i]
          const u = (index % size) - mid,
            v = Math.floor(index / size) - mid
          quadrants[Number(u > 0) + 2 * Number(v > 0)]++
          if (u * u + v * v <= 25) inside = true
          for (const offset of neighbours) {
            const n = index + offset
            if (mask[n]) {
              mask[n] = 0
              queue[count++] = n
            }
          }
        }
        if (count > largest) {
          largest = count
          supported = Math.min(...quadrants)
          centred = inside
        }
      }
    const filled = core >= 48 && largest >= 99 && supported >= 12
    const outside = outsideMark(p, c, white - Math.max(22, contrast * 0.36), bits)
    const isTick =
      acceptTick &&
      !outside &&
      r >= 10 &&
      area === largest &&
      trace <= area + 26 &&
      residueCore <= core + 26 &&
      tick(queue, area)
    const partial = largest >= 6 && centred
    // The paper surrounding each ring can be a little darker than the
    // white interior on striped forms. Also check a diffuse remnant across
    // two thirds of the 81 central samples, away from the printed edge.
    const erasure = (trace >= 43 && faintCore >= 15) || residueCore >= 54
    return {
      filled,
      outside,
      tick: isTick,
      trace: !filled && (partial || erasure || core >= 5),
    }
  }
}

/**
 * Second vote for optional ticks. Measure the vertical centre of gravity
 * of native ink in each occupied column, then check the two ramps. Reject
 * broken or doubled strokes, heavy filling and ink outside the clear core.
 */
export function inkTick(p: Pixels, c: Circle, white: number, black: number) {
  const { x, y, r } = c
  if (r < 10) return false
  const threshold = Math.max(18, (white - black) * 0.33)
  const extent = r * 0.74
  const curve: number[] = []
  let gap = false
  for (let i = Math.floor(x - extent); i <= x + extent; i++) {
    let sum = 0,
      total = 0,
      span = 0
    for (let j = Math.floor(y - extent); j <= y + extent; j++) {
      const u = i + 0.5 - x,
        v = j + 0.5 - y
      if (u * u + v * v > extent * extent) continue
      const ink = white - grey(p, i, j)
      if (ink < threshold) continue
      sum += v * ink
      total += ink
      span++
    }
    if (!total) {
      if (curve.length) gap = true
      continue
    }
    if (gap || span > r * 0.43) return false
    if (!curve.length && i + 0.5 > x - 0.26 * r) return false
    curve.push(sum / total)
  }
  if (curve.length < r * 0.59) return false
  const low = Math.max(...curve),
    bend = curve.indexOf(low)
  if (low < r * 0.14 || low - curve[0] < r * 0.17 || curve.at(-1)! > -r * 0.12) return false
  if (bend < 2 || bend > curve.length * 0.54 || curve.length - 1 - bend < 4) return false
  for (let i = 1; i < curve.length; i++) {
    const d = curve[i] - curve[i - 1]
    if ((i <= bend && d < -0.85) || (i > bend && d > 0.85) || Math.abs(d) > 2.4) return false
  }
  return true
}
