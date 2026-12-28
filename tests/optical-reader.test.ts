import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Question } from '../src/core/types'
import { customPreset, newQuestion } from '../src/data/presets'
import { makeSheets, readSheet, type SheetCopy } from '../src/scan'
import { opticalSchema } from '../src/scan/evidence'
import { PAGE, plan, type Bubble } from '../src/scan/layout'
import { checkScanner, scannerCopies, scannerCsv, displayPattern } from '../src/workspace/scannerCheck'

function fixture(questions = Array.from({ length: 25 }, newQuestion)) {
  const preset = customPreset()
  const paper = preset.papers[0]
  paper.id = 'optical-light'
  paper.fields = []
  paper.options = 5
  paper.questions = questions
  const student = { code: '843', name: 'Test', email: '', paperId: paper.id, fields: {} }
  return { preset, paper, student }
}

async function print(f: ReturnType<typeof fixture>, copies: SheetCopy[]) {
  const bytes = await makeSheets(f.preset, copies)
  const doc = await getDocument({ data: bytes, isEvalSupported: false }).promise
  try {
    const pages = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const viewport = page.getViewport({ scale: 1240 / PAGE.width })
      const factory = doc.canvasFactory as {
        create: (
          width: number,
          height: number
        ) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
      }
      const { canvas, context: ctx } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
      await page.render({ canvas, viewport, background: 'white' }).promise
      const pixels = () => ctx.getImageData(0, 0, canvas.width, canvas.height)
      const circle = (b: Bubble) => ({
        x: (b.x * canvas.width) / PAGE.width,
        y: (b.y * canvas.height) / PAGE.height,
        r: (b.radius * canvas.width) / PAGE.width,
      })
      function fill(b: Bubble, radius = 0.84, colour = '#191919') {
        const { x, y, r } = circle(b)
        ctx.fillStyle = colour
        ctx.beginPath()
        ctx.arc(x, y, r * radius, 0, 2 * Math.PI)
        ctx.fill()
      }
      function stroke(b: Bubble, points: number[][], width = 2) {
        const { x, y, r } = circle(b)
        ctx.strokeStyle = '#151515'
        ctx.lineCap = ctx.lineJoin = 'round'
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(x + r * points[0][0], y + r * points[0][1])
        for (const [u, v] of points.slice(1)) ctx.lineTo(x + r * u, y + r * v)
        ctx.stroke()
      }
      pages.push({ pixels, fill, stroke })
      page.cleanup()
    }
    return pages
  } finally {
    await doc.destroy()
  }
}
function integer(integerSigned = true, integerDigits = 3, integerGrid = true): Question {
  return { ...newQuestion(), mode: 'integer', correct: '0', integerSigned, integerDigits, integerGrid }
}
const written: Question = { ...newQuestion(), mode: 'written', right: 8, correct: '' }

test('recognises leading zeroes, signs, complete digit rows and wholly blank grids and requires manual marks', async () => {
  const f = fixture([
    integer(),
    integer(),
    integer(false, 9),
    integer(false),
    integer(true, 3, false),
    written,
    newQuestion(),
  ])
  const { paper, student } = f
  const [page] = await print(f, [{ paper, student, marks: ['-003', '+000', '999999999', '', '', '', 'C'] }])
  const result = readSheet(page.pixels(), [paper])
  assert.equal(result.studentCode, student.code)
  assert.deepEqual(result.answers, ['-3', '0', '999999999', '', '', '', 'C'])
  assert.ok(result.optical)
  assert.deepEqual(opticalSchema.parse(result.optical).answers, result.answers)
  assert.deepEqual(result.optical.caution, [4, 5])
  assert.deepEqual(
    result.ink.map((row) => row.length),
    [4, 4, 9, 3, 0, 0, 5]
  )
  assert.deepEqual(
    result.issues.map(({ kind, question }) => [kind, question]),
    [
      ['answer', 4],
      ['answer', 5],
    ]
  )
  const lost = readSheet({ width: 100, height: 100, data: new Uint8ClampedArray(40000) }, [paper], paper.id)
  assert.equal(lost.optical, undefined)
  assert.equal(lost.issues[0].kind, 'registration')
  assert.deepEqual(
    lost.issues.filter((i) => i.kind === 'answer').map((i) => i.question),
    [0, 1, 2, 3, 4, 5]
  )
})

test('one omitted digit, sign, double or faint selection withholds the entire integer', async () => {
  const f = fixture([integer(), integer(), integer(), integer(), integer(), newQuestion()])
  const { paper, student } = f
  const [page] = await print(f, [{ paper, student, marks: ['', '', '', '', '', 'B'] }])
  const marks = [
    ['+', '0', '', '1'],
    ['', '0', '2', '4'],
    ['-', '1', '69', '8'],
    ['+', '0', '0', '7'],
    ['-', '0', '0', '0'],
  ]
  const rows = plan(paper).answers
  marks.forEach((values, i) =>
    values.forEach((symbols, line) => {
      for (const s of symbols) {
        const b = rows[i].grid![line].find((b) => b.value === s)!
        page.fill(b, 0.8, i === 3 && line === 3 ? '#aaa' : '#121212')
      }
    })
  )
  const result = readSheet(page.pixels(), [paper], undefined, 'standard', true)
  assert.deepEqual(result.answers, ['', '', '', '', '0', 'B'])
  assert.deepEqual(result.optical?.caution, [0, 1, 2, 3])
  assert.match(result.issues[0].message, /Digit 2 .*missing/)
  assert.match(result.issues[1].message, /Sign .*missing/)
  assert.match(result.issues[2].message, /Digit 2 .*More than one/)
  assert.match(result.issues[3].message, /Digit 3 .*faint/)
})

test('scanner patterns test both signs and omit manual questions from pass counts', async () => {
  const f = fixture([integer(), integer(false), written, integer(true, 3, false), newQuestion()])
  const { paper } = f
  const [a, b] = scannerCopies(paper, false)
  assert.equal(displayPattern(paper.questions[0], a.marks![0]), '+036')
  assert.equal(displayPattern(paper.questions[0], b.marks![0]), '−963')
  const pages = await print(f, [a, b])
  const checked = checkScanner(
    paper,
    pages.map((page, i) => ({
      page: i + 1,
      source: '=Test.pdf',
      read: readSheet(page.pixels(), [paper]),
    }))
  )
  assert.ok(checked.pass, JSON.stringify(checked))
  for (const row of checked.rows) {
    assert.equal(row.checks, 3)
    assert.equal(row.matched, 3)
    assert.ok(row.quality! > 85 && row.strongestBlank! < 0.05 && row.weakestMark! > 0.6)
  }
  const text = new TextDecoder().decode(scannerCsv(paper, checked))
  assert.match(text, /'=Test.pdf/)
  assert.match(text, /Lowest MCQ fill/)
})

test('two readings flag erasures, partial fills, crosses and overstrikes even with clear ticks opted in', async () => {
  const f = fixture()
  const { paper, student } = f
  const [page] = await print(f, [{ paper, student }])
  const rows = plan(paper).answers
  const b = (i: number) => rows[i].bubbles[1]
  page.fill(b(0), 0.42)
  page.fill(b(1), 0.69, '#dfdfdf')
  page.stroke(b(2), [
    [-0.46, -0.46],
    [0.46, 0.46],
  ])
  page.stroke(b(2), [
    [-0.46, 0.46],
    [0.46, -0.46],
  ])
  page.fill(b(3))
  page.stroke(
    b(3),
    [
      [-1.55, 0],
      [1.55, 0],
    ],
    3.5
  )
  page.fill(b(4))
  page.fill(rows[4].bubbles[3])
  page.stroke(b(17), [
    [-0.51, -0.04],
    [-0.12, 0.31],
    [0.53, -0.33],
  ])
  const pixels = page.pixels()
  const raw = pixels.data.slice()
  const strict = readSheet(pixels, [paper])
  assert.equal(strict.answers[0], 'B')
  assert.equal(strict.optical?.answers[0], '')
  assert.match(strict.issues[0].message, /Ink and shape/)
  assert.match(strict.issues[3].message, /crossing-out/)
  assert.deepEqual(strict.optical?.caution, [0, 1, 2, 3, 4, 17])
  assert.equal(strict.answers[17], '')
  const ticks = readSheet(pixels, [paper], undefined, 'standard', true)
  assert.deepEqual(ticks.optical?.caution, [0, 1, 2, 3, 4])
  assert.equal(ticks.answers[17], 'B')
  assert.equal(ticks.optical?.answers[17], 'B')
  assert.ok(Buffer.from(raw.buffer).equals(Buffer.from(pixels.data.buffer)))
})

// Displace just the interior of the page. Corner-only registration cannot
// correct this. Darken and move both strips independently of the anchors.
function distort(p: ImageData, amount: number) {
  const { data, width, height } = p
  const result = data.slice()
  for (let y = 0; y < height; y++) {
    const v = y / height
    const fade = v <= 0.2 || v >= 0.95 ? 0 : Math.sin((Math.PI * (v - 0.2)) / 0.75)
    const horizontal = Math.sin(5 * Math.PI * v) * amount * fade
    for (let x = 0; x < width; x++) {
      const u = x / width
      const strip = (v < 0.06 || v > 0.94) && u > 0.25 && u < 0.75
      const sx = Math.round(x - horizontal + (strip ? 4 : 0))
      const sy = Math.round(y - Math.sin(4 * Math.PI * u) * amount * fade)
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
      const k = 4 * (y * width + x)
      const light = strip ? 1 - 0.72 * Math.exp(-((u - 0.59) ** 2) / 0.006) : 1
      result[k] = result[k + 1] = result[k + 2] = 10 + 0.94 * light * data[4 * (sy * width + sx)]
    }
  }
  return { data: result, width, height }
}

test('recovers modest curl and unevenly lit, shifted strips without concealing severe misreads', async () => {
  const f = fixture()
  const { paper, student } = f
  const marks = paper.questions.map((_, i) => 'BEDCA'[i % 5])
  const [page] = await print(f, [{ paper, student, marks }])
  const image = page.pixels()
  const result = readSheet(distort(image, 6), [paper])
  assert.equal(result.studentCode, student.code)
  assert.deepEqual(result.answers, marks)
  assert.deepEqual(result.optical?.answers, marks)
  assert.deepEqual(result.issues, [])
  assert.ok(result.optical && result.optical.aligned > 0)
  const severe = readSheet(distort(image, 23), [paper])
  assert.equal(severe.studentCode, student.code)
  assert.ok(severe.issues.some((i) => i.kind === 'answer'))
  marks.forEach((value, i) => {
    if (severe.answers[i] !== value) assert.ok(severe.optical?.caution.includes(i))
  })
})
