import { inkBounds } from './prepare'

type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>
type Strip = { w: number; h: number; tones: Uint8ClampedArray; gaps: number[]; slope: number }

// Only correct a tilt if a consistent angle concentrates ink along the writing line.
// A short or unevenly written word is insufficient evidence to rotate a name.
function lineSlope(tones: Uint8ClampedArray, width: number, height: number) {
  if (width < 3 * height) return 0
  const pad = Math.ceil(width * 0.1)
  const rows = new Uint16Array(height + 2 * pad)
  function score(slope: number) {
    rows.fill(0)
    for (let x = 0; x < width; x++) {
      const offset = pad - Math.round(slope * (x - width / 2))
      for (let y = 0; y < height; y++) if (tones[y * width + x] < 155) rows[y + offset]++
    }
    return rows.reduce((sum, n) => sum + n * n, 0)
  }
  let best = score(0) * 1.12
  let correction = 0
  for (let step = 1; step <= 10; step++) {
    for (const slope of [step / 100, -step / 100]) {
      const next = score(slope)
      if (next > best) {
        best = next
        correction = slope
      }
    }
  }
  return correction
}

// Work on a temporary strip only. The original scan remains intact for staff review.
export function readStrip(image: Pixels): Strip | undefined {
  const box = inkBounds(image)
  if (!box) return
  const { w, h, top, left } = box
  const tones = new Uint8ClampedArray(w * h)
  const histogram = new Uint32Array(256)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y + top) * image.width + left + x) * 4
      const value = (77 * image.data[i] + 150 * image.data[i + 1] + 29 * image.data[i + 2]) >>> 8
      histogram[value]++
      tones[y * w + x] = value
    }
  }
  function quantile(p: number) {
    let count = Math.floor(p * tones.length)
    for (let v = 0; v < histogram.length; v++) if ((count -= histogram[v]) < 0) return v
    return 255
  }
  const white = quantile(0.8)
  const black = Math.min(quantile(0.04), white - 32)
  const used = new Uint8Array(w)
  for (let i = 0; i < tones.length; i++) {
    tones[i] = ((tones[i] - black) * 285) / (white - black)
    if (tones[i] < 165) used[i % w] = 1
  }
  // Give wide spaces a little extra room when resizing the entire line to a square.
  // Leave the original spacing alone when the writer has spaced out every letter.
  const gaps: number[] = []
  let space = 0
  for (let x = 0; x < w; x++) {
    if (!used[x]) space++
    else {
      if (space >= Math.max(3, Math.round(h * 0.21)) && x > space) gaps.push(x)
      space = 0
    }
  }
  return { w, h, tones, gaps: gaps.length <= 5 ? gaps : [], slope: lineSlope(tones, w, h) }
}

// A wider white border prevents over-stretching short names. The second view
// uses a closer crop with natural spacing and a separately estimated baseline.
export function frameStrip(strip: Strip, second: boolean) {
  const { w, h, tones } = strip
  const slope = second ? strip.slope : 0
  const gaps = second ? [] : strip.gaps
  const extra = Math.round(0.1 * h)
  const margin = Math.max(3, Math.round((second ? 0.18 : 0.3) * h))
  const pad = Math.max(3, Math.round(h * (second ? 0.35 : 1.15))) + Math.ceil((Math.abs(slope) * w) / 2)
  const width = w + margin * 2 + gaps.length * extra
  const height = h + pad * 2
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255)
  let offset = margin
  for (let x = 0; x < w; x++) {
    if (gaps.includes(x)) offset += extra
    const dy = pad - Math.round(slope * (x - w / 2))
    for (let y = 0; y < h; y++) {
      const i = ((dy + y) * width + x + offset) * 4
      pixels[i] = pixels[i + 1] = pixels[i + 2] = tones[y * w + x]
    }
  }
  return { pixels, width, height }
}
