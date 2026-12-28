import type { Pixels } from '../core/render'

export interface Trial {
  angle: number
  blur: number
  contrast: number
  taper: number
  shadow: number
}
export const trialOptions = [
  { title: 'Clean print', values: { angle: 0, blur: 0, contrast: 100, taper: 0, shadow: 0 } },
  { title: 'Tilted page', values: { angle: 3, blur: 1, contrast: 89, taper: 3, shadow: 12 } },
  { title: 'Faded scan', values: { angle: -1, blur: 2, contrast: 52, taper: 0, shadow: 18 } },
  { title: 'Uneven lighting', values: { angle: 1, blur: 1, contrast: 91, taper: -4, shadow: 44 } },
] satisfies { title: string; values: Trial }[]

/** Project a known printed page into a grey, tilted image. Uniformly reduce
 * its footprint enough to keep the original corners. The reader gets only
 * pixels and the layout, never the test key or undistorted page.
 */
export function simulate(input: Pixels, trial: Trial): Pixels {
  const { width: w, height: h, data } = input
  if (!trial.angle && !trial.blur && trial.contrast === 100 && !trial.taper && !trial.shadow) return input
  const angle = (trial.angle * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle)
  const cx = w / 2,
    cy = h / 2
  const scale = (Math.abs(cos) + Math.abs(sin) * Math.max(w / h, h / w)) * (1 + Math.abs(trial.taper) / 100)
  const contrast = trial.contrast / 100
  const values = new Uint8ClampedArray(w * h)
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5 - cy) * scale
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx) * scale
      const u = cos * dx + sin * dy,
        v = cos * dy - sin * dx
      const divisor = 1 + ((trial.taper / 100) * v) / cy
      const sx = cx + u / divisor - 0.5,
        sy = cy + v / divisor - 0.5
      const left = Math.floor(sx),
        top = Math.floor(sy)
      const i = y * w + x
      if (left < 0 || left >= w - 1 || top < 0 || top >= h - 1) {
        values[i] = 255
        continue
      }
      const fx = sx - left,
        fy = sy - top
      const at = 4 * (top * w + left),
        next = at + 4 * w
      const level =
        (1 - fy) * (data[at] * (1 - fx) + data[at + 4] * fx) +
        fy * (data[next] * (1 - fx) + data[next + 4] * fx)
      values[i] =
        (255 - (255 - level) * contrast) * (1 - (trial.shadow / 100) * ((0.75 * sx) / w + (0.25 * sy) / h))
    }
  }
  if (trial.blur) {
    const scratch = new Uint8ClampedArray(w * h)
    const r = trial.blur,
      denom = 2 * r + 1
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (x < r || x >= w - r) {
          scratch[i] = values[i]
          continue
        }
        let sum = 0
        for (let j = i - r; j <= i + r; j++) sum += values[j]
        scratch[i] = sum / denom
      }
    for (let y = r; y < h - r; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        let sum = 0
        for (let j = i - r * w; j <= i + r * w; j += w) sum += scratch[j]
        values[i] = sum / denom
      }
  }
  const output = new Uint8ClampedArray(w * h * 4)
  for (let p = 0; p < values.length; p++) {
    const i = 4 * p
    output[i] = output[i + 1] = output[i + 2] = values[p]
    output[i + 3] = 255
  }
  return { width: w, height: h, data: output }
}
