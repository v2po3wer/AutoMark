import { test } from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { customPreset, newPaper, newQuestion, rankRule } from '../src/data/presets'
import { rankProject, standardScoring } from '../src/core/scoring'
import type { Script } from '../src/core/types'
import { compareTrial, comparisonCSV, initialTrial, trialError } from '../src/analysis/scoreTrial'

function fixture() {
  const preset = customPreset()
  const paper = preset.papers[0],
    other = newPaper(2)
  preset.papers.push(other)
  paper.questions = Array.from({ length: 6 }, () => ({ ...newQuestion(), right: 2, wrong: -1 }))
  function pupil(id: string, answers: string, status: Script['status'] = 'ready'): Script {
    return {
      id,
      status,
      paperId: paper.id,
      page: 1,
      source: 'quiz.pdf',
      image: '',
      batchId: '1',
      fields: { name: 'Alex' },
      email: 'contact@example.invalid',
      studentCode: id,
      issues: [],
      answers: [...answers].map((c) => (c === '-' ? '' : c)),
    }
  }
  const scripts = [
    pupil('1', 'AA----'),
    pupil('2', '----AA', 'reviewed'),
    pupil('3', 'BBBBBB'),
    pupil('4', 'AAAAAA', 'pending'),
    pupil('5', 'AAAAAA', 'excluded'),
    { ...pupil('6', 'AAAAAA'), paperId: other.id },
  ]
  const gold = rankRule('gold', 'Gold', 1, 1, '#112233')
  const silver = rankRule('silver', 'Silver', 1, 2, '#445566')
  preset.awards = [gold, silver, { ...gold, id: 'other', paperIds: [other.id] }]
  preset.rounds = [
    { ...gold, id: 'final', label: 'Final' },
    { ...silver, by: 'score', min: 0, max: null, id: 'event', label: 'Event' },
  ]
  return { preset, paper, scripts, results: rankProject({ preset, scripts }), trial: initialTrial(paper) }
}

test('A trial uses the entire selected scored paper and never edits the original even with duplicate names', () => {
  const { preset, paper, scripts, results, trial } = fixture()
  const snapshot = structuredClone({ preset, scripts, results })
  const same = compareTrial(preset, paper, results, trial)
  assert.equal(same.rows.length, 3)
  assert.ok(same.rows.every((r) => !r.changed))
  const shifted = compareTrial(preset, paper, results, { ...trial, start: 15 })
  assert.deepEqual(
    shifted.rows.map((r) => r.after.score),
    [19, 19, 9]
  )
  const floored = compareTrial(preset, paper, results, { ...trial, floor: 0 })
  assert.deepEqual(
    floored.rows.filter((r) => r.changed).map((r) => r.after.script.id),
    ['3']
  )
  assert.deepEqual(floored.boundaries.at(-1)?.after, { count: 3, lowest: 0 })
  assert.deepEqual({ preset, scripts, results }, snapshot)
})

test('Final-five tiebreak changes actual certificates and invitations, including overlapping rules', () => {
  const { preset, paper, results, trial } = fixture()
  const out = compareTrial(preset, paper, results, { ...trial, ties: 'last' })
  assert.deepEqual(
    out.rows.map((r) => r.after.rank),
    [2, 1, 3]
  )
  assert.deepEqual(
    out.rows.map((r) => [r.score, r.certificate, r.rounds]),
    [
      [false, true, true],
      [false, false, false],
      [false, false, false],
    ]
  )
  assert.deepEqual(
    out.boundaries.map((r) => [r.rule.id, r.joined, r.left]),
    [
      ['gold', 0, 1],
      ['silver', 1, 0],
      ['final', 0, 1],
      ['event', 0, 0],
    ]
  )
  assert.deepEqual(out.boundaries[1].before, { count: 0, lowest: null })
  assert.deepEqual(out.boundaries[1].after, { count: 1, lowest: 4 })
})

test('Dropping, awarding and replacing the key use normal outcomes and preserve the original answers', () => {
  const { preset, paper, results, trial } = fixture()
  for (const [action, expected] of [
    ['drop', [2, 4, -5]],
    ['credit', [4, 6, -3]],
    ['key', [1, 4, -3]],
  ] as const) {
    const out = compareTrial(preset, paper, results, {
      ...trial,
      question: { index: 0, action, answer: 'B' },
    })
    assert.deepEqual(
      out.rows.map((r) => r.after.score),
      expected
    )
    assert.equal(out.rows[0].after.maximum, action === 'drop' ? 10 : 12)
  }
  assert.equal(paper.questions[0].correct, 'A')
  assert.equal(results[0].script.answers[0], 'A')
})

test('A trial keeps best-N, scaling, rounding, paper-specific tiebreaks and multi-answer partial credit', () => {
  const { preset, paper, scripts } = fixture()
  preset.ties = 'all'
  preset.tieBreaks = [{ kind: 'highest', from: 1, to: 5, paperId: paper.id }]
  paper.questions[0] = { ...paper.questions[0], mode: 'all', partial: 'subset' }
  paper.scoring = { ...standardScoring, best: 2, scale: 1.75, rounding: 'down', step: 0.5 }
  const base = rankProject({ preset, scripts })
  const out = compareTrial(preset, paper, base, {
    ...initialTrial(paper),
    start: 1,
    question: { index: 0, action: 'key', answer: 'AC' },
  })
  const expected = structuredClone(preset)
  expected.papers[0].questions[0].correct = 'AC'
  expected.papers[0].scoring!.start = 1
  const actual = rankProject({ preset: expected, scripts }).filter((r) => r.paper.id === paper.id)
  for (const row of out.rows) {
    const match = actual.find((x) => x.script.id === row.after.script.id)!
    assert.deepEqual(
      [row.after.score, row.after.rank, row.after.marks],
      [match.score, match.rank, match.marks]
    )
  }
  assert.equal(out.rows.find((r) => r.after.script.id === '1')?.after.marks[0], 1)
})

test('Invalid trials and spreadsheet formula prefixes are handled, and filtered exports omit emails', () => {
  const { preset, paper, results, trial } = fixture()
  for (const value of [NaN, Infinity, -Infinity, -10001, 10001, 0.00001]) {
    assert.ok(trialError(paper, { ...trial, start: value }))
    assert.ok(trialError(paper, { ...trial, floor: value }))
    assert.throws(() => compareTrial(preset, paper, results, { ...trial, floor: value }))
  }
  assert.equal(trialError(paper, { ...trial, start: -10000, floor: 9999.9999 }), undefined)
  assert.ok(trialError(paper, { ...trial, question: { index: 0, action: 'key', answer: '' } }))
  const negative = { ...paper, scoring: { ...standardScoring, ceiling: -3 } }
  assert.ok(trialError(negative, { ...trial, floor: 0 }))
  results[0].student = '=1+1'
  const out = compareTrial(preset, paper, results, { ...trial, start: -3 })
  const text = new TextDecoder().decode(comparisonCSV(out, out.rows.slice(0, 1)))
  assert.ok(!text.includes('@'))
  const rows = Papa.parse<string[]>(text).data
  assert.equal(rows.length, 2)
  assert.equal(rows[1][0], 'What-if scoring')
  assert.equal(rows[1][3], "'=1+1")
  assert.equal(rows[1][6], '-3')
})

test('A first-place-only trial preserves a shared second rank', () => {
  const { preset, paper, scripts, trial } = fixture()
  scripts[2].answers = Array(6).fill('A')
  const rows = rankProject({ preset, scripts })
  const scenario = { ...trial, ties: 'highest' as const }
  assert.deepEqual(
    compareTrial(preset, paper, rows, { ...scenario, firstOnly: true }).rows.map((r) => r.after.rank),
    [1, 2, 2]
  )
  assert.deepEqual(
    compareTrial(preset, paper, rows, scenario).rows.map((r) => r.after.rank),
    [1, 3, 2]
  )
})

test('Trial exports distinguish multi-answer keys and preserve the effective question priority', () => {
  const { preset, paper, scripts, trial } = fixture()
  preset.ties = 'all'
  preset.tieBreaks = [{ kind: 'order', from: 1, to: 6, order: [6, 3, 5, 2, 8] }]
  paper.questions[2].voided = 'drop'
  paper.questions[4].voided = 'credit'
  for (const mode of ['one', 'all'] as const) {
    paper.questions[0].mode = mode
    const base = rankProject({ preset, scripts })
    const out = compareTrial(preset, paper, base, {
      ...trial,
      question: { index: 0, action: 'key', answer: 'BA' },
    })
    const text = new TextDecoder().decode(comparisonCSV(out, out.rows))
    const [names, row] = Papa.parse<string[]>(text).data
    assert.equal(
      row[names.indexOf('Trial question')],
      mode === 'one' ? 'Q1 key AB (any one)' : 'Q1 key AB (all required)'
    )
    assert.equal(row[names.indexOf('Trial tiebreak')], 'All ties · Question priority Q6, Q2')
  }
})

test('Removing a fractional floor keeps the ceiling and exports exact score changes and eligibility', () => {
  const { preset, paper, scripts } = fixture()
  paper.scoring = { ...standardScoring, start: 0.0001, floor: 0.0001, ceiling: 4.0002 }
  const out = compareTrial(preset, paper, rankProject({ preset, scripts }), {
    ...initialTrial(paper),
    start: 0.0003,
    floor: null,
  })
  assert.deepEqual(
    out.rows.map(({ before, after, rounds }) => [before.score, after.score, rounds]),
    [
      [4.0001, 4.0002, false],
      [4.0001, 4.0002, false],
      [0.0001, -5.9997, true],
    ]
  )
  assert.equal(out.boundaries.find((b) => b.rule.id === 'event')?.left, 1)
  const text = new TextDecoder().decode(comparisonCSV(out, out.rows))
  const [names, ...rows] = Papa.parse<string[]>(text).data
  assert.deepEqual(
    rows.map((row) => row[names.indexOf('Change')]),
    ['0.0001', '0.0001', '-5.9998']
  )
  assert.ok(rows.every((row) => row[names.indexOf('Trial maximum')] === '4.0002'))
  assert.ok(rows.every((row) => row[names.indexOf('Trial minimum')] === 'None'))
})
