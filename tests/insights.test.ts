import { test } from 'node:test'
import assert from 'node:assert/strict'
import { customPreset, createProject, newPaper, newQuestion } from '../src/data/presets'
import { scoreOne, standardScoring, rankProject } from '../src/core/scoring'
import type { Paper, Question, Script } from '../src/core/types'
import { answerBreakdown, itemTable, expectedLabel } from '../src/analysis/metrics'
import {
  cohortSummary,
  inBand,
  paperStatistics,
  responsesFor,
  suspectBatches,
} from '../src/insights/statistics'
import {
  byDimension,
  compareGroups,
  compareWarnings,
  dimensionsFor,
  filterRows,
  profileFor,
  profileMean,
} from '../src/insights/cohorts'

const point: Question = { mode: 'written', right: 10, wrong: 0, blank: 0, correct: '' }
const integer: Question = {
  ...newQuestion(),
  mode: 'integer',
  integerSigned: true,
  integerDigits: 9,
  correct: '-222',
}
function sheet(questions: Question[]) {
  return { ...newPaper(), questions }
}
function script(p: Paper, answers: string[], n = 0): Script {
  return {
    paperId: p.id,
    id: 'script-' + n,
    source: 'PRIVATE-FILE',
    email: 'PRIVATE@example.invalid',
    page: n + 1,
    image: 'PRIVATE-IMAGE',
    fields: { name: 'PRIVATE-NAME', house: n % 2 ? 'Elm' : 'Oak', set: n % 3 ? 'Set 10' : 'Set 3' },
    batchId: 'batch-' + Number(n > 9),
    studentCode: String(n + 1),
    status: 'ready',
    issues: [],
    answers,
  }
}

test('Integer values stay intact, including signs and repeated digits. Written zero differs from blank.', () => {
  const p = sheet([integer, point])
  const rows = [
    ['-222', '0'],
    ['-22', '0'],
    ['0', '3.25'],
    ['', ''],
    ['-222', '10'],
    ['222', '7.25'],
  ].map((answers, i) => scoreOne(p, script(p, answers, i)))
  const data = paperStatistics(p, rows)
  assert.deepEqual(
    data.items.map((r) => [r.full, r.partial, r.blank]),
    [
      [2, 0, 1],
      [1, 2, 1],
    ]
  )
  assert.equal(data.items[1].mean, 20.5 / 6)
  const bins = responsesFor(data, data.items[1], true)
  assert.deepEqual(
    bins.map((b) => [b.value, b.category, b.all]),
    [
      ['10', 'full', 1],
      ['7.25', 'partial', 1],
      ['3.25', 'partial', 1],
      ['0', 'other', 2],
      ['', 'blank', 1],
    ]
  )
  const table = answerBreakdown(p, rows, 0, true)
  assert.deepEqual(
    table.map((s) => [s.value, s.rows.length, s.correct]),
    [
      ['-222', 2, true],
      ['-22', 1, false],
      ['0', 1, false],
      ['222', 1, false],
      ['', 1, false],
    ]
  )
  assert.equal(expectedLabel(integer), '-222')
  assert.equal(expectedLabel(point), '10 max')
  const [header, q, w] = itemTable(p, rows)
  assert.equal(q[header.indexOf('Key')], -222)
  assert.equal(w[header.indexOf('Key')], '')
  assert.ok(q.slice(-4).every((c) => c === ''))
  const stats = cohortSummary(rows)
  assert.deepEqual(stats.counts, {
    scored: 6,
    opportunities: 12,
    full: 3,
    complete: 5,
    attempted: 10,
    eligible: 6,
    certified: 0,
    invited: 0,
  })
})
test('Independently verified corrected item-total correlation excludes the item, voids and final adjustments', () => {
  const p = sheet([point, point, point, { ...point, voided: 'credit' }, { ...point, voided: 'drop' }])
  p.scoring = { ...standardScoring, best: 1, start: 100, ceiling: 20 }
  const values = [
    [1, 2, 5],
    [2, 4, 7],
    [3, 3, 8],
    [4, 6, 8],
    [5, 7, 9],
    [6, 1, 7],
    [7, 5, 6],
    [8, 2, 4],
  ]
  const rows = values.map((v, i) => scoreOne(p, script(p, [...v.map(String), '0', '10'], i)))
  assert.ok(rows.every((r) => r.score === 20))
  const data = paperStatistics(p, rows)
  for (let j = 0; j < 3; j++) {
    const x = values.map((v) => v[j]),
      y = values.map((v) => v[0] + v[1] + v[2] - v[j])
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
    function centered(a: number[], b: number[]) {
      return sum(a.map((v, i) => (v - sum(a) / a.length) * (b[i] - sum(b) / b.length)))
    }
    const expected = centered(x, y) / Math.sqrt(centered(x, x) * centered(y, y))
    assert.ok(Math.abs(data.items[j].association! - expected) < 1e-10)
  }
  for (const j of [3, 4]) {
    assert.equal(data.items[j].association, null)
    assert.equal(data.items[j].comparison, null)
    assert.deepEqual(responsesFor(data, data.items[j]), [])
  }
  assert.equal(cohortSummary(rows).counts.opportunities, 24)
})
test('Bands include ties without arbitrary order. When cut-offs collide no gap is shown.', () => {
  const p = sheet([point, point])
  const rest = ['0', '0', '0', '1', '2', '3', '4', '4']
  const rows = rest.map((v, i) => scoreOne(p, script(p, [i > 5 ? '10' : '0', v], i)))
  const data = paperStatistics(p, rows)
  const item = data.items[0]
  assert.equal(item.comparison?.gap, 100)
  assert.equal(item.comparison?.low.n, 3)
  assert.equal(item.comparison?.high.n, 2)
  assert.deepEqual(
    rows.map((_, i) => inBand(data, item, i)),
    ['low', 'low', 'low', null, null, null, 'high', 'high']
  )
  assert.deepEqual(
    responsesFor(data, item).map((b) => [b.value, b.low, b.high]),
    [
      ['10', 0, 2],
      ['0', 3, 0],
      ['', 0, 0],
    ]
  )
  assert.equal(data.items[1].comparison?.low.n, 6)
  const colliding = paperStatistics(
    p,
    rows.map((r, i) => scoreOne(p, { ...r.script, answers: [i === 0 ? '10' : '0', rest[i]] }))
  )
  assert.equal(colliding.items[1].comparison, null)
  const tie = paperStatistics(
    p,
    rows.map((r) => scoreOne(p, { ...r.script, answers: ['4', '4'] }))
  )
  assert.equal(tie.items[0].association, null)
  assert.equal(tie.items[0].comparison, null)
  assert.equal(paperStatistics(p, rows.slice(0, 7)).items[0].comparison, null)
  assert.equal(paperStatistics(p, rows.slice(-2)).items[0].association, null)
})
test('Stronger pupils preferring one non-key alternative, negative correlation and batch omissions yield review prompts', () => {
  const p = sheet([newQuestion(), point, newQuestion()])
  const rows = Array.from({ length: 20 }, (_, i) =>
    scoreOne(p, script(p, [i < 10 ? 'A' : 'C', i < 10 ? '0' : '10', i < 10 ? '' : 'A'], i))
  )
  const data = paperStatistics(p, rows)
  assert.ok(Math.abs(data.items[0].association! + 1) < 1e-12)
  assert.equal(data.items[0].comparison!.gap, -100)
  assert.deepEqual(data.items[0].prompts, ['inverse', 'alternative'])
  assert.deepEqual(data.items[2].prompts, ['omissions', 'batch'])
  assert.deepEqual(suspectBatches(data, data.items[2]), [
    { id: 'batch-0', number: 1, n: 10, blank: 10, other: 10, otherBlank: 0 },
  ])
  const manual = paperStatistics(
    p,
    rows.map((r) => ({ ...r, script: { ...r.script, manual: true } }))
  )
  assert.deepEqual(manual.items[2].prompts, ['omissions'])
  const small = paperStatistics(p, rows.slice(1))
  assert.deepEqual(
    small.items.flatMap((item) => item.prompts),
    []
  )
})
test('Multi-select distractors overlap only in letter mode. Single choice allows alternative keys.', () => {
  const p = sheet([
    { ...newQuestion(), mode: 'all', correct: 'AB', right: 4, partial: 'subset' },
    { ...newQuestion(), correct: 'AC' },
  ])
  const data = paperStatistics(
    p,
    ['AB', 'A', 'C', ''].map((a, i) => scoreOne(p, script(p, [a, a], i)))
  )
  assert.deepEqual(
    responsesFor(data, data.items[0]).map((b) => [b.value, b.category]),
    [
      ['AB', 'full'],
      ['A', 'partial'],
      ['C', 'other'],
      ['', 'blank'],
    ]
  )
  assert.deepEqual(
    responsesFor(data, data.items[0], true).map((b) => b.all),
    [2, 1, 1, 0, 1]
  )
  assert.equal(data.items[1].full, 2)
  assert.deepEqual(
    responsesFor(data, data.items[1])
      .filter((b) => b.category === 'full')
      .map((b) => b.value),
    ['A', 'C']
  )
})
test('Question cohort excludes pending, absent and other papers, and never equates unmarked with a blank', () => {
  const p = sheet([point]),
    other = sheet([point])
  const one = script(p, ['2'])
  const rows = [
    scoreOne(p, one),
    scoreOne(p, { ...one, answers: [''], manual: true, status: 'pending', unmarked: [0] }),
    scoreOne(p, { ...one, manual: true, status: 'excluded', absent: true, answers: [''] }),
    scoreOne(p, { ...one, manual: true, status: 'ready', absent: true, answers: [''] }),
    scoreOne(p, { ...one, manual: true, status: 'reviewed', unmarked: [0], answers: [''] }),
    scoreOne(other, script(other, [''])),
  ]
  const data = paperStatistics(p, rows)
  assert.equal(data.rows.length, 1)
  assert.deepEqual(
    data.items.map((r) => [r.n, r.mean, r.blank]),
    [[1, 2, 0]]
  )
  assert.equal(cohortSummary(rows).counts.scored, 2)
  assert.equal(cohortSummary(rows).counts.attempted, 1)
  const project = createProject(customPreset())
  project.preset.papers = [p]
  project.scripts = rows.map((r) => r.script)
  const profile = profileFor(project, p.id)
  assert.deepEqual([profile.pending, profile.excluded, profile.counts.scored], [2, 2, 1])
  assert.deepEqual(profile, profileFor(project, p.id, rankProject(project)))
  const dropped = sheet([{ ...point, voided: 'drop' }])
  const blank = scoreOne(dropped, script(dropped, ['']))
  assert.equal(cohortSummary([blank]).counts.eligible, 0)
  assert.equal(cohortSummary([blank]).counts.complete, 0)
})
test('Comparisons integrate years, configured houses, groups and mixed maxima, separating missing fields', () => {
  const project = createProject(customPreset())
  const p = sheet([point]),
    q = { ...sheet([point, point]), code: 'P2' }
  p.year = '10'
  q.year = '11'
  p.fields.push(
    { id: 'house', label: 'House', role: 'other', kind: 'choice', required: false, options: ['Elm', 'Oak'] },
    { id: 'set', label: 'Set', role: 'other', kind: 'text', required: false, options: [] },
    { id: 'notes', label: 'Private notes', role: 'other', kind: 'text', required: false, options: [] },
    { id: 'private', label: 'Team', role: 'email', kind: 'text', required: false, options: [] }
  )
  q.fields.push({
    id: 'new',
    label: 'HOUSE',
    role: 'other',
    kind: 'choice',
    required: false,
    options: ['ELM', 'OAK'],
  })
  project.preset.papers = [p, q]
  const list = dimensionsFor(project)
  assert.deepEqual(
    list.map((x) => x.label),
    ['Paper', 'Year', 'House', 'Set']
  )
  const rows = [
    scoreOne(p, script(p, ['5'], 1)),
    scoreOne(p, script(p, ['6'], 2)),
    scoreOne(p, { ...script(p, ['0'], 3), fields: {} }),
    scoreOne(q, { ...script(q, ['2', '3'], 4), fields: { new: 'ELM' } }),
  ]
  const house = compareGroups(rows, list[2])
  assert.equal(house.relative, true)
  assert.equal(house.groups[0].stats.scores.mean, 37.5)
  const { buckets, missing } = byDimension(rows, list[3])
  assert.equal(missing, 1)
  assert.equal(buckets.at(-1)?.key, '')
  assert.equal(filterRows(rows, list, [{ key: 'house', value: 'elm' }]).length, 2)
  assert.equal(
    filterRows(rows, list, [
      { key: 'house', value: 'elm' },
      { key: 'year', value: '10' },
    ]).length,
    1
  )
  assert.equal(filterRows(rows, list, [{ key: list[3].key, value: '' }]).length, 1)
  assert.equal(filterRows(rows, list, [{ key: 'removed', value: 'anything' }]).length, 0)
})
test('Historical profiles use complete scored papers, suppress identifiers and warn about incomparable scales', () => {
  const project = createProject(customPreset(), 'PRIVATE-PROJECT')
  const p = sheet([integer, point])
  project.preset.papers = [p]
  project.scripts = [
    script(p, ['-222', '10']),
    script(p, ['111', '0'], 1),
    { ...script(p, ['', ''], 2), status: 'pending' },
  ]
  const a = profileFor(project, p.id)
  assert.deepEqual(a, profileFor(project, '', rankProject(project)))
  assert.equal(profileMean(a), 50)
  assert.equal(a.pending, 1)
  assert.doesNotMatch(JSON.stringify(a), /PRIVATE|-222|@|batch-/)
  p.questions[0].voided = 'drop'
  p.questions[1].voided = 'drop'
  const b = profileFor(project, p.id)
  assert.equal(profileMean(b), null)
  assert.match(compareWarnings([a, b]).join(' '), /marking rules.*maximum.*provisional/i)
  assert.throws(() => profileFor(project, 'missing'), /Choose a paper/)
})
