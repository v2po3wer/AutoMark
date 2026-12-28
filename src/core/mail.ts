import { filename, toBase64, validEmail, type MailItem } from './io'
import { merge, mergeValues, missingTag, type Kind } from '../print/design'
import type { Preset, Result } from './types'

export function validMailbox(value: string) {
  if (!validEmail(value)) return false
  const [local, domain] = value.split('@')
  return (
    local.length <= 64 &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    domain.split('.').every((part) => part.length <= 63 && !part.startsWith('-') && !part.endsWith('-'))
  )
}
export const mailSubject = '{{competition}} {{season}} · {{paper}} results'
export const mailText =
  'Dear {{name}},\n\nThank you for taking part in the {{competition}}. You scored {{score}} out of {{maximum}} and ranked {{rank}} out of {{cohort}} in {{title}}.\n\nYour personal documents are attached.\n\n{{organisation}}'
export function documentCount(row: Result, kinds: Kind[]) {
  return (
    Number(kinds.includes('report')) +
    Number(kinds.includes('script')) +
    Number(kinds.includes('certificate') && !!row.certificate) +
    (kinds.includes('invitation') ? row.invites.length : 0)
  )
}
export function personalName(row: Result) {
  const suffix = row.script.id.slice(0, 8)
  const name = filename(row.paper.code + ' ' + (row.script.studentCode || '') + ' ' + row.student).slice(
    0,
    87
  )
  return name.replace(/[\ud800-\udbff]$/, '') + ' ' + suffix + '.pdf'
}
function validBody(text: string) {
  return text.trim().length > 0 && text.length <= 50000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)
}
export function mailFor(p: Preset, row: Result, subject: string, body: string) {
  const values = mergeValues(p, row, row.invites[0])
  values.rounds = row.invites.map((r) => r.label).join(', ')
  const bad = missingTag([subject, body], values)
  if (bad) throw new Error('Unrecognised field ' + bad + ' for ' + row.paper.code + '.')
  if ([subject, body].some((s) => /[{}]/.test(s.replace(/\{\{\s*[^{}]+?\s*\}\}/g, ''))))
    throw new Error('Close each field with matching double braces.')
  if (/[\x00-\x1f\x7f]/.test(subject)) throw new Error('Use a single-line subject.')
  const line = merge(subject, values).trim()
  const text = merge(body, values).trim()
  if (!line || /[\x00-\x1f\x7f]/.test(line) || line.length > 500)
    throw new Error('Use a single-line subject of up to 500 characters.')
  if (!validBody(text)) throw new Error('Enter a plain-text message for ' + row.student + '.')
  return { to: row.script.email.trim(), subject: line, text, filename: personalName(row) }
}
const bytes = (s: string) => new TextEncoder().encode(s)
const lines = (s: string) => s.match(/.{1,76}/g)?.join('\r\n') || ''
function header(s: string) {
  // MIME encoded-words may be at most 75 characters, never split a UTF-8 scalar.
  const chunks: string[] = []
  let chunk = ''
  for (const char of s) {
    if (bytes(chunk + char).length > 42) {
      chunks.push(chunk)
      chunk = ''
    }
    chunk += char
  }
  chunks.push(chunk)
  return chunks.map((part) => '=?UTF-8?B?' + toBase64(bytes(part)) + '?=').join('\r\n ')
}
function attachmentName(name: string) {
  // MIME clients may drop both parameters when given filename and filename*
  // together. Use a single value and RFC 2231 continuations for long names.
  if (/^[\x20-\x7e]{1,60}$/.test(name) && !/[\\"]/.test(name))
    return 'Content-Disposition: attachment;\r\n filename="' + name + '"'
  const parts: string[] = []
  let part = "UTF-8''"
  for (const char of name) {
    const encoded = encodeURIComponent(char).replace(/['()*]/g, (x) => '%' + x.charCodeAt(0).toString(16))
    if (part.length + encoded.length > 52) {
      parts.push(part)
      part = ''
    }
    part += encoded
  }
  parts.push(part)
  return (
    'Content-Disposition: attachment;\r\n ' +
    parts.map((v, i) => 'filename' + (parts.length === 1 ? '' : '*' + i) + '*=' + v).join(';\r\n ')
  )
}
export function draft(from: string, item: MailItem) {
  if (from && !validMailbox(from)) throw new Error('Check the sender address.')
  if (item.to && !validMailbox(item.to)) throw new Error('Check the recipient address.')
  if (!validBody(item.text)) throw new Error('Enter a plain-text message.')
  if (!item.subject.trim() || item.subject.length > 500 || /[\x00-\x1f\x7f]/.test(item.subject))
    throw new Error('A subject must fit on one line.')
  if (!/^[^\\/:\x00-\x1f\x7f]{1,160}\.pdf$/i.test(item.filename)) throw new Error('Invalid PDF filename.')
  if (new TextDecoder().decode(item.pdf.subarray(0, 5)) !== '%PDF-')
    throw new Error('Invalid PDF attachment.')
  const boundary = 'automark-' + crypto.randomUUID()
  const data = [
    'X-Unsent: 1',
    'MIME-Version: 1',
    'Date: ' + new Date().toUTCString(),
    ...(from ? ['From: ' + from] : []),
    ...(item.to ? ['To: ' + item.to] : []),
    'Subject: ' + header(item.subject),
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    lines(toBase64(bytes(item.text.replace(/\r?\n/g, '\r\n')))),
    '',
    '--' + boundary,
    'Content-Type: application/pdf',
    'Content-Transfer-Encoding: base64',
    attachmentName(item.filename),
    '',
    lines(toBase64(item.pdf)),
    '',
    '--' + boundary + '--',
    '',
  ]
  return bytes(data.join('\r\n'))
}
export const sampleAddress = (v: string) =>
  /\.(invalid|example|localhost|test)$/i.test(v) || /@example\.(?:org|net|com)$/i.test(v)
export function emailProblems(rows: Result[], cohort: Result[] = rows) {
  const counts = new Map<string, number>()
  for (const row of cohort) {
    const key = row.script.email.toLowerCase().trim()
    if (key) counts.set(key, (counts.get(key) || 0) + 1)
  }
  return rows.flatMap((r) => {
    const v = r.script.email.trim().toLowerCase()
    const issue = !validEmail(v)
      ? 'Missing or invalid address'
      : sampleAddress(v)
        ? 'Fictional address'
        : (counts.get(v) || 0) > 1
          ? 'Repeated address'
          : ''
    return issue ? [{ row: r, issue }] : []
  })
}
