import type { Script, Paper } from '../core/types'
import type { Pixels } from '../scan/registration'
import { PAGE, plan } from '../scan/layout'
import { toBase64 } from '../core/io'
import type { MatchPair, ScanMatch } from './ledger'

const columns = 96,
  rows = 12
const dark = (p: Pixels, x: number, y: number) => {
  const i = 4 * (x + y * p.width)
  return 77 * p.data[i] + 150 * p.data[i + 1] + 29 * p.data[i + 2] < 155 * 256
}

/** Only describe the area filled in by a participant. The printed circles,
 * paper code and labels are identical on many unrelated answer sheets.
 * This coarse mask is for comparing two scans, never transcribing a name. */
function variableInk(p: Pixels, paper: Paper) {
  const line = plan(paper).fields.find((row) => row.field.kind === 'text' && row.field.role === 'name')
  if (!line) return
  const scaleX = p.width / PAGE.width,
    scaleY = p.height / PAGE.height
  const x = Math.ceil((line.x + line.labelWidth + 1.5) * scaleX)
  const y = Math.ceil((line.y + 1) * scaleY)
  const w = Math.floor((line.w - line.labelWidth - 3) * scaleX)
  const h = Math.floor((line.h / 2 + Math.min(8, line.h / 2 - 3) - 1) * scaleY)
  if (w < columns || h < rows || x < 0 || y < 0 || x + w > p.width || y + h > p.height) return
  const bytes = new Uint8Array((columns * rows) / 8)
  let area = 0,
    occupiedRows = 0,
    first = columns,
    last = 0
  for (let cy = 0; cy < rows; cy++) {
    const before = area
    for (let cx = 0; cx < columns; cx++) {
      const i = cy * columns + cx
      const x0 = x + Math.floor((cx * w) / columns),
        x1 = x + Math.floor(((cx + 1) * w) / columns)
      const y0 = y + Math.floor((cy * h) / rows),
        y1 = y + Math.floor(((cy + 1) * h) / rows)
      let n = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) if (dark(p, xx, yy)) n++
      if (n >= Math.max(2, Math.ceil(0.13 * (x1 - x0) * (y1 - y0)))) {
        bytes[i >>> 3] |= 1 << (i % 8)
        first = Math.min(first, cx)
        last = Math.max(last, cx)
        area++
      }
    }
    if (area > before) occupiedRows++
  }
  if (area < 30 || area > 600 || occupiedRows < 4 || last - first < 8) return
  return toBase64(bytes)
}
export function scanMatch(pixels: Pixels, paper?: Paper): ScanMatch | undefined {
  if (!paper) {
    // Only label a likely empty page when no routing/registration was found.
    // Preserve the image in the review queue even if the scan looks empty.
    const stride = Math.max(1, Math.floor(Math.min(pixels.width, pixels.height) / 280))
    let n = 0,
      count = 0
    for (let y = 0; y < pixels.height; y += stride)
      for (let x = 0; x < pixels.width; x += stride) {
        count++
        if (dark(pixels, x, y)) n++
      }
    if (count && n / count < 0.0007) return { blank: true }
    return
  }
  const shape = variableInk(pixels, paper)
  return shape ? { shape } : undefined
}

const bits = new Uint8Array(256)
for (let i = 1; i < bits.length; i++) bits[i] = bits[i >>> 1] + (i & 1)

export function overlap(a: string, b: string) {
  if (a.length !== 192 || b.length !== 192) return 0
  const left = atob(a),
    right = atob(b)
  let common = 0,
    ink = 0
  for (let i = 0; i < left.length; i++) {
    const x = left.charCodeAt(i),
      y = right.charCodeAt(i)
    ink += bits[x] + bits[y]
    common += bits[x & y]
  }
  return ink >= 60 ? Math.round((200 * common) / ink) : 0
}

export function agreement(a: Script, b: Script) {
  const first = a.rawAnswers || a.answers,
    second = b.rawAnswers || b.answers
  let compared = 0,
    same = 0
  if (a.paperId && a.paperId === b.paperId && first.length === second.length) {
    for (const [i, v] of first.entries())
      if (v || second[i]) {
        compared++
        if (v === second[i]) same++
      }
  }
  return { same, compared }
}

function origin(s: Script) {
  return s.scanMatch?.sourceDigest && s.scanMatch.sourceDigest + ':' + s.page
}
export function evidence(a: Script, b: Script): MatchPair | undefined {
  if (a.id === b.id) return
  if (a.fingerprint && b.fingerprint === a.fingerprint) return { id: b.id, reason: 'copy' }
  if (origin(a) && origin(a) === origin(b)) return { id: b.id, reason: 'source' }
  if (!a.paperId || a.paperId !== b.paperId) return
  if (a.studentCode && b.studentCode) {
    if (a.studentCode === b.studentCode) return { id: b.id, reason: 'code' }
    return
  }
  if (!a.scanMatch?.shape || !b.scanMatch?.shape) return
  const { compared, same } = agreement(a, b)
  if (same < 4 || same < 0.84 * compared) return
  const ratio = overlap(a.scanMatch.shape, b.scanMatch.shape)
  if (ratio >= 89) return { id: b.id, reason: 'similar', agreement: ratio }
}

// Restrict the more expensive image comparisons to scans sharing a short
// segment of raw responses. A match in this index alone is never evidence.
function buckets(s: Script) {
  if (!s.scanMatch?.shape || !s.paperId) return []
  const answers = s.rawAnswers || s.answers
  const count = Math.min(6, Math.max(1, Math.ceil(answers.length / 5)))
  const items: string[] = []
  for (let i = 0; i < count; i++) {
    const segment = answers.filter((_, j) => j % count === i)
    if (segment.some(Boolean)) items.push(s.paperId + ':' + i + ':' + segment.join('|'))
  }
  return items
}

export class MatchIndex {
  private scans = new Map<string, Script>()
  private originals = new Map<string, Script>()
  private registered = new Map<string, Script>()
  private shapes = new Map<string, Script[]>()
  private sameInk = new Map<string, Script>()
  constructor(prior: Script[] = []) {
    for (const item of prior) this.add(item)
  }
  add(s: Script) {
    if (s.status === 'excluded') return
    const code = s.paperId + '|' + s.studentCode
    if (s.studentCode && !this.registered.has(code)) this.registered.set(code, s)
    if (s.fingerprint && !this.scans.has(s.fingerprint)) this.scans.set(s.fingerprint, s)
    const file = origin(s)
    if (file && !this.originals.has(file)) this.originals.set(file, s)
    // An exact occupancy mask stays discoverable even when thousands of
    // unrelated papers have identical or nearly identical answer strings.
    if (s.paperId && s.scanMatch?.shape) this.sameInk.set(s.paperId + '|' + s.scanMatch.shape, s)
    for (const key of buckets(s)) {
      const list = this.shapes.get(key) || []
      if (list.length < 128) list.push(s)
      this.shapes.set(key, list)
    }
  }
  match(s: Script): { other: Script; pair: MatchPair } | undefined {
    const exact = s.fingerprint && this.scans.get(s.fingerprint)
    const coded = s.studentCode && this.registered.get(s.paperId + '|' + s.studentCode)
    const file = origin(s)
    const ink = s.scanMatch?.shape && this.sameInk.get(s.paperId + '|' + s.scanMatch.shape)
    for (const other of [exact, file && this.originals.get(file), coded, ink]) {
      if (other) {
        const pair = evidence(s, other)
        if (pair) return { other, pair }
      }
    }
    const tried = new Set<string>()
    for (const key of buckets(s)) {
      for (const other of this.shapes.get(key) || []) {
        if (tried.has(other.id)) continue
        tried.add(other.id)
        const pair = evidence(s, other)
        if (pair) return { other, pair }
      }
    }
  }
}

export function flagRepeat(s: Script, index: MatchIndex): Script {
  const match = index.match(s)
  if (!match) return s
  const { pair, other } = match
  const note =
    pair.reason === 'copy'
      ? 'The scan image matches.'
      : pair.reason === 'source'
        ? 'Identical original file and page.'
        : pair.reason === 'code'
          ? 'Same candidate code and paper.'
          : 'Similar writing area and responses. Compare the scans.'
  const message = 'Possible duplicate of ' + other.source + ', page ' + other.page + '. ' + note
  return {
    ...s,
    status: 'pending',
    ...(!s.manual ? { scanMatch: { ...s.scanMatch, pair } } : {}),
    issues: [...s.issues.filter((i) => i.kind !== 'duplicate'), { kind: 'duplicate', message }],
  }
}

export function compareQuality(a: Script, b: Script) {
  if (a.manual || b.manual)
    return 'A manual entry has no scan to compare. Check the candidate and marks carefully.'
  if (a.fingerprint && a.fingerprint === b.fingerprint)
    return 'Identical saved scan images. Check for differences in any later corrections.'
  if (!a.optical || !b.optical)
    return 'At least one page has no scan quality measurement. Check both originals.'
  const difference = a.optical.quality - b.optical.quality
  if (Math.abs(difference) < 6)
    return 'Both pages have similar scan quality. Check the original markings and any corrections.'
  return (
    'Page ' +
    (difference > 0 ? 'A' : 'B') +
    ' has the clearer measured scan. Verify the identity, marks and saved corrections first.'
  )
}

export function excludeCopy(scripts: Script[], id: string, other: string) {
  const removed = scripts.find((s) => s.id === id)
  const keep = scripts.find((s) => s.id === other)
  if (
    !removed ||
    !keep ||
    removed === keep ||
    removed.status === 'excluded' ||
    keep.status === 'excluded' ||
    removed.manual
  )
    throw new Error('The comparison has changed. Check both entries again.')
  // Excluding a duplicate must never silently approve the remaining scan.
  return scripts.map((s) => (s.id === id ? { ...s, status: 'excluded' as const } : s))
}
