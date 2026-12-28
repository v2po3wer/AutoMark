import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import Papa from 'papaparse'
import { createProject, customPreset, rankRule } from '../src/data/presets'
import { rankProject } from '../src/core/scoring'
import { packProject, unpackProject } from '../src/core/archive'
import { mailFor, validMailbox, draft } from '../src/core/mail'
import { directory, recipientMessage } from '../src/delivery/directory'
import { releaseChecks, packets, sections, schoolGroup, checklistCSV } from '../src/delivery/dispatch'
import { assertCurrent, checkAudience, type Campaign } from '../src/delivery/mailRun'
import {
  blocks,
  communicationsSchema,
  emptyCommunications,
  excludeFromMail,
  includeInMail,
  recordCSV,
  recordJob,
  type Job,
} from '../src/delivery/preferences'
import type { Project, Result } from '../src/core/types'

function fixture() {
  const preset = customPreset()
  const paper = preset.papers[0]
  paper.year = '7'
  for (const label of ['Form', 'Class teacher', 'School', 'House', 'Email'])
    paper.fields.push({
      id: label.toLowerCase().replace(' ', ''),
      label,
      role: label === 'Email' ? 'email' : 'other',
      kind: 'text',
      options: [],
      required: false,
    })
  preset.awards.push(rankRule('gold', 'Gold', 1, 1, '#CCAA22'), rankRule('silver', 'Silver', 2, 2, '#AABBCC'))
  const p = createProject(preset)
  p.confirmed = true
  for (const [i, name] of ['Amy West', 'Flo Chase', 'Dee Bonner', 'Bo Avery'].entries()) {
    const code = String(70001 + i),
      email = 'person' + i + '@school.example.org'
    const fields = {
      name,
      form: ['A', 'B', 'A', ''][i],
      classteacher: i === 0 ? 'Lee' : 'Ash',
      school: i === 2 ? 'East' : 'West',
      house: i === 1 ? 'Red' : 'Blue',
      email,
    }
    p.scripts.push({
      manual: true,
      id: 'ref' + i,
      paperId: paper.id,
      status: 'reviewed',
      issues: [],
      source: 'Manual',
      batchId: 'fixture',
      page: i + 1,
      image: '',
      answers: paper.questions.map((_, j) => (j < 20 - i ? 'A' : '')),
      studentCode: code,
      registerName: name,
      fields,
      email,
    })
    p.roster.push({ paperId: paper.id, code, email, name, fields: { ...fields } })
  }
  return p
}
function campaign(p: Project, rows = rankProject(p), generated?: Map<string, string>): Campaign {
  return {
    project: p,
    contacts: directory(p, rows, generated),
    all: rows,
    kinds: ['report'],
    subject: 'Results for {{name}}',
    body: 'Your score was {{score}}.',
  }
}
function order(rows: Result[], order: string, awardOrder?: string[]) {
  return packets(rows, {
    paper: '',
    group: '',
    search: '',
    kinds: ['report'],
    omit: new Set(),
    order,
    awardOrder,
  }).chosen
}

test('Full-register address check catches hidden family, field and held-script matches', () => {
  const p = fixture()
  const first = p.scripts[0]
  for (const side of ['register', 'registerField', 'script', 'scriptField', 'excluded']) {
    const copy = structuredClone(p)
    const other = copy.scripts[3]
    const v = first.email.toUpperCase()
    if (side === 'register') copy.roster[3].email = v
    if (side === 'registerField') copy.roster[3].fields.email = v
    if (side === 'script' || side === 'excluded') other.email = v
    if (side === 'scriptField') other.fields.email = v
    if (side === 'excluded') other.status = 'excluded'
    const rows = rankProject(copy)
    copy.communications = excludeFromMail(emptyCommunications, rows.slice(1))
    const plan = campaign(copy, rows)
    const c = plan.contacts.get(first.id)!
    assert.equal(c.state, 'shared', side)
    assert.equal(c.draftTo, '')
    const msg = recipientMessage(copy, rows[0], plan.contacts, plan.subject, plan.body)
    assert.equal(msg.to, '')
    assert.equal(msg.subject, 'Results for Amy West')
    assert.throws(() => checkAudience(plan, [rows[0]], true))
    assert.doesNotThrow(() => checkAudience(plan, [rows[0]], false))
    const checks = releaseChecks(copy.preset, [rows[0]], rows, plan.kinds, true, copy.roster, plan.contacts)
    assert.equal(checks.problems[0]?.issue, 'Repeated address')
  }
})

test('Address checks respect register and source identity while allowing reviewed generated addresses', () => {
  const p = fixture()
  const rows = rankProject(p)
  const plan = campaign(p, rows)
  assert.ok(
    [...plan.contacts.values()].every((c) => c.state === 'usable' && c.draftTo === c.row.script.email)
  )
  assert.doesNotThrow(() => checkAudience(plan, rows, true))
  assert.throws(() => checkAudience(plan, [rows[0], rows[0]], false))
  assert.throws(() => checkAudience(plan, [{ ...rows[0] }], true))
  assert.throws(() => directory(p, [rows[1], rows[1]]))
  for (const change of ['paper', 'name', 'email', 'retired', 'missingCode', 'field']) {
    const test = structuredClone(p)
    switch (change) {
      case 'paper':
        test.roster[0].paperId = 'other'
        break
      case 'name':
        test.roster[0].name = 'A different name'
        break
      case 'email':
        test.roster[0].email = 'new@school.example.org'
        break
      case 'field':
        test.scripts[0].fields.email = 'new@school.example.org'
        break
      case 'retired':
        test.retiredCodes = [test.scripts[0].studentCode]
        break
      case 'missingCode':
        test.roster.shift()
        break
    }
    const scenario = campaign(test)
    assert.equal(scenario.contacts.get('ref0')!.draftTo, '', change)
    assert.throws(() => checkAudience(scenario, [scenario.all[0]], true))
  }
  const email = p.scripts[0].email
  p.roster[0].email = p.roster[0].fields.email = p.scripts[0].email = p.scripts[0].fields.email = ''
  const generated = { ...rows[0], script: { ...rows[0].script, email } }
  const attempt = campaign(p, [generated], new Map([['ref0', email]]))
  assert.doesNotThrow(() => checkAudience(attempt, [generated], true))
  const stale = campaign(p, [generated])
  assert.throws(() => checkAudience(stale, [generated], false), /match its recipient/)
  const crossed = { ...generated, script: { ...generated.script, fields: rows[1].script.fields } }
  assert.throws(
    () => checkAudience(campaign(p, [crossed], new Map([['ref0', email]])), [crossed], false),
    /match its recipient/
  )
})

test('Unconfirmed, sample, stale, fictional, missing and invalid recipients never enter direct mail', () => {
  const p = fixture()
  assert.doesNotThrow(() => assertCurrent(p, p))
  assert.throws(() => assertCurrent(p, { ...p }), /changed/)
  for (const type of ['unconfirmed', 'sample', 'fictional', 'missing', 'invalid']) {
    const copy = structuredClone(p)
    switch (type) {
      case 'unconfirmed':
        copy.confirmed = false
        break
      case 'sample':
        copy.sample = true
        break
      default:
        copy.scripts[0].email =
          copy.scripts[0].fields.email =
          copy.roster[0].email =
          copy.roster[0].fields.email =
            type === 'fictional'
              ? 'fake@example.invalid'
              : type === 'missing'
                ? ''
                : '.not-valid@school.example.org'
    }
    const plan = campaign(copy)
    const rows = plan.all.slice(0, 1)
    assert.throws(() => checkAudience(plan, rows, true))
    if (type === 'invalid' || type === 'unconfirmed') assert.throws(() => checkAudience(plan, rows, false))
    else assert.doesNotThrow(() => checkAudience(plan, rows, false))
  }
})

test('Saved holds persist across filters, reimport and a project ZIP, released individually', () => {
  const p = fixture()
  const rows = rankProject(p)
  const state = excludeFromMail(emptyCommunications, [rows[0], rows[0]])
  assert.equal(excludeFromMail(state, [rows[0]]).exclusions.length, 1)
  assert.equal(blocks(state.exclusions)({ ...rows[0], script: { ...rows[0].script, id: 'newscript' } }), true)
  assert.equal(blocks(state.exclusions)(rows[1]), false)
  p.communications = { ...state, template: { subject: 'Hello {{name}}', body: 'Score {{score}}' } }
  const plan = campaign(p, rows)
  assert.throws(() => checkAudience(plan, [rows[0]], false), /excluded/)
  assert.equal(plan.contacts.get('ref0')!.draftTo, '')
  const restored = unpackProject(packProject(p))
  assert.deepEqual(restored.communications, p.communications)
  assert.equal(includeInMail(restored.communications!, 'ref0').exclusions.length, 0)
  assert.equal(state.exclusions.length, 1)
  for (const bad of [
    { ...state, secret: 'must-not-be-saved' },
    { ...state, exclusions: [{ script: '__proto__' }] },
    { ...state, exclusions: [{ script: 'x', code: '1000000' }] },
    { ...state, exclusions: [{ script: 'x' }, { script: 'x' }] },
    { ...state, template: { subject: 'sample', body: 'x'.repeat(5001) } },
  ])
    assert.equal(communicationsSchema.safeParse(bad).success, false)
})

test('Preparation records retain whole lists only and separate saved output from server acceptance', () => {
  const ids = Array.from({ length: 20000 }, (_, i) => 'id' + i)
  const job: Job = {
    kind: 'drafts',
    count: ids.length,
    ids,
    documents: 30000,
    bytes: 240000,
    at: '2026-01-01T00:00:00.000Z',
  }
  const state = recordJob(recordJob(recordJob(emptyCommunications, job), job), job)
  assert.deepEqual(
    state.jobs.map((j) => j.ids?.length),
    [20000, 20000, undefined]
  )
  assert.throws(() => recordJob(emptyCommunications, { ...job, ids: ['a', 'a'], count: 2 }))
  assert.throws(() => recordJob(emptyCommunications, { ...job, ids: ['a'], count: 2 }))
  const p = fixture()
  p.communications = recordJob(emptyCommunications, { ...job, ids: ['ref0', 'ref1'], count: 2 })
  p.sent = { ref1: '2026-01-02T00:00:00.000Z' }
  const data = new TextDecoder().decode(recordCSV(p))
  assert.doesNotMatch(data, /@|Amy West|70001|password/i)
  const lines = Papa.parse<string[]>(data, { skipEmptyLines: true }).data
  assert.deepEqual(
    lines.slice(1).map((r) => r.at(-1)),
    ['Prepared only', 'Prepared only', 'Accepted by server']
  )
  assert.deepEqual(
    lines.slice(1).map((r) => r.at(-2)),
    ['ref0', 'ref1', 'ref1']
  )
})

test('Packet sorting handles year, tutor, school, house, handout order and safe staff labels', () => {
  const p = fixture()
  const rows = rankProject(p)
  const ids = (kind: string, awards?: string[]) => order(rows, kind, awards).map((r) => r.script.id)
  assert.deepEqual(ids('year-form'), ['ref2', 'ref0', 'ref1', 'ref3'])
  assert.deepEqual(ids('teacher-class'), ['ref2', 'ref1', 'ref3', 'ref0'])
  assert.deepEqual(ids('school-year'), ['ref2', 'ref3', 'ref1', 'ref0'])
  assert.deepEqual(ids('house-award'), ['ref0', 'ref2', 'ref3', 'ref1'])
  assert.deepEqual(ids('presentation', ['silver', 'gold']), ['ref1', 'ref0', 'ref2', 'ref3'])
  assert.deepEqual(ids('surname'), ['ref3', 'ref2', 'ref1', 'ref0'])
  assert.equal(schoolGroup(rows[3], 'year-form'), 'Year 7 / Unassigned')
  assert.deepEqual(
    sections(order(rows, 'year-form'), 'year-form').map((g) => [g.label, g.start, g.count]),
    [
      ['Year 7 / A', 0, 2],
      ['Year 7 / B', 2, 1],
      ['Year 7 / Unassigned', 3, 1],
    ]
  )
  assert.deepEqual(
    rows.map((r) => r.script.id),
    ['ref0', 'ref1', 'ref2', 'ref3']
  )
  p.preset.papers[0].fields.push({
    id: 'class',
    label: 'Class',
    role: 'other',
    kind: 'text',
    options: [],
    required: false,
  })
  p.scripts[0].fields.class = '10S'
  assert.equal(schoolGroup(rows[0], 'teacher-class'), 'Lee / 10S')
  assert.equal(schoolGroup(rows[0], 'year-form'), 'Year 7 / A')
  p.scripts[0].fields.classteacher = 'teacher@school.example.org'
  assert.doesNotMatch(sections([rows[0]], 'teacher-class')[0].label, /@/)
  assert.doesNotMatch(
    new TextDecoder().decode(checklistCSV(rows, ['report'], 'teacher-class', new Map())),
    /@|Gold|Silver/
  )
})

test('Mail merge and draft reject malformed addresses, templates, file names and control characters', () => {
  const p = fixture()
  const r = rankProject(p)[0]
  for (const addr of [
    '.start@x.org',
    'end.@x.org',
    'a@-abc.org',
    'a@x-.org',
    'a@x.org\r\nTo: another@example.org',
    'a'.repeat(65) + '@x.org',
    'a@' + 'b'.repeat(64) + '.org',
  ])
    assert.equal(validMailbox(addr), false)
  for (const subject of ['Wrong {{bad}}', 'Bad {{name}', 'Hi\nCc', '{{name}}\tfoo', '{name}'])
    assert.throws(() => mailFor(p.preset, r, subject, 'Body'))
  assert.throws(() => mailFor(p.preset, r, 'Results', 'Message\x00hidden'))
  const message = mailFor(p.preset, r, 'Hello {{name}}', 'Score {{score}}')
  const pdf = new TextEncoder().encode('%PDF-test')
  assert.throws(() => draft('', { ...message, pdf, text: 'Hello\x08there' }))
  assert.doesNotThrow(() => draft('', { ...message, pdf, text: 'Hello\r\nthere\t!' }))
  for (const filename of ['..\\wrong.pdf', 'x\r\nCc.pdf', 'file.pdf.exe', 'bad:fork.pdf'])
    assert.throws(() => draft('', { ...message, pdf, filename }))
  assert.throws(() => draft('', { ...message, pdf: pdf.subarray(1) }))
})

test('Transport stubs reject ambiguous results and never disclose the raw server reply', async () => {
  const { smtp } = createRequire(import.meta.url)('../desktop/mail.cjs')
  const settings = {
    host: 'mock.school.example.org',
    port: 587,
    auth: 'relay',
    secure: false,
    from: 'office@school.example.org',
  }
  const item = {
    to: 'pupil@school.example.org',
    filename: 'report.pdf',
    subject: 'Results',
    text: 'Test',
    pdf: new TextEncoder().encode('%PDF-test'),
  }
  let closed = 0
  const mock = (result: unknown) => () => ({
    sendMail: async () => result,
    close: () => {
      closed++
    },
  })
  for (const result of [
    { accepted: [item.to], pending: [item.to] },
    { accepted: [item.to], rejected: ['other@school.example.org'] },
    { accepted: [item.to, item.to] },
    { accepted: [] },
    { accepted: ['other@school.example.org'] },
    { accepted: [undefined] },
    {},
  ])
    await assert.rejects(() => smtp(settings, item, mock(result)), /SMTP operation failed/)
  assert.equal(closed, 7)
  const fail = () => ({
    sendMail: async () => {
      throw Object.assign(new Error('private response: pupil@school.example.org'), { responseCode: 503 })
    },
    close: () => {
      closed++
    },
  })
  await assert.rejects(
    () => smtp(settings, item, fail),
    (e: Error) => !e.message.includes('@') && e.message.includes('503')
  )
  assert.equal(closed, 8)
})

test('The visual message editor preserves whitespace and line breaks while paragraphs change order', async () => {
  const { joinParagraphs, splitParagraphs, moveParagraph } = await import('../src/delivery/paragraphs')
  for (const raw of [
    '',
    'Hello',
    'One\nTwo\n\nThree',
    'One\r\n\r\nTwo\r\n \r\nThree\r\n\r\n',
    '\n\n\n',
    '  Hello {{name}}\n\n\n\nRegards ',
  ]) {
    const parts = splitParagraphs(raw)
    assert.equal(joinParagraphs(parts), raw)
    if (parts.length > 1) {
      const changed = moveParagraph(parts, 1, -1)
      assert.equal(changed[0].text, parts[1].text)
      assert.equal(joinParagraphs(moveParagraph(changed, 0, 1)), raw)
      assert.equal(joinParagraphs(parts), raw)
    }
    assert.equal(moveParagraph(parts, 0, -1), parts)
  }
})
