// Paragraph mode is a visual editor for the exact same plain-text message.
// Preserve existing line endings and spacing even when users switch modes.
export type Paragraph = { id: number; text: string; gap: string }
export const MAX_PARAGRAPHS = 60
export const MAX_MESSAGE = 5000
export function splitParagraphs(text: string): Paragraph[] {
  const items: Paragraph[] = []
  let from = 0
  for (const match of text.matchAll(/\r?\n(?:[ \t]*\r?\n)+/g)) {
    const at = match.index!
    items.push({ id: items.length, text: text.slice(from, at), gap: match[0] })
    from = at + match[0].length
  }
  items.push({ id: items.length, text: text.slice(from), gap: '\n\n' })
  return items
}
export function joinParagraphs(items: Paragraph[]) {
  return items.map((item, i) => item.text + (i === items.length - 1 ? '' : item.gap)).join('')
}
export function moveParagraph(items: Paragraph[], index: number, delta: 1 | -1) {
  const target = index + delta
  if (!items[index] || !items[target]) return items
  // Leave the original spacing in place. Each text area keeps its React key.
  return items.map((item, i) =>
    i === index || i === target ? { ...items[i === index ? target : index], gap: item.gap } : item
  )
}
