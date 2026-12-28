import Papa from 'papaparse'
import type { Prediction, ReaderModel } from '../../desktop/decoder.mjs'
import type { Result, RosterEntry, Preset } from './types'

export type MailSettings = {
  from: string
  host: string
  port: number
  secure: boolean
  user: string
  secret: string
  auth: 'password' | 'token' | 'relay'
}
export type MailItem = { to: string; subject: string; text: string; filename: string; pdf: Uint8Array }
declare global {
  interface Window {
    desktop?: {
      save: (filename: string, bytes: Uint8Array) => Promise<boolean>
      verify: (settings: MailSettings) => Promise<void>
      deliver: (settings: MailSettings, item: MailItem) => Promise<string>
      readLine: (model: ReaderModel, pixels: Float32Array) => Promise<Prediction | null>
      stopReader: () => Promise<void>
      version: string
    }
  }
}

export function filename(s: string) {
  const clean = s.replace(/[\\/:?*"<>|\x00-\x1f]/g, '-').replace(/^[\s.]+|[\s.]+$/g, '')
  const ext = clean.match(/\.[a-z][a-z0-9]{0,9}$/i)?.[0] ?? ''
  const stem = clean
    .slice(0, clean.length - ext.length)
    .slice(0, 120 - ext.length)
    .replace(/[\s.]+$/g, '')
    .replace(/[\ud800-\udbff]$/, '')
  return (stem && !/^(?:com\d|lpt\d|prn|nul|aux|con)\s*(?:\.|$)/i.test(stem) ? stem : 'AutoMark') + ext
}
export async function saveBytes(name: string, bytes: Uint8Array): Promise<boolean> {
  if (window.desktop) return window.desktop.save(filename(name), bytes)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
  a.download = filename(name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  return true
}
export function csv(rows: (string | number)[][]) {
  // Neutralise formula prefixes in imported names and custom labels. Keep negative marks numeric.
  const safe = rows.map((row) =>
    row.map((cell) => (typeof cell === 'string' && /^(?:\s*[=+@-]|[\t\r\n])/.test(cell) ? "'" + cell : cell))
  )
  return new TextEncoder().encode('\uFEFF' + Papa.unparse(safe, { newline: '\r\n' }))
}
export function resultsCSV(rows: Result[], includeEmail = true) {
  const fields = [
    ...new Set(rows.flatMap((r) => r.paper.fields.filter((f) => f.role === 'other').map((f) => f.label))),
  ]
  const responseValue = (value: string | undefined, mode: string | undefined) =>
    (mode === 'written' || mode === 'integer') && value && /^-?\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : (value ?? '')
  const items = Array.from({ length: Math.max(...rows.map((r) => r.paper.questions.length), 0) }, (_, i) => i)
  return csv([
    [
      'Paper',
      'Year',
      'Code',
      'Name',
      ...(includeEmail ? ['Email'] : []),
      ...fields,
      'Score',
      'Maximum',
      'Rank',
      'Cohort',
      'Percentile',
      'Correct',
      'Wrong',
      'Blank',
      'Certificate',
      'Invitations',
      'Source',
      'Page',
      'Status',
      ...items.flatMap((i) => ['Q' + (i + 1), 'Key ' + (i + 1), 'Marks ' + (i + 1)]),
    ],
    ...rows.map((r) => [
      r.paper.code,
      r.paper.year,
      r.script.studentCode,
      r.student,
      ...(includeEmail ? [r.script.email] : []),
      ...fields.map(
        (label) =>
          r.script.fields[r.paper.fields.find((f) => f.role === 'other' && f.label === label)?.id ?? ''] ?? ''
      ),
      r.score,
      r.maximum,
      r.rank,
      r.size,
      Number(r.percentile.toFixed(2)),
      r.correct,
      r.wrong,
      r.blank,
      r.certificate?.label ?? '',
      r.invites.map((x) => x.label).join(', '),
      r.script.source,
      r.script.page,
      r.script.status,
      ...items.flatMap((i) => [
        responseValue(r.script.answers[i], r.paper.questions[i]?.mode),
        responseValue(r.paper.questions[i]?.correct, r.paper.questions[i]?.mode),
        r.marks[i] ?? '',
      ]),
    ]),
  ])
}
export function dataUrlBytes(data: string) {
  const base64 = data.slice(data.indexOf(',') + 1)
  if ('fromBase64' in Uint8Array)
    return (Uint8Array as unknown as { fromBase64: (s: string) => Uint8Array }).fromBase64(base64)
  const text = atob(base64),
    out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
  return out
}
export function toBase64(bytes: Uint8Array) {
  if ('toBase64' in bytes) return (bytes as unknown as { toBase64: () => string }).toBase64()
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x4000) s += String.fromCharCode(...bytes.subarray(i, i + 0x4000))
  return btoa(s)
}
export function loadUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Cannot read this file.'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
}
export const validEmail = (s: string) =>
  /^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(s) &&
  s.length <= 254 &&
  !s.includes('..')
export function parseRoster(input: string, preset: Preset): RosterEntry[] {
  const parsed = Papa.parse<string[]>(input.replace(/^\uFEFF/, ''), {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t'],
  })
  if (parsed.errors.length || parsed.data.length < 2)
    throw new Error('Use a CSV with a header and at least one pupil. ' + (parsed.errors[0]?.message || ''))
  const headers = parsed.data[0].map((s) => s.trim().toLowerCase())
  if (!headers.includes('name') || (preset.papers.length > 1 && !headers.includes('paper')))
    throw new Error('Include Name and Paper columns. Download the example for the right headings.')
  if (new Set(headers).size !== headers.length) throw new Error('Two CSV columns have the same heading.')
  const codes = new Set<string>()
  return parsed.data.slice(1).map((cells, i) => {
    const get = (k: string) => cells[headers.indexOf(k.toLowerCase())]?.trim() || ''
    const error = (m: string) => new Error('Row ' + (i + 2) + ' · ' + m)
    if (cells.length !== headers.length) throw error('Wrong number of columns.')
    const code = get('Code') || String(i + 1),
      email = get('Email'),
      name = get('Name')
    if (!/^[1-9]\d{0,5}$/.test(code) || codes.has(code))
      throw error('Use unique codes from 1 to 999999, without leading zeroes.')
    codes.add(code)
    const paper = get('Paper')
      ? preset.papers.find((p) => p.code.toLowerCase() === get('paper').toLowerCase())
      : preset.papers.length === 1
        ? preset.papers[0]
        : undefined
    if (!paper) throw error('Unknown paper. Use ' + preset.papers.map((p) => p.code).join(', ') + '.')
    if (!name || name.length > 100) throw error('Give each pupil a name of up to 100 characters.')
    if (email && !validEmail(email)) throw error('Invalid email for ' + name + '.')
    const fields: Record<string, string> = {}
    for (const f of paper.fields) {
      const value = f.role === 'name' ? name : f.role === 'email' ? email : get(f.label)
      if (!value) continue
      if (value.length > 180) throw error(f.label + ' is too long.')
      const option = f.options.find((o) => o.toLowerCase() === value.toLowerCase())
      if (f.kind === 'choice' && !option)
        throw error(f.label + ' must be one of ' + f.options.join(', ') + '.')
      fields[f.id] = option || value
    }
    return { code, name, email, paperId: paper.id, fields }
  })
}
export function rosterCSV(preset: Preset, people: RosterEntry[]) {
  const other = [
    ...new Map(
      preset.papers.flatMap((p) =>
        p.fields.filter((f) => f.role === 'other').map((f) => [f.label.toLowerCase(), f.label] as const)
      )
    ).values(),
  ]
  return csv([
    ['Code', 'Paper', 'Name', 'Email', ...other],
    ...people.map((p) => {
      const paper = preset.papers.find((item) => item.id === p.paperId)
      return [
        p.code,
        paper?.code || '',
        p.name,
        p.email,
        ...other.map(
          (k) =>
            p.fields[
              paper?.fields.find((f) => f.role === 'other' && f.label.toLowerCase() === k.toLowerCase())
                ?.id || ''
            ] || ''
        ),
      ]
    }),
  ])
}
