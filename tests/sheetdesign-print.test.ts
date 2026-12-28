import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Pixels } from '../src/core/render'
import type { Paper, Question } from '../src/core/types'
import { customPreset, newPaper, newQuestion } from '../src/data/presets'
import { plan } from '../src/scan/layout'
import { readSheet } from '../src/scan/read'
import { makeSheets } from '../src/scan/sheets'
import { change, place } from '../src/sheets/edit'
import { pageFrame } from '../src/sheets/geometry'
import { simulate, trialOptions } from '../src/sheets/simulate'
import { checkScanner, scannerCopies, type TestPage } from '../src/workspace/scannerCheck'

// Render the complete exported PDF. The reader sees only raster pixels,
// including code strips, labels, synthetic pencil marks and the margins.
async function raster(doc: PDFDocumentProxy, n: number, paper: Paper): Promise<Pixels> {
  const page = await doc.getPage(n)
  const frame = pageFrame(paper.sheet)
  assert.ok(Math.abs(page.view[2] - frame.width) < 0.01 && Math.abs(page.view[3] - frame.height) < 0.01)
  const viewport = page.getViewport({ scale: 1240 / frame.width })
  const factory = doc.canvasFactory as {
    create: (w: number, h: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
  }
  const { canvas, context } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
  await page.render({ canvas, viewport, background: 'white' }).promise
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  page.cleanup()
  return image
}
const q = newQuestion()
const integer: Question = { ...q, mode: 'integer', integerGrid: true, correct: '0' }
const signed = { ...integer, integerSigned: true }
const written: Question = { ...q, mode: 'written', right: 6.5, correct: '' }
function mixed(): Paper {
  const paper = newPaper()
  const p = change(
    {
      ...paper,
      fields: [
        ...paper.fields,
        {
          id: 'team',
          kind: 'choice',
          role: 'other',
          options: ['A', 'B', 'C'],
          label: 'Team',
          required: true,
        },
      ],
      questions: [
        q,
        integer,
        signed,
        { ...integer, integerGrid: false },
        written,
        { ...q, mode: 'all', correct: 'BD' },
        signed,
        integer,
      ],
    },
    {
      font: 'sans',
      style: 'lines',
      heading: 'Example paper',
      columns: 2,
      order: [1, 0],
      fieldOrder: [1, 0],
      offsets: [18, 0],
      instructionOffset: 10,
      gutter: 21,
    }
  )
  const note = place(p, plan(p), 'text')
  return change(p, { items: [{ ...note, text: 'Check every question.' }] })
}
test('customised mixed sheets preserve identity, answer order, leading zeroes and deliberate blanks', async () => {
  const p = mixed()
  const student = { paperId: p.id, code: '381', name: 'Example Candidate', email: '', fields: { team: 'B' } }
  const marks = ['C', '007', '-021', '', '', 'BD', '+000', '']
  const preset = { ...customPreset(), papers: [p] }
  const pdf = await makeSheets(preset, [{ paper: p, student, marks }])
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    const scan = await raster(doc, 1, p)
    const read = readSheet(scan, [p])
    assert.equal(read.studentCode, '381')
    assert.equal(read.paperId, p.id)
    assert.equal(read.fields.team, 'B')
    assert.deepEqual(read.answers, ['C', '7', '-21', '', '', 'BD', '0', ''])
    assert.deepEqual(
      read.issues.map((i) => [i.kind, i.question]),
      [
        ['answer', 3],
        ['answer', 4],
      ]
    )
    const revised = change(
      {
        ...p,
        questions: p.questions.map((question, i) => (i === 1 ? { ...question, correct: '99' } : question)),
      },
      { heading: 'Renamed' }
    )
    assert.deepEqual(readSheet(scan, [revised]).answers, read.answers)
    const stale = readSheet(scan, [change(p, { order: [0, 1] })])
    assert.equal(stale.paperId, '')
    assert.equal(stale.issues[0].kind, 'paper')
    assert.deepEqual(stale.answers, [])
  } finally {
    await doc.destroy()
  }
})

test('dense A3, US Letter and custom portrait sheets read a complete range of signed and unsigned grids', async () => {
  const copies = [
    {
      paper: change(
        { ...newPaper(1), questions: Array(25).fill(integer) },
        { size: 'a3', density: 'compact' }
      ),
      marks: Array.from({ length: 25 }, (_, i) => String((i * 37) % 1000)),
    },
    {
      paper: change(
        { ...newPaper(2), questions: Array(15).fill({ ...signed, integerDigits: 4 }) },
        { size: 'letter', style: 'lines' }
      ),
      marks: Array.from({ length: 15 }, (_, i) => (i % 2 ? '-304' : String(i * 57))),
    },
    {
      paper: change(
        {
          ...newPaper(3),
          questions: [
            { ...signed, integerDigits: 1 },
            { ...signed, integerDigits: 9 },
            { ...integer, integerDigits: 9 },
            signed,
          ],
        },
        { size: 'custom', custom: { width: 215, height: 330 }, colour: 'teal' }
      ),
      marks: ['-9', '-999999999', '123456789', ''],
    },
  ]
  const papers = copies.map((c) => c.paper)
  const preset = { ...customPreset(), papers }
  const pdf = await makeSheets(preset, copies)
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    for (const [index, { paper, marks }] of copies.entries()) {
      const scan = await raster(doc, index + 1, paper)
      const read = readSheet(scan, papers)
      assert.equal(read.paperId, paper.id)
      assert.deepEqual(read.answers, marks)
      assert.deepEqual(
        read.issues.filter((i) => i.kind !== 'field'),
        []
      )
    }
  } finally {
    await doc.destroy()
  }
})

test('the sheet simulation checks two synthetic tilted pages without a real candidate, key or manual mark', async () => {
  const p = change(mixed(), { size: 'letter' })
  const preset = { ...customPreset(), papers: [p] }
  const copies = scannerCopies(p, false)
  const doc = await getDocument({ data: await makeSheets(preset, copies), isEvalSupported: false }).promise
  try {
    const pages: TestPage[] = []
    for (const index of [1, 2]) {
      const pixels = await raster(doc, index, p)
      assert.equal(simulate(pixels, trialOptions[0].values), pixels)
      const scan = simulate(pixels, trialOptions[1].values)
      assert.notEqual(scan.data, pixels.data)
      const read = readSheet(scan, [p])
      assert.equal(read.scannerTest, index === 1 ? 'A' : 'B')
      assert.equal(read.studentCode, '')
      pages.push({ page: index, source: 'Synthetic test', read })
    }
    const result = checkScanner(p, pages)
    assert.ok(result.pass, JSON.stringify(result.rows.map((r) => r.issues)))
    assert.ok(result.rows.every((r) => r.matched === 7 && r.checks === 7))
    assert.equal(checkScanner(p, pages.slice(0, 1)).pass, false)
  } finally {
    await doc.destroy()
  }
})

test('invalid specimen digits and text that cannot fit do not produce an unsafe PDF', async () => {
  const p = mixed()
  const preset = { ...customPreset(), papers: [p] }
  await assert.rejects(() => makeSheets(preset, [{ paper: p, marks: ['A', '-8'] }]), /integer grid/)
  const note = p.sheet!.items![0]
  const broken = change(p, { items: [{ ...note, text: 'This note cannot fit on one line.', w: 25, h: 10 }] })
  await assert.rejects(() => makeSheets(preset, [{ paper: broken }]), /note does not fit/)
})
