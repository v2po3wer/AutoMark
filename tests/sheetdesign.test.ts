import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Paper, Project, Question } from '../src/core/types'
import { checkPreset, packPreset, unpackPreset, packProject, unpackProject } from '../src/core/archive'
import { createProject, customPreset, newPaper, newQuestion } from '../src/data/presets'
import { BODY, BOTTOM, MARGIN, PAGE, freeSpace, plan, layout } from '../src/scan/layout'
import { paperTag, singleLine } from '../src/scan/routing'
import { sheetDesignSchema, templateSchema, type SheetDesign } from '../src/sheets/design'
import { change, editItem, moveTo, place, zones, protectedZone, type Part } from '../src/sheets/edit'
import { inOrder, pageFrame } from '../src/sheets/geometry'
import { recordIssue, sheetConflict } from '../src/sheets/issue'

const q = newQuestion()
const grid: Question = { ...q, mode: 'integer', correct: '0', integerGrid: true }
const marked: Question = { ...q, mode: 'written', right: 5, correct: '' }
function example(): Paper {
  const p = newPaper()
  return {
    ...p,
    fields: [
      ...p.fields,
      ...['Form', 'House'].map((label) => ({
        id: label.toLowerCase(),
        label,
        options: ['A', 'B', 'C'],
        kind: 'choice' as const,
        role: 'other' as const,
        required: true,
      })),
    ],
    questions: [
      q,
      q,
      grid,
      { ...grid, integerSigned: true },
      marked,
      { ...grid, integerGrid: false },
      q,
      q,
      q,
      q,
      q,
    ],
  }
}
function move(p: Paper, key: Part, x: number, y: number, keyboard = false) {
  const v = plan(p)
  const zone = zones(p, v).find((z) => z.key === key)
  assert.ok(zone)
  return moveTo(p, v, zone, x, y, keyboard)
}

test('classic 1.4 coordinates and routing survive cosmetic changes, key fixes and a new paper size', () => {
  const modern = { ...newPaper(), id: 'deterministic-code' }
  const p = singleLine(modern)
  assert.notEqual(paperTag(p), paperTag(modern))
  const ref = plan(p)
  assert.equal(paperTag(p), 2178709942)
  assert.equal(ref.answers[0].y, 275)
  assert.deepEqual(ref.answers[0].bubbles[0], { x: 99.70472440944883, y: 290, radius: 7.5, value: 'A' })
  for (const d of [
    { version: 2, scheme: false, heading: 'Teacher copy', colour: 'teal', style: 'lines', size: 'a3' },
    {
      version: 2,
      columns: 0,
      density: 'regular',
      width: 100,
      offsets: [0, 0],
      order: [0, 1],
      align: 0,
      gutter: 14,
    },
    { version: 2, size: 'letter', fieldOrder: [0], logo: 'right', font: 'sans', headingSize: 27 },
  ] satisfies SheetDesign[]) {
    const next = change(
      { ...p, questions: p.questions.map((v) => ({ ...v, correct: 'BC', mode: 'all', right: 3 })) },
      d
    )
    assert.equal(paperTag(next), paperTag(p))
    assert.deepEqual(plan(next), ref)
  }
})

test('a moved field, answer, sign or digit receives a new layout code', () => {
  const p = example(),
    tag = paperTag(p)
  for (const patch of [
    { columns: 1 },
    { density: 'large' },
    { width: 82 },
    { gutter: 18 },
    { offsets: [10] },
    { order: [1, 0] },
    { fieldOrder: [1, 0] },
    { fieldOffset: 16 },
    { instructionOffset: 10 },
  ] satisfies Partial<SheetDesign>[])
    assert.notEqual(paperTag(change(p, patch)), tag)
  const changed = (patch: Partial<Question>) =>
    paperTag({ ...p, questions: p.questions.map((v, i) => (i === 2 ? { ...v, ...patch } : v)) })
  for (const patch of [{ integerDigits: 4 }, { integerSigned: true }, { integerGrid: false }])
    assert.notEqual(changed(patch), tag)
  assert.equal(changed({ integerDigits: 3, integerSigned: false, correct: '24', right: 5, blank: 1 }), tag)
  assert.equal(paperTag(change(p, { offsets: [0], fieldOrder: [0, 1, 2] })), tag)
})

test('mixed papers keep whole digit grids, clear manual boxes and ordered review crops', () => {
  const p = example()
  const v = plan(p)
  assert.deepEqual(
    v.blocks.flatMap((b) => b.rows),
    v.answers
  )
  assert.equal(v.answers.length, p.questions.length)
  assert.deepEqual(
    v.answers[2].grid?.map((row) => row.map((b) => b.value).join('')),
    Array(3).fill('0123456789')
  )
  assert.deepEqual(
    v.answers[3].grid?.[0].map((b) => b.value),
    ['+', '-']
  )
  assert.equal(v.answers[3].grid?.length, 4)
  assert.equal(v.answers[0].bubbles.length, p.options)
  for (const i of [4, 5]) {
    assert.deepEqual(v.answers[i].bubbles, [])
    assert.equal(v.answers[i].grid, undefined)
  }
  const boxes = layout(p)
  v.answers.forEach((row, i) => {
    assert.equal(row.index, i)
    assert.deepEqual(boxes.answers[i], {
      x: row.x / PAGE.width,
      y: row.y / PAGE.height,
      w: row.w / PAGE.width,
      h: row.h / PAGE.height,
    })
  })
})

test('automatic layouts stay in bounds across response widths and dense papers', () => {
  let count = 0
  for (const digits of [1, 2, 3, 5, 9]) {
    for (const options of [2, 5, 10]) {
      for (const signed of [true, false]) {
        for (const length of [1, 4, 8, 12, 17, 24, 31]) {
          const p: Paper = {
            ...newPaper(),
            options,
            questions: Array.from({ length }, (_, i) =>
              i % 6 === 0 ? { ...grid, integerDigits: digits, integerSigned: signed } : q
            ),
          }
          const v = plan(p)
          assert.equal(v.answers.length, length)
          count++
          let edge = MARGIN
          for (const b of v.blocks) {
            assert.ok(b.x >= edge - 0.001)
            edge = b.x + b.width
            assert.ok(edge <= MARGIN + BODY + 0.001)
            let y = v.instructionBottom
            for (const r of b.rows) {
              assert.ok(r.y >= y - 0.001)
              y = r.y + r.h
              assert.ok(y <= BOTTOM + 0.001)
              for (const row of r.grid ?? [r.bubbles]) {
                let x = b.x
                for (const bubble of row) {
                  assert.ok(bubble.radius >= 3.25)
                  assert.ok(bubble.x - bubble.radius > x)
                  x = bubble.x + bubble.radius
                  assert.ok(x <= edge)
                  assert.ok(bubble.y - bubble.radius >= r.y && bubble.y + bubble.radius <= y)
                }
              }
            }
          }
        }
      }
    }
  }
  assert.equal(count, 210)
})

test('a designer can reorder fields and answer blocks with a pointer or keyboard', () => {
  const p = change(example(), { columns: 2 })
  const first = plan(p)
  const right = move(p, 'block-0', first.blocks[0].width + 14, 3)
  assert.deepEqual(right.sheet?.order, [1, 0])
  const v = plan(right)
  assert.equal(v.blocks[0].x, first.blocks[1].x)
  assert.deepEqual(
    v.answers.map((r) => r.index),
    p.questions.map((_, i) => i)
  )
  const down = move(right, 'block-0', 0, 12, true)
  assert.equal(plan(down).blocks[0].rows[0].y, first.blocks[0].rows[0].y + 12)
  assert.equal(plan(down).blocks[1].rows[0].y, first.blocks[1].rows[0].y)
  const a = move(p, 'field-1', first.fields[2].x - first.fields[1].x, 0)
  const b = move(p, 'field-1', 0, 1, true)
  assert.deepEqual(a.sheet?.fieldOrder, [0, 2, 1])
  assert.deepEqual(b.sheet?.fieldOrder, a.sheet?.fieldOrder)
  assert.deepEqual(
    plan(a).fields.map((f) => f.field.id),
    ['name', 'house', 'form']
  )
  assert.deepEqual(
    a.fields.map((f) => f.id),
    ['name', 'form', 'house']
  )
  assert.deepEqual(inOrder(3, [1, 3]), [1, 0, 2])
  assert.ok(protectedZone('field-0') && protectedZone('block-1') && !protectedZone('item-0'))
})

test('instruction spacing, field spacing and a single narrow column have predictable movement', () => {
  const p = change({ ...newPaper(), questions: [q, q, q] }, { columns: 1, width: 65 })
  const v = plan(p),
    down = plan(move(p, 'details', 0, 30))
  assert.equal(down.instructionTop - v.instructionTop, 30)
  assert.equal(down.gridTop - v.gridTop, 30)
  const more = plan(move(p, 'instructions', 0, 24))
  assert.equal(more.detailsTop, v.detailsTop)
  assert.equal(more.gridTop - v.gridTop, 24)
  assert.equal(plan(move(p, 'block-0', -300, 0)).blocks[0].x, MARGIN)
  assert.equal(move(p, 'heading', -1, 0, true).sheet?.headingAlign, 'left')
  assert.equal(move(p, 'logo', 1, 0, true).sheet?.logo, 'right')
})

test('notes and dividers snap into available space and cannot overlap the scanner areas', () => {
  const p = example(),
    view = plan(p)
  const note = place(p, view, 'text')
  assert.ok(freeSpace(note, view))
  const next = change(p, { items: [note] })
  const divider = place(next, view, 'line')
  assert.ok(freeSpace(divider, view, [note]))
  const both = change(next, { items: [note, divider] })
  assert.doesNotThrow(() => plan(both))
  assert.equal(paperTag(both), paperTag(p))
  assert.throws(() => plan(editItem(both, 1, note)), /Move or remove/)
  for (const box of [
    { x: MARGIN - 1 },
    { x: PAGE.width - 100 },
    { y: BOTTOM - 1 },
    { y: view.detailsTop },
    { y: view.instructionTop },
    { y: view.gridTop },
  ])
    assert.equal(freeSpace({ ...note, ...box }, view), false)
  assert.equal(move(next, 'item-0', -100, -800).sheet?.items?.[0].x, MARGIN)
  assert.equal(move(next, 'item-0', 0, 12, true).sheet?.items?.[0].y, note.y + 12)
  assert.throws(() => place(change(p, { items: Array(10).fill(note) }), view, 'line'), /ten notes/)
})

test('factory limits and unsafe designs are rejected before printing', () => {
  const p = example()
  for (const digits of [0, 1.5, 10])
    assert.throws(() => plan({ ...p, questions: [{ ...grid, integerDigits: digits }] }), /digits/)
  assert.throws(
    () => plan({ ...p, questions: Array(100).fill({ ...grid, integerDigits: 9 }) }),
    /cannot fit safely/
  )
  assert.throws(() => plan(change(p, { columns: 4 })), /cannot fit safely/)
  assert.throws(() => plan(change(p, { offsets: [450], columns: 1 })), /cannot fit safely/)
  assert.throws(() => plan(change(p, { width: 40, columns: 3 })), /cannot fit safely/)
  const bad = change(p, { items: [{ ...place(p, plan(p), 'text'), y: 142 }] })
  assert.throws(() => checkPreset({ ...customPreset(), papers: [bad] }), /Move or remove/)
})

test('custom paper stock preserves the calibrated scanner frame and centres it', () => {
  for (const spec of [
    { version: 2, size: 'a4' },
    { version: 2, size: 'a3' },
    { version: 2, size: 'letter' },
    { version: 2, size: 'custom', custom: { width: 215, height: 330 } },
  ] satisfies SheetDesign[]) {
    const f = pageFrame(spec)
    assert.ok(Math.abs(f.width - PAGE.width * f.scale - 2 * f.x) < 0.001)
    assert.ok(Math.abs(f.height - PAGE.height * f.scale - 2 * f.y) < 0.001)
    assert.ok(Math.min(f.x, f.y) >= -0.001)
  }
  assert.equal(pageFrame().scale, 1)
})

test('template and file schemas reject unversioned, unsafe or non-design data', () => {
  const design = { version: 2 }
  const template = { format: 'AutoMark sheet', design, instructions: 'Use a dark pencil.' }
  assert.deepEqual(templateSchema.parse(template), template)
  for (const extra of [{ answers: ['A'] }, { roster: [] }, { scripts: [] }, { preset: customPreset() }])
    assert.equal(templateSchema.safeParse({ ...template, ...extra }).success, false)
  for (const item of [
    {},
    { version: 1 },
    { version: 3 },
    { ...design, columns: 5 },
    { ...design, size: 'custom' },
    { ...design, size: 'custom', custom: { width: 250, height: 275 } },
    { ...design, width: 18 },
    { ...design, artwork: 'https://example.invalid/image.png' },
    { ...design, artwork: 'data:image/png;base64,AAAA' },
    { ...design, artwork: 'data:image/jpeg;base64,/9j/AAAA' },
    { ...design, order: [1, 1] },
    { ...design, order: [4] },
    { ...design, offsets: [-1] },
    { ...design, fieldOrder: [0, 1, 12] },
    { ...design, font: 'unknown' },
    { ...design, items: [{}] },
    { ...design, heading: 'x'.repeat(153) },
  ])
    assert.equal(sheetDesignSchema.safeParse(item).success, false)
})

test('saving and reopening preserves both the design and its issued layout', () => {
  const p = change(example(), {
    size: 'a3',
    heading: 'Challenge',
    columns: 2,
    order: [1, 0],
    fieldOrder: [0, 2, 1],
  })
  const preset = { ...customPreset(), papers: [p] }
  const written = unpackPreset(packPreset(preset))
  assert.deepEqual(written.papers[0].sheet, p.sheet)
  const initial = createProject(preset)
  const project = { ...initial, issuedSheets: { [p.id]: paperTag(p) } }
  const read = unpackProject(packProject(project))
  assert.deepEqual(read.issuedSheets, project.issuedSheets)
  assert.deepEqual(plan(read.preset.papers[0]), plan(p))
  assert.throws(() => packProject({ ...project, issuedSheets: { [p.id]: paperTag(p) + 1 } }), /issued sheet/)
})

test('issue locks only affect saved copies, cover the complete batch and cannot move after scans', () => {
  const a = example(),
    b = newPaper(2)
  const preset = { ...customPreset(), papers: [a, b] }
  let project = createProject(preset),
    calls = 0
  const desk = {
    current: () => project,
    update: (patch: Partial<Project>, msg?: string, invalidate?: boolean) => {
      assert.equal(invalidate, false)
      assert.match(msg ?? '', /P1, P2/)
      project = { ...project, ...patch }
      calls++
    },
  }
  const modified = { ...preset, papers: [change(a, { fieldOffset: 15 }), b] }
  assert.equal(sheetConflict(project, modified), '')
  assert.throws(() => recordIssue(desk, [b, modified.papers[0]]), /Discard/)
  assert.equal(calls, 0)
  recordIssue(desk, [a, b, a])
  recordIssue(desk, [b])
  assert.equal(calls, 1)
  assert.equal(project.issuedSheets?.[a.id], paperTag(a))
  assert.equal(project.issuedSheets?.[b.id], paperTag(b))
  assert.match(sheetConflict(project, modified), /Withdraw/)
  assert.match(sheetConflict(project, { ...preset, papers: [b] }), /Withdraw/)
  assert.equal(sheetConflict(project, { ...preset, papers: [change(a, { font: 'sans' }), b] }), '')
  const scanned = {
    ...project,
    issuedSheets: undefined,
    scripts: [{ paperId: a.id } as Project['scripts'][number]],
  }
  assert.match(sheetConflict(scanned, modified), /scans/)
})
