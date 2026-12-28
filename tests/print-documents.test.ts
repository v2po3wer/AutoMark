import { fixturePreset } from './fixture'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas } from '@napi-rs/canvas'
import { customPreset, rankRule } from '../src/data/presets'
import type { Paper, Script } from '../src/core/types'
import { rankProject, standardScoring } from '../src/core/scoring'
import {
  designsSchema,
  eventFor,
  findTemplate,
  getPrintWarnings,
  merge,
  mergeValues,
  showChart,
} from '../src/print/design'
import type { Template } from '../src/print/design'
import { histogram, printOutcome } from '../src/print/results'
import { renderBundle } from '../src/print'

function pupil(paper: Paper, id: number, scoreCount: number): Script {
  return {
    id: 'record' + id,
    paperId: paper.id,
    page: id + 1,
    source: 'Exam',
    studentCode: String(3000 + id),
    batchId: 'trial',
    fields: { name: 'Léa D’Arcy ' + id, form: 'B', set: 'G2', house: 'Blue' },
    image: '',
    answers: paper.questions.map((q, i) => (i < scoreCount ? q.correct : '')),
    email: 'sample@example.invalid',
    status: 'reviewed',
    issues: [],
  }
}

async function pages(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  try {
    const out = []
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n)
      const v = p.getViewport({ scale: 1 })
      const parts = await p.getTextContent()
      const text = parts.items
        .map((x) => ('str' in x ? x.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
      for (const item of parts.items)
        if ('str' in item && item.str.trim()) {
          const [, , , , x, y] = item.transform
          assert.ok(
            x >= -1 && x + item.width <= v.width + 1 && y >= 0 && y <= v.height,
            'Text outside page ' + n + ' · ' + item.str
          )
        }
      out.push({ text, landscape: v.width > v.height })
    }
    return out
  } finally {
    await doc.destroy()
  }
}

test('Sample quiz prints only earned documents, never another pupil’s details, and the graph is paper-specific', async () => {
  const preset = fixturePreset()
  const [y7, y8] = preset.papers
  const scripts = Array.from({ length: 50 }, (_, i) => pupil(y7, i, 25 - Math.floor(i / 2)))
  scripts.push(pupil(y8, 100, 25))
  const scores = rankProject({ preset, scripts })
  const first = scores.find((s) => s.script.id === 'record0')!
  const last = scores.find((s) => s.script.id === 'record49')!
  assert.equal(first.rank, 1)
  assert.equal(last.rank, 49)
  assert.equal(first.score, 125)
  assert.equal(
    histogram(first, scores).bins.reduce((s, n) => s + n, 0),
    50
  )
  assert.ok(showChart({ ...first, rank: 13 }, 25))
  assert.ok(!showChart({ ...first, rank: 14 }, 25))
  assert.ok(!showChart(first, 0))
  assert.ok(showChart(last, 100))
  const out = await pages(
    await renderBundle(preset, [first, last], scores, ['report', 'certificate', 'invitation', 'certificate'])
  )
  assert.deepEqual(
    out.map((p) => p.landscape),
    [false, true, false, false, true]
  )
  assert.match(out[0].text, /Year 7 · Form B · House Blue/)
  assert.match(out[0].text, /Year 7 scores/)
  assert.match(out[0].text, /125 \/ 125/)
  assert.match(out[0].text, /1 of 50/)
  assert.match(out[1].text, /Champion · Year 7/)
  assert.match(out[2].text, /QUIZ FINAL SPRING/)
  assert.match(out[2].text, /Event organiser/)
  assert.doesNotMatch(out[3].text, /Year 7 scores/)
  assert.match(out[4].text, /Silver Award in Year 7/)
  for (const [i, page] of out.entries()) {
    assert.match(page.text, i < 3 ? /Léa D’Arcy 0/ : /Léa D’Arcy 49/)
    assert.doesNotMatch(page.text, /example.invalid|Léa D’Arcy 100|\{\{/)
  }
  await assert.rejects(renderBundle(preset, [last], scores, ['invitation']), /matching document/)
  await assert.rejects(renderBundle(preset, [first], scores, ['script']), /scan.*missing/)
})

test('Finalisation, partial credit and void markings appear with the scanned script and answers', async () => {
  const preset = fixturePreset()
  const p = preset.papers[0]
  p.scoring = {
    ...standardScoring,
    start: 15,
    best: 20,
    scale: 1.75,
    rounding: 'nearest',
    step: 1,
    ceiling: 180,
  }
  p.questions[0].voided = 'drop'
  p.questions[1].voided = 'credit'
  p.questions[2] = { ...p.questions[2], mode: 'all', correct: 'AC', partial: 'balanced' }
  const script = pupil(p, 1, 25)
  script.answers[2] = 'C'
  script.image = createCanvas(8, 12).toDataURL('image/jpeg')
  const rows = rankProject({ preset, scripts: [script] })
  const [row] = rows
  assert.deepEqual(
    [0, 1, 2].map((i) => printOutcome(row, i)),
    ['Dropped', 'Credit', 'Partial']
  )
  assert.equal(row.score, 180)
  const out = await pages(await renderBundle(preset, rows, rows, ['report', 'script']))
  assert.equal(out.length, 3)
  for (const page of [out[0], out[2]]) {
    assert.match(page.text, /Starting points \+15/)
    assert.match(page.text, /Best 20 questions/)
    assert.match(page.text, /Final score 180/)
    assert.match(page.text, /Dropped/)
    assert.match(page.text, /Partial/)
    assert.match(page.text, /Credit/)
  }
  assert.match(out[1].text, /MARKED SCRIPT/)
})

test('A negative maximum, zero-change best N and shared places after a tie-break remain clear', async () => {
  const preset = customPreset()
  preset.ties = 'all'
  preset.tieBreaks = [{ kind: 'highest', from: 1, to: 4 }]
  const paper = preset.papers[0]
  paper.questions.length = 4
  paper.scoring = { ...standardScoring, start: -2.25, best: 2 }
  const scripts = [pupil(paper, 1, 1), pupil(paper, 2, 1), pupil(paper, 3, 1)]
  const name =
    'Alexandra Madeleine Evangeline Clarissa Victoria Francesca Maria-Louise Henrietta Charlotte Delacroix-Worthington'
  scripts[0].fields.name = name
  scripts[0].answers.reverse()
  const rows = rankProject({ preset, scripts })
  const out = await pages(await renderBundle(preset, rows.slice(0, 2), rows, ['report']))
  assert.ok(out[0].text.includes(name))
  assert.match(out[0].text, /RANK \(TIE-BREAK\) 1 of 3/)
  assert.match(out[1].text, /SHARED RANK 2 of 3/)
  for (const page of out) {
    assert.match(page.text, /SCORE · MAX -0\.25 -1\.25/)
    assert.match(page.text, /Best 2 questions count/)
    assert.match(page.text, /Starting points −2\.25 · Final score -1\.25/)
  }
})

test('Long field lists continue on another page without displacing the chart or footer', async () => {
  const preset = customPreset()
  const paper = preset.papers[0]
  const script = pupil(paper, 1, 15)
  for (let i = 1; i <= 11; i++) {
    const id = 'field' + i
    const label = 'Mathematics challenge registration and school location group ' + i
    const value = 'Regional mathematics competition venue and session number ' + i
    paper.fields.push({ id, label, kind: 'choice', options: [value, 'Other'], role: 'other', required: true })
    script.fields[id] = value
  }
  const rows = rankProject({ preset, scripts: [script] })
  const out = await pages(await renderBundle(preset, rows, rows, ['report']))
  assert.equal(out.length, 2)
  assert.match(out[0].text, /Paper 1 scores/)
  assert.match(out[0].text, /Page 1 of 2/)
  assert.match(out[1].text, /Pupil details/)
  assert.ok(out[1].text.includes(script.fields.field11))
})

test('A 100-question paper retains every answer and gives one page per invitation', async () => {
  const preset = customPreset()
  const p = preset.papers[0]
  p.options = 10
  p.questions = Array.from({ length: 100 }, (_, i) => ({
    right: 2,
    wrong: -1,
    blank: 0,
    correct: i % 2 ? 'ABCDEFGHIJ' : 'ACD',
    mode: i % 2 ? 'all' : 'one',
  }))
  const s = pupil(p, 5, 100)
  s.answers = p.questions.map((q) => (q.mode === 'one' ? 'C' : q.correct))
  preset.rounds = [
    rankRule('final', 'Final', 1, 5, '#77AB93'),
    rankRule('event', 'Showcase', 1, 10, '#666666'),
  ]
  preset.designs.invitation.overrides = [
    { scope: 'event', event: { ...preset.designs.invitation.event, venue: 'Library' } },
  ]
  const rows = rankProject({ preset, scripts: [s] })
  const out = await pages(await renderBundle(preset, rows, rows, ['report', 'invitation']))
  assert.equal(out.length, 4)
  assert.equal(
    (
      out
        .slice(0, 2)
        .map((p) => p.text)
        .join(' ')
        .match(/Correct/g) ?? []
    ).length,
    100
  )
  assert.match(out[1].text, /100 ABCDEFGHIJ ABCDEFGHIJ/)
  assert.match(out[2].text, /FINAL/)
  assert.doesNotMatch(out[2].text, /Library/)
  assert.match(out[3].text, /SHOWCASE/)
  assert.match(out[3].text, /Library/)
})

test('Uploaded layouts retain their own paper, round and rule, with no recursive substitution', async () => {
  const preset = fixturePreset()
  const d = preset.designs
  const bg = createCanvas(30, 20).toDataURL('image/png')
  const template: Template = {
    kind: 'certificate',
    scope: '',
    filename: 'design.png',
    image: bg,
    landscape: true,
    layers: [
      {
        align: 'center',
        colour: '#114455',
        font: 'italic',
        x: 10,
        y: 46,
        width: 80,
        size: 24,
        text: '{{name}} · {{year}} · {{field.House}} · {{award}} · {{score}} / {{maximum}}',
      },
    ],
  }
  d.templates = [
    template,
    { ...template, scope: 'first', filename: 'first.png' },
    { ...template, scope: 'first', paperId: 'p8', filename: 'p8-first.png', landscape: false },
  ]
  d.invitation.overrides = [
    {
      scope: 'final',
      paperId: 'p8',
      event: { ...d.invitation.event, date: 'Sample date', time: '2 pm', venue: 'Hall', replyBy: 'Friday' },
    },
  ]
  assert.deepEqual(designsSchema.parse(d), d)
  assert.equal(findTemplate(d, 'certificate', 'first', 'p7')?.filename, 'first.png')
  assert.equal(findTemplate(d, 'certificate', 'first', 'p8')?.filename, 'p8-first.png')
  assert.equal(findTemplate(d, 'certificate', 'silver', 'p8')?.filename, 'design.png')
  assert.equal(eventFor(d, 'final', 'p8').venue, 'Hall')
  assert.equal(eventFor(d, 'final', 'p9').venue, '')
  const rows = rankProject({ preset, scripts: [pupil(preset.papers[1], 1, 25)] })
  assert.deepEqual(getPrintWarnings(preset, ['invitation'], rows), [])
  assert.match(getPrintWarnings(preset, ['invitation'])[0], /P7, P9/)
  const values = mergeValues(preset, rows[0])
  assert.equal(merge('{{name}} {{toString}}', { ...values, name: '{{score}}' }), '{{score}} ')
  const out = await pages(await renderBundle(preset, rows, rows, ['certificate']))
  assert.equal(out[0].landscape, false)
  assert.match(out[0].text, /Léa D’Arcy 1 · Year 8 · Blue · Champion · 125 \/ 125/)
})

test('Fillable school PDF fields become editable text at the correct A4 positions', async () => {
  const { inferLayers } = await import('../src/print/forms')
  const view = { width: 841.89, height: 595.28, convertToViewportRectangle: (r: number[]) => r }
  const layers = inferLayers(
    [
      {
        fieldType: 'Tx',
        fieldName: 'Y7_Quiz_Distinction_Name',
        rect: [195, 317, 701, 259],
        textAlignment: 1,
        defaultAppearanceData: { fontName: 'TiIt', fontSize: 35 },
      },
      {
        fieldType: 'Tx',
        fieldName: 'Y7_Quiz_Distinction_Date',
        rect: [328, 399, 568, 375],
        textAlignment: 1,
        defaultAppearanceData: { fontName: 'TiIt', fontSize: 13 },
      },
      { fieldType: 'Tx', fieldName: 'Y7_PersonalNotes', rect: [120, 230, 530, 215] },
      { fieldType: 'Btn', fieldName: 'Y7_Quiz_Name', rect: [1, 2, 3, 4] },
    ],
    view
  )
  assert.deepEqual(
    layers.map((l) => l.text),
    ['{{name}}', '{{date}}']
  )
  assert.equal(layers[0].align, 'center')
  assert.equal(layers[0].font, 'italic')
  assert.equal(layers[0].size, 35)
  assert.ok(Math.abs(layers[0].y - 48.38) < 0.02)
  assert.ok(Math.abs(layers[1].y - 65.01) < 0.03)
})

test('Unrecognised fields and invalid imported images are detected', async () => {
  const { printableImage } = await import('../src/print/images')
  const { missingTag } = await import('../src/print/design')
  assert.equal(missingTag(['{{name}}', '{{ field.Form }}'], { name: 'Ada' }), '{{ field.Form }}')
  assert.equal(missingTag(['{{name}}', '{{ field.Form }}'], { name: 'Ada', 'field.Form': 'B' }), '')
  assert.equal(printableImage('data:image/png;base64,AAAA'), false)
  assert.equal(printableImage('data:image/svg+xml;base64,AAAA'), false)
  assert.equal(printableImage(createCanvas(10, 20).toDataURL('image/png')), true)
})

test('Progress reports one step for each pupil, independent of the number of pages', async () => {
  const preset = fixturePreset()
  const rows = rankProject({
    preset,
    scripts: [pupil(preset.papers[0], 1, 21), pupil(preset.papers[0], 2, 10)],
  })
  const ticks: number[][] = []
  const bytes = await renderBundle(preset, rows, rows, ['certificate', 'invitation'], (completed, total) =>
    ticks.push([completed, total])
  )
  assert.deepEqual(ticks, [
    [1, 2],
    [2, 2],
  ])
  assert.equal((await pages(bytes)).length, 4)
})

test('Faceted designs retain the participant and event on both page orientations', async () => {
  const preset = fixturePreset()
  preset.designs.certificate.style = 'facets'
  preset.designs.invitation.style = 'facets'
  const rows = rankProject({ preset, scripts: [pupil(preset.papers[0], 5, 25)] })
  const out = await pages(await renderBundle(preset, rows, rows, ['certificate', 'invitation']))
  assert.deepEqual(
    out.map((page) => page.landscape),
    [true, false]
  )
  for (const page of out) assert.match(page.text, /Léa D’Arcy 5/)
  assert.match(out[0].text, /Champion/)
  assert.match(out[1].text, /QUIZ FINAL SPRING/)
})
