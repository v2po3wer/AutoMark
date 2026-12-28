import { fixturePreset } from './fixture'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { newQuestion } from '../src/data/presets'
import { layout, makeSheets, readSheet, type Pixels } from '../src/scan'
import { PAGE, plan, stripY } from '../src/scan/layout'
import { decode, encode, paperTag } from '../src/scan/routing'
import type { Paper } from '../src/core/types'

test('all supported question and option counts fit A4 and have in-bounds review crops', () => {
  const base = fixturePreset().papers[1]
  for (let count = 1; count <= 100; count++)
    for (let options = 2; options <= 10; options++) {
      const paper = { ...base, options, questions: Array.from({ length: count }, newQuestion) }
      const view = layout(paper)
      assert.equal(view.answers.length, count)
      for (const box of [...view.answers, ...Object.values(view.fields)]) {
        assert.ok(box.w > 0 && box.h > 0 && box.x >= 0 && box.y >= 0)
        assert.ok(box.x + box.w <= 1 && box.y + box.h <= 1)
      }
    }
  assert.throws(() => layout({ ...base, options: 11 }))
  assert.throws(() => layout({ ...base, questions: [] }))
  assert.throws(() => layout({ ...base, questions: Array(101).fill(newQuestion()) }))
})

test('routes identify printed layouts, detect damaged codes and survive re-keying', () => {
  const paper = fixturePreset().papers[0]
  for (const code of ['', '1', '319', '999999']) {
    const bits = encode(paper, code)
    assert.deepEqual(decode(bits), { paperTag: paperTag(paper), studentCode: code })
    assert.equal(decode(bits, true), undefined)
    for (let i = 0; i < bits.length; i++) {
      const damaged = bits.slice()
      damaged[i] ^= 1
      assert.equal(decode(damaged), undefined)
    }
  }
  assert.throws(() => encode(paper, '012'))
  assert.throws(() => encode(paper, '1000000'))
  const rekey = { ...paper, questions: paper.questions.map((q) => ({ ...q, right: 4, correct: 'A' })) }
  assert.equal(paperTag(paper), paperTag(rekey))
  assert.notEqual(paperTag(paper), paperTag({ ...paper, options: 6 }))
  assert.notEqual(paperTag(paper), paperTag({ ...paper, fields: paper.fields.slice().reverse() }))
})

// Render through PDF.js's own Node canvas factory so these are optical tests.
// Neither the original marks nor a PDF text layer is passed to the reader.
async function raster(
  doc: PDFDocumentProxy,
  n: number,
  turn = 0,
  paint?: (ctx: CanvasRenderingContext2D) => void
): Promise<Pixels> {
  const page = await doc.getPage(n)
  const viewport = page.getViewport({ scale: 1240 / PAGE.width, rotation: turn })
  const factory = doc.canvasFactory as {
    create: (w: number, h: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
  }
  const { canvas, context } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
  await page.render({ canvas, viewport, background: 'white' }).promise
  paint?.(context)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  page.cleanup()
  return pixels
}

// Inverse projection of a slanted sheet with a strong light gradient.
// Outside the photographed sheet the scanner bed is white.
function shadowed(input: Pixels): Pixels {
  const { width, height } = input
  const data = new Uint8ClampedArray(input.data.length)
  data.fill(255)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) / width) * 2 - 1,
        v = ((y + 0.5) / height) * 2 - 1
      const scale = 1 + u * 0.045 + v * 0.055
      const a = Math.floor((((1.19 * u + 0.017 * v) / scale + 1) * width) / 2)
      const b = Math.floor((((1.23 * v - 0.019 * u) / scale + 1) * height) / 2)
      if (a < 0 || a >= width || b < 0 || b >= height) continue
      for (let c = 0; c < 3; c++)
        data[(x + y * width) * 4 + c] = 24 + input.data[(a + b * width) * 4 + c] * (0.62 - u * 0.29)
    }
  return { width, height, data }
}

function drawStrip(p: Pixels, bottom: boolean, other?: Pixels) {
  const mid = (stripY[bottom ? 1 : 0] * p.height) / PAGE.height
  const left = Math.round(p.width * 0.25),
    right = Math.round(p.width * 0.75)
  for (let y = Math.floor(mid - 10); y <= mid + 10; y++) {
    const start = (y * p.width + left) * 4,
      end = (y * p.width + right) * 4
    if (other) p.data.set(other.data.subarray(start, end), start)
    else p.data.fill(255, start, end)
  }
}

test('repeated codes handle damaged and conflicting strips without guessing a key', async () => {
  const preset = fixturePreset()
  const [a, b] = preset.papers
  const pdf = await makeSheets(preset, [{ paper: a }, { paper: b }])
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    const x = await raster(doc, 1),
      y = await raster(doc, 2)
    const cropped = { width: y.width, height: y.height, data: y.data.slice() }
    for (let n = 0; n < 100; n++) cropped.data.fill(255, ((n + 1) * y.width - 100) * 4, (n + 1) * y.width * 4)
    const missing = readSheet(cropped, preset.papers)
    assert.equal(missing.issues[0].kind, 'registration')
    assert.equal(missing.upright, cropped)
    // Cutting just over 2 pt into both lower anchor squares can still leave
    // both codes readable. A shifted grid must not produce automatic marks.
    const trimmed = { width: y.width, height: y.height, data: y.data.slice() }
    trimmed.data.fill(255, (y.height - 47) * y.width * 4)
    const clipped = readSheet(trimmed, preset.papers)
    assert.equal(clipped.issues[0].kind, 'registration')
    assert.equal(clipped.upright, trimmed)
    assert.equal(clipped.paperId, '')
    drawStrip(x, true, y)
    const mixed = readSheet(x, preset.papers)
    assert.equal(mixed.paperId, '')
    assert.match(mixed.issues[0].message, /disagree/)
    drawStrip(x, true)
    const single = readSheet(x, preset.papers)
    assert.equal(single.paperId, a.id)
    assert.ok(single.issues.some((i) => i.kind === 'quality'))
    assert.ok(single.issues.some((i) => i.fieldId === 'name'))
    assert.ok(single.issues.some((i) => i.fieldId === 'form'))
    assert.equal(readSheet(x, [b]).paperId, '')
    drawStrip(x, false)
    const damaged = readSheet(x, preset.papers)
    assert.equal(damaged.paperId, '')
    assert.deepEqual(damaged.answers, [])
    const manual = readSheet(x, preset.papers, a.id)
    assert.equal(manual.paperId, a.id)
    assert.ok(manual.issues.some((i) => i.kind === 'paper'))
    x.data.fill(255)
    assert.equal(readSheet(x, preset.papers).issues[0].kind, 'registration')
    assert.deepEqual(readSheet(x, preset.papers, b.id).answers, Array(25).fill(''))
  } finally {
    await doc.destroy()
  }
})

test('mixed scans, low contrast, perspective, shadows, rotations, personalised choices and ambiguous answers', async () => {
  const crest = createCanvas(64, 64)
  crest.getContext('2d').fillRect(8, 8, 48, 48)
  const preset = fixturePreset(crest.toDataURL('image/png'))
  const copies = [2, 0, 1].map((index, i) => {
    const paper = preset.papers[index]
    const marks = paper.questions.map((_, j) => 'ABDEC'[(i + j) % 5])
    marks[2] = ''
    marks[18] = 'BD'
    const fields: Record<string, string> = { house: 'Gold' }
    if (index === 0) fields.form = 'B'
    else fields.set = 'G3'
    const student = { name: 'Asha Morris', paperId: paper.id, code: String(210 + i), email: '', fields }
    return { paper, student, marks, faint: [4] }
  })
  const pdf = await makeSheets(preset, copies)
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    assert.equal(doc.numPages, copies.length)
    for (const [i, copy] of copies.entries()) {
      const pixels = await raster(doc, i + 1, [90, 270, 180][i])
      for (let p = 0; p < pixels.data.length; p += 4)
        for (let k = 0; k < 3; k++) pixels.data[p + k] = 54 + pixels.data[p + k] * 0.53
      const result = readSheet(i === 2 ? shadowed(pixels) : pixels, preset.papers)
      assert.equal(result.paperId, copy.paper.id)
      assert.equal(result.studentCode, copy.student.code)
      assert.deepEqual(result.fields, { name: '', ...copy.student.fields })
      assert.deepEqual(result.writtenFields, ['name'])
      assert.deepEqual(result.answers, copy.marks)
      assert.deepEqual(
        result.issues.map((i) => i.question),
        [4, 18]
      )
      assert.equal(result.ink.length, 25)
      assert.ok(result.ink.every((row) => row.length === 5 && row.every((v) => v >= 0 && v <= 1)))
    }
  } finally {
    await doc.destroy()
  }
})

test('100 × 10 includes exact-set answers, partial shading, and review-only sensitivity', async () => {
  const preset = fixturePreset()
  const paper: Paper = {
    ...preset.papers[0],
    options: 10,
    fields: [],
    questions: Array.from({ length: 100 }, (_, i) => ({ ...newQuestion(), mode: i === 2 ? 'all' : 'one' })),
  }
  const marks = paper.questions.map((_, i) => String.fromCharCode(65 + (i % 10)))
  marks[2] = 'ACJ'
  marks[14] = 'BF'
  const pdf = await makeSheets(preset, [{ paper, marks }])
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    const pixels = await raster(doc, 1)
    const b = plan(paper).answers[0].bubbles[0]
    const x = (b.x * pixels.width) / PAGE.width,
      y = (b.y * pixels.height) / PAGE.height
    const radius = (0.76 * b.radius * pixels.width) / PAGE.width
    for (let j = Math.floor(y - radius); j <= y + radius; j++)
      for (let i = Math.floor(x - radius); i <= x + radius; i++) {
        if ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 < radius ** 2) {
          const p = 4 * (j * pixels.width + i)
          pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = 148
        }
      }
    for (const mode of ['standard', 'cautious', 'relaxed'] as const) {
      const read = readSheet(pixels, [paper], undefined, mode)
      assert.deepEqual(read.answers, marks)
      assert.deepEqual(
        read.issues.map((i) => i.question),
        mode === 'relaxed' ? [14] : [0, 14]
      )
    }
  } finally {
    await doc.destroy()
  }
})

test('personalised sheets without name fields and five compact text rows retain candidate details', async () => {
  const preset = fixturePreset()
  const fields: Paper['fields'] = Array.from({ length: 5 }, (_, i) => ({
    id: 'group' + i,
    label: 'Group ' + i,
    kind: 'text',
    required: false,
    options: [],
    role: 'other',
  }))
  const dense: Paper = {
    ...preset.papers[0],
    fields,
    options: 10,
    questions: Array.from({ length: 100 }, newQuestion),
  }
  const student = {
    name: 'Alma Grant',
    code: '87',
    paperId: dense.id,
    email: '',
    fields: { group2: 'Euler' },
  }
  const marks = dense.questions.map((_, i) => String.fromCharCode(74 - (i % 10)))
  const copies = [
    { paper: dense, student, marks },
    { paper: { ...dense, fields: [] }, student, marks },
  ]
  const pdf = await makeSheets(preset, copies)
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    for (const [i, { paper }] of copies.entries()) {
      const page = await doc.getPage(i + 1)
      const content = await page.getTextContent()
      const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
      assert.match(text, /Alma Grant/)
      assert.match(text, /Candidate 87/)
      const result = readSheet(await raster(doc, i + 1), [paper])
      assert.deepEqual(result.issues, [])
      assert.deepEqual(result.answers, marks)
      assert.deepEqual(result.writtenFields ?? [], i === 0 ? ['group2'] : [])
    }
  } finally {
    await doc.destroy()
  }
})

test('independent pen strokes around either block enter review without turning into automatic answers', async () => {
  const preset = fixturePreset()
  const paper = preset.papers[0]
  const student = {
    code: '21',
    name: 'Evan Ahmed',
    email: '',
    paperId: paper.id,
    fields: { form: 'C', house: 'Blue' },
  }
  const pdf = await makeSheets(preset, [{ paper, student }])
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    // Measured positions in the released Year 7 printout at 150 dpi. These
    // strokes are independent of the generator's synthetic marks and crop map.
    const pixels = await raster(doc, 1, 0, (ctx) => {
      ctx.lineCap = 'round'
      ctx.strokeStyle = '#192479'
      ctx.fillStyle = '#192479'
      function line(width: number, ...points: [number, number][]) {
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(...points[0])
        for (const point of points.slice(1)) ctx.lineTo(...point)
        ctx.stroke()
      }
      ctx.beginPath()
      ctx.arc(283, 738, 2, 0, 2 * Math.PI) // a dot inside Q2 B
      ctx.fill()
      line(1.35, [361, 786], [366, 793], [381, 776]) // an off-centre tick in Q3 C
      line(1.7, [434, 862], [433, 856], [436, 848]) // a mark outside Q4 D
      for (let i = 0; i < 9; i++) line(3.1, [529, 913 + i * 2.7], [551, 914 + i * 2.6]) // Q5 E
      for (let i = 0; i < 9; i++) line(3.1, [750, 666 + i * 2.7], [771, 667 + i * 2.6]) // Q16 A
      line(1.1, [836, 729], [857, 749]) // a thin cross in Q17 B
      line(1.1, [837, 749], [856, 727])
      line(1.65, [1005, 1191], [1017, 1189.6], [1027, 1191]) // a line inside the rim of Q24 D
    })
    const scan = readSheet(pixels, preset.papers)
    assert.equal(scan.paperId, paper.id)
    assert.deepEqual(
      scan.issues.map((i) => i.question),
      [1, 2, 16, 23]
    )
    assert.deepEqual(
      scan.answers,
      Array.from({ length: 25 }, (_, i) => (i === 4 ? 'E' : i === 15 ? 'A' : ''))
    )
  } finally {
    await doc.destroy()
  }
})

test('adding a form to an existing set keeps each choice separate and detects the older layout', async () => {
  const { addFormField } = await import('../src/core/form')
  const { customPreset } = await import('../src/data/presets')
  const preset = customPreset()
  const original = preset.papers[0]
  original.fields.push(
    {
      id: 'set',
      kind: 'choice',
      label: 'Set',
      role: 'other',
      required: true,
      options: ['S1', 'S2', 'S3', 'S4', 'S5'],
    },
    {
      id: 'house',
      kind: 'choice',
      label: 'House',
      role: 'other',
      required: true,
      options: ['Red', 'R', 'Gold', 'K'],
    }
  )
  original.options = 5
  original.questions = Array.from({ length: 25 }, newQuestion)
  const paper = { ...original, fields: addFormField(original.fields) }
  assert.notEqual(paperTag(original), paperTag(paper))
  assert.deepEqual(addFormField(paper.fields), paper.fields)
  const fields = { form: 'C', set: 'S4', house: 'Gold' }
  const student = { name: 'Alex Taylor', code: '', email: '', paperId: paper.id, fields }
  const pdf = await makeSheets({ ...preset, papers: [paper] }, [{ paper, student }])
  const doc = await getDocument({ data: pdf, isEvalSupported: false }).promise
  try {
    const pixels = await raster(doc, 1)
    const result = readSheet(pixels, [paper])
    assert.equal(result.paperId, paper.id)
    assert.equal(result.studentCode, '')
    assert.deepEqual(result.fields, { name: '', ...fields })
    assert.equal(readSheet(pixels, [original]).paperId, '')
  } finally {
    await doc.destroy()
  }
})
