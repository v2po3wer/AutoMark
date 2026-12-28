import { test } from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { createProject, customPreset, newPaper, rankRule } from '../src/data/presets'
import type { Paper, RosterEntry } from '../src/core/types'
import { rankProject } from '../src/core/scoring'
import {
  checklistCSV,
  groupOptions,
  messageErrors,
  packetContents,
  packets,
  pendingMessages,
  releaseChecks,
} from '../src/delivery/dispatch'

function fixture() {
  const preset = customPreset()
  const a = preset.papers[0],
    b = newPaper(2)
  preset.papers.push(b)
  for (const [paper, id] of [
    [a, 'tutor'],
    [b, 'group'],
  ] as const) {
    paper.fields.push({ id, label: 'Form', role: 'other', kind: 'text', required: false, options: [] })
  }
  a.fields.push({
    id: 'extra',
    label: 'Private detail',
    role: 'other',
    kind: 'text',
    required: false,
    options: [],
  })
  preset.awards.push(rankRule('winner', 'Gold', 1, 1, '#C79329'))
  preset.rounds.push(rankRule('final', 'Final', 1, 1, '#176C5E'), {
    ...rankRule('bonus', 'Bonus', 1, 1, '#176C5E'),
    paperIds: [a.id],
  })
  const project = createProject(preset)
  function add(name: string, paper: Paper, score: number, form: string, email = '') {
    const n = project.scripts.length + 1
    project.scripts.push({
      id: 'ref' + n,
      paperId: paper.id,
      page: n,
      source: 'tests.pdf',
      batchId: 'test',
      status: 'reviewed',
      issues: [],
      answers: paper.questions.map((_, i) => (i < score ? 'A' : '')),
      studentCode: '',
      email,
      fields: { name, [paper.fields[1].id]: form },
      image: 'data:image/jpeg;base64,/9j/2Q==',
    })
  }
  add('Sara One', a, 20, '10A', 'sara@example.org')
  add('Ben Two', a, 10, '7A')
  add('Amy Three', b, 18, '7A')
  add('Al Four', b, 4, '')
  const rows = rankProject(project)
  const defaults: Parameters<typeof packets>[1] = {
    paper: '',
    group: '',
    search: '',
    kinds: ['report', 'certificate', 'invitation'],
    order: 'rank',
    omit: new Set(),
  }
  const plan = (extra: Partial<typeof defaults> = {}) => packets(rows, { ...defaults, ...extra })
  return { preset, a, b, rows, plan }
}

test('Release counts follow the exact documents, qualifying pupils, search and unticked scripts', () => {
  const { plan, a, rows } = fixture()
  const full = plan()
  assert.equal(full.total, 9)
  assert.deepEqual(full.counts, { report: 4, script: 4, certificate: 2, invitation: 3 })
  const scoped = plan({ group: 'winner', kinds: ['invitation'], omit: new Set(['ref3']) })
  assert.equal(scoped.total, 2)
  assert.equal(scoped.chosen[0].paper, a)
  assert.equal(scoped.counts.invitation, 2)
  assert.equal(packetContents(scoped.chosen[0], ['invitation']), 'Final · Bonus')
  assert.equal(packetContents(rows[1], ['script']), 'Marked script')
  assert.equal(plan({ search: ' 7a ', paper: a.id }).total, 1)
  assert.equal(plan({ kinds: [] }).empty, 'documents')
  assert.equal(plan({ search: 'Unknown pupil' }).empty, 'filters')
  assert.equal(plan({ search: 'Ben', kinds: ['invitation'] }).empty, 'ineligible')
  assert.equal(plan({ search: 'Ben', omit: new Set(['ref2']) }).empty, 'omitted')
})

test('Ordering by school field works across paper-specific IDs, with missing groups last and unchanged rankings', () => {
  const { rows, preset, plan } = fixture()
  const original = structuredClone(rows)
  assert.deepEqual([...groupOptions(preset)], [['form', 'Form']])
  const order = (sort: string) => plan({ order: sort }).chosen.map((r) => r.script.id)
  assert.deepEqual(order('form'), ['ref3', 'ref2', 'ref1', 'ref4'])
  assert.deepEqual(order('paper-name'), ['ref2', 'ref1', 'ref4', 'ref3'])
  assert.deepEqual(order('name'), ['ref4', 'ref3', 'ref2', 'ref1'])
  assert.deepEqual(order('rank'), ['ref1', 'ref2', 'ref3', 'ref4'])
  assert.deepEqual(rows, original)
})

test('Check only invitations present in the selected output and identify names to verify', () => {
  const { rows, preset } = fixture()
  const inspect = (subset: typeof rows) =>
    releaseChecks(preset, subset, rows, ['report', 'invitation'], false)
  assert.equal(inspect([rows[1], rows[3]]).warnings.length, 0)
  const warnings = inspect([rows[2]]).warnings
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /Final.*P2.*date/)
  assert.equal(releaseChecks(preset, rows, rows, ['report'], false).warnings.length, 0)
  rows[2].script.fields.name = ' SARA   ONE '
  rows[1].script.fields.name = ''
  rows[3].script.fields.name = ''
  rows[3].script.registerName = 'Al Four'
  const { checks } = inspect(rows)
  assert.equal(checks.get('ref1')?.identity, 'Shared name')
  assert.equal(checks.get('ref3')?.identity, 'Shared name')
  assert.equal(checks.get('ref2')?.identity, 'Missing name')
  assert.equal(checks.has('ref4'), false)
  assert.equal(inspect([rows[0]]).checks.size, 0)
})

test('Email checks flag recipient collisions outside the selection and distinguish blank, invalid and sample mailboxes', () => {
  const { rows, preset } = fixture()
  rows[1].script.email = 'test@pupils.example.org'
  rows[2].script.email = 'Test@PUPILS.example.org'
  rows[3].script.email = 'bad address'
  const { checks, invalid, problems } = releaseChecks(
    preset,
    [rows[0], rows[1], rows[3]],
    rows,
    ['report'],
    true
  )
  assert.equal(checks.get('ref1')?.address, 'Fictional address')
  assert.equal(checks.get('ref2')?.address, 'Repeated address')
  assert.equal(checks.has('ref3'), false)
  assert.equal(checks.get('ref4')?.address, 'Invalid address')
  assert.equal(problems.length, 3)
  assert.equal(invalid, 1)
  rows[3].script.email = ''
  const missing = releaseChecks(preset, [rows[3]], rows, ['report'], true)
  assert.equal(missing.checks.get('ref4')?.address, 'Missing address')
  assert.equal(missing.invalid, 0)
  assert.equal(releaseChecks(preset, rows, rows, ['report'], false).checks.size, 0)
})

test('Unscored register pupils reserve their mailboxes across papers, even after filtering', () => {
  const { rows, preset, a, b } = fixture()
  const row = rows[1]
  row.script.studentCode = '45'
  row.script.email = 'ben@pupils.example.org'
  for (const paper of [a, b]) {
    paper.fields.push({
      id: 'contact',
      label: 'Email',
      role: 'email',
      kind: 'text',
      required: false,
      options: [],
    })
  }
  const own: RosterEntry = {
    code: '45',
    paperId: a.id,
    name: row.student,
    email: row.script.email,
    fields: { contact: ' BEN@pupils.example.org ' },
  }
  const absent: RosterEntry = {
    code: '46',
    paperId: b.id,
    name: 'Absent Pupil',
    email: ' Ben@Pupils.example.org ',
    fields: {},
  }
  const check = (roster: RosterEntry[]) => releaseChecks(preset, [row], rows, ['report'], true, roster)
  assert.equal(check([own]).checks.size, 0)
  for (const roster of [
    [absent],
    [own, absent],
    [absent, own],
    [{ ...absent, email: '', fields: { contact: absent.email } }],
    [{ ...own, paperId: b.id }],
  ]) {
    const { checks, problems, invalid } = check(roster)
    assert.deepEqual(problems, [{ row, issue: 'Repeated address' }])
    assert.equal(checks.get(row.script.id)?.address, 'Repeated address')
    assert.equal(invalid, 0)
    const csv = new TextDecoder().decode(checklistCSV([row], ['report'], undefined, checks, {}))
    assert.match(csv, /Repeated address/)
    assert.doesNotMatch(csv, /Absent Pupil|@/)
  }
  row.script.studentCode = ''
  assert.equal(check([own]).problems.length, 1)
  assert.equal(releaseChecks(preset, [row], rows, ['report'], false, [absent]).checks.size, 0)
})

test('Direct retries validate only pending messages and keep conflicts with skipped recipients', () => {
  const { rows, preset } = fixture()
  const chosen = [rows[2], rows[1]]
  const sent = { ref3: 'earlier' }
  rows[1].script.email = 'test@pupils.example.org'
  const errors = messageErrors(preset, chosen, 'Results', 'Hello {{name}} {{field.Private detail}}')
  assert.deepEqual([...errors.keys()], ['ref3'])
  const retry = (resend: boolean) => {
    const { problems } = releaseChecks(preset, chosen, rows, ['report'], true)
    return pendingMessages(chosen, problems, errors, sent, resend)
  }
  assert.deepEqual(retry(false), { live: [rows[1]], skipped: 1, problems: [], liveError: false })
  const all = retry(true)
  assert.deepEqual(all.live, chosen)
  assert.equal(all.liveError, true)
  assert.equal(all.problems[0].row, rows[2])
  rows[2].script.email = rows[1].script.email
  assert.deepEqual(retry(false).problems, [{ row: rows[1], issue: 'Repeated address' }])
  assert.equal(pendingMessages(chosen, [], errors, {}, false).liveError, true)
})

test('Pupil checks and searches recognise canonically equivalent spellings', () => {
  const { rows, preset, plan } = fixture()
  rows[0].script.fields.name = 'Zoë  One'
  rows[1].script.fields.name = ' Zoe\u0308 ONE '
  const { checks } = releaseChecks(preset, rows, rows, ['report'], false)
  assert.equal(checks.get('ref1')?.identity, 'Shared name')
  assert.equal(checks.get('ref2')?.identity, 'Shared name')
  assert.deepEqual(plan({ search: 'zoë one' }).chosen, rows.slice(0, 2))
})

test('A later paper with an unknown message field is caught even when the preview succeeds', () => {
  const { rows, preset } = fixture()
  const failures = messageErrors(preset, rows, 'Results', 'Hello {{name}} {{field.Private detail}}')
  assert.deepEqual([...failures.keys()], ['ref3', 'ref4'])
  assert.equal(messageErrors(preset, rows, 'Results', 'Hello {{name}}').size, 0)
})

test('Private staff checklists reflect packet order, neutralise formulas, and omit unselected documents, marks, recipients and addresses', () => {
  const { rows, preset, plan } = fixture()
  rows[0].student = '=1+1'
  const selected = plan({ order: 'form', omit: new Set(['ref2', 'ref4']) }).chosen
  const { checks } = releaseChecks(preset, selected, rows, ['invitation'], true)
  const text = new TextDecoder().decode(
    checklistCSV(selected, ['invitation'], 'Form', checks, { ref1: 'earlier' })
  )
  assert.doesNotMatch(text, /Ben Two|Al Four|@|Score|Rank|Gold|Certificates|Reports|Marked scripts/)
  const csv = Papa.parse<string[]>(text).data
  assert.deepEqual(csv[0], [
    'Packet',
    'Paper',
    'Form',
    'Pupil',
    'Script ref',
    'Invitations',
    'Total documents',
    'Checks',
    'Already accepted',
    'Checked',
    'Dispatched',
  ])
  assert.deepEqual(csv[1], ['1', 'P2', '7A', 'Amy Three', 'ref3', '1', '1', 'Missing address', 'No', '', ''])
  assert.deepEqual(csv[2], ['2', 'P1', '10A', "'=1+1", 'ref1', '2', '2', 'Fictional address', 'Yes', '', ''])
  const print = new TextDecoder().decode(checklistCSV(selected, ['report'], undefined, new Map()))
  assert.doesNotMatch(print, /Already accepted|Form|address|@/)
  assert.match(print, /Checked,Handed out/)
})

test('Packet and checklist match PDF order, omit pasted addresses and use real acceptance records only', () => {
  const { rows } = fixture()
  const row = rows[0]
  row.student = 'Sara One <sara@example.org>'
  row.script.fields.tutor = 'teacher@example.org'
  row.script.id = 'toString'
  const kinds: Parameters<typeof packetContents>[1] = ['invitation', 'report', 'invitation', 'script']
  assert.equal(packetContents(row, kinds), 'Final · Bonus · Score report · Marked script')
  const text = new TextDecoder().decode(checklistCSV([row], kinds, 'Form', new Map(), {}))
  assert.doesNotMatch(text, /@/)
  assert.match(text, /Sara One/)
  const data = Papa.parse<string[]>(text).data
  assert.deepEqual(data[0].slice(5, 9), ['Invitations', 'Reports', 'Marked scripts', 'Total documents'])
  assert.deepEqual(data[1].slice(5, 9), ['2', '1', '1', '4'])
  assert.equal(data[1][10], 'No')
  assert.deepEqual(pendingMessages([row], [], new Map(), {}, false).live, [row])
})
