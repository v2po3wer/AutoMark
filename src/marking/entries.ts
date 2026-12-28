import { validEmail } from '../core/io'
import { isNumeric, normaliseResponse, validResponse } from '../core/response'
import { letters, scoreOne, studentName } from '../core/scoring'
import type { Paper, Project, RosterEntry, Script } from '../core/types'

export const countOf = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')

/** The edit buffer has three distinct states. '' is untouched, BLANK is an
 * explicit decision, and '0' is an answer or mark. Only the second becomes
 * an intentional empty answer in a scored script. */
export const blank = 'BLANK'
export type Disposition = 'present' | 'absent' | 'withdrawn'
export type Action = 'draft' | 'submit'
export type Entry = {
  key: string
  paperId: string
  code: string
  name: string
  email: string
  fields: Record<string, string>
  values: string[]
  notes: string
  disposition: Disposition
  before?: Script
}

export const rowIsScan = (e: Entry) => !!e.before && !e.before.manual
export const submitted = (e: Entry) => !!e.before && ['reviewed', 'ready'].includes(e.before.status)
export const editable = (e: Entry) => !rowIsScan(e) && e.disposition === 'present'
export const label = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
export const isBlank = (raw: string) => /^(?:blank|—)$/i.test(raw.trim())
export const codeKey = (code: string) => 'code:' + code
export function emptyRow(p: Paper, person?: RosterEntry): Entry {
  return {
    key: person ? codeKey(person.code) : 'new:' + crypto.randomUUID(),
    paperId: p.id,
    code: person?.code || '',
    name: person?.name || '',
    email: person?.email || '',
    fields: person?.fields || {},
    values: p.questions.map(() => ''),
    notes: '',
    disposition: 'present',
  }
}
export function readRow(p: Paper, s: Script): Entry {
  const missing = new Set(s.unmarked)
  const f = p.fields.find((f) => f.role === 'name')
  return {
    key: s.id,
    paperId: p.id,
    code: s.studentCode,
    name: (f && s.fields[f.id]?.trim()) || s.registerName || (s.manual ? '' : studentName(p, s)),
    email: s.email,
    fields: s.fields,
    notes: s.notes || '',
    before: s,
    disposition: s.absent ? 'absent' : s.status === 'excluded' ? 'withdrawn' : 'present',
    values: s.answers.map((v, i) => v || (missing.has(i) || s.absent ? '' : blank)),
  }
}

/** Rows for people on the register do not become scripts until an operator
 * starts them. An existing scan is visible, but never a mark-entry target. */
export function makeRows(project: Project, paper: Paper) {
  const byCode = new Map<string, Entry[]>()
  const rest: Entry[] = []
  const codes = new Set(project.roster.filter((r) => r.paperId === paper.id).map((r) => r.code))
  for (const script of project.scripts) {
    if (script.paperId !== paper.id || (!script.manual && script.status === 'excluded')) continue
    const row = readRow(paper, script)
    if (!codes.has(row.code)) rest.push(row)
    else {
      const bucket = byCode.get(row.code)
      if (bucket) bucket.push(row)
      else byCode.set(row.code, [row])
    }
  }
  return project.roster
    .filter((person) => person.paperId === paper.id)
    .flatMap((person) => byCode.get(person.code) || [emptyRow(paper, person)])
    .concat(rest)
}

export function overlay(rows: Entry[], edits: Map<string, Entry>) {
  if (!edits.size) return rows
  const unseen = new Map(edits)
  const next = rows.map((row) => {
    unseen.delete(row.key)
    return edits.get(row.key) || row
  })
  // Preserve the local edit if a linked scan arrived in the background.
  // Validation will then require the operator to resolve that conflict.
  const linked = new Set(
    [...edits.values()].filter((e) => e.code && !e.key.startsWith('code:')).map((e) => e.code)
  )
  return next
    .concat(Array.from(unseen.values()))
    .filter((e) => !e.key.startsWith('code:') || !linked.has(e.code) || edits.has(e.key))
}

export function readCell(paper: Paper, i: number, raw: string) {
  const q = paper.questions[i]
  if (!q) throw new Error('Question no longer exists.')
  if (raw.trim() === '' || isBlank(raw)) return ''
  if (raw.length > 64) throw new Error('This response is too long.')
  const value = normaliseResponse(q, raw)
  if (!validResponse(q, value, paper.options)) {
    if (!isNumeric(q)) throw new Error('Use letters A to ' + letters(paper.options).at(-1) + '.')
    throw new Error('Check the response.')
  }
  return value
}
export function inspectValues(paper: Paper, row: Entry) {
  const unmarked: number[] = [],
    multiple: number[] = [],
    blanks: number[] = []
  const problems = new Map<number, string>()
  const answers = paper.questions.map((q, i) => {
    const raw = row.values[i]?.trim() || ''
    if (!raw) {
      if (!q.voided) unmarked.push(i)
      return ''
    }
    if (isBlank(raw)) {
      blanks.push(i)
      return ''
    }
    try {
      const answer = readCell(paper, i, raw)
      if (!q.voided && q.mode === 'one' && answer.length > 1) multiple.push(i)
      return answer
    } catch (e) {
      problems.set(i, e instanceof Error ? e.message : 'Check the response.')
      return ''
    }
  })
  return { unmarked, multiple, blanks, problems, answers }
}
function cleanField(s: string, limit: number) {
  return !/[\x00-\x1F\x7F]/.test(s) && s.length <= limit
}

export function inspectDetails(paper: Paper, row: Entry) {
  const name = row.name.trim(),
    email = row.email.trim()
  const fields: Record<string, string> = {}
  const errors: string[] = [],
    required: string[] = []
  if (!name || !cleanField(name, 120)) errors.push('Enter a name of up to 120 characters.')
  if (email && !validEmail(email)) errors.push('Check the email address.')
  if (row.notes.length > 1000) errors.push('Keep notes under 1,001 characters.')
  for (const field of paper.fields) {
    const value =
      field.role === 'name' ? name : field.role === 'email' ? email : (row.fields[field.id] || '').trim()
    if (!value) {
      if (field.required && field.role !== 'name') required.push(field.label)
      continue
    }
    if (!cleanField(value, 500)) errors.push('Use up to 500 characters on one line for ' + field.label + '.')
    if (field.kind === 'choice' && !field.options.includes(value))
      errors.push('Choose a listed value for ' + field.label + '.')
    fields[field.id] = value
  }
  return { name, email, fields, errors, required }
}
type Attendance = ReadonlyMap<string, 'present' | 'absent'>
const displayQuestions = (indices: number[]) => indices.map((i) => 'Q' + (i + 1)).join(', ')

function identityIndex(project: Project, paper: Paper, entries: Entry[]) {
  const roster = new Map(project.roster.map((p) => [p.code, p]))
  const retired = new Set(project.retiredCodes)
  const used = new Map<string, Script[]>()
  const names = new Map<string, Set<string>>()
  const emails = new Map<string, Set<string>>()
  const index = (map: Map<string, Set<string>>, key: string, value: string) => {
    if (!key || !value) return
    const set = map.get(key)
    if (set) set.add(value)
    else map.set(key, new Set([value]))
  }
  for (const r of project.roster) {
    if (r.paperId === paper.id) index(names, label(r.name), codeKey(r.code))
    index(emails, label(r.email), label(r.name))
  }
  const before = new Map(project.scripts.map((s) => [s.id, s]))
  for (const s of project.scripts) {
    if (s.paperId !== paper.id || s.status === 'excluded') continue
    const name = studentName(paper, s)
    index(names, label(name), s.studentCode ? codeKey(s.studentCode) : s.id)
    index(emails, label(s.email), label(name))
    if (!s.studentCode) continue
    const list = used.get(s.studentCode)
    if (list) list.push(s)
    else used.set(s.studentCode, [s])
  }
  const codes = new Map<string, number>()
  for (const e of entries) {
    index(names, label(e.name), e.code ? codeKey(e.code) : e.key)
    index(emails, label(e.email), label(e.name))
    if (e.code && e.disposition !== 'withdrawn') codes.set(e.code, (codes.get(e.code) || 0) + 1)
  }
  return { roster, retired, used, names, emails, codes, before }
}

function prepareEntry(
  project: Project,
  paper: Paper,
  row: Entry,
  index: ReturnType<typeof identityIndex>,
  action: Action,
  attendance: Attendance,
  batchId: string,
  page: number
) {
  const { name, email, fields, errors, required } = inspectDetails(paper, row)
  const { answers, problems, unmarked, multiple, blanks } = inspectValues(paper, row)
  const { before, code, disposition } = row
  const warnings: string[] = []
  const present = disposition === 'present'
  const submit = present && action === 'submit'
  const absent = disposition === 'absent'
  const change = before && submitted(row)
  const outstanding = (before?.issues || []).filter((issue) => !issue.message.startsWith('Manual draft.'))
  if (row.paperId !== paper.id || row.values.length !== paper.questions.length)
    errors.push('The paper has changed. Reopen Mark entry.')
  if (before) {
    if (submit) {
      if (before.review?.hold) warnings.push('This entry was on hold. Check the record before releasing it.')
      for (const issue of outstanding) warnings.push(issue.message)
    }
    if (!before.manual || before.image) errors.push('Open Review to change a scanned script.')
    if (index.before.get(row.key) !== before || before.paperId !== paper.id)
      errors.push('This entry changed while you were editing. Reopen it before saving.')
    if (project.sent[before.id])
      warnings.push('A message has already been sent. A correction cannot recall it.')
    if (before.studentCode !== code || studentName(paper, before) !== name || before.email !== email)
      warnings.push('Candidate details changed. Check the identity and any previously issued results.')
    if (change && action === 'draft' && present)
      warnings.push('Saving this draft removes the previous score from the results until you submit again.')
    if (before.status === 'excluded' && present) warnings.push('This reopens an excluded entry.')
    if (before.status !== 'excluded' && !present)
      warnings.push('This removes the entry from marking and results.')
  } else if (disposition === 'withdrawn') errors.push('Discard an unsaved row instead of withdrawing it.')
  if (absent) {
    if (row.values.some((v) => v.trim()) || (before && before.answers.some(Boolean)))
      errors.push('This entry has responses. Withdraw it to keep the responses without scoring them.')
  }
  if (disposition === 'withdrawn' && before) {
    const original = readRow(paper, before)
    if (
      original.values.some((v, i) => v !== row.values[i]) ||
      original.name !== name ||
      original.email !== email ||
      original.code !== row.code ||
      paper.fields.some((f) => f.role === 'other' && (original.fields[f.id] || '') !== (fields[f.id] || ''))
    )
      errors.push('Withdraw the saved entry without changing details or marks. Revert changes first.')
  }
  if (code && disposition !== 'withdrawn') {
    const person = index.roster.get(code)
    if (!person || person.paperId !== paper.id)
      errors.push('Register code ' + code + ' no longer belongs to this paper. Check the link or unlink it.')
    else {
      if (name !== person.name.trim() || email !== person.email.trim())
        errors.push(
          'The name or email does not match register code ' +
            code +
            '. Refresh the details or unlink the candidate.'
        )
      const changes = paper.fields.filter(
        (f) => f.role === 'other' && person.fields[f.id] && fields[f.id] !== person.fields[f.id]
      )
      if (changes.length)
        warnings.push('Different from the register for ' + changes.map((f) => f.label).join(', ') + '.')
    }
    if (index.retired.has(code))
      warnings.push('Register code ' + code + ' has been reused. Check the candidate carefully.')
    if ((index.codes.get(code) || 0) > 1) errors.push('More than one row uses code ' + code + '.')
    const conflict = index.used.get(code)?.find((s) => s.id !== before?.id)
    if (conflict)
      errors.push(
        conflict.manual
          ? 'There is another manual entry for this code.'
          : 'An active scan already exists for this code. Check the scan in Review.'
      )
    const decision = attendance.get(code)
    if (decision && decision !== disposition && !before?.absent)
      warnings.push('Attendance is marked ' + decision + '. Check this in Verification.')
  }
  if (disposition !== 'withdrawn') {
    if ((index.names.get(label(name))?.size || 0) > 1)
      warnings.push(
        'Another script or register entry uses this name. Confirm these are different candidates.'
      )
    if (email && (index.emails.get(label(email))?.size || 0) > 1)
      warnings.push('This address is also used by another candidate.')
  }
  for (const [i, m] of problems) errors.push('Q' + (i + 1) + ' · ' + m)
  if (submit) {
    if (unmarked.length)
      errors.push('Still to enter ' + displayQuestions(unmarked) + '. Mark intentional blanks with Space.')
    if (required.length)
      errors.push('Missing ' + required.join(', ') + '. Open candidate details to complete.')
    if (multiple.length)
      warnings.push(
        displayQuestions(multiple) + ' · Multiple selections count as incorrect on single-answer questions.'
      )
    if (!answers.some(Boolean) && paper.questions.some((q) => !q.voided))
      warnings.push('All responses are blank. Check that this candidate attended.')
  }
  const draftMessage = unmarked.length
    ? countOf(unmarked.length, 'response') + ' still to enter.'
    : 'Check and submit the recorded marks.'
  const entry: Script = {
    ...before,
    id: before?.id || crypto.randomUUID(),
    manual: true,
    image: '',
    paperId: paper.id,
    source: before?.source || 'Manual entry',
    batchId: before?.batchId || batchId,
    page: before?.page || page,
    studentCode: code,
    registerName: name,
    fields,
    email,
    notes: row.notes.trim() || undefined,
    answers,
    absent: absent || undefined,
    unmarked: unmarked.length && !absent && !submit ? unmarked : undefined,
    status: !present ? 'excluded' : submit ? 'reviewed' : 'pending',
    // Saving progress must never clear an outstanding check or release a hold.
    issues: submit
      ? []
      : present && outstanding.length < 500
        ? [{ kind: 'quality', message: 'Manual draft. ' + draftMessage }, ...outstanding]
        : outstanding,
    review: submit ? undefined : before?.review,
  }
  const score = submit && !errors.length ? scoreOne(paper, entry).score : undefined
  const prior = before && change ? scoreOne(paper, before).score : undefined
  const firstProblem = problems.keys().next().value ?? unmarked[0]
  return {
    row,
    entry,
    errors,
    warnings,
    score,
    prior,
    missing: unmarked.length,
    blanks: blanks.length,
    firstProblem,
  }
}

/** Prepare the exact scripts shown in the preview. Never re-match by name,
 * never import a status as an approval, and never partially apply a batch. */
export function prepareBatch(
  project: Project,
  paper: Paper,
  rows: Entry[],
  action: Action,
  attendance: Attendance = new Map()
) {
  if (!rows.length) throw new Error('Choose at least one entry.')
  if (!project.preset.papers.includes(paper))
    throw new Error('Paper settings have changed. Reopen Mark entry.')
  const seen = new Set(rows.map((row) => row.key))
  if (seen.size !== rows.length) throw new Error('The same row appears twice.')
  if (project.scripts.length + rows.filter((row) => !row.before).length > 20000)
    throw new Error('This would exceed the limit of 20,000 scripts in a project.')
  const index = identityIndex(project, paper, rows)
  const batchId = crypto.randomUUID()
  const entries = rows.map((row, i) =>
    prepareEntry(project, paper, row, index, action, attendance, batchId, i + 1)
  )
  return { project, paper, action, entries }
}
export type Preview = ReturnType<typeof prepareBatch>
export function applyBatch(project: Project, plan: Preview, checked: ReadonlySet<string>, reason = '') {
  if (project !== plan.project)
    throw new Error('The project has changed. Check the new information and preview your marks again.')
  if (plan.entries.some((e) => e.errors.length)) throw new Error('Resolve the entry errors before applying.')
  if (plan.entries.some((e) => e.warnings.length && !checked.has(e.row.key)))
    throw new Error('Confirm each warning before applying.')
  const revised = plan.entries.filter((e) => e.prior !== undefined)
  if (revised.length && !reason.trim()) throw new Error('Add a reason for correcting submitted results.')
  const replacements = new Map(plan.entries.map((e) => [e.entry.id, e.entry]))
  const scripts = project.scripts.map((s) => replacements.get(s.id) || s)
  const appended = plan.entries.filter((e) => !e.row.before)
  scripts.push(...appended.map((e) => e.entry))
  const n = plan.entries.length
  const action = plan.action === 'submit' ? 'Submitted' : 'Saved'
  const scored = plan.entries.filter((e) => e.entry.status === 'reviewed').length
  const drafts = plan.entries.filter((e) => e.entry.status === 'pending').length
  const absent = plan.entries.filter((e) => e.entry.absent).length
  const withdrawn = n - scored - drafts - absent
  const note = reason.trim().slice(0, 350)
  const message =
    action +
    (n === 1 ? ' manual entry for ' : ' manual entries for ') +
    plan.paper.code +
    ' · ' +
    [
      scored && scored + ' scored',
      drafts && countOf(drafts, 'draft'),
      absent && absent + ' absent',
      withdrawn && withdrawn + ' withdrawn',
      revised.length && revised.length + ' corrected',
    ]
      .filter(Boolean)
      .join(', ') +
    '.' +
    (note ? ' ' + note : '')
  return { scripts, message }
}
