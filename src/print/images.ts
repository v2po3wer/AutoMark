/**
 * Template archives are portable. Check embedded image headers before the PDF
 * encoder expands a PNG into a full pixel buffer. Uploaded artwork is already
 * flattened to a single A4 page at no more than 3508 pixels on its long side.
 */
export function printableImage(data: string) {
  if (/^data:image\/jpe?g;base64,\/9j\//.test(data)) return true
  const prefix = 'data:image/png;base64,'
  if (!data.startsWith(prefix) || data.length < prefix.length + 32) return false
  try {
    const header = atob(data.slice(prefix.length, prefix.length + 32))
    if (header.slice(0, 8) !== '\x89PNG\r\n\x1a\n' || header.slice(12, 16) !== 'IHDR') return false
    const view = new DataView(Uint8Array.from(header, (v) => v.charCodeAt(0)).buffer)
    const w = view.getUint32(16),
      h = view.getUint32(20)
    return w >= 1 && h >= 1 && w <= 12000 && h <= 12000 && w * h <= 24_000_000
  } catch {
    return false
  }
}
