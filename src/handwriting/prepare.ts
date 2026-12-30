// Exclude special tokens, incomplete fragments, obvious repetition, and output
// that could not be a full name. Staff can always type any spelling themselves.
export function cleanSuggestion(value: unknown) {
  return cleanText(value, false)
}

/** A complete word is valid only when it came from one labelled box. */
export function cleanPart(value: unknown) {
  return cleanText(value, true)
}

function cleanText(value: unknown, part: boolean) {
  if (typeof value !== 'string') return ''
  const name = value.normalize().trim().replace(/ +/g, ' ')
  if (
    name.length > 100 ||
    !/^[\p{L}][\p{L}\p{M}.’' -]*$/u.test(name) ||
    (!part && !/ [\p{L}]/u.test(name)) ||
    (part && /[-’']$|[-’']{2}/u.test(name)) ||
    /(.)\1{4,}/u.test(name) ||
    /(\b.+?)\1\1/i.test(name)
  )
    return ''
  return name
}

// Find ink in a name strip, removing light scanner noise and ignoring isolated
// specks. TrOCR expects a tightly framed single line, not the whole field.
export function inkBounds({ width, height, data }: Pick<ImageData, 'width' | 'height' | 'data'>) {
  const grey = new Uint8Array(width * height)
  const counts = new Uint32Array(256)
  for (let i = 0; i < grey.length; i++) {
    const v = (77 * data[4 * i] + 150 * data[4 * i + 1] + 29 * data[4 * i + 2]) >>> 8
    counts[v]++
    grey[i] = v
  }
  function quantile(n: number) {
    for (let i = 0; i < 256; i++) if ((n -= counts[i]) < 0) return i
    return 255
  }
  const white = quantile(grey.length * 0.8)
  const dark = quantile(grey.length * 0.001)
  if (white - dark < 32) return
  const threshold = white - Math.max(25, (white - dark) * 0.37)
  // Reject residual ruled lines even if a few specks survive elsewhere.
  const rowInk = new Uint32Array(height)
  for (let i = 0; i < grey.length; i++) if (grey[i] < threshold) rowInk[Math.floor(i / width)]++
  let left = width,
    top = height,
    right = 0,
    bottom = 0,
    pixels = 0
  for (let x = 1; x < width - 1; x++)
    for (let y = 1; y < height - 1; y++) {
      const i = y * width + x
      if (grey[i] > threshold || rowInk[y] > width * 0.65) continue
      const near =
        Number(grey[i - 1] < threshold) +
        Number(grey[i + 1] < threshold) +
        Number(grey[i - width] < threshold) +
        Number(grey[i + width] < threshold)
      if (near < 2) continue
      pixels++
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  const w = right - left + 1,
    h = bottom - top + 1
  if (pixels < 50 || w < 20 || h < 8 || pixels > width * height * 0.45) return
  return { left, top, w, h }
}
