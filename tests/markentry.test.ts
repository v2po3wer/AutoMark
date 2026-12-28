import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Paper, Project, Script } from '../src/core/types'
import { rankProject } from '../src/core/scoring'
import { createProject, customPreset, newQuestion } from '../src/data/presets'
import { packProject, unpackProject } from '../src/core/archive'
import {
  applyBatch,
  blank,
  emptyRow,
  inspectValues,
  makeRows,
  overlay,
  prepareBatch,
  readCell,
  readRow,
  rowIsScan,
  type Entry,
} from '../src/marking/entries'
import { entryStatus, marksCsv, readMatrix, readTable } from '../src/marking/import'
import { readMarkingResume, rememberMarking } from '../src/marking/resume'

function sample() {
  const project = createProject(customPreset())
  const paper = project.preset.papers[0]
  paper.questions = [
    { ...newQuestion(), correct: 'D', right: 2, blank: -1 },
    { ...newQuestion(), mode: 'all', correct: 'BC', right: 4, partial: 'subset' },
    { ...newQuestion(), mode: 'integer', integerDigits: 3, integerSigned: true, correct: '-21', right: 5 },
    { ...newQuestion(), mode: 'written', correct: '', right: 6 },
  ]
  paper.fields.push({
    id: 'team',
    kind: 'choice',
    role: 'other',
    label: 'Team',
    required: true,
    options: ['Blue', 'Green'],
  })
  project.roster = ['Harper Coast', 'Drew Vale', 'Casey Dale'].map((name, i) => ({
    name,
    code: String(23 + i),
    paperId: paper.id,
    email: 'example' + i + '@example.invalid',
    fields: { name, team: 'Blue' },
  }))
  const rows = makeRows(project, paper)
  const row = { ...rows[0], values: ['d', 'C+B', '−021', '3.2000'] }
  const scan: Script = {
    id: 'fictional_scan',
    paperId: paper.id,
    studentCode: project.roster[1].code,
    source: 'Paper.pdf',
    batchId: 'scan',
    page: 1,
    status: 'ready',
    issues: [],
    fields: project.roster[1].fields,
    answers: ['D', 'BC', '-21', '2.75'],
    email: '',
    image: 'data:image/jpeg;base64,/9j/2Q==',
  }
  return { project, paper, rows, row, scan }
}
function persist(p: Project, paper: Paper, rows: Entry[], kind: 'submit' | 'draft' = 'submit') {
  const plan = prepareBatch(p, paper, rows, kind)
  return { ...p, scripts: applyBatch(p, plan, new Set()).scripts }
}
test('one entry can mix MCQ, partial MCQ, signed integer and human marks without any scanned page', () => {
  const { project, paper, row } = sample()
  const p = persist(project, paper, [row])
  assert.equal(project.scripts.length, 0)
  const s = p.scripts[0]
  assert.equal(s.manual, true)
  assert.equal(s.image, '')
  assert.equal(s.status, 'reviewed')
  assert.equal(s.studentCode, '23')
  assert.deepEqual(s.answers, ['D', 'BC', '-21', '3.2'])
  assert.equal(s.rawAnswers, undefined)
  assert.deepEqual(rankProject(p)[0].marks, [2, 4, 5, 3.2])
  assert.equal(rankProject(p)[0].score, 14.2)
})
test('draft, absent, intentional blank and zero remain distinct through export and reopen', () => {
  const { project, paper, row, rows, scan } = sample()
  const first = { ...row, values: [blank, '', '0', '0'] }
  const p = persist(
    { ...project, scripts: [scan] },
    paper,
    [first, { ...rows[2], disposition: 'absent' }],
    'draft'
  )
  assert.equal(rankProject(p).length, 1)
  const copy = unpackProject(packProject(p))
  const entries = makeRows(copy, copy.preset.papers[0])
  assert.deepEqual(entries[0].values, [blank, '', '0', '0'])
  assert.deepEqual(entries[0].before?.unmarked, [1])
  assert.equal(entries[0].before?.status, 'pending')
  assert.equal(entries[1].before?.image, scan.image)
  assert.equal(entries[2].disposition, 'absent')
  assert.equal(entries[2].before?.absent, true)
  assert.equal(entries[2].before?.status, 'excluded')
  assert.deepEqual(entries[2].values, ['', '', '', ''])
  const done = persist(copy, copy.preset.papers[0], [{ ...entries[0], values: [blank, 'C', '0', '0'] }])
  assert.equal(done.scripts.length, 3)
  assert.equal(done.scripts[1].id, p.scripts[1].id)
  assert.equal(done.scripts[1].unmarked, undefined)
  assert.equal(done.scripts[1].status, 'reviewed')
  assert.deepEqual(rankProject(done).find((r) => r.script.id === done.scripts[1].id)?.marks, [-1, 2, 0, 0])
  const later = unpackProject(packProject(done))
  assert.equal(rankProject(later).length, 2)
})
test('a total-only paper supports zero and decimal totals, from CSV or editing', () => {
  const { project, paper } = sample()
  paper.questions = [paper.questions[3]]
  const targets = makeRows(project, paper)
  const items = readTable('Code,Score\n23,0\n24,4.125\n25,BLANK', paper, targets).items
  const plan = prepareBatch(
    project,
    paper,
    items.map((m) => m.entry),
    'submit'
  )
  assert.match(plan.entries[2].warnings.join(' '), /All responses are blank/)
  const p = { ...project, scripts: applyBatch(project, plan, new Set([targets[2].key])).scripts }
  const results = rankProject(p)
  assert.equal(results[0].score, 4.125)
  assert.equal(results.find((r) => r.script.studentCode === '23')?.blank, 0)
  assert.equal(results.find((r) => r.script.studentCode === '25')?.blank, 1)
})
test('draft does not invent blanks, and unentered cells block submission even if zero is valid', () => {
  const { paper, project, row } = sample()
  const input = { ...row, values: ['D', ' ', '0', ''] }
  const checks = inspectValues(paper, input)
  assert.deepEqual(checks.unmarked, [1, 3])
  assert.deepEqual(checks.blanks, [])
  const plan = prepareBatch(project, paper, [input], 'submit')
  assert.match(plan.entries[0].errors.join(' '), /Q2, Q4/)
  assert.throws(() => applyBatch(project, plan, new Set()), /Resolve/)
  assert.equal(rankProject(persist(project, paper, [input], 'draft')).length, 0)
})
test('a cancelled question may remain empty and submitted answers still retain their order', () => {
  const { paper, project, row } = sample()
  paper.questions[2].voided = 'credit'
  row.values[2] = ''
  assert.equal(rankProject(persist(project, paper, [row]))[0].marks[2], 5)
})
test('scan conflicts arriving during editing are never overwritten or duplicated', () => {
  const { paper, project, scan, rows } = sample()
  const manual = { ...rows[1], values: ['D', 'B', '-21', '1'] }
  const staged = prepareBatch(project, paper, [manual], 'submit')
  const next = { ...project, scripts: [scan] }
  assert.throws(() => applyBatch(next, staged, new Set()), /changed/)
  const latest = overlay(makeRows(next, paper), new Map([[manual.key, manual]]))
  assert.equal(latest.filter(rowIsScan).length, 1)
  assert.equal(latest.filter((e) => e.code === '24').length, 2)
  const attempt = prepareBatch(next, paper, [manual], 'submit')
  assert.match(attempt.entries[0].errors.join(' '), /active scan/)
  assert.throws(() => applyBatch(next, attempt, new Set()), /Resolve/)
  assert.equal(next.scripts[0], scan)
  const conflict = prepareBatch(next, paper, [readRow(paper, scan)], 'draft')
  assert.throws(() => applyBatch(next, conflict, new Set()), /Resolve/)
})
test('ad hoc names stay unlinked and require an explicit check for matching names', () => {
  const { paper, project, row } = sample()
  const guest = { ...emptyRow(paper), values: row.values, name: row.name, fields: { team: 'Green' } }
  const plan = prepareBatch(project, paper, [guest], 'submit')
  assert.match(plan.entries[0].warnings.join(' '), /different candidates/)
  assert.throws(() => applyBatch(project, plan, new Set()), /Confirm/)
  const approved = applyBatch(project, plan, new Set([guest.key]))
  assert.equal(approved.scripts[0].studentCode, '')
  assert.equal(approved.scripts[0].registerName, row.name)
  assert.equal(approved.scripts[0].fields.name, row.name)
  assert.equal(approved.scripts[0].email, '')
  assert.equal(project.roster.length, 3)
})
test('candidate fields are validated at submission and preserved in drafts', () => {
  const { paper, project, row } = sample()
  const noTeam = { ...row, fields: {} }
  const full = prepareBatch(project, paper, [noTeam], 'submit')
  assert.match(full.entries[0].errors.join(' '), /Team/)
  const draft = prepareBatch(project, paper, [noTeam], 'draft')
  assert.deepEqual(draft.entries[0].errors, [])
  assert.equal(draft.entries[0].entry.status, 'pending')
  for (const wrong of [{ fields: { team: 'Not a team' } }, { name: '' }, { email: 'invalid' }]) {
    const bad = prepareBatch(project, paper, [{ ...row, ...wrong }], 'draft')
    assert.ok(bad.entries[0].errors.length)
  }
})
test('reassigned or changed registration data needs review', () => {
  const { paper, project, row } = sample()
  const edited = { ...project, roster: [{ ...project.roster[0], name: 'Other Student' }] }
  assert.throws(() => persist(edited, paper, [row]), /Resolve/)
  assert.throws(() => persist({ ...project, roster: [] }, paper, [row]), /Resolve/)
  assert.throws(() => persist({ ...project, retiredCodes: [row.code] }, paper, [row]), /Confirm/)
  assert.throws(() => persist(project, paper, [row, { ...row, key: 'different' }]), /Resolve/)
  assert.throws(() => persist(project, paper, [row, row]), /twice/)
  const warning = prepareBatch(project, paper, [row], 'submit', new Map([[row.code, 'absent']]))
  assert.match(warning.entries[0].warnings.join(' '), /Attendance/)
})
test('inadmissible answers never coerce to valid marks', () => {
  const { paper } = sample()
  for (const [index, list] of [
    [0, ['E', '11', 'X', 'A-A', 'AA', '=A']],
    [2, ['12.4', '--1', '1e2', '-1000', '1/2', '1 2', '+']],
    [3, ['-1', '6.0001', '+2', '1,5', '0.12345', '3x', 'Infinity']],
  ] as [number, string[]][]) {
    for (const value of list) assert.throws(() => readCell(paper, index, value))
  }
})
test('multi-selected single answers are never silently accepted', () => {
  const { project, paper, row } = sample()
  row.values[0] = 'DC'
  const plan = prepareBatch(project, paper, [row], 'submit')
  assert.match(plan.entries[0].warnings.join(' '), /Multiple/)
  assert.throws(() => applyBatch(project, plan, new Set()), /Confirm/)
  const corrected = applyBatch(project, plan, new Set([row.key]))
  assert.equal(rankProject({ ...project, scripts: corrected.scripts })[0].marks[0], 0)
})
test('corrections require a reason, keep candidate identifiers and print a useful audit summary', () => {
  const { project, paper, row } = sample()
  const p = persist(project, paper, [row])
  p.confirmed = true
  const first = makeRows(p, paper)[0]
  const plan = prepareBatch(p, paper, [{ ...first, values: ['A', 'A', '-5', '2'] }], 'submit')
  assert.equal(plan.entries[0].prior, 14.2)
  assert.equal(plan.entries[0].score, 2)
  assert.throws(() => applyBatch(p, plan, new Set()), /reason/)
  const result = applyBatch(p, plan, new Set(), 'Rechecked calculation')
  assert.match(result.message, /1 corrected.*Rechecked calculation/)
  assert.deepEqual(result.scripts[0].id, p.scripts[0].id)
  assert.deepEqual(result.scripts[0].page, p.scripts[0].page)
  assert.equal(result.scripts.length, 1)
})
test('withdrawals preserve all stored marks and need acknowledgement', () => {
  const { project, paper, row } = sample()
  const p = persist(project, paper, [row])
  const first = makeRows(p, paper)[0]
  const absent = prepareBatch(p, paper, [{ ...first, disposition: 'absent' }], 'submit')
  assert.ok(absent.entries[0].errors.length)
  const plan = prepareBatch(p, paper, [{ ...first, disposition: 'withdrawn' }], 'submit')
  assert.throws(() => applyBatch(p, plan, new Set(), 'Left early'), /Confirm/)
  const result = applyBatch(p, plan, new Set([first.key]), 'Left early')
  assert.equal(rankProject({ ...p, scripts: result.scripts }).length, 0)
  assert.equal(result.scripts[0].status, 'excluded')
  assert.deepEqual(result.scripts[0].answers, p.scripts[0].answers)
})
test('CSV round trip supports duplicate names, stable IDs and negative integers', () => {
  const { project, paper, row } = sample()
  const p = persist(project, paper, [row])
  const rows = makeRows(p, paper)
  const raw = new TextDecoder().decode(marksCsv(paper, rows))
  assert.equal(entryStatus(rows[0]), 'Submitted')
  assert.match(raw, /,-21,3.2/)
  assert.throws(() => readTable(raw, paper, rows), /No changes/)
  const importFile = raw.replace(',-21,3.2', ',-14,3.2500')
  const preview = readTable(importFile, paper, rows)
  assert.equal(preview.skipped, 2)
  assert.equal(preview.items.length, 1)
  assert.equal(preview.items[0].overwrite, 2)
  assert.deepEqual(preview.items[0].entry.values, ['D', 'BC', '-14', '3.25'])
  assert.equal(preview.items[0].entry.before?.id, p.scripts[0].id)
  assert.deepEqual(p.scripts[0].answers, ['D', 'BC', '-21', '3.2'])
})
test('CSV does not execute spreadsheet formulae in imported names or headers', () => {
  const { paper, project } = sample()
  paper.code = '=ABC'
  project.roster[0].name = ' =MEDIAN(0)'.trim()
  project.roster[2].name = "'-Other"
  const rows = makeRows(project, paper)
  const raw = new TextDecoder().decode(marksCsv(paper, rows))
  assert.match(raw, /'=MEDIAN/)
  assert.match(raw, /''-Other/)
  assert.match(raw, /'=ABC/)
  assert.throws(() => readTable(raw, paper, rows), /No changes/)
})
test('CSV matches on ID or register code only, with errors instead of positional guesses', () => {
  const { paper, rows, scan } = sample()
  for (const value of [
    'Code,Q1\n0001,B',
    'Name,Q1\nHarper Coast,B',
    'Name,Code,Q1\nDrew Vale,23,A',
    'Code,Q1,Q1\n23,A,B',
    'Code,Q1\n23,A\n23,B',
    'Code,Q5\n23,E',
    'Code,Paper,Q1\n23,OTHER,D',
    'Code,Paper ID,Q1\n23,OTHER,D',
    'Code,Status,Q1\n23,Absent,D',
    'Name,Entry ID,Q1\nHarper Coast,no-such-id,B',
    'Q1,Q2\nD,C',
    'Name,Q1,Q2\nGuest,D',
    'Name,Q1,Unknown\nGuest,D,1',
  ])
    assert.throws(() => readTable(value, paper, rows))
  assert.throws(() => readTable('Code,Q1\n24,D', paper, [readRow(paper, scan)]), /scan/)
  const staged = readTable('Name\tQ1\tQ2\tQ3\tQ4\tTeam\nGuest One\td\tC\t0\t2.5\tBlue', paper, rows)
  assert.deepEqual(staged.items[0].entry.values, ['D', 'C', '0', '2.5'])
  assert.equal(staged.items[0].entry.fields.team, 'Blue')
  assert.equal(staged.items[0].entry.code, '')
})
test('paste by position preserves empty lines and skips empty cells only', () => {
  const { paper, rows, row, scan } = sample()
  const preview = readMatrix('a\n\nd\n', paper, [row, ...rows.slice(1)], 0, true)
  assert.equal(preview.read, 3)
  assert.equal(preview.skipped, 1)
  assert.equal(preview.items[1].entry.code, rows[2].code)
  const patch = readMatrix('BLANK\t\t0\t0', paper, [row], 0)
  assert.deepEqual(patch.items[0].entry.values, [blank, 'C+B', '0', '0'])
  assert.equal(patch.items[0].overwrite, 3)
  assert.throws(() => readMatrix('A\tB\nA', paper, rows, 0), /rectangular/)
  assert.throws(() => readMatrix('A\tB', paper, rows, 3), /columns/)
  assert.throws(() => readMatrix('A\tB', paper, rows, 0, true), /columns/)
  assert.throws(() => readMatrix('A\nA\nA\nA', paper, rows, 0), /last visible/)
  assert.throws(() => readMatrix('A\nB', paper, [row, readRow(paper, scan)], 0), /locked/)
  assert.deepEqual(row.values, ['d', 'C+B', '−021', '3.2000'])
})
test('resume only accepts existing opaque manual script keys, never names, codes or positions', () => {
  const { project, paper, row, scan } = sample()
  const copy = persist({ ...project, scripts: [scan] }, paper, [row])
  const data = new Map<string, string>()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => data.get(key), setItem: (k: string, v: string) => data.set(k, v) },
  })
  try {
    rememberMarking(copy, 'code:23', 0)
    assert.equal(readMarkingResume(copy), undefined)
    rememberMarking(copy, scan.id, 2)
    assert.equal(readMarkingResume(copy), undefined)
    rememberMarking(copy, copy.scripts[1].id, 2)
    assert.deepEqual(readMarkingResume(copy), { id: copy.scripts[1].id, question: 2 })
    assert.ok(![...data.values()].some((v) => v.includes(row.name)))
    assert.equal(readMarkingResume({ ...copy, scripts: [scan] }), undefined)
    rememberMarking(copy, copy.scripts[1].id, 101)
    assert.equal(readMarkingResume(copy), undefined)
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
test('saving a draft retains a prior hold and warnings until explicitly resolved', () => {
  const { project, paper, row } = sample()
  const p = persist(project, paper, [row], 'draft')
  p.scripts[0].issues.push({ kind: 'identity', message: 'Check identity against register.' })
  p.scripts[0].review = { hold: 'later' }
  const draft = persist(p, paper, [makeRows(p, paper)[0]], 'draft')
  const reopened = unpackProject(packProject(draft))
  assert.equal(reopened.scripts[0].review?.hold, 'later')
  assert.equal(reopened.scripts[0].issues.length, 2)
  const currentPaper = reopened.preset.papers[0]
  const currentRow = makeRows(reopened, currentPaper)[0]
  const plan = prepareBatch(reopened, currentPaper, [currentRow], 'submit')
  assert.match(plan.entries[0].warnings.join(' '), /hold.*identity/)
  assert.throws(() => applyBatch(reopened, plan, new Set()), /Confirm/)
  const result = applyBatch(reopened, plan, new Set([currentRow.key]))
  assert.equal(result.scripts[0].status, 'reviewed')
  assert.equal(result.scripts[0].review, undefined)
  assert.equal(result.scripts[0].issues.length, 0)
})
test('attending after an absence requires checking the same candidate and keeps the original script ID', () => {
  const { project, paper, row, rows } = sample()
  const p = persist(project, paper, [{ ...rows[0], disposition: 'absent' }])
  const [absent] = makeRows(p, paper)
  const update: Entry = { ...absent, disposition: 'present', values: row.values }
  const plan = prepareBatch(p, paper, [update], 'submit')
  assert.match(plan.entries[0].warnings.join(' '), /reopens/)
  assert.throws(() => applyBatch(p, plan, new Set()), /Confirm/)
  const result = applyBatch(p, plan, new Set([absent.key]))
  assert.equal(result.scripts.length, 1)
  assert.equal(result.scripts[0].id, p.scripts[0].id)
  assert.equal(result.scripts[0].absent, undefined)
  assert.equal(rankProject({ ...p, scripts: result.scripts })[0].score, 14.2)
})
test('conflicts with an explicit attendance decision require acknowledgement', () => {
  const { project, paper, row } = sample()
  const plan = prepareBatch(project, paper, [row], 'submit', new Map([[row.code, 'absent']]))
  assert.match(plan.entries[0].warnings.join(' '), /Attendance.*absent/)
  assert.throws(() => applyBatch(project, plan, new Set()), /Confirm/)
  assert.equal(applyBatch(project, plan, new Set([row.key])).scripts[0].status, 'reviewed')
})
test('all intentional blanks require a check, but recorded zeroes are not blanks', () => {
  const { project, paper, row } = sample()
  const all = { ...row, values: paper.questions.map(() => blank) }
  const plan = prepareBatch(project, paper, [all], 'submit')
  assert.equal(plan.entries[0].blanks, 4)
  assert.equal(plan.entries[0].missing, 0)
  assert.match(plan.entries[0].warnings.join(' '), /All responses are blank/)
  assert.throws(() => applyBatch(project, plan, new Set()), /Confirm/)
  assert.equal(plan.entries[0].score, -1)
  const zero = { ...row, values: [blank, blank, '0', '0'] }
  const checked = prepareBatch(project, paper, [zero], 'submit')
  assert.equal(checked.entries[0].blanks, 2)
  assert.equal(checked.entries[0].warnings.length, 0)
})
test('the validation jump targets invalid values before any unentered question', () => {
  const { project, paper, row } = sample()
  const invalid = { ...row, values: ['', 'a', '', '80'] }
  assert.equal(prepareBatch(project, paper, [invalid], 'submit').entries[0].firstProblem, 3)
  invalid.values[3] = '0'
  assert.equal(prepareBatch(project, paper, [invalid], 'submit').entries[0].firstProblem, 0)
})
test('ad hoc candidates need no field labelled Name, and survive relinking without duplicate scripts', () => {
  const { project, paper, row, rows } = sample()
  paper.fields = paper.fields.filter((f) => f.role !== 'name')
  const independent = {
    ...emptyRow(paper),
    name: 'Synthetic Candidate',
    values: row.values,
    fields: { team: 'Blue' },
  }
  const p = persist(project, paper, [independent], 'draft')
  const persisted = makeRows(p, paper).at(-1)!
  assert.equal(persisted.name, independent.name)
  assert.equal(persisted.code, '')
  const linked = { ...persisted, name: row.name, email: row.email, code: row.code }
  const grid = overlay(makeRows(p, paper), new Map([[persisted.key, linked]]))
  assert.equal(grid.length, rows.length)
  assert.equal(grid.filter((e) => e.code === row.code).length, 1)
  const plan = prepareBatch(p, paper, [linked], 'submit')
  assert.match(plan.entries[0].warnings.join(' '), /Candidate details changed/)
  const result = applyBatch(p, plan, new Set([persisted.key]))
  assert.equal(result.scripts.length, 1)
  assert.equal(result.scripts[0].id, p.scripts[0].id)
  assert.equal(result.scripts[0].studentCode, row.code)
})
test('CSV distinguishes similarly named custom fields, preserves quoted commas and tabs', () => {
  const { paper, rows } = sample()
  paper.fields.push(
    { id: 'alternate1', kind: 'text', role: 'other', label: 'Extra field', options: [], required: false },
    { id: 'alternate2', kind: 'text', role: 'other', label: 'Extra  field', options: [], required: false }
  )
  const csv = 'Code,Field Extra field,Field Extra  field,Q1\n23,"West, Hill","New Place",a'
  const plan = readTable(csv, paper, rows)
  const incoming = plan.items[0].entry
  assert.equal(incoming.fields.alternate1, 'West, Hill')
  assert.equal(incoming.fields.alternate2, 'New Place')
  const output = new TextDecoder().decode(marksCsv(paper, [incoming]))
  assert.throws(() => readTable(output, paper, [incoming]), /No changes/)
})
test('pathologically wide imports, malformed quotes and too many physical rows are rejected early', () => {
  const { paper, rows } = sample()
  assert.throws(() => readTable('Code,Q1\n23,' + 'A'.repeat(33000), paper, rows), /line/)
  assert.throws(() => readTable('Code,Q1\n23,' + 'A,'.repeat(130), paper, rows), /columns/)
  assert.throws(() => readTable('Code,Q1\n23,"A', paper, rows), /quotation/)
  assert.throws(() => readTable('Code,Q1\n' + '\r\n'.repeat(22500) + '23,A', paper, rows), /rows/)
  assert.throws(() => readTable('Code,Q1\n' + '23,A\n'.repeat(20001), paper, rows), /rows/)
  assert.equal(readTable('Code;Q1\r\n23;D', paper, rows).items[0].entry.values[0], 'D')
})
