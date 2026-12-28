import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createProject, customPreset, newQuestion } from '../src/data/presets'
import { readSheet, makeSheets } from '../src/scan'
import { PAGE } from '../src/scan/layout'
import { decode, encode, paperTag } from '../src/scan/routing'
import { makeScript } from '../src/core/batch'
import {
  checkScanner,
  scannerCopies,
  scannerCsv,
  testPattern,
  type TestPage,
} from '../src/workspace/scannerCheck'

function fixture(n = 25, options = 5) {
  const preset = customPreset(),
    paper = preset.papers[0]
  paper.questions = Array.from({ length: n }, newQuestion)
  paper.options = options
  paper.fields.push({
    id: 'group',
    label: 'Group',
    kind: 'choice',
    options: ['X', 'Y', 'Z'],
    role: 'other',
    required: true,
  })
  return { preset, paper }
}
async function render(doc: PDFDocumentProxy, pageNumber: number, rotation: number) {
  const page = await doc.getPage(pageNumber)
  const viewport = page.getViewport({ scale: 1240 / PAGE.width, rotation })
  const factory = doc.canvasFactory as {
    create: (w: number, h: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
  }
  const { canvas, context } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
  await page.render({ canvas, viewport, background: 'white' }).promise
  const data = context.getImageData(0, 0, canvas.width, canvas.height)
  page.cleanup()
  return data
}

test('test patterns ignore answer keys, have a separate layout tag and cannot carry a pupil code', () => {
  const { paper } = fixture()
  const changed = { ...paper, questions: paper.questions.map((q) => ({ ...q, correct: 'BC' })) }
  for (const side of ['A', 'B'] as const) {
    assert.deepEqual(testPattern(paper, side), testPattern(changed, side))
    assert.throws(() => encode(paper, '2', true, side), /pupil codes/)
    const route = decode(encode(paper, '', true, side), true)
    assert.deepEqual(route, { paperTag: paperTag(paper), studentCode: '', scannerTest: side })
    assert.notDeepEqual(route, decode(encode(paper)))
  }
  assert.ok(testPattern(paper, 'B').marks.includes('AE'))
  assert.ok(testPattern(paper, 'A').marks.includes(''))
  assert.deepEqual(
    scannerCopies(paper, true).map((x) => x.marks),
    [undefined, undefined]
  )
})

test('a scanner check finds missing, unexpected, repeated, incomplete and incorrect readings', () => {
  const { paper } = fixture()
  const pages: TestPage[] = scannerCopies(paper, false).map(({ scannerTest, marks, student }, i) => ({
    source: '=test.pdf',
    page: i + 1,
    read: { scannerTest, paperId: paper.id, answers: marks!, fields: student!.fields, issues: [] },
  }))
  const [a, b] = pages
  assert.equal(checkScanner(paper, [b, a]).pass, true)
  assert.equal(checkScanner(paper, [a, a, b]).pass, false)
  assert.deepEqual(checkScanner(paper, [b]).missing, ['A'])
  assert.equal(checkScanner(paper, [a, b, { page: 3, source: 'Err', error: 'Bad PDF' }]).pass, false)
  a.read!.answers[0] = 'C'
  a.read!.fields.group = 'Z'
  const result = checkScanner(paper, pages)
  assert.equal(result.pass, false)
  assert.equal(result.rows[0].matched, 24)
  const text = new TextDecoder().decode(scannerCsv(paper, result))
  assert.match(text, /'=test.pdf/)
  assert.match(text, /expected A, read C/)
  assert.match(text, /expected X, read Z/)
  assert.doesNotMatch(text, /Name|@/)
  b.read!.scannerTest = undefined
  assert.deepEqual(checkScanner(paper, [a, b]).missing, ['B'])
})

test('marked, rotated PDF tests pass the optical reader but stay out of scoring for every supported sheet size', async () => {
  for (const [q, n] of [
    [1, 2],
    [25, 5],
    [100, 10],
  ]) {
    const { preset, paper } = fixture(q, n)
    const bytes = await makeSheets(preset, [...scannerCopies(paper, false), ...scannerCopies(paper, true)])
    const doc = await getDocument({ data: bytes, isEvalSupported: false }).promise
    try {
      const rows: TestPage[] = []
      for (let i = 0; i < 4; i++) {
        const scan = readSheet(await render(doc, i + 1, i * 90), [paper])
        assert.equal(scan.scannerTest, i % 2 ? 'B' : 'A')
        assert.equal(scan.studentCode, '')
        assert.throws(
          () => makeScript({ ...scan, image: '' }, 'Test.pdf', 1, 'batch', createProject(preset), []),
          /Scanner test page/
        )
        rows.push({ source: 'Test.pdf', page: i + 1, read: scan })
      }
      const report = checkScanner(paper, rows.slice(0, 2))
      assert.ok(report.pass, JSON.stringify(report))
      assert.equal(report.rows[0].matched, q + 1)
      assert.equal(checkScanner(paper, rows.slice(2)).pass, false)
    } finally {
      await doc.destroy()
    }
  }
})

test('conflicting scanner test strips stay out of scoring even after manual assignment', async () => {
  const { preset, paper } = fixture()
  const student = { paperId: paper.id, code: '1', name: '', email: '', fields: {} }
  const bytes = await makeSheets(preset, [...scannerCopies(paper, false), { paper, student }, { paper }])
  const doc = await getDocument({ data: bytes, isEvalSupported: false }).promise
  try {
    const a = await render(doc, 1, 0)
    const b = await render(doc, 2, 0)
    const coded = await render(doc, 3, 0)
    const blank = await render(doc, 4, 0)
    function mixed(top: ImageData, bottom: ImageData) {
      const { width, height } = bottom
      const data = bottom.data.slice()
      data.set(top.data.subarray(0, Math.floor(height / 2) * width * 4))
      return { data, width, height }
    }
    const project = createProject(preset)
    assert.equal(readSheet(a, [paper], 'missing-paper').scannerTest, 'A')
    for (const pixels of [mixed(a, b), mixed(coded, a), mixed(b, coded)]) {
      for (const forced of [undefined, paper.id]) {
        const scan = readSheet(pixels, [paper], forced)
        assert.equal(scan.scannerTest, 'conflict')
        assert.equal(scan.paperId, '')
        assert.equal(scan.studentCode, '')
        assert.deepEqual(scan.answers, [])
        assert.throws(
          () => makeScript({ ...scan, image: '' }, 'Mixed.pdf', 1, 'batch', project, []),
          /Scanner test page/
        )
        const report = checkScanner(paper, [{ source: 'Mixed.pdf', page: 1, read: scan }])
        assert.deepEqual(report.missing, ['A', 'B'])
        assert.equal(report.rows[0].side, undefined)
        assert.match(report.rows[0].issues[0], /disagree/)
      }
    }
    const ordinary = mixed(coded, blank)
    const unassigned = readSheet(ordinary, [paper])
    assert.equal(unassigned.scannerTest, undefined)
    assert.equal(unassigned.paperId, '')
    assert.match(unassigned.issues[0].message, /disagree/)
    const assigned = readSheet(ordinary, [paper], paper.id)
    assert.equal(assigned.paperId, paper.id)
    assert.equal(assigned.studentCode, '')
    assert.equal(assigned.scannerTest, undefined)
    assert.match(assigned.issues[0].message, /disagree/)
  } finally {
    await doc.destroy()
  }
})

test('expected double marks cannot hide a faint scanner reading', async () => {
  const { preset, paper } = fixture()
  const [a, b] = scannerCopies(paper, false)
  const bytes = await makeSheets(preset, [a, { ...b, faint: [2] }, { paper, marks: b.marks, faint: [2] }])
  const doc = await getDocument({ data: bytes, isEvalSupported: false }).promise
  try {
    const first = readSheet(await render(doc, 1, 0), [paper])
    const second = readSheet(await render(doc, 2, 0), [paper])
    assert.equal(second.answers[2], 'AE')
    const report = checkScanner(paper, [
      { source: 'Faint.pdf', page: 1, read: first },
      { source: 'Faint.pdf', page: 2, read: second },
    ])
    assert.equal(report.rows[1].matched, report.rows[1].checks)
    assert.equal(report.pass, false)
    assert.match(report.rows[1].issues[0], /Q3 .*faint/)

    const ordinary = readSheet(await render(doc, 3, 0), [paper])
    assert.equal(ordinary.scannerTest, undefined)
    assert.ok(ordinary.issues.some((i) => i.question === 2 && /More than one/.test(i.message)))
  } finally {
    await doc.destroy()
  }
})
