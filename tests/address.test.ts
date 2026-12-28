import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset, newPaper } from '../src/data/presets'
import type { Paper, Script } from '../src/core/types'
import { rankProject } from '../src/core/scoring'
import { packProject, unpackProject } from '../src/core/archive'
import { draft, emailProblems, mailFor } from '../src/core/mail'
import {
  addressRuleSchema,
  addressPreview,
  currentBatch,
  forDelivery,
  reservedAddresses,
  ruleFor,
  type Corrections,
} from '../src/address/rule'

function fixture() {
  const preset = customPreset()
  const a = preset.papers[0],
    b = newPaper(2)
  preset.papers.push(b)
  function extra(paper: Paper, id: string, label: string) {
    paper.fields.push({ id, label, kind: 'text', required: false, options: [], role: 'other' })
  }
  extra(a, 'classId', 'Tutor group')
  extra(b, 'teachingSet', 'Set')
  extra(b, 'admission', 'Year of entry')
  const project = createProject(preset)
  const rule = ruleFor(preset.papers)
  rule.domain = 'example.org'
  rule.papers[0].joined = '2025'
  function add(name: string, paper = a, options: Partial<Script> = {}) {
    const n = project.scripts.length + 1
    const script: Script = {
      id: 's' + n,
      paperId: paper.id,
      status: 'reviewed',
      studentCode: '',
      email: '',
      image: 'data:image/jpeg;base64,/9j/2Q==',
      fields: { name, classId: '7B', admission: '2024', teachingSet: 'ABC1' },
      answers: paper.questions.map(() => 'A'),
      issues: [],
      page: n,
      source: 'tests.pdf',
      batchId: 'test',
      ...options,
    }
    project.scripts.push(script)
    return script
  }
  function preview(edits: Corrections = new Map()) {
    return addressPreview(rankProject(project), reservedAddresses(project), rule, edits)
  }
  return { a, b, project, rule, add, preview }
}

test('A school rule works without a register, with independent admission years and form mappings per paper', () => {
  const { a, b, rule, add, preview } = fixture()
  const alex = add('Alex Smith')
  const eva = add('Éva O’Neill', b)
  assert.deepEqual(rule.papers, [
    { id: a.id, formField: 'classId', yearField: '', joined: '2025' },
    { id: b.id, formField: '', yearField: 'admission', joined: '' },
  ])
  assert.deepEqual([...preview().usable], [[alex.id, 'asmith_b25@example.org']])
  const edits: Corrections = new Map([[eva.id, { form: '8 C' }]])
  assert.equal(preview(edits).usable.get(eva.id), 'eoneill_c24@example.org')
  rule.pattern = '{first}.{surname}_{group}.{year}'
  assert.equal(preview(edits).usable.get(eva.id), 'eva.oneill_8c.2024@example.org')
  edits.set(eva.id, { form: 'D', joined: '23' })
  assert.equal(preview(edits).usable.has(eva.id), false)
  rule.pattern = '{initial}{surname}-{form}{yy}'
  assert.equal(preview(edits).usable.get(eva.id), 'eoneill-d23@example.org')
  assert.equal(eva.fields.admission, '2024')
})

test('Uncertain names or forms, absent fields and two-digit years in full-year patterns need attention', () => {
  const { rule, add, preview, b } = fixture()
  for (const name of ['', 'Chen', '山田 太郎', 'Sm1th Jo', 'Lily Ána Brown', 'Brown, Alex', 'Sam ?'])
    add(name)
  const val = add('Val Lee', b)
  rule.papers[1].formField = 'teachingSet'
  assert.equal(preview().usable.size, 0)
  assert.equal(preview().proposals.filter((x) => x.checkName).length, 2)
  const edits: Corrections = new Map([[val.id, { address: 'vlee@example.org' }]])
  assert.deepEqual([...preview(edits).usable], [[val.id, 'vlee@example.org']])
  for (const address of [
    'vlee@other.invalid',
    'x@y@example.org',
    'x..y@example.org',
    '.a@example.org',
    'a @example.org',
    'a\r\nBcc: h@example.org',
    'a'.repeat(65) + '@example.org',
  ]) {
    edits.set(val.id, { address })
    assert.equal(preview(edits).usable.size, 0)
  }
  rule.pattern = '{surname}{year}'
  rule.papers[0].joined = '25'
  add('James Crow')
  assert.equal(preview().usable.has('s9'), false)
})

test('Custom rules support alternate surname order, hyphens, pupil codes, and registered names', () => {
  const { rule, add, preview } = fixture()
  rule.pattern = '{first}-{surname}'
  rule.surnameFirst = true
  rule.keepHyphens = true
  const j = add('Jones-Bell Jo')
  const s = add('', undefined, { studentCode: 'X3', registerName: 'Lèe Henri' })
  assert.equal(preview().usable.get(j.id), 'jo-jones-bell@example.org')
  assert.equal(preview().usable.get(s.id), 'henri-lee@example.org')
  rule.pattern = 'p.{code}'
  assert.deepEqual([...preview().usable], [[s.id, 'p.x3@example.org']])
})

test('Address collisions on any paper, including pending, excluded and register-only addresses, block use', () => {
  const { project, rule, add, preview, a, b } = fixture()
  rule.pattern = '{initial}{surname}'
  const x = add('Alex Smith')
  const y = add('Anna Smith', b)
  add('John Bell')
  add('Sam Fox')
  add('Dan Drew')
  add('Amy Poole')
  add('Previously Known', b, { email: 'APOOLE@EXAMPLE.ORG' })
  add('Pending Pupil', b, { email: 'JBell@example.org', status: 'pending' })
  add('Excluded Pupil', a, { email: 'SFox@example.org', status: 'excluded' })
  project.roster.push({
    code: 'R03',
    name: 'Register Pupil',
    paperId: b.id,
    email: 'dDrew@Example.Org',
    fields: {},
  })
  assert.equal(preview().proposals.length, 6)
  assert.equal(preview().usable.size, 0)
  const edits: Corrections = new Map([[y.id, { address: 'AnNa.Smith@example.org' }]])
  assert.deepEqual(
    [...preview(edits).usable],
    [
      [x.id, 'asmith@example.org'],
      [y.id, 'AnNa.Smith@example.org'],
    ]
  )
  edits.set(y.id, { address: 'ASmith@example.org' })
  assert.equal(preview(edits).usable.size, 0)
  edits.set(y.id, { address: 'sfox@example.org' })
  assert.equal(preview(edits).usable.has(y.id), false)
})

test('Only reviewed recipients receive temporary draft addresses and the project persists just the rule', async () => {
  const { project, rule, add, preview } = fixture()
  const alex = add('Alex Smith')
  const original = add('Zoe Green', undefined, { email: 'existing@example.org' })
  const results = rankProject(project)
  project.addressRule = rule
  const batch = { results, rule, roster: project.roster, edits: new Map(), addresses: preview().usable }
  const mailRows = forDelivery(results, currentBatch(project, results, batch))
  assert.equal(mailRows[1].script, original)
  assert.equal(alex.email, '')
  const mail = mailFor(project.preset, mailRows[0], 'Results', 'Hello {{name}}')
  assert.throws(() => draft('', { ...mail, pdf: new Uint8Array([0]) }), /Invalid PDF attachment/)
  const { PDFDocument } = await import('pdf-lib')
  const attachment = await PDFDocument.create()
  attachment.addPage()
  const bytes = draft('', { ...mail, pdf: await attachment.save() })
  assert.match(new TextDecoder().decode(bytes), /\r\nTo: asmith_b25@example.org\r\n/)
  assert.equal(emailProblems([mailRows[0]], mailRows)[0]?.issue, 'Fictional address')
  assert.equal(currentBatch({ ...project, sent: { s1: 'now' } }, results, batch), batch)
  assert.equal(currentBatch({ ...project, addressRule: { ...rule } }, results, batch), undefined)
  assert.equal(currentBatch({ ...project, roster: [] }, results, batch), undefined)
  const restored = unpackProject(packProject(project))
  assert.deepEqual(restored.addressRule, rule)
  assert.equal(restored.scripts[0].email, '')
  assert.equal(restored.scripts[1].email, 'existing@example.org')
  alex.fields.name = 'Other Name'
  const next = rankProject(project)
  assert.equal(currentBatch(project, next, batch), undefined)
  assert.equal(forDelivery(next, batch)[0].script.email, '')
})

test('Rejected rule formats cannot produce addresses and old projects remain readable', () => {
  const { project, rule, add, preview } = fixture()
  add('Alex Smith')
  assert.equal(unpackProject(packProject(project)).addressRule, undefined)
  for (const domain of [
    '',
    '@example.org',
    'example',
    'ex..org',
    '-ex.org',
    'ex-.org',
    'bad\n.org',
    'abc.' + 'x'.repeat(64) + '.org',
  ]) {
    assert.equal(addressRuleSchema.safeParse({ ...rule, domain }).success, false)
  }
  for (const pattern of [
    '{unknown}',
    '{first}{other}',
    '{group}{yy}',
    '{initial}..{surname}',
    '{code}@example.org',
    '.{first}',
    '{code}\r\n',
  ]) {
    rule.pattern = pattern
    assert.equal(addressRuleSchema.safeParse(rule).success, false)
    assert.equal(preview().usable.size, 0)
  }
})
