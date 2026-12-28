import { fixturePreset } from './fixture'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset } from '../src/data/presets'
import { parseRoster, rosterCSV } from '../src/core/io'
import { attach, makeScript } from '../src/core/batch'
import { packProject, unpackProject } from '../src/core/archive'
import { rankProject, studentName } from '../src/core/scoring'
import type { Project, RosterEntry, Script } from '../src/core/types'
import {
  availableCode,
  changePaper,
  combineRoster,
  copiesFor,
  planRegister,
  readRegister,
  samplePeople,
  validatedPerson,
} from '../src/ui/registerTools'

const fresh = () => createProject(fixturePreset())
function register(project: Project) {
  const sample = samplePeople(project.preset)
  const people = Array.from({ length: 150 }, (_, i) => ({
    ...sample[i % sample.length],
    code: String(1001 + i),
    name: 'Participant ' + (i + 1),
    email: 'participant' + (i + 1) + '@example.invalid',
  }))
  const csv = new TextDecoder().decode(rosterCSV(project.preset, people))
  return readRegister(csv, 'register.csv', project)
}
function unlinked(project: Project, p: RosterEntry, id = 'first'): Script {
  const paper = project.preset.papers.find((q) => q.id === p.paperId)!
  const fields = { ...p.fields, name: '' }
  return attach(
    {
      id,
      paperId: paper.id,
      page: 1,
      source: 'Exam.pdf',
      batchId: '1',
      studentCode: p.code,
      image: '',
      fields,
      rawFields: { ...fields },
      answers: paper.questions.map((q) => q.correct),
      email: '',
      issues: [],
      status: 'pending',
    },
    paper,
    []
  )
}

test('the template validates and a synthetic register has 150 unique coded pupils', () => {
  const project = fresh()
  const rows = register(project)
  assert.ok(rows.practice)
  assert.equal(rows.generated, 0)
  assert.equal(rows.people.length, 150)
  assert.equal(new Set(rows.people.map((p) => p.code)).size, 150)
  const template = rosterCSV(project.preset, samplePeople(project.preset))
  const parsed = parseRoster(new TextDecoder().decode(template), project.preset)
  assert.deepEqual(
    parsed.map((p) => p.paperId),
    ['p7', 'p8', 'p9']
  )
  assert.equal(parsed[0].fields.form, 'A')
  assert.equal(parsed[2].fields.set, 'G1')
  const mixed = readRegister(
    'Code,Name,Email,Paper\n1001,Practice,participant1@example.invalid,P7\n77,Other,,P7',
    'mixed.csv',
    project
  )
  assert.ok(mixed.practice)
})
test('CSV auto-codes skip registered, scanned and explicitly supplied codes, including later rows', () => {
  const p = fresh(),
    person = register(p).people[0]
  p.roster = [{ ...person, code: '1' }]
  p.scripts = [unlinked(p, { ...person, code: '2' })]
  assert.equal(availableCode(p)(), '3')
  const rows = readRegister('Code,Name,Paper,Extra\n,New,P7,x\n3,Another,P8,x', 'rows.csv', p)
  assert.deepEqual(
    rows.people.map((row) => row.code),
    ['4', '3']
  )
  assert.deepEqual(rows.ignored, ['Extra'])
  const unused = readRegister('Name,Paper,Form,Set\nJan,P7,A,G4\nJay,P8,B,G1', 'details.csv', p)
  assert.deepEqual(unused.unused, ['Row 2 (Set)', 'Row 3 (Form)'])
  assert.equal(rows.generated, 1)
  assert.equal(planRegister(p, rows.people).touched, false)
  const single = createProject(customPreset())
  assert.deepEqual(
    readRegister('Name\nJoe\nAlex', 'names.csv', single).people.map((p) => p.code),
    ['1', '2']
  )
  assert.throws(() => readRegister('Code,Name,Paper\n8,One,P7\n8,Two,P8', 'a.csv', p))
  assert.throws(() => readRegister('Name,Paper,House\nJoe,P8,unknown', 'a.csv', p))
  assert.throws(() => readRegister('Name,Paper\nJoe', 'a.csv', p))
})
test('manual pupils require a unique code, valid details and valid choice values', () => {
  const p = fresh()
  const [a, b] = register(p).people
  p.roster = [a]
  assert.deepEqual(validatedPerson(a, p, a), a)
  assert.throws(() => validatedPerson(a, p))
  for (const code of ['0', '1234567', '099', '1.1', '-4', '1e3', ''])
    assert.throws(() => validatedPerson({ ...b, code }, p))
  assert.equal(validatedPerson({ ...b, code: '999999' }, p).code, '999999')
  assert.throws(() => validatedPerson({ ...b, email: 'oops' }, p))
  assert.throws(() => validatedPerson({ ...b, name: ' ' }, p))
  assert.throws(() => validatedPerson({ ...b, fields: { set: 'Z' } }, p))
  const moved = changePaper(a, p.preset.papers[0], p.preset.papers[1])
  assert.equal(moved.fields.house, a.fields.house)
  assert.equal(moved.fields.form, undefined)
  assert.equal(moved.fields.set, undefined)
})
test('CSV modes append, update by code or replace without incidental name matching', () => {
  const [a, b, c] = register(fresh()).people
  const corrected = { ...a, name: 'Edited' }
  const coincidental = { ...c, name: b.name }
  assert.deepEqual(combineRoster([a, b], [corrected, coincidental], 'add'), [a, b, coincidental])
  assert.deepEqual(combineRoster([a, b], [corrected, coincidental], 'update'), [corrected, b, coincidental])
  assert.deepEqual(combineRoster([a, b], [corrected, coincidental], 'replace'), [corrected, coincidental])
})
test('late register import links exact codes independently of script order, retaining every answer and shading issue', () => {
  const p = fresh(),
    reg = register(p).people
  p.scripts = reg
    .slice()
    .reverse()
    .map((person) => unlinked(p, person, person.code))
  p.scripts[0].issues.push({ kind: 'answer', question: 2, message: 'Faint shading' })
  p.scripts[1].fields.house = 'X'
  const firstAnswers = p.scripts[0].answers
  const plan = planRegister(p, reg)
  assert.equal(plan.linked, 150)
  assert.equal(plan.addresses, 150)
  assert.equal(plan.needsReview, 2)
  assert.equal(plan.scripts[0].answers, firstAnswers)
  assert.equal(plan.scripts[0].issues[0].kind, 'answer')
  assert.equal(plan.scripts[1].fields.house, 'X')
  assert.equal(plan.scripts[2].fields.name, reg[147].name)
  assert.equal(plan.scripts[2].email, reg[147].email)
  assert.equal(rankProject({ preset: p.preset, scripts: plan.scripts }).length, 148)
  assert.ok(p.scripts.every((s) => s.status === 'pending' && !s.email))
})
test('new contact details never overwrite existing addresses, reviewed answers or sent records', () => {
  const p = fresh(),
    reg = register(p).people.slice(0, 4)
  p.roster = reg
  p.scripts = reg.map((person) =>
    attach(
      unlinked(p, person, person.code),
      p.preset.papers.find((row) => row.id === person.paperId),
      reg
    )
  )
  p.scripts[0].status = 'reviewed'
  p.scripts[0].notes = 'Human decision'
  p.scripts[2].status = 'excluded'
  p.sent = { [reg[1].code]: 'already sent' }
  const plan = planRegister(
    p,
    reg.map((p, i) => (i === 3 ? p : { ...p, email: 'new@example.invalid' }))
  )
  assert.equal(plan.reopened, 2) // One manually reviewed script and one released script.
  assert.equal(plan.needsReview, 2)
  for (const i of [0, 1]) {
    assert.equal(plan.scripts[i].status, 'pending')
    assert.equal(plan.scripts[i].email, reg[i].email)
    assert.equal(plan.scripts[i].answers, p.scripts[i].answers)
    assert.ok(plan.scripts[i].issues.some((i) => i.kind === 'identity'))
  }
  assert.equal(plan.scripts[0].notes, 'Human decision')
  assert.equal(plan.scripts[2], p.scripts[2])
  assert.equal(plan.scripts[3], p.scripts[3])
  assert.equal(planRegister(p, reg).touched, false)
  assert.equal(planRegister(p, []).scripts[0].status, 'pending')
  assert.equal(planRegister(p, []).unlinked, 3)
})
test('a confirmed automatic result requires a fresh check before adding a missing email', () => {
  const p = fresh(),
    [a] = register(p).people
  p.roster = [{ ...a, email: '' }]
  const scanned = attach(unlinked(p, a), p.preset.papers[0], p.roster)
  assert.equal(scanned.status, 'ready')
  p.scripts = [scanned]
  p.confirmed = true
  const plan = planRegister(p, [a])
  assert.equal(plan.reopened, 1)
  assert.equal(plan.addresses, 0)
  assert.equal(plan.scripts[0].email, '')
  assert.equal(plan.scripts[0].status, 'pending')
})
test('the same name without a matching paper and code cannot create a link', () => {
  const p = fresh(),
    [a, b] = register(p).people
  p.scripts = [unlinked(p, a), { ...unlinked(p, a, 'other'), studentCode: '', fields: { ...a.fields } }]
  const wrongPaper = { ...b, code: a.code, name: a.name }
  const plan = planRegister(p, [wrongPaper])
  assert.equal(plan.linked, 0)
  assert.equal(plan.scripts[0].status, 'pending')
  assert.equal(plan.scripts[0].email, '')
  assert.equal(plan.scripts[1], p.scripts[1])
})
test('a later approved duplicate retains priority when a register arrives after both scans', () => {
  const p = fresh(),
    [a] = register(p).people
  const first = unlinked(p, a)
  const second = attach(unlinked(p, a, 'second'), p.preset.papers[0], [a])
  second.status = 'reviewed'
  p.scripts = [first, second]
  const plan = planRegister(p, [a])
  assert.equal(plan.scripts[1], second)
  assert.ok(plan.scripts[0].issues.some((i) => i.kind === 'duplicate'))
  assert.equal(rankProject({ preset: p.preset, scripts: plan.scripts }).length, 1)
})
test('printing may omit choice and contact values without modifying stored details', () => {
  const p = fresh(),
    [a] = register(p).people
  p.preset.papers[0].fields.push({
    id: 'email',
    role: 'email',
    label: 'Email',
    kind: 'text',
    required: false,
    options: [],
  })
  a.fields.email = a.email
  const blank = copiesFor(p.preset, [a], false, false)[0].student!
  assert.equal(blank.email, '')
  assert.equal(blank.fields.email, undefined)
  assert.equal(blank.fields.house, undefined)
  assert.equal(blank.name, a.name)
  const filled = copiesFor(p.preset, [a], true, true)[0].student!
  assert.ok(filled.fields.house)
  assert.equal(filled.email, a.email)
  assert.equal(filled.fields.email, a.email)
})
test('a paper without a name field uses the registered name for ranking', () => {
  const p = fresh(),
    [a] = register(p).people
  const paper = p.preset.papers[0]
  paper.fields = paper.fields.filter((f) => f.role !== 'name')
  p.scripts = [unlinked(p, a)]
  const { scripts } = planRegister(p, [a])
  assert.equal(studentName(paper, scripts[0]), a.name)
})

test('deleted codes survive register replacements and portable projects and are never auto-assigned', () => {
  const project = fresh(),
    [a, b, c] = register(project).people
  project.preset.logo = undefined
  project.roster = [
    { ...a, code: '1' },
    { ...b, code: '2' },
  ]
  const removed = planRegister(project, project.roster.slice(1))
  assert.deepEqual(removed.newlyRetired, ['1'])
  assert.deepEqual(removed.reused, [])
  const replacement = planRegister(
    { ...project, roster: removed.roster, retiredCodes: removed.retiredCodes },
    [{ ...c, code: '3' }]
  )
  assert.deepEqual(replacement.newlyRetired, ['2'])
  assert.deepEqual(replacement.retiredCodes, ['1', '2'])
  const saved = unpackProject(
    packProject({ ...project, roster: replacement.roster, retiredCodes: replacement.retiredCodes })
  )
  assert.equal(availableCode(saved)(), '4')
  const csv = readRegister('Code,Name,Paper\n,New pupil,P7\n1,Explicit code,P7', 'new.csv', saved)
  assert.deepEqual(
    csv.people.map((p) => p.code),
    ['4', '1']
  )
  const plan = planRegister(saved, combineRoster(saved.roster, csv.people, 'add'))
  assert.deepEqual(plan.reused, ['1'])
  assert.deepEqual(plan.retiredCodes, ['1', '2'])
  assert.deepEqual(plan.newlyRetired, [])
})
test('reassigning a name or paper reserves that code even before scanning, unlike contact-only edits', () => {
  const p = fresh(),
    [a, b, c] = register(p).people
  p.roster = [a, b, c]
  const people = [
    { ...a, name: 'New name' },
    { ...b, paperId: c.paperId },
    { ...c, email: 'another@example.invalid' },
  ]
  const plan = planRegister(p, people)
  assert.deepEqual(plan.newlyRetired, [a.code, b.code])
  assert.deepEqual(plan.reused, [a.code, b.code])
  assert.equal(plan.touched, false)
  const after = { ...p, roster: people, retiredCodes: plan.retiredCodes }
  const same = planRegister(after, people)
  assert.deepEqual(same.retiredCodes, plan.retiredCodes)
  assert.deepEqual(same.newlyRetired, [])
  assert.deepEqual(same.reused, [])
  const old = unlinked(p, a)
  const scan = makeScript({ ...old, ink: [], issues: [] }, old.source, 1, 'test', after, [])
  assert.equal(scan.status, 'pending')
  assert.ok(scan.issues.some((f) => f.kind === 'identity' && f.fieldId === 'name'))
})
test('late reuse never fills a retired-code scan with a different pupil’s details', () => {
  const p = fresh(),
    [a] = register(p).people
  p.retiredCodes = [a.code]
  p.scripts = [unlinked(p, a)]
  const plan = planRegister(p, [{ ...a, name: 'Other pupil', email: 'other@example.invalid' }])
  assert.equal(plan.needsReview, 1)
  assert.equal(plan.addresses, 0)
  assert.equal(plan.scripts[0].email, '')
  assert.equal(plan.scripts[0].fields.name, '')
  assert.equal(plan.scripts[0].answers, p.scripts[0].answers)
  assert.ok(plan.scripts[0].issues.some((f) => f.kind === 'identity' && f.fieldId === 'name'))
  assert.equal(rankProject({ preset: p.preset, scripts: plan.scripts }).length, 0)
})
