import type { CompactProject, PhotoIndex } from './timeline'
import type { Question } from '../core/types'

export type Difference = { area: string; field: string; before: string; after: string }
type Snapshot = { record: CompactProject; index?: PhotoIndex }
const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const question = (q?: Question) => {
  if (!q) return 'No question'
  if (q.voided) return q.voided === 'drop' ? 'Removed from score' : 'Full credit'
  if (q.mode === 'written') return 'Written · ' + q.right + ' available'
  const label = q.mode === 'integer' ? 'Integer' : q.mode === 'all' ? 'All' : 'One'
  return (
    label +
    ' ' +
    q.correct +
    ' · ' +
    q.right +
    ' / ' +
    q.wrong +
    ' / ' +
    q.blank +
    (q.partial ? ' · ' + q.partial : '')
  )
}
const yes = (v?: boolean) => (v ? 'Confirmed' : 'Provisional')
const present = (v?: string | null) => (v == null ? 'Unmarked' : v === '' ? 'Blank' : v)
const scriptValue = (s: CompactProject['scripts'][number], i: number) =>
  s.absent ? 'Absent' : s.unmarked?.includes(i) ? 'Unmarked' : present(s.answers[i])

/** The audit lists values directly useful to a marker. Never render raw data
 * URLs, message text, email addresses, attachments or complete rosters. */
export function differences(a: Snapshot, b: Snapshot, limit = 500) {
  const rows: Difference[] = []
  let total = 0
  const add = (area: string, field: string, before: string, after: string) => {
    if (before === after) return
    total++
    if (rows.length < limit) rows.push({ area, field, before, after })
  }
  const changed = (area: string, field: string, x: unknown, y: unknown) => {
    if (!equal(x, y)) add(area, field, 'Previous version', 'Updated')
  }
  const prev = a.record,
    next = b.record,
    first = prev.preset,
    last = next.preset
  add('Project', 'Name', prev.name, next.name)
  add('Project', 'Results', yes(prev.confirmed), yes(next.confirmed))
  add('Project', 'Competition', first.name, last.name)
  add('Project', 'Season', first.season, last.season)
  add('Project', 'Organisation', first.organisation, last.organisation)
  changed('Project', 'Competition setup', prev.setup, next.setup)
  changed('Project', 'Expected scripts', prev.expectedScripts, next.expectedScripts)
  changed('Project', 'Verification', prev.verification, next.verification)
  changed('Project', 'Scenarios', prev.scenarios, next.scenarios)
  changed('Project', 'Printed layouts', prev.issuedSheets, next.issuedSheets)
  changed('Project', 'Import history', prev.imports, next.imports)
  changed('Project', 'Import warnings', prev.importWarnings, next.importWarnings)
  changed('Project', 'House rules', prev.houseSettings, next.houseSettings)
  changed('Project', 'Award rules', first.awards, last.awards)
  changed('Project', 'Invitations', first.rounds, last.rounds)
  changed('Project', 'Tie-breaks', [first.ties, first.tieBreaks], [last.ties, last.tieBreaks])
  changed('Project', 'Document design', first.designs, last.designs)
  changed('Project', 'Organisation logo', first.logo, last.logo)
  changed('Contact', 'Address rule', prev.addressRule, next.addressRule)
  changed('Contact', 'Communication preferences', prev.communications, next.communications)
  changed('Contact', 'Protected codes', prev.retiredCodes, next.retiredCodes)
  add(
    'Contact',
    'Messages accepted',
    String(Object.keys(prev.sent).length),
    String(Object.keys(next.sent).length)
  )
  const papers = new Map(last.papers.map((p) => [p.id, p]))
  for (const old of first.papers) {
    const p = papers.get(old.id)
    if (!p) {
      add('Paper', old.code, old.title, 'Removed')
      continue
    }
    papers.delete(p.id)
    add('Paper', old.code + ' title', old.title, p.title)
    add('Paper', old.code + ' code', old.code, p.code)
    changed('Paper', old.code + ' scoring', old.scoring, p.scoring)
    changed(
      'Paper',
      old.code + ' layout',
      [old.sheet, old.fields, old.options, old.instructions],
      [p.sheet, p.fields, p.options, p.instructions]
    )
    for (let i = 0; i < Math.max(old.questions.length, p.questions.length); i++) {
      const l = old.questions[i],
        r = p.questions[i]
      if (equal(l, r)) continue
      const x = question(l),
        y = question(r)
      add('Paper', old.code + ' Q' + (i + 1), x, x === y ? 'Question settings changed' : y)
    }
  }
  for (const p of papers.values()) add('Paper', p.code, 'New paper', p.title)
  const register = new Map(next.roster.map((s) => [s.code, s]))
  for (const old of prev.roster) {
    const entry = register.get(old.code)
    if (!entry) {
      add('Register', old.code, 'Present', 'Removed')
      continue
    }
    register.delete(old.code)
    if (!equal(old, entry)) add('Register', old.code, 'Previous details', 'Details changed')
  }
  for (const s of register.values()) add('Register', s.code, 'No entry', 'Added')
  let added = 0,
    removed = 0,
    modified = 0,
    answers = 0,
    roundMarks = 0
  const scripts = new Map(next.scripts.map((s) => [s.id, s]))
  const describe = (s: CompactProject['scripts'][number]) =>
    s.studentCode ? 'Code ' + s.studentCode : s.source + ' · page ' + s.page
  for (const old of prev.scripts) {
    const s = scripts.get(old.id)
    const name = describe(old)
    if (!s) {
      removed++
      add('Script', name, 'Present', 'Removed')
      continue
    }
    scripts.delete(s.id)
    const before = total
    if (a.index && b.index && a.index.get(s.id)?.check !== b.index.get(s.id)?.check)
      add('Script', name, 'Original scan', 'Scan changed')
    add('Script', name, old.absent ? 'Absent' : old.status, s.absent ? 'Absent' : s.status)
    add('Script', name + ' code', old.studentCode || 'Unlinked', s.studentCode || 'Unlinked')
    changed('Script', name + ' paper', old.paperId, s.paperId)
    changed(
      'Script',
      name + ' details',
      [old.fields, old.registerName, old.email],
      [s.fields, s.registerName, s.email]
    )
    changed('Script', name + ' review', [old.review, old.notes, old.issues], [s.review, s.notes, s.issues])
    for (let i = 0; i < Math.max(s.answers.length, old.answers.length); i++) {
      const x = scriptValue(old, i),
        y = scriptValue(s, i)
      if (x === y) continue
      add('Answer', name + ' Q' + (i + 1), x, y)
      answers++
    }
    if (total !== before) modified++
  }
  for (const row of scripts.values()) {
    added++
    add('Script', describe(row), 'No record', row.status)
  }
  const rounds = new Map(next.progression?.rounds.map((r) => [r.id, r]))
  for (const was of prev.progression?.rounds ?? []) {
    const now = rounds.get(was.id)
    if (!now) {
      add('Round', was.title, 'Present', 'Removed')
      continue
    }
    rounds.delete(was.id)
    add('Round', was.title + ' status', yes(!!was.confirmedAt), yes(!!now.confirmedAt))
    add('Round', 'Name', was.title, now.title)
    changed(
      'Round',
      was.title + ' settings',
      [was.questions, was.selection, was.date],
      [now.questions, now.selection, now.date]
    )
    const entries = new Map(now.entries.map((e) => [e.scriptId, e]))
    for (const e of was.entries) {
      const x = entries.get(e.scriptId),
        label = was.title + ' · ' + e.code
      if (!x) {
        add('Round', label, e.status, 'Removed')
        continue
      }
      entries.delete(e.scriptId)
      add('Round', label, e.status, x.status)
      changed('Round', label + ' details', [e.name, e.notes, e.source], [x.name, x.notes, x.source])
      for (let i = 0; i < Math.max(e.answers.length, x.answers.length); i++) {
        const from = present(e.answers[i]),
          to = present(x.answers[i])
        if (from === to) continue
        add('Round', label + (was.totalOnly ? ' total' : ' Q' + (i + 1)), from, to)
        roundMarks++
      }
    }
    for (const item of entries.values()) add('Round', was.title + ' · ' + item.code, 'No entry', item.status)
  }
  for (const r of rounds.values()) add('Round', r.title, 'No round', r.entries.length + ' entries')
  return { rows, total, added, removed, modified, answers, roundMarks }
}
