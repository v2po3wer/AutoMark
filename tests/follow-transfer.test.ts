import assert from 'node:assert/strict'
import test from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createProject, customPreset, newQuestion } from '../src/data/presets'
import { packProject, unpackProject } from '../src/core/archive'
import { standardScoring } from '../src/core/scoring'
import type { Project, Script } from '../src/core/types'
import { makeSheets, readSheet } from '../src/scan'
import { PAGE } from '../src/scan/layout'
import { applyChanges, createRound } from '../src/rounds/actions'
import type { Candidate } from '../src/rounds/link'
import { standings, type RoundDefinition } from '../src/rounds/model'
import { makeChild, importChild, scanProblem } from '../src/rounds/transfer'

const definition: RoundDefinition = {
  title: 'Practice stage',
  date: '',
  options: 5,
  questions: [
    { ...newQuestion(), correct: 'C', right: 3 },
    { ...newQuestion(), correct: 'ABE', mode: 'all', right: 5 },
    {
      ...newQuestion(),
      correct: '-45',
      mode: 'integer',
      integerDigits: 2,
      integerSigned: true,
      integerGrid: true,
      right: 2,
    },
  ],
}

function prepare() {
  const parent = createProject(customPreset(), 'Practice event')
  const pool: Candidate[] = ['Alex Long', 'Alex Long', 'Beth Silver', 'Craig Holt', 'Dee Kim'].map(
    (name, i) => ({
      name,
      code: String(i + 40),
      score: 10 - i,
      maximum: 10,
      rank: i + 1,
      size: 5,
      scriptId: 'pupil-' + i,
      paper: 'Initial',
      paperId: 'first',
      groups: [],
      invites: [],
    })
  )
  const round = createRound(
    definition,
    undefined,
    { kind: 'all' },
    pool,
    new Set(pool.map((c) => c.scriptId))
  )
  round.entries[0].notes = 'Second marker'
  round.entries[2].status = 'absent'
  round.entries[3].status = 'withdrawn'
  parent.progression = { rounds: [round] }
  const child = makeChild(parent, round)
  return { parent, round, child }
}
function reviewed(child: Project, i: number): Script {
  const { code, name, paperId } = child.roster[i]
  return {
    id: 'return-' + i,
    manual: true,
    paperId,
    batchId: 'entry',
    source: 'Desk',
    page: i + 1,
    studentCode: code,
    registerName: name,
    image: '',
    email: '',
    fields: { name },
    issues: [],
    status: 'reviewed',
    answers: ['C', 'ABE', '-45'],
  }
}
function completed() {
  const { parent, round, child } = prepare()
  child.scripts = [reviewed(child, 1), reviewed(child, 0)]
  child.confirmed = true
  return { parent, round, child }
}

test('Linked projects retain the round ID and distinct issue code, omit absent and withdrawn entrants and carry no mail settings', () => {
  const { parent, round, child } = prepare()
  assert.equal(scanProblem(round), undefined)
  assert.equal(child.preset.papers.length, 1)
  assert.equal(child.preset.papers[0].id, round.id)
  assert.equal(child.preset.papers[0].code, child.roundLink?.paperCode)
  assert.notEqual(child.preset.papers[0].code, makeChild(parent, round).preset.papers[0].code)
  assert.deepEqual(child.roundLink?.participants, [
    { code: '1', scriptId: 'pupil-0' },
    { code: '2', scriptId: 'pupil-1' },
    { code: '5', scriptId: 'pupil-4' },
  ])
  assert.deepEqual(
    child.roster.map((r) => [r.code, r.email]),
    [
      ['1', ''],
      ['2', ''],
      ['5', ''],
    ]
  )
  assert.deepEqual(child.expectedScripts, { [round.id]: 3 })
  assert.equal(child.progression, undefined)
  assert.deepEqual(child.scripts, [])
  assert.deepEqual(child.sent, {})
  assert.deepEqual(unpackProject(packProject(child)).roundLink, child.roundLink)
  assert.throws(() => makeChild(parent, { ...round, confirmedAt: new Date().toISOString() }), /Reopen/)
  round.entries[0].name = 'N'.repeat(121)
  assert.match(scanProblem(round)!, /120/)
  for (const e of round.entries) e.status = 'absent'
  assert.throws(() => makeChild(parent, round), /No candidates/)
})

test('Reviewed results map by original identity across an archive and keep notes and omitted records', () => {
  const { round, child } = completed()
  child.scripts[1].answers = ['C', '', '0']
  const imported = importChild(round, unpackProject(packProject(child)))
  assert.deepEqual(
    imported.changes.map((c) => c.scriptId),
    ['pupil-1', 'pupil-0']
  )
  assert.deepEqual([imported.received, imported.omitted], [2, 3])
  const updated = applyChanges(round, imported.changes, 'scan')
  assert.deepEqual(
    standings(updated).map((s) => [s.entry.code, s.score]),
    [
      ['2', 10],
      ['1', 3],
    ]
  )
  assert.equal(updated.entries[0].notes, 'Second marker')
  assert.deepEqual(updated.entries.slice(2), round.entries.slice(2))
  assert.equal(round.entries[0].status, 'pending')
  assert.deepEqual(importChild(updated, child).changes, [])
})

test('Return requires the exact reviewed register, paper, key, scoring policy and active candidate identities', () => {
  const { round, child } = completed()
  function reject(change: (p: Project) => void, match: RegExp) {
    const edited = structuredClone(child)
    change(edited)
    assert.throws(() => importChild(round, edited), match)
  }
  reject((p) => {
    p.roundLink = undefined
  }, /created for this round/)
  reject((p) => {
    p.roundLink!.roundId = 'other'
  }, /created for this round/)
  reject((p) => {
    p.preset.papers[0].code = 'OTHER'
  }, /created for this round/)
  reject((p) => {
    p.preset.papers[0].questions[0].correct = 'D'
  }, /answer key/)
  reject((p) => {
    p.preset.papers[0].questions[2].integerGrid = false
  }, /scoring/)
  reject((p) => {
    p.preset.papers[0].scoring = { ...standardScoring, start: 20 }
  }, /scoring/)
  reject((p) => {
    p.confirmed = false
  }, /confirm/)
  reject((p) => {
    p.importWarnings = ['Interrupted']
  }, /review/)
  reject((p) => {
    p.scripts[1].status = 'pending'
  }, /review/)
  reject((p) => {
    p.scripts[1].studentCode = '9'
  }, /verified link/)
  reject((p) => {
    p.scripts[1].studentCode = '2'
  }, /duplicate scans/)
  reject((p) => {
    p.scripts[1].registerName = 'Other'
  }, /different name/)
  reject((p) => {
    p.scripts[1].fields.name = 'Other'
  }, /different name/)
  reject((p) => {
    p.roster[1].name = 'Other'
  }, /different name/)
  reject((p) => {
    p.retiredCodes = ['2']
  }, /verified link/)
  reject((p) => {
    p.roundLink!.participants[1].scriptId = 'other'
  }, /verified link/)
  reject((p) => {
    p.scripts[1].answers[2] = '123'
  }, /Check the marks/)
  reject((p) => {
    p.scripts[1].unmarked = [1]
  }, /incomplete marks/)
  reject((p) => {
    p.scripts.forEach((s) => {
      s.status = 'excluded'
    })
  }, /No reviewed/)
  assert.throws(() => importChild({ ...round, confirmedAt: new Date().toISOString() }, child), /Reopen/)
  round.entries[1].status = 'withdrawn'
  assert.throws(() => importChild(round, child), /withdrawn/)
})

test('Portable child projects reject duplicate or malformed register links', () => {
  const { child } = prepare()
  const broken = structuredClone(child)
  broken.roundLink!.participants[1].code = broken.roundLink!.participants[0].code
  assert.throws(() => packProject(broken), /Duplicate candidate/)
  child.roundLink!.paperCode = 'invalid'
  assert.throws(() => packProject(child), /paperCode/)
})

test('A personalised PDF optically routes and scores mixed responses through an exported child project', async () => {
  const { round, child } = prepare()
  const paper = child.preset.papers[0]
  const student = child.roster[1]
  const marks = ['C', 'ABE', '-45']
  const data = await makeSheets(child.preset, [{ paper, student, marks }])
  const doc = await getDocument({ data, isEvalSupported: false }).promise
  try {
    const page = await doc.getPage(1)
    const viewport = page.getViewport({ scale: 1240 / PAGE.width })
    const factory = doc.canvasFactory as {
      create: (w: number, h: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
    }
    const { canvas, context } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
    await page.render({ canvas, viewport, background: 'white' }).promise
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const read = readSheet(pixels, child.preset.papers)
    assert.equal(read.paperId, round.id)
    assert.equal(read.studentCode, student.code)
    assert.deepEqual(read.answers, marks)
    child.scripts = [
      {
        id: 'reviewed',
        paperId: read.paperId,
        batchId: 'scan',
        page: 1,
        source: 'Practice.pdf',
        image: canvas.toDataURL('image/jpeg', 0.8),
        fields: { name: student.name },
        registerName: student.name,
        email: '',
        studentCode: read.studentCode,
        status: 'reviewed',
        issues: read.issues,
        answers: read.answers,
      },
    ]
    child.confirmed = true
    const reopened = unpackProject(packProject(child))
    const preview = importChild(round, reopened)
    assert.equal(preview.omitted, 4)
    const imported = applyChanges(round, preview.changes, 'scan')
    assert.deepEqual(
      standings(imported).map((s) => [s.entry.scriptId, s.score, s.maximum]),
      [['pupil-1', 10, 10]]
    )
    page.cleanup()
  } finally {
    await doc.destroy()
  }
})
