import test from 'node:test'
import assert from 'node:assert/strict'
import { readSheet, type ScanRead } from '../src/scan'
import { Report } from '../tools/optical-lab-metrics'
import {
  answers,
  assignment,
  condition,
  printed,
  profile,
  samples,
  templates,
  simulated,
  type Trial,
} from '../tools/optical-lab-pages'

test('full scanner trial covers all conditions with a reproducible non-overlapping page ledger', () => {
  const seen = new Set<string>()
  const counts: Record<string, number> = {}
  const conditions = new Set<string>()
  for (let i = 0; i < 25000; i++) {
    const { cohort, serial } = assignment(i, false)
    const id = cohort + '/' + serial
    assert(!seen.has(id))
    seen.add(id)
    counts[cohort] = (counts[cohort] ?? 0) + 1
    if (cohort === 'ordinary' || cohort === 'stress') {
      conditions.add(JSON.stringify(profile(condition(serial, 2027), cohort === 'stress')))
    }
  }
  assert.deepEqual(counts, {
    printed: 1000,
    ordinary: 14000,
    stress: 5000,
    ambiguous: 3000,
    routing: 1500,
    manual: 500,
  })
  assert.equal(conditions.size, 1024)
  assert.throws(() => profile(-1))
  assert.throws(() => profile(512))
})

test('changing a marking key cannot change the answer truth or generated pupil code', () => {
  const paper = samples().papers[0]
  const p = { ...paper, questions: paper.questions.map((q) => ({ ...q, correct: 'B', right: 7 })) }
  const truth = answers(paper, 2027, 0)
  assert.deepEqual(answers(p, 2027, 0), truth)
  assert.notDeepEqual(answers(p, 2027, 1), truth)
})

test('a warning on one answer cannot hide an unflagged mistake on another', () => {
  const papers = samples().papers
  const pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
  const truth = {
    paperId: papers[0].id,
    code: '900',
    choices: { team: 'Oak' },
    answers: ['A', 'B', ''],
    review: new Map(),
  }
  const trial: Trial = { index: 3, cohort: 'ordinary', papers, truth, pixels }
  const wrong: ScanRead = {
    paperId: truth.paperId,
    studentCode: truth.code,
    fields: truth.choices,
    answers: ['C', 'B', 'A'],
    issues: [],
    ink: [],
    upright: pixels,
  }
  const report = new Report()
  report.accept(trial, wrong, 1)
  report.accept(trial, { ...wrong, issues: [{ kind: 'answer', question: 0, message: 'Check mark' }] }, 2)
  report.accept(
    trial,
    { ...wrong, answers: [], paperId: '', issues: [{ kind: 'registration', message: 'Rescan' }] },
    3
  )
  const results = report.finish()
  assert.equal(results.pages, 3)
  assert.equal(results.assessments.routed, 2)
  assert.equal(results.assessments.clearAnswers, 6)
  assert.equal(results.assessments.flaggedErrors, 1)
  assert.equal(results.assessments.blankErrors, 2)
  assert.equal(results.assessments.unflaggedErrors, 3)
  assert.equal(results.assessments.automaticAnswers, 3)
  assert.equal(results.assessments.silentAnswers, 2)
  assert.equal(results.assessments.silentPages, 1)
  assert.equal(results.assessments.silentPageRate, 1)
  assert.equal(results.assessments.requestedItemRecall, null)
})

test('a guessed ambiguous response is excluded from accuracy and still counts as a silent miss', () => {
  const papers = samples().papers
  const pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
  const truth: Trial['truth'] = {
    paperId: papers[0].id,
    code: '910',
    choices: { team: 'Oak' },
    answers: ['A', 'B'],
    review: new Map([[0, 'cross']]),
  }
  const trial: Trial = { index: 7, cohort: 'ambiguous', papers, truth, pixels }
  const read: ScanRead = {
    paperId: truth.paperId,
    studentCode: truth.code,
    fields: truth.choices,
    answers: ['A', 'B'],
    issues: [],
    ink: [],
    upright: pixels,
  }
  const report = new Report()
  report.accept(trial, read, 5)
  const r = report.finish()
  assert.equal(r.assessments.exactAnswers, 1)
  assert.equal(r.assessments.clearAnswers, 1)
  assert.equal(r.assessments.silentPages, 1)
  assert.equal(r.assessments.exactPages, 0)
  assert.deepEqual(r.reviewByType.cross, { attempts: 1, passes: 0 })
})

test('rasterised printed sheets check actual route, choice, negative integer and zero without metadata', async () => {
  const lab = samples()
  const indices: number[] = []
  for (let i = 0; i < 10000 && indices.length < 2; i++) {
    const { cohort, serial } = assignment(i, false)
    if (cohort !== 'printed' || serial % lab.papers.length !== 6) continue
    const first = answers(lab.papers[6], 2027, i).answers[0]
    if ((indices.length === 0 && first.startsWith('-')) || (indices.length === 1 && first === '0'))
      indices.push(i)
  }
  assert.equal(indices.length, 2)
  for (const { pixels, papers, truth } of await printed(lab, indices, 2027)) {
    const r = readSheet(pixels, papers)
    assert.equal(r.paperId, truth.paperId)
    assert.equal(r.studentCode, truth.code)
    assert.deepEqual(r.answers, truth.answers)
    assert.deepEqual(r.fields, truth.choices)
  }
})

test('raster trial ledger demands human review on manual entries and blocks conflicting candidate codes', async () => {
  const lab = samples()
  // Generate only the two source templates needed in this regression.
  const subset = { ...lab, preset: { ...lab.preset, papers: [lab.papers[0], lab.mixed] } }
  const bases = await templates(subset)
  const report = new Report()
  for (let i = 0; i < 100; i++) {
    const { cohort, serial } = assignment(i, false)
    if (cohort !== 'manual' && !(cohort === 'routing' && serial === 1)) continue
    const t = await simulated(lab, bases, i, 2027, false)
    const r = readSheet(t.pixels, t.papers)
    report.accept(t, r, 1)
  }
  const results = report.finish()
  assert.deepEqual(results.controls.byFault.mixed, { attempts: 1, passes: 1 })
  assert.deepEqual(results.reviewByType.manual, { attempts: 4, passes: 4 })
  assert.deepEqual(results.reviewByType.gridDouble, { attempts: 1, passes: 1 })
  assert.equal(results.assessments.automatic, 0)
  assert.equal(results.assessments.silentPageRate, null)
})

test('printed custom layouts survive optical reading on different paper stock', async () => {
  const lab = samples()
  const ids = [7, 15, 23].map((serial) =>
    Array.from({ length: 600 }, (_, i) => i).find((i) => {
      const a = assignment(i, false)
      return a.cohort === 'printed' && a.serial === serial
    })!
  )
  const copies = await printed(lab, ids, 2027)
  assert.deepEqual(
    copies.map((x) => x.treatment),
    ['a4', 'a3', 'letter']
  )
  for (const { pixels, papers, truth } of copies) {
    const read = readSheet(pixels, papers)
    assert.equal(read.paperId, truth.paperId)
    assert.equal(read.studentCode, truth.code)
    assert.deepEqual(read.answers, truth.answers)
    assert.deepEqual(read.fields, truth.choices)
  }
})
