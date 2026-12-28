import { strFromU8, unzipSync } from 'fflate'

/** Standard ZIP CRC-32 catches accidental damage in transit. It does not
 * authenticate the sender. Only two kinds of records belong to a v1 project.
 */
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
function crc32(data: Uint8Array) {
  let n = 0xffffffff
  for (let i = 0; i < data.length; i++) n = (n >>> 8) ^ crcTable[(n ^ data[i]) & 255]
  return (n ^ 0xffffffff) >>> 0
}

export const manifestMax = 128 * 1024 * 1024
export const fileMax = 768 * 1024 * 1024
export const jpegMax = 16_000_000

/** Read limits and checksums from a normal single-disk ZIP32 directory
 * before inflating anything. Never write archive paths to the filesystem.
 * fflate's synchronous decoder does not validate entry CRCs on its own.
 */
export function readPortableZip(bytes: Uint8Array) {
  if (bytes.length > fileMax) throw new Error('File is too large to open as a portable project.')
  const invalid = new Error('This is not a complete AutoMark project. Check the file or restore a backup.')
  const limitError = new Error('Project is too large to open.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (p: number) => view.getUint16(p, true)
  const dword = (p: number) => view.getUint32(p, true)
  let end = bytes.length - 22
  const stop = Math.max(0, end - 65535)
  while (end >= stop && (dword(end) !== 0x06054b50 || end + 22 + word(end + 20) !== bytes.length)) end--
  if (end < stop || dword(end + 4) !== 0 || word(end + 8) !== word(end + 10)) throw invalid
  const count = word(end + 10)
  let offset = dword(end + 16),
    total = 0
  if (count > 60001 || offset + dword(end + 12) !== end) throw invalid
  const entries = new Map<string, { sum: number; size: number }>()
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || dword(offset) !== 0x02014b50) throw invalid
    const sum = dword(offset + 16),
      size = dword(offset + 24),
      nameLength = word(offset + 28)
    const start = offset + 46
    offset = start + nameLength + word(offset + 30) + word(offset + 32)
    if (offset > end || nameLength > 120) throw invalid
    const name = strFromU8(bytes.subarray(start, start + nameLength))
    const manifest = name === 'manifest.json'
    if (entries.has(name) || (!manifest && !/^(?:scans|proofs)\/[A-Za-z0-9_-]+\.jpg$/.test(name)))
      throw invalid
    total += size
    if (total > fileMax || size > (manifest ? manifestMax : jpegMax)) throw limitError
    entries.set(name, { sum, size })
  }
  if (offset !== end || !entries.has('manifest.json')) throw invalid
  let files: ReturnType<typeof unzipSync>
  try {
    files = unzipSync(bytes, { filter: (f) => entries.get(f.name)?.size === f.originalSize })
  } catch {
    throw invalid
  }
  for (const [name, { sum, size }] of entries) {
    const data = files[name]
    if (!data || data.length !== size || crc32(data) !== sum)
      throw new Error('A project entry is missing or damaged (' + name + '). Restore a backup.')
  }
  return files
}
