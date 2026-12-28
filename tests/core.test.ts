import { fixturePreset } from './fixture'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset, newQuestion } from '../src/data/presets'
import { maxScore, rankProject, scoreOne, total, outcome, questionPoints } from '../src/core/scoring'
import { packPreset, unpackPreset, packProject, unpackProject } from '../src/core/archive'
import { parseRoster, rosterCSV, resultsCSV } from '../src/core/io'
import type { Paper, Script, TieBreak } from '../src/core/types'

function script(paper: Paper, id: string, answers?: string[]): Script {
  return {
    id,
    paperId: paper.id,
    page: 1,
    source: 'tests.pdf',
    image: 'data:image/jpeg;base64,/9j/2Q==',
    batchId: 'test',
    status: 'ready',
    answers: answers ?? paper.questions.map((q) => q.correct),
    fields: {
      name: 'Example ' + id,
      ...Object.fromEntries(paper.fields.filter((f) => f.kind === 'choice').map((f) => [f.id, f.options[0]])),
    },
    studentCode: '',
    email: '',
    issues: [],
  }
}
const preset = () =>
  fixturePreset(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  )
test('Fixture has three distinct keys, the correct fields and all three score bands', () => {
  const p = preset()
  assert.equal(new Set(p.papers.map((v) => v.questions.map((q) => q.correct).join(''))).size, 3)
  for (const [i, paper] of p.papers.entries()) {
    assert.equal(paper.fields[1].id, i === 0 ? 'form' : 'set')
    assert.equal(paper.questions.length, 25)
    assert.equal(maxScore(paper), 125)
    assert.equal(scoreOne(paper, script(paper, 'S')).score, 125)
    assert.equal(
      scoreOne(
        paper,
        script(
          paper,
          'X',
          paper.questions.map((q) => (q.correct === 'A' ? 'B' : 'A'))
        )
      ).score,
      -25
    )
    assert.equal(scoreOne(paper, script(paper, 'B', Array(25).fill(''))).score, 0)
    assert.deepEqual(
      paper.questions.slice(9, 21).map((q) => q.wrong),
      [0, ...Array(10).fill(-1), -3]
    )
  }
})
test('one-of and exact sets, omitted, penalties, decimal points', () => {
  const q = { ...newQuestion(), correct: 'BD', right: 1.75, wrong: -0.5, blank: 0.25 }
  assert.equal(outcome(q, 'B'), 'correct')
  assert.equal(outcome(q, 'D'), 'correct')
  assert.equal(outcome(q, 'BD'), 'wrong')
  assert.equal(questionPoints(q, ''), 0.25)
  assert.equal(questionPoints({ ...q, mode: 'all' }, 'DB'), 1.75)
  assert.equal(questionPoints({ ...q, mode: 'all' }, 'B'), -0.5)
  assert.equal(questionPoints({ ...q, mode: 'all' }, 'ABD'), -0.5)
  assert.equal(total([0.1, 0.2]), 0.3)
})
test('year-specific ranks and pending/excluded isolation', () => {
  const p = createProject(preset())
  p.scripts = p.preset.papers.flatMap((paper) => [
    script(paper, paper.id + 'x'),
    script(paper, paper.id + 'y'),
    script(paper, paper.id + 'z', Array(25).fill('')),
  ])
  p.scripts[0].status = 'pending'
  p.scripts[1].status = 'excluded'
  const out = rankProject(p)
  assert.deepEqual(
    out.map((r) => r.rank),
    [1, 1, 1, 3, 1, 1, 3]
  )
  assert.equal(out[0].size, 1)
  assert.equal(out[1].percentile, 100)
  assert.equal(out[3].percentile, 100 / 3)
})
test('Award and invitation boundaries including participation after rank 90', () => {
  const p = preset(),
    paper = p.papers[0]
  paper.questions = Array.from({ length: 8 }, (_, i) => ({ ...newQuestion(), right: 2 ** i }))
  const scripts = Array.from({ length: 152 }, (_, i) =>
    script(
      paper,
      String(i + 1),
      paper.questions.map((_, j) => (((152 - i) >> j) & 1 ? 'A' : ''))
    )
  )
  const out = rankProject({ preset: p, scripts })
  for (const [lo, hi, label] of [
    [1, 1, 'Champion'],
    [2, 6, 'Distinction'],
    [7, 25, 'Gold'],
    [26, 50, 'Silver'],
    [51, 90, 'Bronze'],
    [91, 152, 'Participation'],
  ] as const)
    for (let i = lo; i <= hi; i++) assert.equal(out[i - 1].certificate?.label, label)
  assert.equal(out.filter((r) => r.invites.length).length, 25)
  p.awards = [{ ...p.awards[0], by: 'score', min: 151, max: null }]
  p.rounds = [{ ...p.rounds[0], by: 'percentile', min: 75, max: 100 }]
  const changed = rankProject({ preset: p, scripts })
  assert.equal(changed.filter((r) => r.certificate).length, 2)
  assert.equal(changed.filter((r) => r.invites.length).length, 39)
})
test('tiebreak order, shared ranks, first only, last N, hardest and observed difficulty', () => {
  const p = customPreset(),
    paper = p.papers[0]
  paper.questions = Array.from({ length: 8 }, newQuestion)
  const scripts = ['AAA-----', 'A-----AA', 'A-AA-A--', 'AA------', '-----A-A', 'A---A---', 'A-A-----'].map(
    (a, i) =>
      script(
        paper,
        String(i),
        a.split('').map((v) => (v === '-' ? '' : v))
      )
  )
  const result = () => rankProject({ preset: p, scripts })
  const ranks = () => result().map((r) => r.rank)
  assert.deepEqual(ranks(), [1, 2, 2, 4, 4, 4, 4])
  p.ties = 'first'
  p.tieBreaks = [{ kind: 'last', from: 1, to: 5 }]
  assert.deepEqual(ranks(), [1, 2, 2, 4, 4, 4, 4])
  p.ties = 'all'
  assert.deepEqual(ranks(), [1, 2, 3, 4, 5, 6, 6])
  for (const kind of ['range', 'highest', 'countback', 'rarest', 'correct', 'errors'] as TieBreak['kind'][]) {
    p.tieBreaks = [{ kind, from: 1, to: 3 }]
    const out = result()
    if (kind === 'highest' || kind === 'countback' || kind === 'rarest') assert.equal(out[1].script.id, '1')
    if (kind === 'range') assert.equal(out[1].script.id, '0')
    if (kind === 'correct' || kind === 'errors') assert.equal(out[2].rank, 2)
    assert.equal(out[1].tieNotes?.length, 1)
  }
  p.tieBreaks = [
    { kind: 'correct', from: 1, to: 3 },
    { kind: 'highest', from: 1, to: 3 },
  ]
  assert.equal(result()[1].script.id, '1')
  scripts[2].status = 'excluded'
  p.ties = 'first'
  assert.deepEqual(ranks(), [1, 2, 3, 3, 3, 3])
})
test('portable files preserve data, reject invalid keys and separate settings from pupil information', () => {
  const p = createProject(preset())
  p.scripts = [script(p.preset.papers[0], 'abcd')]
  assert.deepEqual(unpackProject(packProject(p)), p)
  const settings = packPreset(p.preset)
  assert.ok(!new TextDecoder().decode(settings).includes('Example abcd'))
  assert.deepEqual(unpackPreset(settings), p.preset)
  p.preset.papers[1].questions[0].correct = 'J'
  assert.throws(() => packPreset(p.preset))
  assert.throws(() => unpackProject(settings))
})
test('CSV register, duplicates, options, formula-safe output', () => {
  const p = preset()
  const roster = parseRoster(
    'Name,Paper,Code,Email,House,Set,Form\n"Rose, A",P7,9,rose@example.invalid,Red,,B',
    p
  )
  assert.equal(roster[0].fields.form, 'B')
  assert.deepEqual(parseRoster(new TextDecoder().decode(rosterCSV(p, roster)), p), roster)
  assert.throws(() => parseRoster('Name,Paper,Code\nOne,P7,9\nTwo,P8,9', p))
  assert.throws(() => parseRoster('Name,Paper,House\nOne,P7,X', p))
  const s = script(p.papers[0], 'y')
  s.fields.name = '=1+1'
  assert.ok(new TextDecoder().decode(resultsCSV(rankProject({ preset: p, scripts: [s] }))).includes("'=1+1"))
})

import { finalise, standardScoring } from '../src/core/scoring'
test('starting credit, minimum zero, caps, best N, scaling and rounding order', () => {
  const paper = preset().papers[0]
  paper.scoring = { ...standardScoring, start: 15 }
  assert.equal(maxScore(paper), 140)
  assert.equal(finalise(paper, [-15]).score, 0)
  assert.equal(finalise(paper, [0]).score, 15)
  paper.scoring = { ...standardScoring, floor: 0 }
  assert.equal(finalise(paper, [-5, -2, 3]).score, 0)
  paper.scoring = {
    ...standardScoring,
    start: 3,
    best: 2,
    scale: 1.5,
    rounding: 'nearest',
    step: 1,
    ceiling: 12,
  }
  const out = finalise(paper, [2, 4, 0, -1])
  assert.equal(out.score, 12)
  assert.equal(total([5, ...out.adjustments.map((a) => a.points)]), 12)
  paper.scoring = { ...standardScoring, rounding: 'nearest', step: 0.5 }
  assert.equal(finalise(paper, [-2.25]).score, -2.5)
  paper.scoring.rounding = 'up'
  assert.equal(finalise(paper, [-2.25]).score, -2)
})
test('partial marking modes and cancelled questions', () => {
  const q = {
    ...newQuestion(),
    right: 6,
    wrong: -1,
    mode: 'all' as const,
    correct: 'ABC',
    partial: 'subset' as const,
  }
  assert.equal(questionPoints(q, 'AB'), 4)
  assert.equal(questionPoints(q, 'ABD'), -1)
  assert.equal(questionPoints({ ...q, partial: 'balanced' }, 'ABD'), 2)
  assert.equal(questionPoints({ ...q, voided: 'drop' }, 'ABC'), 0)
  assert.equal(questionPoints({ ...q, voided: 'credit' }, ''), 6)
})

import { copyScoring } from '../src/core/scoring'
test('copying marks across papers keeps answer keys, partial credit and cancelled items', () => {
  const [a, b] = preset().papers
  a.scoring = { ...standardScoring, start: 15, floor: 0, best: 20 }
  a.questions[0].right = 4.5
  b.questions[0] = { ...b.questions[0], mode: 'all', correct: 'AC', partial: 'balanced' }
  b.questions[2].voided = 'drop'
  const old = structuredClone(b)
  const c = copyScoring(a, b, true, true)
  assert.equal(c.scoring?.start, 15)
  assert.equal(c.scoring?.floor, 0)
  assert.equal(c.questions[0].right, 4.5)
  assert.deepEqual(
    c.questions.map((q) => q.correct),
    old.questions.map((q) => q.correct)
  )
  assert.equal(c.questions[0].partial, 'balanced')
  assert.equal(c.questions[2].voided, 'drop')
  assert.deepEqual(b, old)
  const short = { ...b, questions: b.questions.slice(0, 12) }
  assert.throws(() => copyScoring(a, short, true, false), /same number/)
  assert.throws(() => copyScoring(a, short, false, true), /best N/)
})
test('manual question priority and range marks break ties only on the chosen paper', () => {
  const p = preset()
  const [a, b] = p.papers
  for (const paper of [a, b]) paper.questions = Array.from({ length: 6 }, newQuestion)
  const scripts = [a, b].flatMap((paper) => [
    script(paper, paper.id + '-1', ['A', 'A', '', '', '', '']),
    script(paper, paper.id + '-2', ['', '', 'A', '', '', 'A']),
  ])
  p.ties = 'all'
  p.tieBreaks = [{ kind: 'order', order: [5, 6, 2], from: 1, to: 5, paperId: a.id }]
  const rows = () => rankProject({ preset: unpackPreset(packPreset(p)), scripts })
  assert.deepEqual(
    rows().map((r) => r.rank),
    [1, 2, 1, 1]
  )
  assert.equal(rows()[0].script.id, a.id + '-2')
  p.tieBreaks.push({ kind: 'rangeMarks', from: 1, to: 3, paperId: b.id })
  assert.deepEqual(
    rows().map((r) => r.rank),
    [1, 2, 1, 2]
  )
  assert.equal(rows()[2].script.id, b.id + '-1')
  p.tieBreaks[0].order = [4, 4]
  assert.throws(() => packPreset(p), /priority/)
})
