import type { readStrip } from './strip'
export type Strip = NonNullable<ReturnType<typeof readStrip>>

/** Match the pixel centres used in training. Channels contain ink strength,
 * with white paper at zero and solid black at one. */
function scale(data: Float32Array, w: number, h: number, width: number, height: number) {
  const dst = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, Math.min(h - 1, ((y + 0.5) * h) / height - 0.5))
    const y0 = Math.floor(v),
      y1 = Math.min(h - 1, y0 + 1)
    for (let x = 0; x < width; x++) {
      const u = Math.max(0, Math.min(w - 1, ((x + 0.5) * w) / width - 0.5))
      const x0 = Math.floor(u),
        x1 = Math.min(w - 1, x0 + 1)
      const interpolate = (j: number) => data[j * w + x0] * (1 - (u - x0)) + data[j * w + x1] * (u - x0)
      dst[y * width + x] = interpolate(y0) * (1 - (v - y0)) + interpolate(y1) * (v - y0)
    }
  }
  return dst
}

function frame(strip: Strip, inkWidth: number, width: number, offset: number) {
  const { w, h, tones } = strip
  const ink = scale(
    Float32Array.from(tones, (value) => 1 - value / 255),
    w,
    h,
    inkWidth,
    18
  )
  const data = new Float32Array(width * 24)
  for (let y = 0; y < 18; y++)
    data.set(ink.subarray(y * inkWidth, (y + 1) * inkWidth), (y + 3) * width + offset)
  return data
}

/** Use the same variable-width framing as the compact CTC recogniser. */
export function specialistInput(strip: Strip, second: boolean, component = false, wider = false) {
  const widthAt = (scale: number) => Math.max(12, Math.min(484, Math.round((strip.w * 18 * scale) / strip.h)))
  // Printed block letters often have gaps inside a single word. Independent
  // boxes use tighter views, while the full line keeps the original scales.
  const primary = wider ? 0.93 : component ? 0.8 : 1.08
  const inkWidth = widthAt(second ? (component ? 0.69 : 0.82) : primary)
  const width = Math.max(72, Math.ceil((inkWidth + 14) / 4) * 4)
  // When both views hit the width limit, shift by half a stride to avoid
  // treating an exact copy of the input as a second observation.
  const offset = second && inkWidth === widthAt(primary) ? 7 : 5
  return { data: frame(strip, inkWidth, width, offset), width }
}

/** A 3 by 24 patch grid on the adapted TrOCR Base encoder keeps a wide
 * line of writing intact. Both the native and WebAssembly paths use RGB. */
export function baseInput(strip: Strip, wide: boolean, component = false, wider = false) {
  const widthAt = (scale: number) =>
    Math.min(180, Math.max(component ? 26 : 52, Math.round((strip.w * 18 * scale) / strip.h)))
  const primary = wider ? 0.93 : component ? 0.8 : 1.15
  const w = widthAt(wide ? primary : component ? 0.69 : 0.94)
  // On longer lines both sizes can clamp to 180. Move the narrower pass
  // slightly within the range of offsets seen by the vision transformer.
  const shift = !wide && w === widthAt(primary) ? 3 : 0
  const ink = frame(strip, w, 192, Math.floor((192 - w) / 2) + shift)
  const grey = scale(ink, 192, 24, 384, 48)
  const rgb = new Float32Array(grey.length * 3)
  for (let i = 0; i < grey.length; i++) rgb[i] = Math.max(-1, Math.min(1, 1 - 2 * grey[i]))
  rgb.set(rgb.subarray(0, grey.length), grey.length)
  rgb.set(rgb.subarray(0, grey.length), grey.length * 2)
  return rgb
}
