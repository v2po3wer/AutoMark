import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { packPreset, unpackPreset } from '../src/core/archive'
import { customPreset } from '../src/data/presets'
import { layout, makeSheets, readSheet } from '../src/scan'
import { PAGE } from '../src/scan/layout'
import { encode, paperTag, singleLine } from '../src/scan/routing'

test('The capitals prompt survives preset export without changing existing routing or review crops', () => {
  const preset = customPreset()
  const original = preset.papers[0]
  assert.equal(original.fields[0].blockCapitals, undefined)
  for (const enabled of [false, true]) {
    const changed = structuredClone(preset)
    changed.papers[0].fields[0].blockCapitals = enabled
    const paper = unpackPreset(packPreset(changed)).papers[0]
    assert.equal(paper.fields[0].blockCapitals, enabled)
    assert.equal(paperTag(paper), paperTag(original))
    assert.deepEqual(encode(paper, '123456'), encode(original, '123456'))
    assert.deepEqual(layout(paper), layout(original))
  }
})

test('Only blank name lines get the prompt, outside the writing area and clear of any code', async () => {
  const preset = unpackPreset(packPreset(customPreset()))
  const paper = preset.papers[0]
  const custom = structuredClone(paper)
  const name = custom.fields[0]
  name.id = 'participant'
  name.label = 'Participant'
  name.required = false
  const optedOut = structuredClone(custom)
  optedOut.fields[0].blockCapitals = false
  const other = structuredClone(custom)
  other.fields[0].role = 'other'
  const student = { paperId: custom.id, code: '123456', name: 'Jo White', email: '', fields: {} }
  const marks = custom.questions.map((_, i) => 'ABCD'[i % 4])
  const data = await makeSheets(preset, [
    { paper },
    { paper: custom, student },
    { paper: custom, student: { ...student, name: '' }, marks },
    { paper: optedOut },
    { paper: other },
    { paper: { ...custom, fields: [] } },
    { paper: singleLine(custom), marks },
  ])
  const doc = await getDocument({ data, isEvalSupported: false }).promise
  try {
    assert.equal(doc.numPages, 7)
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const text = (await page.getTextContent()).items.filter((item) => 'str' in item)
      const prompt = text.filter((item) => item.str.includes('BLOCK CAPITALS'))
      assert.equal(prompt.length, n === 1 || n === 3 || n === 7 ? 1 : 0)
      if (n === 2) assert.ok(text.some((item) => item.str.includes(student.name)))
      if (n !== 3 && n !== 7) continue
      const instruction = prompt[0]
      assert.equal(instruction.str.trim(), 'Write your full name in BLOCK CAPITALS.')
      assert.ok(instruction.height >= 11)
      const heading = text.find((item) => item.str.includes('Your details'))!
      const code = text.find((item) => item.str.includes('Candidate'))
      assert.ok(heading.transform[4] + heading.width < instruction.transform[4])
      if (n === 3) assert.ok(code && instruction.transform[4] + instruction.width < code.transform[4])
      const viewport = page.getViewport({ scale: 1240 / PAGE.width })
      const factory = doc.canvasFactory as {
        create(w: number, h: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
      }
      const { canvas, context } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
      await page.render({ canvas, viewport, background: 'white' }).promise
      const read = readSheet(context.getImageData(0, 0, canvas.width, canvas.height), [optedOut])
      assert.equal(read.paperId, custom.id)
      assert.equal(read.studentCode, n === 3 ? student.code : '')
      assert.equal(read.nameLayout, n === 3 ? 'split' : 'single')
      assert.deepEqual(read.writtenFields ?? [], [])
      assert.deepEqual(read.issues, [])
      assert.deepEqual(read.answers, marks)
    }
  } finally {
    await doc.destroy()
  }
})
