import Papa from 'papaparse'
import type { Question } from '../core/types'
import { csv } from '../core/io'
import { isNumeric, normaliseResponse, validResponse } from '../core/response'
import { diffEntries, responseOf } from './actions'
import {
  type MarkChange,
  type Response,
  type Round,
  type RoundEntry,
  type EntryStatus,
  standings,
} from './model'

/** An empty input is unfinished. A dot records that the candidate left the
 * answer blank. Unlike a zero it can attract a separate blank-answer score. */
export function displayCell(a: string | null) {
  return a === null ? '' : a === '' ? '.' : a
}
export function parseCell(q: Question, value: string, options: number) {
  const raw = value.trim()
  if (!raw) return null
  if (raw === '.' || raw.toLowerCase() === 'blank') return ''
  const answer = normaliseResponse(q, raw)
  if (!validResponse(q, answer, options))
    throw new Error('Use letters A to ' + String.fromCharCode(64 + options) + '.')
  if (q.mode === 'one' && answer.length !== 1)
    throw new Error('Choose one letter or enter a dot for a blank.')
  return answer
}
export function valueForCsv(q: Question, a: string | null) {
  return a && isNumeric(q) ? Number(a) : displayCell(a)
}
const identifier = (id: string, prefix: string) => prefix + '-' + id
const heading = (r: Round, i: number) => (r.totalOnly ? 'Total' : 'Q' + (i + 1))

export function marksCsv(round: Round) {
  const results = new Map(standings(round).map((r) => [r.entry.scriptId, r]))
  return csv([
    [
      'Round',
      'Candidate',
      'Code',
      'Name',
      'Status',
      ...round.questions.map((_, i) => heading(round, i)),
      'Notes',
      'Score',
      'Maximum',
      'Rank',
    ],
    ...round.entries.map((e) => {
      const r = results.get(e.scriptId)
      return [
        identifier(round.id, 'R'),
        identifier(e.scriptId, 'S'),
        e.code,
        e.name,
        e.status,
        ...e.answers.map((value, i) => valueForCsv(round.questions[i], value)),
        e.notes,
        r?.score ?? '',
        r?.maximum ?? '',
        r?.rank ?? '',
      ]
    }),
  ])
}

export type ImportSummary = { changes: MarkChange[]; received: number; omitted: number }

function statusFromText(value: string, old: EntryStatus): EntryStatus {
  const s = value.trim().toLowerCase()
  if (!s) return old
  if (s === 'pending' || s === 'present' || s === 'absent' || s === 'withdrawn') return s
  throw new Error('Use pending, present, absent or withdrawn.')
}
function unescapeCsv(value: string, original: string) {
  return value === "'" + original ? original : value
}

function readAnswers(round: Round, e: RoundEntry, raw: string[], offset = 0) {
  const answers = [...e.answers]
  for (let n = 0; n < raw.length; n++) {
    const value = raw[n].trim(),
      i = n + offset
    if (!value) continue // Empty CSV cells never overwrite existing marks.
    try {
      const existing = e.answers[i]
      if (existing !== null && value === displayCell(existing)) continue
      answers[i] = value === '?' ? null : parseCell(round.questions[i], value, round.options)
    } catch (err) {
      throw new Error(
        heading(round, i) + ' · ' + (err instanceof Error ? err.message : 'Check the response.')
      )
    }
  }
  return answers
}
export const maxTableBytes = 32 * 1024 * 1024

export function parseMarksCsv(round: Round, content: string): ImportSummary {
  if (round.confirmedAt) throw new Error('Reopen this round before importing marks.')
  if (content.length > maxTableBytes) throw new Error('Split the table into files smaller than 32 MB.')
  const parsed = Papa.parse<string[]>(content.replace(/^\uFEFF/, ''), {
    delimitersToGuess: [',', ';', '\t'],
    skipEmptyLines: 'greedy',
  })
  if (parsed.errors.length || parsed.data.length < 2)
    throw new Error('Use a marksheet CSV with headings and at least one candidate.')
  const [head, ...rows] = parsed.data
  const headers = head.map((x) => x.trim().toLowerCase())
  const answerCols = round.questions.map((_, i) => heading(round, i).toLowerCase())
  const required = ['round', 'candidate', 'code', 'name', 'status', ...answerCols]
  const allowed = new Set([...required, 'notes', 'score', 'maximum', 'rank'])
  const missing = required.find((k) => !headers.includes(k))
  if (missing || new Set(headers).size !== headers.length || headers.some((k) => !allowed.has(k)))
    throw new Error(
      'Use the headings from the current marksheet.' + (missing ? ' Missing ' + missing + '.' : '')
    )
  if (rows.length > round.entries.length)
    throw new Error('More data rows than entrants. Check for duplicates.')
  const index = new Map(headers.map((s, i) => [s, i]))
  const current = new Map(round.entries.map((e) => [identifier(e.scriptId, 'S'), e]))
  const changes = new Map<string, Response>()
  for (const [i, values] of rows.entries()) {
    try {
      if (values.length !== head.length) throw new Error('Wrong number of columns.')
      const cell = (key: string) => values[index.get(key) ?? -1] ?? ''
      if (cell('round').trim() !== identifier(round.id, 'R'))
        throw new Error('These marks belong to another round.')
      const e = current.get(cell('candidate').trim())
      if (!e || cell('code').trim() !== e.code || unescapeCsv(cell('name'), e.name).trim() !== e.name.trim())
        throw new Error('Check the candidate identifier, code and name against the register.')
      if (changes.has(e.scriptId)) throw new Error('This candidate appears twice.')
      const answers = readAnswers(round, e, answerCols.map(cell))
      const notes = unescapeCsv(cell('notes'), e.notes) || e.notes
      if (notes.length > 500) throw new Error('Notes can contain up to 500 characters.')
      let status = statusFromText(cell('status'), e.status)
      if (status === 'pending' && answers.some((a) => a !== null)) status = 'present'
      if ((status === 'absent' || status === 'withdrawn') && answers.some((a, j) => a !== e.answers[j]))
        throw new Error('Set status to present before editing a non-attendee’s marks.')
      changes.set(e.scriptId, { status, answers, notes })
    } catch (err) {
      throw new Error('Row ' + (i + 2) + ' · ' + (err instanceof Error ? err.message : 'Check this row.'))
    }
  }
  return {
    changes: diffEntries(round, changes),
    received: changes.size,
    omitted: current.size - changes.size,
  }
}

/** A bounded paste from a spreadsheet, anchored to a known grid cell and
 * visible row order. Always preview before applying to avoid shifted marks. */
export function parsePaste(
  round: Round,
  targets: RoundEntry[],
  column: number,
  content: string
): ImportSummary {
  if (round.confirmedAt) throw new Error('Reopen this round before pasting marks.')
  if (content.length > 1_000_000) throw new Error('Paste a smaller table.')
  const lines = content.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  if (lines.length > targets.length || column < 0 || !Number.isInteger(column))
    throw new Error('The paste goes beyond the visible candidates. Use CSV for larger groups.')
  const responses = new Map<string, Response>()
  for (const [i, line] of lines.entries()) {
    const e = targets[i],
      cells = line.split('\t')
    if (cells.length + column > round.questions.length)
      throw new Error('The paste goes beyond the last question.')
    if (!cells.some((c) => c.trim())) continue
    if (e.status === 'absent' || e.status === 'withdrawn')
      throw new Error('Check attendance for candidate ' + e.code + ' before pasting marks.')
    try {
      const answers = readAnswers(round, e, cells, column)
      responses.set(e.scriptId, {
        ...responseOf(e),
        status: answers.some((a) => a !== null) ? 'present' : e.status,
        answers,
      })
    } catch (err) {
      throw new Error(
        'Candidate ' + e.code + ' · ' + (err instanceof Error ? err.message : 'Check the marks.')
      )
    }
  }
  return {
    changes: diffEntries(round, responses),
    received: responses.size,
    omitted: round.entries.length - responses.size,
  }
}
