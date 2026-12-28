import { ANCHOR, PAGE, STRIP, stripLeft, stripY, type Point } from './layout'
import { decode, type Route } from './routing'

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }
type Mark = Point & { area: number; dark: number; priority: number }
type Quad = { points: Mark[]; error: number }
export type Registration = {
  upright: Pixels
  route?: Route
  conflict: boolean
  testConflict: boolean
  damaged: boolean
  black: number
  resolution: number
}

export const UPRIGHT = { width: 1240, height: 1754 }
const spanX = PAGE.width - 2 * ANCHOR.inset
const spanY = PAGE.height - 2 * ANCHOR.inset
const squareFraction = ANCHOR.side ** 2 / (spanX * spanY)

function luma(data: Uint8ClampedArray, i: number) {
  // Composite a transparent PDF background onto white.
  const value = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >>> 8
  return data[i + 3] === 255 ? value : 255 - Math.round(((255 - value) * data[i + 3]) / 255)
}

function percentile(histogram: Uint32Array, count: number) {
  for (let k = 0; k < 256; k++) {
    count -= histogram[k]
    if (count <= 0) return k
  }
  return 255
}

/**
 * A strong shadow across the page can make paper darker than a global
 * threshold. On such pages compare against the surrounding 9 mm instead.
 * Summed-area differences keep the work linear in page size.
 */
function thresholdLocally(mask: Uint8Array, width: number, height: number, dark: number) {
  const pitch = width + 1
  const sums = new Uint32Array(pitch * (height + 1))
  const radius = Math.max(7, Math.round(Math.min(width, height) * 0.022))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x]
      sums[(y + 1) * pitch + x + 1] = sums[y * pitch + x + 1] + row
    }
  }
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius),
      bottom = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius),
        right = Math.min(width, x + radius + 1)
      const sum =
        sums[bottom * pitch + right] -
        sums[bottom * pitch + left] -
        sums[top * pitch + right] +
        sums[top * pitch + left]
      const mean = sum / ((right - left) * (bottom - top))
      const threshold = mean - Math.max(13, (mean - dark) * 0.25)
      const k = y * width + x
      mask[k] = mask[k] < threshold ? 1 : 0
    }
  }
}

/** Find filled, square-like components at reduced resolution. Their locations
 * need not be near the corners of the PDF itself. A smaller or rotated scan
 * can sit within a large white page or have an irregular dark border.
 */
function findMarks(pixels: Pixels): Mark[] {
  const { width: fullWidth, height: fullHeight, data } = pixels
  const stride = Math.max(1, Math.floor(Math.min(fullWidth, fullHeight) / 540))
  const width = Math.floor(fullWidth / stride)
  const height = Math.floor(fullHeight / stride)
  const size = width * height
  const mask = new Uint8Array(size)
  const histogram = new Uint32Array(256)
  let k = 0
  for (let y = 0; y < height; y++) {
    let source = y * stride * fullWidth * 4
    for (let x = 0; x < width; x++, source += stride * 4) {
      const value = luma(data, source)
      mask[k++] = value
      histogram[value]++
    }
  }
  const dark = percentile(histogram, size * 0.004)
  const light = percentile(histogram, size * 0.81)
  if (light - dark < 34) return []
  const threshold = dark + (light - dark) * 0.46
  if (light - percentile(histogram, size * 0.19) > Math.max(28, (light - dark) * 0.18))
    thresholdLocally(mask, width, height, dark)
  else for (let i = 0; i < size; i++) mask[i] = mask[i] < threshold ? 1 : 0
  // The border is outside any intact registration square. Excluding it lets
  // the flood fill stay inside the flat array without per-neighbour branches.
  mask.fill(0, 0, width)
  mask.fill(0, size - width)
  for (let y = 0; y < height; y++) mask[y * width] = mask[(y + 1) * width - 1] = 0
  const queue = new Int32Array(size)
  const minimum = Math.max(12, size * 0.00006),
    maximum = size * 0.0025
  const marks: Mark[] = []
  for (let i = width; i < size - width; i++) {
    if (!mask[i]) continue
    let minX = width,
      maxX = 0,
      minY = height,
      maxY = 0
    let sumX = 0,
      sumY = 0,
      n = 1
    queue[0] = i
    mask[i] = 0
    for (let j = 0; j < n; j++) {
      const p = queue[j]
      const x = p % width,
        y = (p / width) | 0
      sumX += x
      sumY += y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (mask[p - 1]) {
        mask[p - 1] = 0
        queue[n++] = p - 1
      }
      if (mask[p + 1]) {
        mask[p + 1] = 0
        queue[n++] = p + 1
      }
      if (mask[p - width]) {
        mask[p - width] = 0
        queue[n++] = p - width
      }
      if (mask[p + width]) {
        mask[p + width] = 0
        queue[n++] = p + width
      }
    }
    if (n < minimum || n > maximum) continue
    const w = maxX - minX + 1,
      h = maxY - minY + 1
    const density = n / (w * h)
    if (w / h < 0.6 || w / h > 1.65 || density < 0.435) continue
    const x = sumX / n,
      y = sumY / n
    const edge = Math.abs(x / width - 0.5) + Math.abs(y / height - 0.5)
    marks.push({
      x: x * stride + 0.5,
      y: y * stride + 0.5,
      area: n * stride ** 2,
      dark,
      priority: n * (0.78 + edge) * (0.65 + 0.35 * density),
    })
  }
  return marks
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 16)
    .map((m) => refine(pixels, m))
}

/** Recover subpixel centres at full resolution, weighting the antialiased edge. */
function refine(pixels: Pixels, m: Mark): Mark {
  const { width, height, data } = pixels
  const side = Math.sqrt(m.area)
  const left = Math.max(0, Math.floor(m.x - side * 0.83))
  const top = Math.max(0, Math.floor(m.y - side * 0.83))
  const right = Math.min(width, Math.ceil(m.x + side * 0.83))
  const bottom = Math.min(height, Math.ceil(m.y + side * 0.83))
  let bg = 0,
    ink = 0,
    inside = 0,
    outside = 0
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const radius = Math.max(Math.abs(x + 0.5 - m.x), Math.abs(y + 0.5 - m.y))
      if (radius > 0.72 * side) {
        bg += luma(data, 4 * (x + y * width))
        outside++
      }
      if (radius < 0.21 * side) {
        ink += luma(data, 4 * (x + y * width))
        inside++
      }
    }
  bg /= Math.max(1, outside)
  ink /= Math.max(1, inside)
  if (bg - ink < 32) return m
  let sumX = 0,
    sumY = 0,
    total = 0
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const weight = Math.min(1, (bg - luma(data, 4 * (x + y * width))) / (bg - ink))
      if (weight < 0.08) continue
      sumX += (x + 0.5) * weight
      sumY += (y + 0.5) * weight
      total += weight
    }
  if (!total) return m
  return { ...m, x: sumX / total, y: sumY / total, dark: ink, area: total }
}

function length(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function candidate(points: Mark[]): Quad | undefined {
  const areas = points.map((m) => m.area)
  if (Math.min(...areas) < Math.max(...areas) * 0.4) return
  const cx = points.reduce((s, p) => s + p.x, 0) * 0.25
  const cy = points.reduce((s, p) => s + p.y, 0) * 0.25
  points.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
  const [a, b, c, d] = points
  const area = ((a.x - c.x) * (b.y - d.y) - (a.y - c.y) * (b.x - d.x)) * 0.5
  const relative = areas.reduce((s, n) => s + n, 0) / (4 * area * squareFraction)
  if (!Number.isFinite(relative) || relative < 0.59 || relative > 1.6) return
  const ab = length(a, b),
    bc = length(b, c),
    cd = length(c, d),
    da = length(d, a)
  const width = (ab + cd) / 2,
    height = (bc + da) / 2
  const aspect = Math.min(width, height) / Math.max(width, height)
  const taper = Math.abs(Math.log(ab / cd)) + Math.abs(Math.log(bc / da))
  const skew = Math.abs(Math.log(length(a, c) / length(b, d)))
  if (aspect < 0.43 || taper > 0.53 || skew > 0.34 || !Number.isFinite(skew)) return
  const error = Math.abs(Math.log(relative)) + taper + skew + Math.abs(Math.log((aspect * spanY) / spanX))
  if (!Number.isFinite(error)) return
  return { points: width < height ? points : [b, c, d, a], error }
}

function quadrilaterals(marks: Mark[]) {
  const groups: Quad[] = []
  for (let i = 0; i < marks.length - 3; i++)
    for (let j = i + 1; j < marks.length - 2; j++)
      for (let k = j + 1; k < marks.length - 1; k++)
        for (let l = k + 1; l < marks.length; l++) {
          const q = candidate([marks[i], marks[j], marks[k], marks[l]])
          if (q) groups.push(q)
        }
  return groups.sort((a, b) => a.error - b.error).slice(0, 5)
}

/** A homography maps the four anchor centres in physical points onto the
 * four detected image locations, allowing independent skew and perspective.
 */
function transform([tl, tr, br, bl]: Point[]) {
  const dx1 = tr.x - br.x,
    dx2 = bl.x - br.x,
    sx = tl.x - tr.x + br.x - bl.x
  const dy1 = tr.y - br.y,
    dy2 = bl.y - br.y,
    sy = tl.y - tr.y + br.y - bl.y
  const det = dx1 * dy2 - dx2 * dy1
  const gx = (sx * dy2 - dx2 * sy) / det
  const gy = (dx1 * sy - sx * dy1) / det
  const a = (tr.x - tl.x + gx * tr.x) / spanX,
    b = (bl.x - tl.x + gy * bl.x) / spanY
  const d = (tr.y - tl.y + gx * tr.y) / spanX,
    e = (bl.y - tl.y + gy * bl.y) / spanY
  const g = gx / spanX,
    h = gy / spanY
  return {
    a,
    b,
    c: tl.x - ANCHOR.inset * (a + b),
    d,
    e,
    f: tl.y - ANCHOR.inset * (d + e),
    g,
    h,
    k: 1 - ANCHOR.inset * (g + h),
  }
}
type Transform = ReturnType<typeof transform>

function sample(pixels: Pixels, t: Transform, x: number, y: number) {
  const inv = 1 / (t.g * x + t.h * y + t.k)
  const sx = Math.floor((t.a * x + t.b * y + t.c) * inv)
  const sy = Math.floor((t.d * x + t.e * y + t.f) * inv)
  if (sx < 0 || sy < 0 || sx >= pixels.width || sy >= pixels.height) return 255
  return luma(pixels.data, 4 * (sy * pixels.width + sx))
}

/** Filled response circles can look like small registration squares when a
 * corner is cut off. Check the four inner corners and white surround in the
 * proposed coordinate system before trusting a strip or warping the image.
 */
function anchorsFit(pixels: Pixels, t: Transform) {
  const edge = ANCHOR.side / 2
  for (const x of [ANCHOR.inset, PAGE.width - ANCHOR.inset])
    for (const y of stripY) {
      const black = sample(pixels, t, x, y)
      const inner: number[] = [],
        outer: number[] = []
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++) {
          if (!u && !v) continue
          inner.push(sample(pixels, t, x + u * edge * 0.76, y + v * edge * 0.76))
          outer.push(sample(pixels, t, x + u * edge * 1.3, y + v * edge * 1.3))
        }
      const paper = outer.sort((a, b) => a - b)[4]
      const threshold = (black + paper) / 2
      if (paper - black < 28 || inner.filter((n) => n > threshold).length > 1 || outer[2] < threshold)
        return false
      // A scanner can clip a narrow slice of a square and still leave a
      // readable code. Verify its width and height near both edges so the
      // cropped centre cannot move the answer grid. Tolerate one soft edge.
      let missingX = 0,
        missingY = 0
      for (const side of [-0.93, 0.93])
        for (const offset of [-0.4, 0, 0.4]) {
          if (sample(pixels, t, x + side * edge, y + offset * edge) > threshold) missingX++
          if (sample(pixels, t, x + offset * edge, y + side * edge) > threshold) missingY++
        }
      if (missingX > 3 || missingY > 3) return false
    }
  return true
}

/**
 * Decode at the nominal cell centres first. Only if that fails, use the
 * unprinted paper either side of each cell as a local white reference.
 * Mild bends can also shift an interior strip horizontally relative to the
 * corner squares, so try a bounded set of sub-cell offsets. Every candidate
 * must pass the original direction, format and checksum checks unchanged.
 * Reject competing valid readings rather than voting on identity.
 */
function readStrip(pixels: Pixels, t: Transform, y: number) {
  const bottom = y === stripY[1]
  function tones(dx: number) {
    const values: number[] = []
    for (let i = 0; i < STRIP.bits; i++) {
      const x = stripLeft + STRIP.step * (i + 0.5) + dx
      let sum = 0
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++) sum += sample(pixels, t, x + u * 0.63, y + v * 1.52)
      values.push(sum / 9)
    }
    return values
  }
  const values = tones(0)
  const low = Math.min(...values),
    high = Math.max(...values)
  if (high - low < 32) return { score: 0 }
  const bits = values.map((n) => (n < (low + high) * 0.5 ? 1 : 0))
  const score = values.reduce((s, v) => s + Math.abs((high - v) / (high - low) - 0.5), 0) / values.length
  let route = decode(bits, bottom)
  if (route) return { route, score }

  const paper = values.map((_, i) => {
    const x = stripLeft + STRIP.step * (i + 0.5)
    let sum = 0
    for (const side of [-5.7, 5.7]) {
      sum += sample(pixels, t, x - 0.72, y + side) + sample(pixels, t, x + 0.72, y + side)
    }
    return sum / 4
  })
  let sawTest = false
  let conflict = false
  let best = 0
  for (const shift of [0, -0.55, 0.55, -1.1, 1.1, -1.65, 1.65, -2.2, 2.2]) {
    const samples = shift === 0 ? values : tones(shift)
    const black = Math.min(...samples)
    const levels = samples.map((v, i) => (paper[i] - v) / Math.max(32, paper[i] - black))
    const candidate = decode(
      levels.map((x) => (x > 0.5 ? 1 : 0)),
      bottom
    )
    if (!candidate) continue
    sawTest ||= !!candidate.scannerTest
    if (route && !same(route, candidate)) conflict = true
    route = candidate
    const separation = levels.reduce((sum, x) => sum + Math.min(0.5, Math.abs(x - 0.5)), 0) / levels.length
    best = Math.max(best, separation)
  }
  return { route, conflict, sawTest, score: route ? best : score }
}

function same(a: Route, b: Route) {
  return a.studentCode === b.studentCode && a.paperTag === b.paperTag && a.scannerTest === b.scannerTest
}

/**
 * A scanner normally produces a flat parallelogram. When the measured corners
 * agree with an affine transform to within a fraction of a pixel, let the
 * desktop's native canvas sampler handle it. Keep the more general projective
 * path for photographs, and for headless environments without OffscreenCanvas.
 */
function flatScan(pixels: Pixels, [tl, tr, br, bl]: Mark[]): Pixels | undefined {
  const { width, height } = UPRIGHT
  const gap = Math.hypot(tl.x + br.x - tr.x - bl.x, tl.y + br.y - tr.y - bl.y)
  const scale = (length(tl, tr) * PAGE.width) / (spanX * width)
  if (gap > 1.3 * scale) return
  const x = (tl.x + tr.x + br.x + bl.x) / 4
  const y = (tl.y + tr.y + br.y + bl.y) / 4
  const a = ((tr.x + br.x - tl.x - bl.x) * PAGE.width) / (2 * spanX * width)
  const b = ((tr.y + br.y - tl.y - bl.y) * PAGE.width) / (2 * spanX * width)
  const c = ((br.x + bl.x - tl.x - tr.x) * PAGE.height) / (2 * spanY * height)
  const d = ((br.y + bl.y - tl.y - tr.y) * PAGE.height) / (2 * spanY * height)
  if (
    pixels.width === width &&
    pixels.height === height &&
    Math.max(Math.abs(x - width / 2), Math.abs(y - height / 2)) < 0.35 &&
    Math.max(Math.abs(1 - a), Math.abs(1 - d), Math.abs(b), Math.abs(c)) < 0.00038 &&
    pixels.data[3] === 255
  )
    return pixels
  if (typeof OffscreenCanvas === 'undefined' || typeof ImageData === 'undefined') return
  const input = new OffscreenCanvas(pixels.width, pixels.height)
  const output = new OffscreenCanvas(width, height)
  try {
    const source = input.getContext('2d', { willReadFrequently: true })
    const dest = output.getContext('2d', { willReadFrequently: true })
    if (!source || !dest) return
    const image =
      pixels instanceof ImageData
        ? pixels
        : new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, pixels.width, pixels.height)
    source.putImageData(image, 0, 0)
    const determinant = a * d - b * c
    dest.fillStyle = '#FFFFFF'
    dest.fillRect(0, 0, width, height)
    dest.translate(width / 2, height / 2)
    dest.transform(d / determinant, -b / determinant, -c / determinant, a / determinant, 0, 0)
    dest.translate(-x, -y)
    dest.drawImage(input, 0, 0)
    return dest.getImageData(0, 0, width, height)
  } finally {
    input.width = output.width = 1
  }
}

/** Rectify to approximately 150 dpi. Bilinear colour interpolation keeps
 * pencil strokes and handwriting legible in the human review pane.
 */
function rectify(pixels: Pixels, t: Transform): Pixels {
  const { width, height } = UPRIGHT
  const data = new Uint8ClampedArray(width * height * 4)
  const { width: sw, height: sh, data: source } = pixels
  const stride = sw * 4
  const sx = PAGE.width / width,
    sy = PAGE.height / height
  const ax = t.a * sx,
    dx = t.d * sx,
    gx = t.g * sx
  let p = 0
  for (let row = 0; row < height; row++) {
    const y = (row + 0.5) * sy
    let numeratorX = t.b * y + t.c + ax * 0.5
    let numeratorY = t.e * y + t.f + dx * 0.5
    let divisor = t.h * y + t.k + gx * 0.5
    for (let col = 0; col < width; col++, p += 4) {
      const inv = 1 / divisor
      const x0 = numeratorX * inv - 0.5,
        y0 = numeratorY * inv - 0.5
      numeratorX += ax
      numeratorY += dx
      divisor += gx
      const x = Math.floor(x0),
        y = Math.floor(y0)
      if (x < 0 || y < 0 || x >= sw - 1 || y >= sh - 1) {
        data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 255
        continue
      }
      const u = x0 - x,
        v = y0 - y
      const i = y * stride + x * 4
      const aa = (1 - u) * (1 - v),
        ab = u * (1 - v),
        ba = (1 - u) * v,
        bb = u * v
      for (let k = 0; k < 3; k++) {
        const a = i + k,
          b = a + stride
        data[p + k] = aa * source[a] + ab * source[a + 4] + ba * source[b] + bb * source[b + 4]
      }
      data[p + 3] = 255
      if (source[i + 3] !== 255) {
        const alpha = source[i + 3] / 255
        for (let k = 0; k < 3; k++) data[p + k] = 255 + (data[p + k] - 255) * alpha
      }
    }
  }
  return { data, width, height }
}

export function register(pixels: Pixels): Registration | undefined {
  const { width, height, data } = pixels
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 80 ||
    height < 80 ||
    width * height * 4 !== data.length
  )
    return
  const quads = quadrilaterals(findMarks(pixels))
  if (!quads.length) return
  let best:
    { points: Mark[]; map: Transform; confidence: number; route?: Route; damaged: boolean } | undefined
  let conflict = false
  let sawTest = false
  for (const { points, error } of quads) {
    if (!anchorsFit(pixels, transform(points))) continue
    const [a, b, c, d] = points
    // Also cover scans made through mirrored document-camera software. Require
    // a verified routing code to apply a mirror correction.
    const options = [
      [a, b, c, d],
      [c, d, a, b],
      [b, a, d, c],
      [d, c, b, a],
    ]
    for (const [pos, order] of options.entries()) {
      const map = transform(order)
      if (!Number.isFinite(map.k)) continue
      const top = readStrip(pixels, map, stripY[0])
      const bottom = readStrip(pixels, map, stripY[1])
      if (top.conflict || bottom.conflict) {
        conflict = true
        sawTest ||= !!(top.sawTest || bottom.sawTest || top.route?.scannerTest || bottom.route?.scannerTest)
      }
      const route = top.route || bottom.route
      // Extreme perspective is safe to rectify when both strips agree.
      // Without that evidence it may be a cropped corner and a filled bubble.
      if (error > 0.42 && (!top.route || !bottom.route)) continue
      if (pos >= 2 && !route) continue
      // A conflict invalidates the route, but a verified test code on
      // either strip must still keep the page out of ordinary marking.
      if (top.route?.scannerTest || bottom.route?.scannerTest) sawTest = true
      const confidence = (top.route ? 4 : 0) + (bottom.route ? 4 : 0) + top.score + bottom.score - error
      if (top.route && bottom.route && !same(top.route, bottom.route)) conflict = true
      if (best?.route && route && !same(best.route, route)) conflict = true
      if (!best || confidence > best.confidence)
        best = {
          points: order,
          map,
          confidence,
          route,
          damaged: !top.route || !bottom.route,
        }
      if (top.route && bottom.route) break
    }
    if (best?.route) break
  }
  if (!best) return
  const { points, map, route, damaged } = best
  const black = points.reduce((n, m) => n + m.dark, 0) / 4
  const resolution = Math.min(length(points[0], points[1]) / spanX, length(points[0], points[3]) / spanY) * 72
  const upright = flatScan(pixels, points) ?? rectify(pixels, map)
  return {
    upright,
    route: conflict ? undefined : route,
    conflict,
    testConflict: conflict && sawTest,
    black,
    resolution,
    damaged,
  }
}
