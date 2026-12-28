import { PAGE, type Bubble } from './layout'
import type { Pixels } from './registration'

export type Circle = {
  x: number
  y: number
  r: number
  support: number
  dx: number
  dy: number
}

export function grey(pixels: Pixels, x: number, y: number) {
  const offset = (Math.floor(y) * pixels.width + Math.floor(x)) * 4
  const p = pixels.data
  return (77 * p[offset] + 150 * p[offset + 1] + 29 * p[offset + 2]) >>> 8
}

const rays = Array.from({ length: 16 }, (_, i) => ({
  u: Math.cos((i * Math.PI) / 8),
  v: Math.sin((i * Math.PI) / 8),
}))

/**
 * Check the dark printed ring against the paper immediately outside it.
 * The mark in the central disc deliberately plays no role in fitting the
 * geometry. Otherwise an off-centre pencil stroke could pull the measuring
 * window towards itself. A vote needs an edge in the expected direction.
 */
function rim(p: Pixels, x: number, y: number, r: number, stride = 1) {
  let support = 0
  for (let i = 0; i < rays.length; i += stride) {
    const { u, v } = rays[i]
    const a = x + r * u,
      b = y + r * v
    const outside = grey(p, a + 2.85 * u, b + 2.85 * v)
    const edge = Math.min(
      grey(p, a, b),
      grey(p, a - 0.78 * u, b - 0.78 * v),
      grey(p, a + 0.78 * u, b + 0.78 * v)
    )
    support += Math.min(1, Math.max(0, (outside - edge - 7) / Math.max(16, outside * 0.29)))
  }
  return (support * stride) / rays.length
}

/**
 * Global perspective correction handles the four corners. Mild paper curl
 * or a feed roller can still move an interior row by a few pixels. Search
 * only within one radius, less than half of the inter-circle pitch even on
 * compact forms. Do not repair a missing ring from the location of a mark.
 */
function locate(p: Pixels, b: Bubble): Circle {
  const x = (b.x * p.width) / PAGE.width
  const y = (b.y * p.height) / PAGE.height
  const r = (b.radius * p.width) / PAGE.width
  const nominal = rim(p, x, y, r)
  const circle = { x, y, r, support: nominal, dx: 0, dy: 0 }
  if (nominal >= 0.83) return circle

  const radius = Math.min(13, Math.floor(0.9 * r))
  const step = radius < 8 ? 2 : 3
  let best = nominal
  function consider(dx: number, dy: number, stride: number) {
    const distance = dx * dx + dy * dy
    if (distance > radius * radius || !distance) return
    const support = rim(p, x + dx, y + dy, r, stride)
    const score = support - 0.07 * (distance / (radius * radius))
    if (score > best) {
      best = score
      circle.dx = dx
      circle.dy = dy
    }
  }
  const extent = step * Math.floor(radius / step)
  for (let v = -extent; v <= extent; v += step)
    for (let u = -extent; u <= extent; u += step) consider(u, v, 2)
  // Refine on all 16 radial checks. The first pass used alternating rays.
  const { dx: firstX, dy: firstY } = circle
  best = nominal
  circle.dx = circle.dy = 0
  for (let v = firstY - 2; v <= firstY + 2; v++)
    for (let u = firstX - 2; u <= firstX + 2; u++) consider(u, v, 1)
  if (best >= 0.69 && best > nominal + 0.12) {
    circle.x += circle.dx
    circle.y += circle.dy
    circle.support = rim(p, circle.x, circle.y, r)
  } else {
    circle.dx = circle.dy = 0
  }
  return circle
}

export function alignRow(pixels: Pixels, bubbles: Bubble[]) {
  const centres = bubbles.map((b) => locate(pixels, b))
  let suspect = false
  let shifted = false
  for (let i = 0; i < centres.length; i++) {
    const { dx, dy, r, support } = centres[i]
    const moved = Math.hypot(dx, dy)
    if (moved >= 1) shifted = true
    if (support < 0.44 || (moved > r * 0.6 && support < 0.73)) suspect = true
    // An isolated crease or competing edge should be inspected even if the
    // measured shading appears unambiguous. Smooth drift is usually harmless.
    if (i) {
      const prev = centres[i - 1]
      if (Math.hypot(dx - prev.dx, dy - prev.dy) > Math.max(5, r * 0.55)) suspect = true
    }
  }
  return { centres, suspect, shifted }
}
