import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

const asset = (s: string) => new URL('/pdfjs/' + s + '/', document.baseURI).href
// The import pool owns its File.arrayBuffer() and can transfer it directly.
// Other callers keep their input for previews, printing and archival work.
export async function openPDF(bytes: Uint8Array, transfer = false) {
  const pdf = await import('pdfjs-dist')
  const { default: workerURL } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdf.GlobalWorkerOptions.workerSrc = workerURL
  const task = pdf.getDocument({
    data:
      transfer && bytes.buffer instanceof ArrayBuffer && bytes.byteLength === bytes.buffer.byteLength
        ? bytes
        : new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: true,
    enableXfa: false,
    stopAtErrors: true,
    cMapUrl: asset('cmaps'),
    cMapPacked: true,
    wasmUrl: asset('wasm'),
    standardFontDataUrl: asset('standard_fonts'),
  })
  try {
    return await task.promise
  } catch (error) {
    await task.destroy()
    if ((error as Error).name === 'PasswordException') throw new Error('Unlock the PDF before importing it.')
    throw error
  }
}
async function renderPage(page: PDFPageProxy, width: number, shortSide: boolean) {
  const first = page.getViewport({ scale: 1 })
  const scale = Math.min(
    width / (shortSide ? Math.min(first.width, first.height) : first.width),
    3600 / Math.max(first.width, first.height)
  )
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid PDF page size.')
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  try {
    await page.render({ canvas, viewport, background: 'white' }).promise
    return canvas
  } finally {
    page.cleanup()
  }
}
export async function scanPixels(doc: PDFDocumentProxy, page: number) {
  const canvas = await renderPage(await doc.getPage(page), 1240, true)
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = 0
  canvas.height = 0
  return pixels
}
export async function pdfPreview(bytes: Uint8Array, page = 1, width = 840): Promise<string> {
  const doc = await openPDF(bytes)
  try {
    const canvas = await renderPage(await doc.getPage(page), width, false)
    const result = canvas.toDataURL('image/png')
    canvas.width = 0
    canvas.height = 0
    return result
  } finally {
    await doc.destroy()
  }
}
export type Pixels = { data: Uint8ClampedArray; width: number; height: number }
export function jpeg(pixels: Pixels, quality = 0.82): string {
  const c = document.createElement('canvas')
  c.width = pixels.width
  c.height = pixels.height
  const ctx = c.getContext('2d')!
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0)
  const img = c.toDataURL('image/jpeg', quality)
  c.width = 0
  c.height = 0
  return img
}
export async function imagePixels(url: string, turns = 0) {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = document.createElement('canvas')
  const swap = turns % 2 !== 0
  canvas.width = swap ? img.height : img.width
  canvas.height = swap ? img.width : img.height
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((turns * Math.PI) / 2)
  ctx.drawImage(img, -img.width / 2, -img.height / 2)
  const result = ctx.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = 0
  canvas.height = 0
  return result
}

/** Only single still images are accepted. An animation or a multi-page file
 * must not silently lose frames. Check the actual format and dimensions
 * before allocating the full-resolution decode surface. */
export function rasterDimensions(data: Uint8Array) {
  const invalid = new Error('Damaged or unsupported image. Choose a JPEG, PNG, BMP or still WebP file.')
  const v = new DataView(data.buffer, data.byteOffset, data.length)
  const signature = (start: number, text: string) =>
    [...text].every((c, i) => data[start + i] === c.charCodeAt(0))
  const measure = (width: number, height: number, type: string) => {
    if (!width || !height || width > 65535 || height > 65535 || width * height > 64000000)
      throw new Error('Choose a valid image of at most 64 megapixels.')
    return { width, height, type }
  }
  if (data.length < 24) throw invalid
  if (signature(0, '\x89PNG\r\n\x1a\n') && signature(12, 'IHDR')) {
    for (let i = 8; i + 12 <= data.length;) {
      if (signature(i + 4, 'acTL'))
        throw new Error('Animated PNG files cannot be imported. Save a separate image for each page.')
      if (signature(i + 4, 'IDAT')) return measure(v.getUint32(16), v.getUint32(20), 'image/png')
      i += 12 + v.getUint32(i)
    }
    throw invalid
  }
  if (data[0] === 255 && data[1] === 216) {
    for (let i = 2; i + 9 < data.length;) {
      if (data[i++] !== 255) throw invalid
      while (data[i] === 255) i++
      const tag = data[i++]
      if (tag === 218 || tag === 217 || i + 7 > data.length) break
      const length = v.getUint16(i)
      if (length < 2 || i + length > data.length) break
      if (tag === 226 && signature(i + 2, 'MPF\x00'))
        throw new Error('Save each frame of this multi-image file as a separate JPEG.')
      if (tag >= 192 && tag <= 207 && ![196, 200, 204].includes(tag)) {
        return measure(v.getUint16(i + 5), v.getUint16(i + 3), 'image/jpeg')
      }
      i += length
    }
    throw invalid
  }
  if (signature(0, 'BM') && data.length >= 26 && v.getUint32(14, true) >= 40) {
    return measure(v.getUint32(18, true), Math.abs(v.getInt32(22, true)), 'image/bmp')
  }
  if (signature(0, 'RIFF') && signature(8, 'WEBP') && data.length >= 30) {
    if (signature(12, 'VP8X')) {
      if (data[20] & 2)
        throw new Error('Animated WebP files cannot be imported. Save a separate image for each page.')
      const val = (i: number) => 1 + data[i] + 256 * data[i + 1] + 65536 * data[i + 2]
      return measure(val(24), val(27), 'image/webp')
    }
    if (signature(12, 'VP8L') && data[20] === 47) {
      const size = v.getUint32(21, true)
      return measure(1 + (size & 16383), 1 + ((size >>> 14) & 16383), 'image/webp')
    }
    if (signature(12, 'VP8 ') && signature(23, '\x9d\x01\x2a'))
      return measure(v.getUint16(26, true) & 16383, v.getUint16(28, true) & 16383, 'image/webp')
  }
  throw invalid
}

export async function rasterPixels(bytes: Uint8Array<ArrayBuffer>) {
  const { type } = rasterDimensions(bytes)
  const bitmap = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' })
  const canvas = document.createElement('canvas')
  try {
    const { width, height } = bitmap
    const scale = Math.min(1, 1240 / Math.min(width, height), 3600 / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return ctx.getImageData(0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
