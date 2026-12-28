import Papa from 'papaparse'
import type { Paper } from '../core/types'
import { isNumeric, normaliseResponse, validResponse } from '../core/response'
import { csv } from '../core/io'

type Compared = { index: number; current: string; entered: string }
type KeyRead = { count: number; error: string; values: string[]; differences: Compared[] }
type KeyPaper = Pick<Paper, 'options' | 'questions'>

/** An independent check must not disclose the current answers. W reserves a
 * position in a mixed key for a question whose marks are entered by staff. */
export function keyTemplate(paper: KeyPaper) {
  return csv([
    ['Question', 'Answer'],
    ...paper.questions.map((q, i) => [i + 1, q.mode === 'written' ? 'W' : '']),
  ])
}

function fromSpreadsheet(text: string) {
  const delimiter = text.includes('\t') ? '\t' : text.includes(';') ? ';' : ','
  const { data, errors } = Papa.parse<string[]>(text, { delimiter })
  if (errors.length || data.some((row) => row.some((cell) => /[,;\s]/.test(cell.trim())))) return undefined
  return data.map((row) => row.map((cell) => cell.trim()).join('\t')).join('\n')
}

// A minus sign belongs to the answer in "1 -20". A decimal such as 1.5 must
// not be misread as a numbered entry. Preserve legacy "1-A" for letter keys.
const numbered = /^ *(?:q *)?(\d{1,3})(?: *[):,;\t] *| *\.(?= |[a-z]) *| *-(?= *[a-j]) *| +)([^\s,;]+) *$/i

/** Never silently skip an empty spreadsheet cell or change question order. */
export function compareKey(paper: KeyPaper, text: string): KeyRead {
  const n = paper.questions.length
  const invalid = (error: string, count = 0): KeyRead => ({ count, error, values: [], differences: [] })
  if (!text.trim()) return invalid('')
  if (text.length > 10000) return invalid('Use one entry for each question.')
  // Allow the final newline written by spreadsheet applications. Keep empty
  // cells, including leading and trailing tabs, so no answer can shift position.
  const trimmed = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n$/, '')
  const flat = trimmed.includes('"') ? fromSpreadsheet(trimmed) : trimmed
  if (flat === undefined) return invalid('Check the quotes and put one answer in each cell.')
  const lines = flat.split('\n')
  const hasHeader = /^ *(?:question|q) *[,;\t] *(?:answer|key) *$/i.test(lines[0])
  const oneColumn = /^ *(?:answer|key) *$/i.test(lines[0])
  if (hasHeader || oneColumn) lines.shift()
  const numberedRows =
    hasHeader ||
    (!oneColumn &&
      lines.length === n &&
      lines.some(
        (line) =>
          numbered.test(line) && !(n === 1 && paper.questions[0].mode === 'integer' && /^ *\d+ *,/.test(line))
      ))
  let rows: string[] = []
  if (numberedRows) {
    for (const [i, line] of lines.entries()) {
      const match = line.match(numbered)
      if (!match || Number(match[1]) !== i + 1)
        return invalid('Expected question ' + (i + 1) + '. Use one numbered answer per line, in order.', i)
      rows.push(match[2])
    }
  } else if (oneColumn) {
    rows = lines.map((line) => line.trim())
    if (rows.some((value) => /[\s,;]/.test(value))) return invalid('Use one answer in each row.')
  } else {
    const body = flat.replace(/^ +| +$/g, '')
    if (/(^|[,;\t\n]) *(?=[,;\t\n]|$)/.test(body))
      return invalid('A row or cell is empty. Fill every question before comparing.')
    rows = body.split(/[,;\s]+/)
    if (rows.length === 1 && n > 1 && !paper.questions.some(isNumeric) && /^[A-Za-z]+$/.test(rows[0])) {
      rows = rows[0].split('')
    }
  }
  if (rows.length !== n)
    return invalid('Enter exactly ' + n + ' ' + (n === 1 ? 'answer.' : 'answers.'), rows.length)
  const values: string[] = []
  const differences: Compared[] = []
  for (const [i, row] of rows.entries()) {
    const q = paper.questions[i]
    const location = 'Q' + (i + 1)
    let answer: string
    if (q.mode === 'written') {
      if (!/^W$/i.test(row)) return invalid(location + ' is written. Use W as its placeholder.', n)
      answer = ''
    } else {
      try {
        answer = normaliseResponse(q, row)
      } catch (err) {
        return invalid(location + ' · ' + (err instanceof Error ? err.message : 'Check the answer.'), n)
      }
      if (!answer || !validResponse(q, answer, paper.options))
        return invalid(
          location +
            (q.mode === 'integer'
              ? ' needs an integer.'
              : ' needs letters A–' + String.fromCharCode(64 + paper.options) + '.'),
          n
        )
    }
    values.push(answer)
    const current = q.correct
    if (answer !== current) differences.push({ index: i, current, entered: answer })
  }
  return { count: n, error: '', values, differences }
}
