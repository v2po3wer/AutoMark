import type { Project, RosterEntry, Script } from '../core/types'
import { revision, type Attendance, type VerificationState } from './model'

type Register = Pick<Project, 'roster' | 'scripts' | 'verification'>
const identity = (p: RosterEntry) => revision(p.code, p.paperId, p.name.normalize().trim())
const key = (s: Pick<Script, 'studentCode' | 'paperId'>) => s.paperId + '|' + s.studentCode
const ref = (p: RosterEntry) => p.paperId + '|' + p.code

/** Absence entered in Mark entry is authoritative for that row. An attendance
 * tick never overwrites marks or previous decisions on actual scripts. */
export function attendanceFor(p: Register) {
  const answers = new Map<string, Attendance>()
  const manual = new Set(
    p.scripts.filter((s) => s.manual && s.absent && s.status === 'excluded' && s.studentCode).map(key)
  )
  for (const person of p.roster) {
    const saved = p.verification?.attendance?.[person.code]
    if (manual.has(ref(person))) answers.set(person.code, 'absent')
    else if (saved && saved.stamp === identity(person)) answers.set(person.code, saved.status)
  }
  return answers
}

export function recordAttendance(
  project: Register,
  people: RosterEntry[],
  decision: Attendance | 'clear',
  at: string
): VerificationState {
  const assignments = new Map(project.roster.map((p) => [p.code, p]))
  const attendance = { ...project.verification?.attendance }
  for (const p of people) {
    const next = assignments.get(p.code)
    if (!next || identity(p) !== identity(next))
      throw new Error('The register has changed. Check the candidate again.')
    if (decision === 'clear') delete attendance[p.code]
    else attendance[p.code] = { at, stamp: identity(p), status: decision }
  }
  return { ...project.verification, attendance }
}

export type LinkState = 'matched' | 'pending' | 'missing' | 'absent' | 'conflict' | 'duplicate' | 'stale'
export const attendanceLabel: Record<LinkState, string> = {
  matched: 'Received',
  pending: 'To review',
  missing: 'No script',
  absent: 'Absent',
  conflict: 'Check absence',
  duplicate: 'Repeated code',
  stale: 'Check register',
}
export type AttendanceRow = {
  person: RosterEntry
  included: Script[]
  absence?: Script
  state: LinkState
  decision?: Attendance
  at?: string
  stale: boolean
}

/** Link only on code AND paper. A shared name or an anonymous page cannot
 * establish attendance. Count one row per person regardless of repeats. */
export function attendanceReport(p: Register) {
  const assignments = new Map(p.roster.map((person) => [ref(person), person]))
  const active = new Map<string, Script[]>()
  const manual = new Map<string, Script>()
  const outstanding: Script[] = []
  const otherAbsences: Script[] = []
  for (const s of p.scripts) {
    const k = key(s)
    if (s.status === 'excluded') {
      if (s.manual && s.absent) {
        if (s.studentCode) manual.set(k, s)
        if (!assignments.has(k)) otherAbsences.push(s)
      }
      continue
    }
    if (!s.studentCode || !assignments.has(k)) outstanding.push(s)
    const list = active.get(k)
    if (list) list.push(s)
    else active.set(k, [s])
  }
  let conflicts = 0,
    missing = 0,
    absent = 0,
    received = 0,
    duplicates = 0,
    stale = 0
  const entries: AttendanceRow[] = p.roster.map((person) => {
    const k = ref(person)
    const included = active.get(k) || []
    const absence = manual.get(k)
    const saved = p.verification?.attendance?.[person.code]
    const changed = !!saved && saved.stamp !== identity(person)
    const decision = changed ? undefined : saved?.status
    const isAbsent = !!absence || decision === 'absent'
    const conflict = (isAbsent && !!included.length) || (!!absence && decision === 'present')
    const state: LinkState = conflict
      ? 'conflict'
      : changed
        ? 'stale'
        : included.length > 1
          ? 'duplicate'
          : isAbsent
            ? 'absent'
            : !included.length
              ? 'missing'
              : included[0].status === 'pending'
                ? 'pending'
                : 'matched'
    if (conflict) conflicts++
    if (!included.length && !isAbsent) missing++
    if (isAbsent && !conflict) absent++
    if (included.length) received++
    if (included.length > 1) duplicates++
    if (changed) stale++
    return { person, included, absence, state, decision, at: saved?.at, stale: changed }
  })
  // A removed/moved roster entry must not silently clear a live duplicate
  // of an explicit absence. Show the operator the underlying manual record.
  const orphanConflicts = [...manual].filter(([k]) => !assignments.has(k) && active.has(k)).map(([, s]) => s)
  conflicts += orphanConflicts.length
  return {
    entries,
    outstanding,
    otherAbsences,
    orphanConflicts,
    conflicts,
    missing,
    absent,
    received,
    duplicates,
    stale,
  }
}
export type AttendanceReport = ReturnType<typeof attendanceReport>

/** The confirmation and navigation checks run even while a large batch is
 * loading. Avoid building a complete table when no attendance was recorded. */
export function attendanceSignals(p: Register) {
  if (p.verification?.attendance || p.scripts.some((s) => s.absent)) {
    const { conflicts, missing, stale, outstanding } = attendanceReport(p)
    return { conflicts, missing, stale, unmatched: p.roster.length ? outstanding.length : 0 }
  }
  if (!p.roster.length) return { conflicts: 0, missing: 0, stale: 0, unmatched: 0 }
  const papers = new Map<string, string>()
  for (const person of p.roster) papers.set(person.code, person.paperId)
  const linked = new Set<string>()
  let unmatched = 0
  for (const s of p.scripts) {
    if (s.status === 'excluded') continue
    if (papers.get(s.studentCode) === s.paperId) linked.add(s.studentCode)
    else unmatched++
  }
  return { conflicts: 0, missing: p.roster.length - linked.size, stale: 0, unmatched }
}

type RegisterIssue = { position: number; message: string }
export function previewAttendance(
  report: AttendanceReport,
  text: string,
  decision: Attendance,
  paperId = ''
) {
  if (text.length > 160000) throw new Error('Paste at most 160,000 characters at a time.')
  const values = text
    .trim()
    .split(/[\s,;]+/u)
    .filter(Boolean)
  if (!values.length || values.length > 20000) throw new Error('Enter between 1 and 20,000 register codes.')
  const byCode = new Map(report.entries.map((row) => [row.person.code, row]))
  const seen = new Set<string>()
  const people: RosterEntry[] = []
  const issues: RegisterIssue[] = []
  let unchanged = 0
  for (const [i, code] of values.entries()) {
    const row = byCode.get(code)
    let message = ''
    if (!/^[1-9]\d{0,5}$/.test(code)) message = 'Use a number from 1 to 999999 without leading zeroes.'
    else if (seen.has(code)) message = 'This code appears more than once.'
    else if (!row) message = 'No matching register entry.'
    else if (paperId && row.person.paperId !== paperId) message = 'This code belongs to another paper.'
    else if (row.stale || row.state === 'conflict')
      message = 'Resolve the attendance alert on this row first.'
    else if (decision === 'absent' && row.included.length)
      message = 'A script is already linked to this code.'
    else if ((row.absence && decision === 'present') || (row.decision && row.decision !== decision))
      message = 'Different attendance already recorded. Check the individual row.'
    else if (row.decision || row.absence) unchanged++
    else people.push(row.person)
    if (message) issues.push({ position: i + 1, message })
    seen.add(code)
  }
  return {
    people,
    unchanged,
    issues,
    paperId,
    decision,
    entered: values.length,
    stamp: revision(decision, paperId, values, unchanged, people.map(identity)),
  }
}
export type AttendancePreview = ReturnType<typeof previewAttendance>

/** Do not apply a partially successful list. Recheck every link after preview
 * in case a scan arrived or the register changed while the dialog was open. */
export function applyAttendance(project: Register, text: string, preview: AttendancePreview, at: string) {
  const next = previewAttendance(attendanceReport(project), text, preview.decision, preview.paperId)
  if (preview.issues.length || next.issues.length || !next.people.length || next.stamp !== preview.stamp)
    throw new Error('The pasted list needs checking. Preview the codes against the current register again.')
  return recordAttendance(project, next.people, next.decision, at)
}
