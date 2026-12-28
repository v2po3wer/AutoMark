import Papa from 'papaparse'
import type { Paper } from '../core/types'
import { csv } from '../core/io'
import { isNumeric } from '../core/response'
import {
  blank,
  editable,
  emptyRow,
  inspectDetails,
  isBlank,
  label,
  readCell,
  rowIsScan,
  submitted,
  type Entry,
} from './entries'

export const maxImportSize = 16 * 1024 * 1024

/** Escape a real leading apostrophe before csv() guards spreadsheet formula
 * prefixes, so that importing our own listing is lossless. */
function text(s: string) {
  return s.startsWith("'") ? "'" + s : s
}
function unguard(s: string) {
  return /^'(?:'|\s*[=+@-])/.test(s) ? s.slice(1) : s
}
export function entryStatus(row: Entry) {
  if (rowIsScan(row)) return 'Scan'
  if (row.disposition === 'absent') return 'Absent'
  if (row.disposition === 'withdrawn') return 'Withdrawn'
  if (submitted(row)) return 'Submitted'
  if (!row.before && row.key.startsWith('code:') && !row.values.some(Boolean)) return 'Not started'
  return 'Draft'
}
export function marksCsv(p: Paper, rows: Entry[]) {
  const fields = p.fields.filter((f) => f.role === 'other')
  const header = [
    'Paper',
    'Paper ID',
    'Entry ID',
    'Code',
    'Name',
    'Email',
    'Status',
    ...fields.map((f) => 'Field ' + f.label),
    ...p.questions.map((_, i) => 'Q' + (i + 1)),
  ]
  const lines = rows
    .filter((e) => !rowIsScan(e))
    .map((e) => {
      const answers = e.values.map((value, i) => {
        if (!value.trim()) return ''
        if (isBlank(value)) return blank
        const answer = readCell(p, i, value)
        return isNumeric(p.questions[i]) ? Number(answer) : answer
      })
      return [
        text(p.code),
        text(p.id),
        text(e.before?.id || ''),
        e.code,
        text(e.name),
        text(e.email),
        entryStatus(e),
        ...fields.map((f) => text(e.fields[f.id] || '')),
        ...answers,
      ]
    })
  return csv([header, ...lines])
}

export type Staged = { source: number; entry: Entry; changed: string[]; overwrite: number; added: boolean }
export type ImportPreview = { items: Staged[]; read: number; skipped: number; matrix: boolean }

function parse(raw: string, headed: boolean) {
  if (raw.length > maxImportSize) throw new Error('Use a file or paste of up to 16 MB.')
  const input = raw.replace(/^\uFEFF/, '').replace(/(?:\r\n|\n|\r)$/, '')
  if (!input.trim()) throw new Error('No marks found.')
  if (input.includes('\0')) throw new Error('Use a UTF-8 CSV file.')
  // Bound physical rows before CSV parsing. A small file made entirely of
  // delimiters can otherwise expand into millions of cells all at once.
  let width = 0,
    breaks = 0
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '\n' || input[i] === '\r') {
      width = 0
      if (input[i] === '\r' && input[i + 1] === '\n') i++
      if (++breaks > 22000) throw new Error('Use at most 20,000 rows. Remove empty lines.')
    } else if (++width > 32768) throw new Error('A line in the table is too long. Check the row separators.')
  }
  const data: string[][] = []
  Papa.parse<string[]>(input, {
    ...(headed
      ? { skipEmptyLines: true, delimitersToGuess: [',', ';', '\t'] }
      : { delimiter: '\t', skipEmptyLines: false }),
    step({ data: cells, errors }) {
      if (errors.length) throw new Error('Check the CSV separators and quotation marks. ' + errors[0].message)
      // Up to 100 questions, 12 custom fields and seven fixed columns.
      if (cells.length > 119) throw new Error('Too many columns. Use the headings in Export CSV.')
      if (data.length >= (headed ? 20001 : 20000)) throw new Error('Use at most 20,000 rows at a time.')
      data.push(cells)
    },
  })
  if (!data.length) throw new Error('No marks found.')
  return data
}
const lineError = (i: number, s: string) => new Error('Row ' + i + ' · ' + s)
function stageAnswers(
  paper: Paper,
  entry: Entry,
  source: number,
  cells: [number, string][],
  added = false,
  changed: string[] = []
): Staged {
  const values = [...entry.values]
  let overwrite = 0
  for (const [i, raw] of cells) {
    if (!raw.trim()) continue
    const previous = values[i]?.trim() || ''
    let value: string
    try {
      value = readCell(paper, i, raw) || blank
    } catch (e) {
      throw lineError(source, 'Q' + (i + 1) + ' · ' + (e instanceof Error ? e.message : 'Check this value.'))
    }
    if (value === previous) continue
    if (previous) overwrite++
    changed.push('Q' + (i + 1) + ' ' + (previous ? previous + ' → ' : '') + value)
    values[i] = value
  }
  return { source, entry: { ...entry, values }, added, changed, overwrite }
}

function preview(staged: Staged[], read: number, matrix: boolean): ImportPreview {
  const items = staged.filter((item) => item.added || item.changed.length)
  if (!items.length)
    throw new Error(
      'No changes found. Empty cells leave existing work unchanged. Type BLANK for an intentional blank.'
    )
  return { items, read, skipped: read - items.length, matrix }
}

type Heading =
  { kind: 'question'; index: number } | { kind: 'field'; id: string } | { kind: 'identity'; name: string }
function headings(p: Paper, columns: string[]) {
  const fields = new Map<string, string>()
  for (const f of p.fields.filter((f) => f.role === 'other')) {
    fields.set('field ' + f.label.trim().toLowerCase(), f.id)
  }
  const fixed = ['paper', 'paper id', 'entry id', 'code', 'email', 'name', 'status']
  const descriptors = columns.map((name): Heading => {
    const head = name.trim().toLowerCase()
    if (fixed.includes(head)) return { kind: 'identity', name: head }
    if (head === 'score' && p.questions.length === 1 && p.questions[0].mode === 'written')
      return { kind: 'question', index: 0 }
    const n = /^q([1-9]\d{0,2})$/.exec(head)
    if (n) {
      if (+n[1] > p.questions.length) throw new Error('There is no ' + name + ' on this paper.')
      return { kind: 'question', index: +n[1] - 1 }
    }
    const field = fields.get(head) || fields.get('field ' + head)
    if (field) return { kind: 'field', id: field }
    throw new Error('Unknown column “' + name.slice(0, 60) + '”. Use the headings in Export CSV.')
  })
  if (new Set(descriptors.map((col) => JSON.stringify(col))).size !== columns.length)
    throw new Error('Use each heading once.')
  if (!descriptors.some((c) => c.kind === 'identity' && ['code', 'name', 'entry id'].includes(c.name)))
    throw new Error('Include an Entry ID, Code or Name column.')
  if (!descriptors.some((c) => c.kind === 'question' || (c.kind === 'identity' && c.name === 'status')))
    throw new Error('Include question columns such as Q1 and Q2, or Status.')
  return descriptors
}

/** A pasted grid is positional. Never skip a locked row or cross a question
 * boundary, because that could assign one pupil's responses to another. */
export function readMatrix(
  raw: string,
  paper: Paper,
  targets: Entry[],
  start: number,
  singleQuestion = false
): ImportPreview {
  const data = parse(raw, false)
  if (data.length > targets.length)
    throw new Error('The paste extends beyond the last visible candidate. Check the filters and order.')
  if (data.some((line) => line.length !== data[0].length))
    throw new Error('Copy a rectangular block of cells with tabs between columns.')
  if (start < 0 || start + data[0].length > paper.questions.length || (singleQuestion && data[0].length > 1))
    throw new Error(
      'Too many columns for this selection. Paste responses only, or use Import marks for a file with headings.'
    )
  const rows = data.map((cells, i) => {
    const target = targets[i]
    if (!editable(target)) throw lineError(i + 1, 'This row is locked. Check the candidate order.')
    return stageAnswers(
      paper,
      target,
      i + 1,
      cells.map((s, j) => [start + j, s])
    )
  })
  return preview(rows, rows.length, true)
}

export function readTable(raw: string, paper: Paper, targets: Entry[]): ImportPreview {
  const [header, ...data] = parse(raw, true)
  if (data.length < 1) throw new Error('Include column headings and at least one candidate.')
  const cols = headings(paper, header)
  const identity = new Map<string, number>()
  cols.forEach((column, i) => {
    if (column.kind === 'identity') identity.set(column.name, i)
  })
  const byId = new Map<string, Entry>()
  const byCode = new Map<string, Entry | null>()
  const names = new Set<string>()
  for (const row of targets) {
    if (row.before) byId.set(row.before.id, row)
    if (row.code) byCode.set(row.code, byCode.has(row.code) ? null : row)
    names.add(label(row.name))
  }
  const seen = new Set<string>()
  const imported: Staged[] = []
  for (const [n, line] of data.entries()) {
    const i = n + 2
    const fail = (s: string) => lineError(i, s)
    if (line.length !== cols.length) throw fail('Wrong number of columns.')
    const get = (s: string) => unguard(line[identity.get(s) ?? -1]?.trim() || '')
    const id = get('entry id'),
      code = get('code'),
      name = get('name'),
      email = get('email')
    const status = label(get('status'))
    if (
      (get('paper id') && get('paper id') !== paper.id) ||
      (get('paper') && label(get('paper')) !== label(paper.code))
    )
      throw fail('This row belongs to a different paper.')
    const target = id ? byId.get(id) : code ? byCode.get(code) : undefined
    if (id && (!target || (target.code !== code && code)))
      throw fail('Unknown Entry ID or mismatch with Code.')
    if (code && !target) throw fail('Use a unique, existing register code for this paper.')
    if (target && rowIsScan(target)) throw fail('This candidate has a scan. Open Review to change it.')
    if (name && target && label(target.name) !== label(name))
      throw fail('Name does not match the chosen entry. Check the ID and code.')
    if (email && target && label(target.email) !== label(email))
      throw fail('Email does not match. Change it in candidate details first.')
    if (!target && (!name || names.has(label(name))))
      throw fail('A new candidate needs a distinct name. Update existing rows by Code or Entry ID.')
    if (!['', 'present', 'draft', 'not started', 'submitted', 'absent', 'withdrawn'].includes(status))
      throw fail('Check Status. Use Present or Absent.')
    const entry = target ? { ...target, fields: { ...target.fields } } : { ...emptyRow(paper), name, email }
    if (seen.has(entry.key)) throw fail('Duplicate candidate in this file.')
    seen.add(entry.key)
    names.add(label(entry.name))
    const changed: string[] = []
    const cells: [number, string][] = []
    for (const [index, column] of cols.entries()) {
      const value = line[index].trim()
      if (!value) continue
      if (column.kind === 'question') cells.push([column.index, value])
      if (column.kind === 'field') {
        const prior = entry.fields[column.id]
        if (prior && prior !== unguard(value))
          throw fail('Existing details differ. Change candidate details in the grid first.')
        if (!prior) {
          entry.fields[column.id] = unguard(value)
          changed.push(header[index] + ' ' + entry.fields[column.id])
        }
      }
    }
    if (status === 'absent') {
      if (cells.length || entry.values.some((v) => v.trim()) || entry.disposition === 'withdrawn')
        throw fail('Cannot mark a candidate absent with existing responses or a withdrawal.')
      if (entry.disposition !== 'absent') changed.push('Absent')
      entry.disposition = 'absent'
    } else if (status === 'withdrawn' && entry.disposition !== 'withdrawn')
      throw fail('Use candidate details to withdraw a script.')
    const { errors } = inspectDetails(paper, entry)
    if (errors.length) throw fail(errors[0])
    const staged = stageAnswers(paper, entry, i, cells, !target, changed)
    if (
      target &&
      target.disposition !== 'present' &&
      (changed.length || (status && status !== target.disposition))
    )
      throw fail('This entry is excluded. Reopen it in candidate details first.')
    imported.push(staged)
  }
  return preview(imported, data.length, false)
}
