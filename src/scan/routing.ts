import type { Field, Paper } from '../core/types'
import { geometry } from '../sheets/geometry'
import { STRIP } from './layout'

/**
 * Routing is part of the printed image. A black/white strip is repeated at
 * opposite ends so page order, file names and PDF metadata never select a key.
 * Payload: sync, layout tag, format version + six-digit roster ID, CRC-16.
 * The tag and CRC detect mix-ups and damage. Neither provides authentication.
 */
const VERSION = 1
// Distinct sync bytes distinguish top from bottom even on mirrored scans.
const sync = (bottom: boolean) => (bottom ? 0xe9 : 0xb2)
const PATTERN = [0, 0x93, 0x67, 0x55, 0xd3, 0x6a, 0x95, 0xb6, 0x59, 0x25]
// A separate format tag keeps test pages out of live scoring. In this format
// the number is the pattern index, never a pupil identifier.
const TEST_VERSION = 2
export type TestPattern = 'A' | 'B'
export type Route = { paperTag: number; studentCode: string; scannerTest?: TestPattern }

export function divided(field: Field) {
  return field.kind === 'text' && field.role === 'name' && !!field.splitName
}

/** One-line sheets have their original 1.x/2.x code. A known register
 * name is printed verbatim, without guessing the boundary within it. */
export function singleLine(paper: Paper): Paper {
  return paper.fields.some(divided)
    ? { ...paper, fields: paper.fields.map((f) => (divided(f) ? { ...f, splitName: false } : f)) }
    : paper
}

export function paperTag(paper: Paper): number {
  const physical = geometry(paper)
  const descriptor = JSON.stringify([
    VERSION,
    paper.id,
    paper.code,
    paper.questions.length,
    paper.options,
    paper.fields.map((f) => [
      f.id,
      f.label,
      f.kind,
      f.kind === 'choice' ? f.options : [],
      ...(divided(f) ? ['split-v1'] : []),
    ]),
    ...(physical ? [physical] : []),
  ])
  let value = 0x811c9dc5
  for (const byte of new TextEncoder().encode(descriptor)) value = Math.imul(value ^ byte, 0x01000193)
  return value >>> 0
}

function checksum(bytes: Uint8Array): number {
  let crc = 0xffff
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
  }
  return crc
}

export function encode(paper: Paper, code = '', bottom = false, scannerTest?: TestPattern): number[] {
  if (scannerTest && code) throw new Error('Test sheets cannot carry pupil codes.')
  if (code && !/^[1-9]\d{0,5}$/.test(code))
    throw new Error('Student codes must be numbers from 1 to 999999, with no leading zeroes.')
  const bytes = new Uint8Array(10)
  const view = new DataView(bytes.buffer)
  bytes[0] = sync(bottom)
  view.setUint32(1, paperTag(paper))
  const id = scannerTest ? (scannerTest === 'A' ? 1 : 2) : Number(code)
  bytes[5] = ((scannerTest ? TEST_VERSION : VERSION) << 4) | (id >>> 16)
  view.setUint16(6, id & 0xffff)
  view.setUint16(8, checksum(bytes.subarray(0, 8)))
  return Array.from(
    { length: STRIP.bits },
    (_, i) => ((bytes[i >>> 3] ^ PATTERN[i >>> 3]) >>> (7 - (i % 8))) & 1
  )
}

export function decode(bits: number[], bottom = false): Route | undefined {
  if (bits.length !== STRIP.bits) return
  const bytes = new Uint8Array(10)
  for (let i = 0; i < bits.length; i++) bytes[i >>> 3] |= bits[i] << (7 - (i % 8))
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= PATTERN[i]
  const view = new DataView(bytes.buffer)
  if (bytes[0] !== sync(bottom) || view.getUint16(8) !== checksum(bytes.subarray(0, 8))) return
  const id = ((bytes[5] & 15) << 16) + view.getUint16(6)
  if (bytes[5] >>> 4 === TEST_VERSION && (id === 1 || id === 2))
    return { paperTag: view.getUint32(1), studentCode: '', scannerTest: id === 1 ? 'A' : 'B' }
  if (bytes[5] >>> 4 !== VERSION || id > 999999) return
  return { paperTag: view.getUint32(1), studentCode: id ? String(id) : '' }
}
