import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createProject, customPreset, rankRule } from '../src/data/presets'
import { rankProject } from '../src/core/scoring'
import type { Script } from '../src/core/types'
import { packPreset, unpackPreset, packProject, unpackProject } from '../src/core/archive'
import { renderBundle } from '../src/print'
import { readPackets } from '../src/delivery/provenance'
import {
  designSchema,
  keepDesign,
  kinds,
  packDesign,
  pageMM,
  position,
  rotateLayout,
  selectDesign,
  studioSchema,
  unpackDesign,
  type Layout,
  type StudioKind,
} from '../src/studio/model'
import { starter, words } from '../src/studio/templates'
import {
  dataFor,
  examples,
  initialSelection,
  manifestCSV,
  resultRow,
  shown,
  type DataSet,
} from '../src/studio/records'
import { fitText, inspect } from '../src/studio/fit'
import { plansFor, preflight, previewBytes, printJob, studioFile, studioPDF } from '../src/studio/printing'
import { buildShow, privateStart } from '../src/studio/presentation'

function fixture(n = 4) {
  const preset = customPreset()
  preset.name = 'Autumn science'
  preset.season = '2027'
  preset.organisation = 'Example school'
  preset.designs.certificate.date = '15 May'
  Object.assign(preset.designs.invitation.event, {
    date: '5 June',
    time: '10 am',
    venue: 'Assembly Hall',
    replyBy: '1 June',
    replyTo: 'the organiser',
  })
  preset.awards = [rankRule('gold', 'Gold', 1, 1, '#905F20'), rankRule('silver', 'Silver', 2, 3, '#235061')]
  preset.rounds = [
    rankRule('final', 'Final', 1, 2, '#004845'),
    rankRule('bonus', 'Challenge', 1, 1, '#462160'),
  ]
  const project = createProject(preset)
  project.confirmed = true
  const paper = preset.papers[0]
  paper.year = '7'
  paper.fields.push({ id: 'team', label: 'Team', role: 'other', kind: 'text', options: [], required: false })
  paper.questions = [
    { mode: 'one', correct: 'B', right: 2, wrong: 0, blank: 0 },
    {
      mode: 'integer',
      integerDigits: 4,
      integerSigned: true,
      correct: '-702',
      right: 3,
      wrong: -1,
      blank: 0,
    },
    { mode: 'written', correct: '', right: 4.5, wrong: 0, blank: 0 },
    { mode: 'written', correct: '', right: 3, wrong: 0, blank: 0 },
    { mode: 'written', correct: '', right: 2, wrong: 0, blank: 0 },
  ]
  for (let i = 0; i < n; i++) {
    const name = ['Alex Morgan', 'Jo Taylor', 'Zara Jones', 'Alia James'][i] ?? 'Science entrant ' + (i + 1)
    const code = String(3000 + i)
    const fields = { name, team: i % 2 ? 'Orange' : 'Blue' }
    const s: Script = {
      id: 'record' + i,
      paperId: paper.id,
      page: i + 1,
      source: 'Trial',
      studentCode: code,
      batchId: 'entries',
      fields,
      image: '',
      manual: true,
      answers: ['B', '-702', String(Math.max(0, 3.25 - i)), '0', ''],
      email: 'private' + i + '@example.invalid',
      status: 'reviewed',
      issues: [],
    }
    project.scripts.push(s)
    project.roster.push({ name, code, paperId: paper.id, email: s.email, fields })
  }
  return { project, preset, paper, results: rankProject(project) }
}

async function pages(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  try {
    const out: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n)
      const v = p.getViewport({ scale: 1 })
      const content = await p.getTextContent()
      const text: string[] = []
      for (const item of content.items)
        if ('str' in item) {
          text.push(item.str)
          if (item.str.trim()) {
            const [, , , , x, y] = item.transform
            assert.ok(
              x >= -1 && x + item.width <= v.width + 1 && y >= 0 && y <= v.height,
              'Off-page text ' + item.str
            )
          }
        }
      out.push(text.join(' ').replace(/\s+/g, ' ').trim())
    }
    return out
  } finally {
    await pdf.destroy()
  }
}

test('every starter fits, previews and produces an A4 PDF without dangling fields or contacts', async () => {
  const { preset } = fixture()
  for (const t of [
    ...(Object.keys(kinds) as StudioKind[]).map((kind) => starter(kind)),
    starter('certificate', true),
  ]) {
    designSchema.parse(t)
    const packet = examples(preset, t.kind)
    const data: DataSet = { roster: false, packets: [packet], count: packet.rows.length, messages: [] }
    const print = plansFor(preset, t, data, false)
    const checks = await preflight(preset, t, print)
    assert.equal(checks.errors, 0, t.kind + ' · ' + JSON.stringify(checks.issues))
    assert.equal(checks.warnings, 0, t.kind + ' · ' + JSON.stringify(checks.issues))
    const [text] = await pages(await studioPDF(preset, t, print.slice(0, 1)))
    assert.match(text, /Autumn science/)
    assert.doesNotMatch(text, /\{\{|example.invalid|PROVISIONAL/)
    assert.equal(checks.total, print.length)
  }
})

test('private templates validate structure, geometry and images and survive setup and project archives', () => {
  const { preset, project, paper } = fixture()
  const t = starter('certificate')
  t.use = { paperId: paper.id, ruleId: 'gold' }
  t.blocks.push({
    type: 'image',
    x: 25,
    y: 34,
    w: 20,
    h: 20,
    colour: 'ink',
    data: createCanvas(8, 10).toDataURL('image/png'),
  })
  preset.designs.studio = keepDesign(undefined, t)
  const setup = unpackPreset(packPreset(preset))
  assert.equal(setup.designs.studio?.templates[0].use?.paperId, paper.id)
  const copy = unpackProject(packProject(project))
  assert.equal(copy.preset.designs.studio?.templates[0].title, 'Certificate')
  const bytes = packDesign(t)
  const text = new TextDecoder().decode(bytes)
  assert.doesNotMatch(text, /Alex Morgan|example.invalid|record0|paperId|ruleId/)
  const reusable = unpackDesign(bytes)
  assert.notEqual(t.id, reusable.id)
  assert.equal(reusable.use, undefined)
  assert.deepEqual(reusable.blocks, t.blocks)
  const data = JSON.parse(text)
  data.layout.use = { ruleId: 'silver' }
  assert.equal(unpackDesign(new TextEncoder().encode(JSON.stringify(data))).use, undefined)
  data.layout.blocks[0].x = -1
  assert.throws(() => unpackDesign(new TextEncoder().encode(JSON.stringify(data))), /damaged/)
  assert.throws(() => unpackDesign(new Uint8Array(10_000_001)), /10 MB/)
  assert.equal(
    designSchema.safeParse({
      ...t,
      blocks: [{ ...t.blocks.at(-1), data: 'https://example.invalid/image.png' }],
    }).success,
    false
  )
  assert.equal(designSchema.safeParse({ ...t, blocks: [] }).success, false)
  assert.equal(designSchema.safeParse({ ...t, blocks: starter('seating').blocks }).success, false)
  assert.equal(designSchema.safeParse({ ...t, kind: 'report' }).success, false)
  assert.equal(studioSchema.safeParse({ templates: [t, t] }).success, false)
  assert.doesNotMatch(studioFile({ ...t, title: 'A/B:*?<>\\' }, '', 'pdf'), /[\\/:*?<>]/)
})

test('scope resolution is deterministic and replacing a rule keeps the old design reusable', () => {
  const make = (use: Layout['use']) => ({ ...starter('certificate'), use })
  const a = make({}),
    b = make({ paperId: 'p' }),
    c = make({ ruleId: 'gold' }),
    d = make({ paperId: 'p', ruleId: 'gold' })
  let book = keepDesign(undefined, a)
  for (const t of [d, c, b]) book = keepDesign(book, t)
  assert.equal(selectDesign(book, 'certificate', 'p', 'gold')?.id, d.id)
  assert.equal(selectDesign(book, 'certificate', 'p', 'other')?.id, b.id)
  assert.equal(selectDesign(book, 'certificate', 'other', 'gold')?.id, c.id)
  assert.equal(selectDesign(book, 'certificate', 'other')?.id, a.id)
  assert.equal(selectDesign(book, 'invitation', 'p', 'gold'), undefined)
  const replacement = make({ ruleId: 'gold' })
  book = keepDesign(book, replacement)
  assert.equal(book.templates.length, 5)
  assert.equal(book.templates.find((t) => t.id === c.id)?.use, undefined)
  assert.equal(selectDesign(book, 'certificate', 'q', 'gold')?.id, replacement.id)
})

test('all stages of editing respect the page and minimum dimensions of the table', () => {
  for (const kind of Object.keys(kinds) as StudioKind[]) {
    const t = starter(kind)
    const rotated = rotateLayout(t)
    assert.equal(rotated.landscape, kind === 'labels' ? false : !t.landscape)
    designSchema.parse(rotated)
    for (const block of rotated.blocks) {
      const b = position(rotated, block, { x: 900, y: -9, w: 500, h: 0 }, true)
      assert.equal(b.x, 0)
      assert.equal(b.y, 0)
      assert.equal(b.w, pageMM(rotated.kind, rotated.landscape).w)
      assert.equal(b.h, b.type === 'table' ? 2 * b.rowHeight : 1)
    }
  }
  assert.equal(position(starter('report'), words('x', 5, 5, 8, 5, 13), { x: 9.9 }, true).x, 10)
})

test('merge fields are single-pass, conditions are evaluated for each recipient and malformed content is blocked', async () => {
  const { preset, project, results } = fixture()
  const t = starter('report')
  const b = words('{{field.Team}} · Award note', 17, 252, 176, 12, 12)
  b.when = { token: 'award', op: 'is', value: '  GOLD ' }
  t.blocks.push(b)
  const job = await printJob(preset, t)
  const row = resultRow(preset, results[0])
  assert.equal(shown(b, row.values), true)
  assert.equal(shown(b, resultRow(preset, results[1]).values), false)
  assert.equal(
    inspect(job, t, row).problems.some((v) => v.stop),
    false
  )
  const text = fitText(job, 'First name with several middle names', 'serifBold', 56, 130, 50)
  assert.ok(text.fits && text.size < 56 && text.size >= 7 && text.lines.length > 1)
  const impossible = fitText(job, 'X'.repeat(500), 'serif', 17, 22, 10)
  assert.equal(impossible.fits, false)
  results[0].script.fields.team = '{{code}}'
  const print = plansFor(preset, t, dataFor(t, project, results, initialSelection(t.kind, project)), false)
  const [first, next] = await pages(await studioPDF(preset, t, print))
  assert.match(first, /\{\{code\}\} · Award note/)
  assert.doesNotMatch(first, /3000|example.invalid|Jo Taylor/)
  assert.doesNotMatch(next, /Award note|Alex Morgan/)
  for (const copy of ['{{unknown}}', '{{code', 'X'.repeat(600)]) {
    const bad = { ...t, blocks: [...t.blocks, words(copy, 17, 262, 30, 8, 11)] }
    assert.ok((await preflight(preset, bad, print)).errors > 0)
    await assert.rejects(studioPDF(preset, bad, print))
  }
  const missing = { ...t, blocks: [words('Hello', 10, 10, 40, 30, 11)] }
  assert.ok(inspect(job, missing, row).problems.some((v) => v.stop && v.message.includes('Full name')))
  const anonymous = { ...row, missingName: true }
  assert.ok(inspect(job, t, anonymous).problems.some((v) => v.stop && v.message.includes('recorded name')))
  const { bytes } = await previewBytes(preset, t, print[0], false, 'PROVISIONAL')
  assert.match((await pages(bytes))[0], /PROVISIONAL/)
})

test('eligibility, invitations and packet ordering use the current project and never print fictional rows', async () => {
  const { project, preset, results } = fixture()
  const cert = starter('certificate')
  const initial = initialSelection(cert.kind, project)
  assert.equal(dataFor(cert, project, results, initial).count, 3)
  assert.equal(dataFor(cert, project, results, { ...initial, rule: 'silver' }).count, 2)
  assert.equal(dataFor(cert, project, [], initial).count, 0)
  const iv = starter('invitation')
  const data = dataFor(iv, project, results, { ...initial, group: 'round', dividers: true })
  assert.equal(data.count, 3)
  const print = plansFor(preset, iv, data, true)
  assert.equal(print.length, 5)
  const goal = [0, 0]
  const report = await preflight(preset, iv, print, (n, max) => {
    goal[0] = n
    goal[1] = max
  })
  assert.deepEqual(goal, [5, 5])
  assert.equal(report.errors, 0)
  assert.equal(report.smallest.length, 3)
  const text = await pages(await studioPDF(preset, iv, print))
  assert.match(text[0], /DISTRIBUTION PACKET.*Challenge.*1 entry/)
  assert.match(text[1], /Alex Morgan.*Challenge.*5 June.*Assembly Hall/)
  assert.match(text[2], /Final.*2 entries/)
  assert.match(text[3], /Alex Morgan.*Final/)
  assert.match(text[4], /Jo Taylor.*Final/)
  assert.ok((await preflight(preset, iv, [print[1], print[1]])).errors > 0)
  await assert.rejects(studioPDF(preset, iv, []), /recipient/)
})

test('register labels paginate in 14s, ordered packets start new pages and private checklists are formula-safe', async () => {
  const { project, preset, results } = fixture(31)
  const t = starter('labels')
  const initial = initialSelection(t.kind, project)
  const everyone = dataFor(t, project, results, { ...initial, order: 'code' })
  const labels = plansFor(preset, t, everyone, false)
  assert.deepEqual(
    labels.map((p) => p.panels.length),
    [14, 14, 3]
  )
  const text = await pages(await studioPDF(preset, t, labels))
  assert.match(text[0], /Alex Morgan.*Science entrant 14/)
  assert.doesNotMatch(text[0], /Science entrant 15|example.invalid|Gold|Silver/)
  assert.match(text[1], /Science entrant 15/)
  assert.match(text[2], /Science entrant 31/)
  const sorted = dataFor(t, project, results, { ...initial, group: 'year.field.Team', order: 'code' })
  assert.deepEqual(
    sorted.packets.map((v) => [v.group, v.rows.length]),
    [
      ['Year 7 · Blue', 16],
      ['Year 7 · Orange', 15],
    ]
  )
  assert.deepEqual(
    plansFor(preset, t, sorted, false).map((v) => v.panels.length),
    [14, 2, 14, 1]
  )
  const register = starter('register')
  const lists = plansFor(preset, register, everyone, false)
  assert.deepEqual(
    lists.map((x) => x.panels[0].table?.length),
    [15, 15, 1]
  )
  const check = await preflight(preset, register, lists)
  assert.equal(check.errors, 0)
  assert.match(
    (await pages(await studioPDF(preset, register, lists)))[2],
    /31 Science entrant 31|Science entrant 31/
  )
  project.roster[0].name = '=1+1'
  const risky = dataFor(t, project, results, { ...initial, order: 'code' })
  const csv = new TextDecoder().decode(manifestCSV(risky, t.kind))
  assert.match(csv, /'=1\+1/)
  assert.doesNotMatch(csv, /example.invalid|Gold/)
})

test('mixed paper reports, transcripts and scoped designs preserve recipient ownership and distinguish written marks', async () => {
  const { project, preset, results } = fixture()
  const row = results[0]
  assert.equal(row.score, 8.25)
  const original = await pages(await renderBundle(preset, [row], results, ['report', 'script']))
  for (const text of original) {
    assert.match(text, /-702/)
    assert.match(text, /3.25 Max 4.5.*Partial/)
    assert.match(text, /0 Max 3.*Wrong/)
    assert.match(text, /Max 2.*Blank/)
  }
  const report = { ...starter('report'), use: {} }
  const cert = { ...starter('certificate'), use: { ruleId: 'gold' } }
  const iv = { ...starter('invitation'), use: { ruleId: 'bonus' } }
  preset.designs.studio = { templates: [report, cert, iv] }
  const ids = project.scripts.slice(0, 2).map((r) => r.id)
  const bundle = await renderBundle(preset, results.slice(0, 2), results, [
    'report',
    'certificate',
    'invitation',
  ])
  const check = await readPackets(bundle, ids)
  assert.deepEqual(check.starts, [0, 4])
  assert.equal(check.pages, 7)
  await assert.rejects(readPackets(bundle, ids.toReversed()))
  const text = await pages(bundle)
  assert.match(text[0], /Your result.*8.25 \/ 14.5/)
  assert.match(text[1], /Certificate of achievement.*Alex Morgan.*Gold/)
  assert.ok(text.slice(2, 4).some((v) => v.includes('You are invited') && v.includes('Challenge')))
  assert.match(text[4], /Jo Taylor/)
  assert.doesNotMatch(text.slice(0, 4).join(' '), /Jo Taylor|example.invalid/)
  assert.doesNotMatch(text.slice(4).join(' '), /Alex Morgan|example.invalid/)
})

test('presentation starts anonymous, hides small-group scores and requires confirmed results', () => {
  const { project, results } = fixture()
  const privateShow = buildShow(project, results, privateStart)
  assert.equal(privateShow.named, 0)
  assert.doesNotMatch(
    JSON.stringify(privateShow),
    /Alex Morgan|Jo Taylor|3000|example.invalid|-702|Mean score|8.25/
  )
  const publicShow = buildShow(project, results, { ...privateStart, names: true })
  assert.equal(publicShow.named, 3)
  assert.match(JSON.stringify(publicShow), /Alex Morgan/)
  assert.doesNotMatch(JSON.stringify(publicShow), /3000|example.invalid|-702|8.25/)
  results[0].script.fields.name = 'private@example.invalid'
  assert.equal(buildShow(project, results, { ...privateStart, names: true }).named, 2)
  project.confirmed = false
  assert.equal(buildShow(project, results, { ...privateStart, names: true }).slides.length, 0)
})
