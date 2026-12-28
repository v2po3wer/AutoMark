import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scoreOne } from '../src/core/scoring'
import type { Paper, Script, Question } from '../src/core/types'
import {
  axis,
  histogram,
  cutoffs,
  itemTable,
  scaleFor,
  summary,
  groupsFor,
  compareGroups,
  matches,
  questionsFor,
  answerBreakdown,
  valueFor,
  rankRows,
} from '../src/analysis/metrics'

const q1: Question = { correct: 'AC', mode: 'one', right: 5, wrong: -1, blank: 0 }
const q2: Question = { correct: 'AC', mode: 'all', right: 6, wrong: -2, blank: 0 }
const y7: Paper = {
  id: '7',
  code: 'P7',
  year: '7',
  title: 'Year 7',
  options: 5,
  instructions: '',
  questions: [q1, q2],
  fields: [
    { id: 'pupil', label: 'Name', kind: 'text', required: true, role: 'name', options: [] },
    {
      id: 'h7',
      label: 'House',
      kind: 'choice',
      required: false,
      role: 'other',
      options: ['Blue', 'Gold', 'Red', 'Green'],
    },
    { id: 'form', label: 'Form', kind: 'choice', required: false, role: 'other', options: ['A', 'B'] },
  ],
}
const y8: Paper = {
  ...y7,
  id: '8',
  code: 'P8',
  year: '8',
  title: 'Year 8',
  fields: [y7.fields[0], { ...y7.fields[1], id: 'h8', label: 'house' }],
  questions: [{ ...q1, correct: 'B' }],
}
function row(name: string, paper: Paper, answers: string[], fields: Record<string, string>) {
  const script: Script = {
    id: name,
    source: 'Pages',
    page: 1,
    studentCode: name.slice(-2),
    paperId: paper.id,
    image: '',
    answers,
    fields: { pupil: name, ...fields },
    email: '',
    issues: [],
    status: 'reviewed',
    batchId: '1',
  }
  return scoreOne(paper, script)
}
const cohort = [
  row('Alice 10', y7, ['C', 'AC'], { h7: 'Red', form: 'B' }),
  row('Alice 2', y7, ['B', 'A'], { h7: 'Gold', form: 'A' }),
  row('Charlie 3', y7, ['D', ''], { h7: 'Red' }),
  row('Dylan 4', y7, ['', 'CA'], {}),
  row('Evan 5', y8, ['B'], { h8: 'Red' }),
]
test('distributions preserve negative marks, interpolate quartiles and use population spread', () => {
  const vals = [5, -3, 20, 2]
  const s = summary(vals)
  assert.deepEqual(vals, [5, -3, 20, 2])
  assert.equal(s.count, 4)
  assert.equal(s.mean, 6)
  assert.equal(s.lower, 0.75)
  assert.equal(s.median, 3.5)
  assert.equal(s.upper, 8.75)
  assert.equal(s.deviation, Math.sqrt((1 + 81 + 196 + 16) / 4))
  assert.equal(summary([-3]).median, -3)
  assert.equal(summary([]).count, 0)
})
test('unlike papers use percentages for comparison only, including negative scores', () => {
  const mix = scaleFor(cohort),
    single = scaleFor(cohort.slice(0, 4))
  assert.deepEqual(cohort.map(mix.score), [100, -300 / 11, -100 / 11, 600 / 11, 100])
  assert.equal(mix.relative, true)
  assert.equal(single.relative, false)
  assert.equal(single.maximum, 11)
  assert.equal(single.score(cohort[1]), -3)
  assert.equal(scaleFor([...cohort, { ...cohort[0], maximum: 0 }]).relative, false)
})
test('histograms partition integers, exact endpoints, short decimals and constant data', () => {
  for (const scores of [
    [-45, 135, 0, 45, 95, 135],
    [-0.3, -0.2, 0.1, 0.3, 0.5],
    [-5, -5],
    [0.125],
    [0, 0, 0],
  ]) {
    const rows = scores.map((score, i) => ({
      ...cohort[0],
      script: { ...cohort[0].script, id: '' + i },
      score,
    }))
    const { bins } = histogram(rows, scaleFor(rows))
    assert.equal(bins.flatMap((b) => b.rows).length, scores.length)
    for (const bin of bins)
      for (const r of bin.rows) {
        assert.ok(r.score >= bin.lo)
        assert.ok(r.score < bin.hi)
      }
    const grid = axis(Math.min(...scores), Math.max(...scores), 4)
    assert.ok(grid.lo <= Math.min(...scores))
    assert.ok(grid.hi >= Math.max(...scores))
    assert.ok(grid.hi > grid.lo)
  }
})
test('score cut-offs include every tied pupil and describe the selected rows', () => {
  const rows = [7, 7, -4, 2, 2, 11].map((score) => ({ ...cohort[0], score }))
  assert.deepEqual(cutoffs(rows, scaleFor(rows)), [
    { score: -4, tied: 1, qualify: 6 },
    { score: 2, tied: 2, qualify: 5 },
    { score: 7, tied: 2, qualify: 3 },
    { score: 11, tied: 1, qualify: 1 },
  ])
})
test('paper-specific field IDs are combined by label, with unrecorded separate from inapplicable', () => {
  const groups = groupsFor([y7, y8])
  assert.deepEqual(
    groups.map((g) => g.label),
    ['House', 'Form']
  )
  assert.deepEqual(
    cohort.map((r) => valueFor(r, groups[0])),
    ['Red', 'Gold', 'Red', '', 'Red']
  )
  const selected = new Map([['house', 'Red']])
  assert.equal(cohort.filter((r) => matches(r, groups, selected)).length, 3)
  selected.set('form', '')
  assert.deepEqual(
    cohort.filter((r) => matches(r, groups, selected)).map((r) => r.student),
    ['Charlie 3']
  )
  const forms = compareGroups(cohort, scaleFor(cohort), {
    label: 'Form',
    value: (r) => valueFor(r, groups[1]),
  })
  assert.deepEqual(
    forms.map((f) => [f.label, f.count]),
    [
      ['A', 1],
      ['B', 1],
      ['Unrecorded', 2],
    ]
  )
})
test('question analysis uses only that paper and matches score modes even when marks are negative', () => {
  const items = questionsFor(y7, cohort)
  assert.deepEqual(
    items.map((i) => [i.n, i.correct, i.wrong, i.blank, i.mean]),
    [
      [4, 1, 2, 1, 0.75],
      [4, 2, 1, 1, 2.5],
    ]
  )
  assert.equal(questionsFor(y8, cohort)[0].correct, 1)
  assert.deepEqual(
    answerBreakdown(y7, cohort, 0)
      .filter((s) => s.correct)
      .map((s) => s.value),
    ['A', 'C']
  )
  assert.deepEqual(
    answerBreakdown(y7, cohort, 1).map((s) => [s.value, s.rows.length, s.correct]),
    [
      ['AC', 2, true],
      ['A', 1, false],
      ['', 1, false],
    ]
  )
  assert.deepEqual(
    answerBreakdown(y7, cohort, 1, true).map((s) => s.rows.length),
    [3, 0, 2, 0, 0, 1]
  )
})
test('filter and sort preserve ranks and the original order of the input', () => {
  const rows = cohort.map((r, i) => ({ ...r, rank: i === 4 ? 1 : i + 1 }))
  const sorted = rankRows(rows, 'aLiCe', { key: 'student', desc: false })
  assert.deepEqual(
    sorted.map((r) => r.student),
    ['Alice 2', 'Alice 10']
  )
  assert.deepEqual(
    sorted.map((r) => r.rank),
    [2, 1]
  )
  assert.deepEqual(
    rankRows(rows, '', { key: 'score', desc: true }).map((r) => r.score),
    [11, 6, 5, -1, -3]
  )
  assert.equal(rankRows(rows, 'P8', { key: 'rank', desc: false })[0].rank, 1)
  assert.equal(rows[0].student, 'Alice 10')
})
test('voided items retain raw outcomes and report adjusted marks without inflating the response totals', () => {
  const paper: Paper = {
    ...y7,
    questions: [
      { ...q1, voided: 'drop' },
      { ...q2, voided: 'credit' },
    ],
  }
  const r = row('Guest 9', paper, ['A', 'B'], {})
  assert.equal(r.correct + r.wrong + r.blank, 0)
  assert.equal(r.score, 6)
  assert.deepEqual(
    questionsFor(paper, [r]).map((q) => [q.correct, q.wrong, q.mean]),
    [
      [1, 0, 0],
      [0, 1, 6],
    ]
  )
})
test('question statistics export contains a row per item, tracks multi-select letters and excludes identities', () => {
  const [header, q1, q2] = itemTable(y7, cohort)
  assert.equal(q1[header.indexOf('Correct (%)')], 25)
  assert.equal(q2[header.indexOf('Pupils')], 4)
  assert.equal(q2[header.indexOf('Correct')], 2)
  assert.equal(q2[header.indexOf('Selected A')], 3)
  assert.equal(q2[header.indexOf('Selected C')], 2)
  assert.ok(!JSON.stringify([q1, q2]).includes('Alice'))
})
