export type SpellingPart = { text: string; different: boolean }

const characters = new Intl.Segmenter('und', { granularity: 'grapheme' })
const split = (name: string) => Array.from(characters.segment(name), (part) => part.segment)

function parts(letters: string[], shared: Set<number>) {
  const runs: SpellingPart[] = []
  for (const [i, text] of letters.entries()) {
    const different = !shared.has(i)
    const previous = runs.at(-1)
    if (previous?.different === different) previous.text += text
    else runs.push({ text, different })
  }
  return runs
}

/** Align whole graphemes, including accents. A missing letter should not make
 * the rest of the name look wrong. Nothing here changes the text staff copy. */
export function compareSpellings(first: string, second: string) {
  const a = split(first),
    b = split(second)
  // Name suggestions are bounded at 100 UTF-16 code units.
  const length = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      length[i][j] = a[i] === b[j] ? 1 + length[i + 1][j + 1] : Math.max(length[i + 1][j], length[i][j + 1])
  const aa = new Set<number>(),
    bb = new Set<number>()
  let i = 0,
    j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      aa.add(i++)
      bb.add(j++)
    } else if (length[i + 1][j] >= length[i][j + 1]) i++
    else j++
  }
  return [parts(a, aa), parts(b, bb)]
}
