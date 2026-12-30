import type { Prediction } from '../../desktop/decoder.mjs'
import type { Evidence } from './confidence'
import type { Model, PartReading, Reading } from './reader'
import { cleanPart, cleanSuggestion } from './prepare'

export type Framing = 'normal' | 'wider' | 'line'
export type Infer = (engine: Model, second: boolean, frame?: Framing) => Promise<Prediction>

const strength = (p: Prediction) => 0.65 * p.mean + 0.35 * p.min
const sameKey = (text: string) => text.toUpperCase().replaceAll('’', "'")
const simple = (text: string) => /^\p{L}{2,}$/u.test(text)
export function doubtful(r: PartReading) {
  return !!(r.flag || r.error || r.incomplete || r.borderline || r.fallback || r.readings.length !== 1)
}

export function combine(first: PartReading, last: PartReading): Reading {
  const result: Reading = { readings: [], parts: [first, last] }
  const [a, altA] = first.readings
  const [b, altB] = last.readings
  // Only form a full suggestion when both boxes have a usable reading.
  // Never save a surname by itself, or manufacture a name from fragments.
  if (a && b) {
    const full = cleanSuggestion(a + ' ' + b)
    if (full) {
      result.readings.push(full)
      const other = altA ? altA + ' ' + b : altB ? a + ' ' + altB : ''
      if (other && cleanSuggestion(other) && other !== full) result.readings.push(other)
    }
  }
  if (first.error || last.error) result.error = true
  if (first.incomplete || last.incomplete) result.incomplete = true
  if (first.fallback || last.fallback) result.fallback = true
  const needs = [first, last].map(
    (r) => !!(r.flag || r.incomplete || r.fallback || r.error || r.readings.length !== 1)
  )
  if (needs.some(Boolean))
    result.flag = needs.every(Boolean) ? 'Check both boxes' : needs[0] ? 'Check first name' : 'Check surname'
  else if (!result.readings.length) result.flag = 'Check full name'
  else if (first.borderline || last.borderline) result.borderline = true
  return result
}

/** Detect an unusually wide inter-word gap, allowing for spaced block letters.
 * A gap can request another look. It never splits, joins or rewrites a spelling. */
export function wordGap(strip: { w: number; h: number; tones: Uint8ClampedArray }) {
  const { w, h, tones } = strip
  const gaps: number[] = []
  let gap = 0
  for (let x = 0; x < w; x++) {
    let ink = false
    for (let y = 0; y < h; y++)
      if (tones[y * w + x] < 155) {
        ink = true
        break
      }
    if (!ink) gap++
    else {
      if (gap && gap < x) gaps.push(gap)
      gap = 0
    }
  }
  gaps.sort((a, b) => a - b)
  const typical = gaps.length > 1 ? gaps[Math.floor((gaps.length - 2) / 2)] : 0
  return (gaps.at(-1) ?? 0) > Math.max(h * 0.48, 2.1 * typical)
}

type Choice = { text: string; score: number; support: number[]; sources: Set<string> }
/** Rank whole observations, never individual letters. A second framing of
 * the same writing can resolve spacing but cannot verify an identity. */
function choices(evidence: Evidence[]) {
  const grouped = new Map<string, Choice>()
  for (const p of evidence) {
    const text = cleanPart(p.text)
    if (!text || p.mean < 0.58 || (p.min < 0.12 && p.mean < 0.74)) continue
    const key = sameKey(text)
    const c = grouped.get(key) ?? { text, score: 0, support: [] as number[], sources: new Set<string>() }
    const s = strength(p)
    c.score += s ** 6 * (p.source === 'small' ? 0.78 : p.source === 'base' ? 1.35 : 1)
    c.sources.add(p.source)
    c.support.push(s)
    grouped.set(key, c)
  }
  return [...grouped.values()].sort((a, b) => b.score - a.score)
}

/** A quick pair first, then the larger specialist only where needed.
 * Independent crops can finish at different stages. Scores are used for
 * ordering the queue, not displayed as calibrated probabilities. */
export async function adaptivePart(read: Infer, multiple: boolean, gap: boolean): Promise<PartReading> {
  const evidence: Evidence[] = []
  let incomplete = false,
    fallback = false
  async function add(engine: Model, second = false, frame: Framing = 'normal') {
    try {
      const prediction = await read(engine, second, frame)
      if (![prediction.mean, prediction.min].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
        throw Error('Invalid reading')
      evidence.push({
        ...prediction,
        source: engine === 'fast' ? 'names' : engine === 'classic' ? 'small' : 'base',
      })
    } catch {
      incomplete = true
      if (engine === 'enhanced') fallback = true
    }
  }
  await add('fast')
  if (multiple) await add('fast', true)
  const quick = choices(evidence)
  if (
    !incomplete &&
    !gap &&
    quick.length === 1 &&
    simple(quick[0].text) &&
    quick[0].support.length === 2 &&
    Math.min(...quick[0].support) >= 0.997
  )
    return { readings: [quick[0].text], stage: 'quick' }

  await add('enhanced')
  const preliminary = choices(evidence)
  // Skip the second large view only on strong agreement across readers.
  if (
    !gap &&
    !incomplete &&
    preliminary.length === 1 &&
    simple(preliminary[0].text) &&
    preliminary[0].support.length === 3 &&
    Math.min(...preliminary[0].support) >= 0.98
  )
    return { readings: [preliminary[0].text], stage: 'enhanced' }
  if (multiple) await add('enhanced', true)
  let ranked = choices(evidence)
  let stage: PartReading['stage'] = 'enhanced'
  const leader = ranked[0]
  // Check a likely word gap in context. On a disagreement use one
  // wider view from each specialist. The slower general line reader is
  // reserved for cases without enough functioning specialist readers.
  if (multiple && !incomplete && (gap || !leader || ranked.length > 1 || leader.sources.size < 2)) {
    stage = 'extended'
    const frame = gap ? 'line' : 'wider'
    await add('fast', false, frame)
    await add('enhanced', false, frame)
    ranked = choices(evidence)
  }
  if (incomplete || !ranked.length || (ranked[0].sources.size < 2 && ranked[0].support.length < 2)) {
    stage = 'extended'
    await add('classic')
    if (multiple && (!ranked.length || fallback)) await add('classic', true)
    ranked = choices(evidence)
  }
  if (!evidence.length) return { readings: [], error: true, flag: 'Reader unavailable', stage }
  let best = ranked[0]
  // When evenly spaced block letters look like two words, prefer a
  // complete, observed single spelling if it has comparable support.
  // Never synthesise that spelling, and retain the other one for review.
  if (best && !gap && best.text.includes(' ')) {
    const compact = ranked.find((row) => sameKey(row.text) === sameKey(best.text).replaceAll(' ', ''))
    if (compact && compact.score >= best.score * 0.45) best = compact
  }
  const result: PartReading = { readings: [], stage }
  if (incomplete) result.incomplete = true
  if (fallback) result.fallback = true
  if (!best) return { ...result, flag: 'No clear reading' }
  result.readings = [best.text]
  const alt = ranked.find((row) => row !== best)
  if (alt && (alt.score >= best.score * 0.1 || alt.support.length > 1 || best.support.length < 2))
    result.readings.push(alt.text)
  const votes = best.support.slice().sort((a, b) => b - a)
  if (incomplete) result.flag = 'Check incomplete'
  else if (result.readings.length > 1) result.flag = 'Readings disagree'
  else if (best.sources.size < 2) result.flag = 'Only one reader'
  else if (votes.length < (multiple ? 3 : 2) || votes[1] < 0.94) result.flag = 'Weak letter evidence'
  else if (!simple(best.text) || gap || votes[1] < 0.97 || (multiple && votes[2] < 0.92))
    result.borderline = true
  return result
}
