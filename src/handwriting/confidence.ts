import type { Prediction } from '../../desktop/decoder.mjs'
import { cleanPart, cleanSuggestion } from './prepare'
import type { Reading } from './reader'

export type Source = 'small' | 'base' | 'names'
export type Evidence = Prediction & { source: Source }
export type Checks = {
  multiple: boolean
  component?: boolean
  classic?: boolean
  fallback?: boolean
  incomplete?: boolean
  pending?: boolean
}

// Compare normalised spellings without removing accents, hyphens or spaces.
// Do not count repeat crops as independent votes from two models.
const spelling = (text: string) => text.toUpperCase().replaceAll('’', "'")

function support(p: Evidence) {
  return 0.65 * p.mean + 0.35 * p.min
}

type Choice = {
  reading: Evidence
  sources: Set<Source>
  observations: number
  strength: number
  second: number
}

function rank(c: Choice) {
  return c.strength + 0.19 * (c.sources.size - 1) + 0.05 * (c.observations - c.sources.size)
}

/** A flag orders human review. Model softmax outputs are evidence about the
 * emitted tokens and do not give a calibrated chance of the pupil's identity. */
export function assess(reads: Evidence[], checks: Checks): Reading {
  const options = new Map<string, Choice>()
  const original: string[] = []
  for (const p of reads) {
    const text = checks.component ? cleanPart(p.text) : cleanSuggestion(p.text)
    if (!text || ![p.min, p.mean].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) continue
    // Do not surface arbitrary words from a general line reader when the
    // pixels give very little support. Classic keeps the original behaviour.
    if (!checks.classic && (p.mean < 0.58 || (p.min < 0.12 && p.mean < 0.74))) continue
    if (checks.classic) original.push(text)
    const key = spelling(text)
    const strength = support(p)
    const option = options.get(key)
    if (!option) {
      options.set(key, {
        reading: { ...p, text },
        sources: new Set([p.source]),
        observations: 1,
        strength,
        second: 0,
      })
      continue
    }
    option.sources.add(p.source)
    option.observations++
    option.second = Math.max(option.second, Math.min(strength, option.strength))
    if (strength > option.strength) option.strength = strength
    // Keep an observed mixed-case spelling (e.g. McNeil) over an all-caps
    // transcription. Never construct a new name from pieces of different reads.
    const mixed = (s: string) => /\p{Lu}/u.test(s) && /\p{Ll}/u.test(s)
    if (mixed(text) && !mixed(option.reading.text)) option.reading = { ...p, text }
  }
  const choices = [...options.values()]
  if (!checks.classic) choices.sort((a, b) => rank(b) - rank(a))
  const leading = choices[0]
  // Keep credible alternatives. Very weak, isolated noise should not
  // displace two strong independent reads or flood the priority queue.
  const contenders = choices.filter(
    (choice, index) =>
      !index ||
      checks.classic ||
      choice.observations >= 2 ||
      choice.strength >= 0.8 ||
      rank(leading) - rank(choice) < 0.2 ||
      leading.observations < 2
  )
  const result: Reading = {
    readings: checks.classic ? original : contenders.slice(0, 2).map((c) => c.reading.text),
  }
  if (checks.fallback) result.fallback = true
  if (checks.incomplete || checks.fallback) result.incomplete = true
  if (checks.pending) return { ...result, pending: true }
  const readerCount = new Set(reads.map((p) => p.source)).size
  const ensemble = readerCount > 1
  // With two views from all three readers we can require a third matching
  // observation and stronger support for the second. Keep the two-view rule
  // for individual readers and preserve the original order of suggestions.
  const enhancedPair = checks.multiple && readerCount === 3
  if (!leading) result.flag = 'No clear reading'
  else if (contenders.length > 1) result.flag = 'Readings disagree'
  else if (result.incomplete) result.flag = 'Check incomplete'
  else if (checks.multiple && leading.observations < 2) result.flag = 'Only one reading'
  else if (ensemble && leading.sources.size === 1) result.flag = 'Only one reader'
  else if (enhancedPair && leading.observations < 3) result.flag = 'Limited agreement'
  else if (
    leading.strength < 0.8 ||
    (leading.sources.size === 1 && leading.strength < 0.92) ||
    (checks.multiple && leading.second < (enhancedPair ? 0.93 : 0.88))
  )
    result.flag = 'Weak letter evidence'
  // Offer a stricter queue without running the models again. The two
  // specialist readers share a visual branch, so agreement can still be wrong.
  else if (
    (checks.multiple && (leading.second < 0.96 || (ensemble && leading.observations < 4))) ||
    (!checks.multiple && leading.strength < 0.96)
  )
    result.borderline = true
  return result
}
