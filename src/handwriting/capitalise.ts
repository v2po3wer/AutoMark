import { cleanSuggestion } from './prepare'

// Preserve already lowercase particles inside a name. Don't assume every
// capitalised 'Van' or 'De' should be lowercased.
const particles = new Set(['da', 'de', 'del', 'della', 'di', 'dos', 'du', 'la', 'van', 'von'])

/** Format a reader suggestion only. Never infer internal capitals from a
 * surname prefix, override mixed case, or add letters when changing case. */
export function capitaliseSuggestion(name: string) {
  const hasLowercase = /\p{Ll}/u.test(name)
  return name.replace(/\p{L}[\p{L}\p{M}]*/gu, (word, start: number) => {
    const end = start + word.length
    const lower = word.toLowerCase()
    if (word !== lower && word !== word.toUpperCase()) return word
    if (name[start - 1] === ' ' && name[end] === ' ' && particles.has(word)) return word
    // Preserve paired initials and uppercase generational suffixes.
    if (hasLowercase && name[end] === ' ' && /^\p{Lu}{2}$/u.test(word)) return word
    if (end === name.length && /^(II|III|IV|VI|VII|VIII|IX)$/.test(word)) return word
    const [first, ...rest] = lower
    const titled = (first.toUpperCase() + rest.join('')).normalize()
    return [...titled].length === [...word].length ? titled : word
  })
}

/** Compare the spellings staff will actually see. Keep raw readings
 * available so changing the switch never requires another inference. */
export function nameOptions(readings: string[], smart: boolean) {
  const names = readings.map(cleanSuggestion).filter(Boolean)
  return [...new Set(smart ? names.map(capitaliseSuggestion) : names)].slice(0, 2)
}
