import Papa from 'papaparse'
import { attach, duplicates } from '../core/batch'
import { parseRoster, validEmail } from '../core/io'
import type { Paper, Preset, Project, RosterEntry, Script } from '../core/types'
import type { SheetCopy } from '../scan/sheets'

export type ImportMode = 'add' | 'update' | 'replace'
export type RegisterImport = {
  source: string
  people: RosterEntry[]
  generated: number
  ignored: string[]
  unused: string[]
  practice: boolean
}

const isCode = (value: string) => /^[1-9]\d{0,5}$/.test(value)
const normal = (s: string) => s.trim().toLowerCase()
/** A printed sheet may still arrive after a pupil is removed from the register. */
export function availableCode(project: Project, additional: string[] = []) {
  const taken = new Set([
    ...(project.retiredCodes || []),
    ...project.roster.map((p) => p.code),
    ...project.scripts.map((s) => s.studentCode),
    ...additional,
  ])
  let candidate = 1
  return () => {
    while (candidate <= 999999 && taken.has(String(candidate))) candidate++
    if (candidate > 999999)
      throw new Error('All candidate codes are in use. Enter an existing printed code explicitly.')
    return String(candidate++)
  }
}

export function samplePeople(preset: Preset): RosterEntry[] {
  return preset.papers.map((paper, i) => {
    const fields: Record<string, string> = {}
    for (const f of paper.fields) if (f.kind === 'choice') fields[f.id] = f.options[0]
    return {
      code: String(i + 1),
      paperId: paper.id,
      name: 'Example pupil ' + (i + 1),
      email: 'sample' + (i + 1) + '@example.invalid',
      fields,
    }
  })
}

/** Only an explicitly provided code may update a pupil or match an existing scan.
 * Reserve all current IDs before the shared CSV validator checks the complete table.
 */
export function readRegister(
  input: string,
  source: string,
  project: Project,
  practice = false
): RegisterImport {
  const clean = input.replace(/^\uFEFF/, '')
  const singleColumn = /^\s*"?name"?\s*$/i.test(clean.split(/\r?\n/, 1)[0])
  const parsed = Papa.parse<string[]>(clean, {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t'],
    ...(singleColumn ? { delimiter: ',' } : {}),
  })
  if (parsed.errors.length || parsed.data.length < 2)
    throw new Error('Use a CSV with a header and at least one pupil. ' + (parsed.errors[0]?.message || ''))
  const [header, ...rows] = parsed.data
  const headers = header.map(normal)
  const keys = ['code', 'name', 'paper', 'email']
  const details = new Map(
    project.preset.papers.map((p) => [
      p.id,
      new Set(p.fields.filter((f) => f.role === 'other').map((f) => normal(f.label))),
    ])
  )
  const expected = new Set([...keys, ...Array.from(details.values(), (set) => [...set]).flat()])
  const ignored = header.filter((h) => !expected.has(normal(h)))
  let index = headers.indexOf('code')
  for (const [i, row] of rows.entries()) {
    if (row.length !== headers.length) throw new Error('Row ' + (i + 2) + ' · Wrong number of columns.')
  }
  if (index < 0) {
    index = header.length
    header.push('Code')
  }
  const next = availableCode(
    project,
    rows.map((r) => r[index]?.trim() || '')
  )
  let generated = 0
  for (const row of rows) {
    if (!row[index]?.trim()) {
      row[index] = next()
      generated++
    }
  }
  const people = parseRoster(Papa.unparse([header, ...rows]), project.preset)
  const extra = headers.map((h, i) => ({ h, i })).filter(({ h }) => expected.has(h) && !keys.includes(h))
  const unused: string[] = []
  for (const [index, person] of people.entries()) {
    const labels = details.get(person.paperId)!
    const omitted = extra.filter(({ h, i }) => !labels.has(h) && rows[index][i].trim())
    if (omitted.length)
      unused.push('Row ' + (index + 2) + ' (' + omitted.map(({ i }) => header[i]).join(', ') + ')')
  }
  const sampleCSV = people.some((p) => normal(p.email).endsWith('@example.invalid'))
  return { source, people, generated, ignored, unused, practice: practice || sampleCSV }
}

export function validatedPerson(person: RosterEntry, project: Project, previous?: RosterEntry): RosterEntry {
  const { code, paperId } = person
  const name = person.name.trim(),
    email = person.email.trim()
  const paper = project.preset.papers.find((p) => p.id === paperId)
  if (!paper) throw new Error('Choose a paper.')
  if (!isCode(code)) throw new Error('Use a code from 1 to 999999, with no leading zeroes.')
  if (project.roster.some((p) => p.code === code && p.code !== previous?.code))
    throw new Error('This code is already in use. Choose another code.')
  if (!name || name.length > 100) throw new Error('Enter a pupil name of up to 100 characters.')
  if (email && !validEmail(email)) throw new Error('Check the email address or leave it blank.')
  const fields: Record<string, string> = {}
  for (const f of paper.fields) {
    const value = f.role === 'name' ? name : f.role === 'email' ? email : (person.fields[f.id] || '').trim()
    if (!value) continue
    if (value.length > 180) throw new Error(f.label + ' is too long. Use up to 180 characters.')
    if (f.kind === 'choice' && !f.options.includes(value))
      throw new Error('Choose a valid ' + f.label + ' or leave it blank.')
    fields[f.id] = value
  }
  return { code, paperId, name, email, fields }
}

export function changePaper(person: RosterEntry, from: Paper, to: Paper): RosterEntry {
  const fields: Record<string, string> = {}
  for (const f of to.fields) {
    if (f.role !== 'other') continue
    const old = from.fields.find((a) => a.role === 'other' && normal(a.label) === normal(f.label))
    const value = old && person.fields[old.id]
    if (value && (f.kind === 'text' || f.options.includes(value))) fields[f.id] = value
  }
  return { ...person, paperId: to.id, fields }
}

function samePerson(a: RosterEntry, b: RosterEntry) {
  return (
    a.name === b.name &&
    a.paperId === b.paperId &&
    a.email === b.email &&
    [...new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])].every(
      (k) => (a.fields[k] ?? '') === (b.fields[k] ?? '')
    )
  )
}

export function combineRoster(current: RosterEntry[], incoming: RosterEntry[], mode: ImportMode) {
  if (mode === 'replace') return incoming
  const byCode = new Map(current.map((p) => [p.code, p]))
  for (const person of incoming) {
    if (mode === 'update' || !byCode.has(person.code)) byCode.set(person.code, person)
  }
  return [...byCode.values()]
}

export function copiesFor(
  preset: Preset,
  people: RosterEntry[],
  prefill: boolean,
  printEmail: boolean
): SheetCopy[] {
  const papers = new Map(preset.papers.map((p) => [p.id, p]))
  return people.map((person) => {
    const paper = papers.get(person.paperId)
    if (!paper) throw new Error('Check the paper assigned to ' + person.name + '.')
    const fields = { ...person.fields }
    for (const f of paper.fields) {
      if ((!prefill && f.kind === 'choice') || (!printEmail && f.role === 'email')) delete fields[f.id]
    }
    return { paper, student: { ...person, email: printEmail ? person.email : '', fields } }
  })
}

function conflict(script: Script, message: string, fieldId?: string): Script {
  return {
    ...script,
    status: 'pending',
    issues: [
      ...script.issues.filter((issue) => issue.kind !== 'identity'),
      { kind: 'identity', message, fieldId },
    ],
  }
}

/** Do not rewrite an existing email, identity, manual decision or sent record.
 * Flag a conflicting script for review with all original responses still intact.
 */
function relink(
  script: Script,
  paper: Paper,
  old: RosterEntry | undefined,
  person: RosterEntry | undefined,
  locked: boolean,
  retired: boolean
): Script {
  if (script.manual)
    return conflict(script, 'Register details changed. Verify this candidate and marks in Mark entry.')
  if (!person || person.paperId !== paper.id) {
    return conflict(
      script,
      person
        ? 'This code is now registered for a different paper. Check the paper and pupil.'
        : 'This code has been removed from the register. Check the pupil and email before approving.'
    )
  }
  if (retired)
    return conflict(
      script,
      'Code ' +
        person.code +
        ' was previously assigned. Compare the printed name with the register and check the email before approving.',
      paper.fields.find((f) => f.role === 'name')?.id
    )
  const verified = script.status === 'reviewed' || locked
  const previous = old?.paperId === paper.id ? old : undefined
  const differentName = (script.registerName || previous?.name || '').trim()
  const inconsistent =
    !!(differentName && differentName !== person.name) ||
    !!(script.email && script.email !== person.email) ||
    paper.fields.some((f) => {
      const value = script.fields[f.id]
      const recorded =
        f.role === 'name' ? person.name : f.role === 'email' ? person.email : person.fields[f.id]
      if (f.kind === 'choice') return verified && !!recorded && value !== recorded
      return !!value && ((!!recorded && value !== recorded) || (f.role === 'email' && !recorded))
    })
  if (inconsistent)
    return conflict(
      script,
      'Register details changed for code ' +
        person.code +
        '. Existing script details retained. Check the pupil and email.'
    )
  const candidate = attach(script, paper, [person])
  if (verified) {
    const missingName = !paper.fields.some((f) => f.role === 'name') && !script.registerName
    const changed =
      missingName ||
      script.email !== candidate.email ||
      paper.fields.some((f) => script.fields[f.id] !== candidate.fields[f.id])
    return changed
      ? conflict(
          script,
          'New register details are available for this checked script. Verify the pupil and email.'
        )
      : script
  }
  if (script.status === 'pending' && !script.issues.length) return { ...candidate, status: 'pending' }
  return candidate
}

export type RegisterPlan = ReturnType<typeof planRegister>
export function planRegister(project: Project, people: RosterEntry[]) {
  const before = new Map(project.roster.map((p) => [p.code, p]))
  const after = new Map(people.map((p) => [p.code, p]))
  if (after.size !== people.length) throw new Error('The register contains duplicate codes.')
  if (people.some((p) => !isCode(p.code))) throw new Error('Check the candidate codes.')
  const added = people.filter((p) => !before.has(p.code))
  const removed = project.roster.filter((p) => !after.has(p.code))
  const edited = people.filter((p) => {
    const old = before.get(p.code)
    return old && !samePerson(old, p)
  })
  // Keep the entire code history, even when replacing the whole register.
  // A new name may be a correction or a different pupil with the same code.
  const retired = new Set(project.retiredCodes)
  const reassigned = edited.filter((p) => {
    const old = before.get(p.code)!
    return old.name !== p.name || old.paperId !== p.paperId
  })
  const newlyRetired = [...removed, ...reassigned].map((p) => p.code).filter((code) => !retired.has(code))
  for (const code of newlyRetired) retired.add(code)
  const reused = [...added.filter((p) => retired.has(p.code)), ...reassigned].map((p) => p.code)
  const changed = new Set([...added, ...removed, ...edited].map((p) => p.code))
  const papers = new Map(project.preset.papers.map((p) => [p.id, p]))
  const scanned = new Map<string, Script>()
  const fingerprints = new Map<string, Script>()
  // A later duplicate can have been approved while the original is still awaiting
  // a register. Give that decision priority, regardless of PDF or page order.
  const priority = (s: Script) =>
    s.status === 'reviewed' || project.sent[s.id]
      ? 0
      : s.status === 'ready'
        ? 1
        : s.issues.some((i) => i.kind === 'duplicate')
          ? 3
          : 2
  const remember = (index: Map<string, Script>, key: string, s: Script) => {
    const current = index.get(key)
    if (!current || priority(s) < priority(current)) index.set(key, s)
  }
  for (const s of project.scripts) {
    if (s.status === 'excluded') continue
    if (s.studentCode) remember(scanned, s.paperId + '-' + s.studentCode, s)
    if (s.fingerprint) remember(fingerprints, s.fingerprint, s)
  }
  let linked = 0,
    unlinked = 0,
    needsReview = 0,
    reopened = 0,
    addresses = 0
  const scripts = project.scripts.map((s) => {
    if (s.status === 'excluded') return s
    if (!s.studentCode || !changed.has(s.studentCode)) return s
    const paper = papers.get(s.paperId)
    if (!paper) return s
    const person = after.get(s.studentCode)
    const locked = project.confirmed || !!project.sent[s.id]
    const next = relink(s, paper, before.get(s.studentCode), person, locked, retired.has(s.studentCode))
    if (next === s) return s
    const prior = [
      scanned.get(s.paperId + '-' + s.studentCode),
      fingerprints.get(s.fingerprint || ''),
    ].filter((other): other is Script => !!other && other.id !== s.id)
    const checked = prior.length ? duplicates(next, prior) : next
    if (person?.paperId === s.paperId) linked++
    else unlinked++
    if (checked.status === 'pending') needsReview++
    if ((s.status === 'reviewed' || (s.status === 'ready' && locked)) && checked.status === 'pending')
      reopened++
    if (checked.email !== s.email) addresses++
    return checked
  })
  const touched = scripts.some((s, i) => s !== project.scripts[i])
  return {
    added,
    removed,
    edited,
    linked,
    unlinked,
    needsReview,
    reopened,
    addresses,
    touched,
    retiredCodes: [...retired],
    newlyRetired,
    reused,
    roster: people,
    scripts: touched ? scripts : project.scripts,
    changes: added.length + removed.length + edited.length,
    addressChanges: edited.filter((p) => p.email !== before.get(p.code)?.email).length,
  }
}
