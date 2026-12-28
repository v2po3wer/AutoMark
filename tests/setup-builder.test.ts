import assert from 'node:assert/strict'
import test from 'node:test'
import { checkPreset } from '../src/core/archive'
import { maxScore, scoreOne, standardScoring } from '../src/core/scoring'
import type { Paper, Question } from '../src/core/types'
import { customPreset, newPaper, newQuestion } from '../src/data/presets'
import {
  answerTokens,
  blockDraft,
  buildBlock,
  correctEntry,
  exampleScript,
  formatName,
  groupField,
  integerValue,
  nextPaper,
  planRule,
  pointValue,
  previewAnswers,
  rangeLabel,
  sections,
  tieExample,
  validateChoices,
  type BlockDraft,
} from '../src/setup/builder'

function edit(paper: Paper, patch: Partial<BlockDraft> = {}, locked = false) {
  const initial = blockDraft(paper, sections(paper)[0])
  return buildBlock(paper, { ...initial, ...patch }, locked)
}

function three() {
  const paper = newPaper()
  paper.questions = paper.questions.slice(0, 3)
  return paper
}

test('Ranges split on type, digit limits, sign and box or grid but preserve individual scoring', () => {
  const paper = three()
  const integer: Question = { ...newQuestion(), mode: 'integer', correct: '1' }
  paper.questions.push(
    integer,
    { ...integer, integerDigits: 3, integerSigned: false, right: 7 },
    { ...integer, integerDigits: 2 },
    { ...integer, integerSigned: true },
    { ...integer, integerGrid: true }
  )
  assert.deepEqual(sections(paper).map(rangeLabel), ['Q1–3', 'Q4–5', 'Q6', 'Q7', 'Q8'])
  assert.equal(formatName(paper.questions[7]), 'Integer grid · 3 digits')
  assert.equal(
    formatName({ ...integer, integerDigits: 1, integerSigned: true }),
    'Integer box · 1 digit, signed'
  )
  const range = sections(paper)[1]
  const draft = blockDraft(paper, range)
  assert.equal(draft.points, '')
  const same = buildBlock(paper, draft, true)
  assert.deepEqual(same, paper.questions)
  assert.equal(same[4], paper.questions[4])
})

test('Compact and alternative MCQ keys use the intended mode and question count', () => {
  const p = three()
  assert.deepEqual(answerTokens('one', 'ABC', 3), ['A', 'B', 'C'])
  assert.deepEqual(answerTokens('one', 'ABC', 1), ['ABC'])
  assert.deepEqual(answerTokens('all', 'ABC', 3), ['ABC'])
  assert.deepEqual(answerTokens('integer', '123', 3), ['123'])
  assert.deepEqual(
    edit(p, { key: 'aDb' }).map((q) => q.correct),
    ['A', 'D', 'B']
  )
  const multi = edit(p, { key: 'b+a\nC,B/D' })
  assert.deepEqual(
    multi.map((q) => q.correct),
    ['AB', 'C', 'BD']
  )
  assert.equal(correctEntry(multi[0]), 'A')
  assert.equal(
    validateChoices({ ...p, questions: multi }, 3),
    'Q3 has a key outside this range. Change its key first.'
  )
  assert.equal(validateChoices({ ...p, questions: multi }, 4), '')
  const sets = edit(p, { mode: 'all', key: 'ab; C A+D' })
  assert.deepEqual(
    sets.map((q) => q.correct),
    ['AB', 'C', 'AD']
  )
  assert.equal(correctEntry(sets[0]), 'AB')
  for (const key of ['AB', 'A,B,,C', ',A B C', 'A B C;', 'A A ; , C', 'A A+ C', 'A BB C', 'A E C', '1 2 3'])
    assert.throws(() => edit(p, { key }))
  assert.throws(() => edit(p, { mode: 'all', key: 'ABC' }), /Found 1/)
})

test('Integer grids and boxes normalise whole keys across all supported widths and keep zero distinct from blank', () => {
  const p = three()
  for (let digits = 1; digits <= 9; digits++) {
    const edge = '9'.repeat(digits)
    for (const grid of [false, true]) {
      const base: Partial<BlockDraft> = { mode: 'integer', digits, grid }
      const unsigned = edit(p, { ...base, key: '+1 0 ' + edge })
      assert.deepEqual(
        unsigned.map((q) => q.correct),
        ['1', '0', edge]
      )
      const signed = edit(p, {
        ...base,
        signed: true,
        key: '−' + edge + ' +' + edge + ' -' + '0'.repeat(digits),
      })
      assert.deepEqual(
        signed.map((q) => q.correct),
        ['-' + edge, edge, '0']
      )
      assert.equal(signed[1].integerDigits, digits)
      assert.equal(signed[1].integerGrid, grid)
      assert.equal(signed[1].integerSigned, true)
      assert.deepEqual(previewAnswers({ ...p, questions: signed }, { 2: '' }), {
        entries: ['-' + edge, edge, ''],
        invalid: [],
      })
      for (const key of ['0 1 -1', '0 ' + edge + '1 0', '0 0.2 0', '0 1e3 0', '0 1 2.0', '0 1 ', '0 x 1'])
        assert.throws(() => edit(p, { ...base, key }))
    }
  }
  assert.throws(() => edit(p, { mode: 'integer', digits: 10, key: '0 0 0' }))
  assert.throws(() => edit(p, { mode: 'integer', digits: 0, key: '0 0 0' }))
})

test('Changing a subrange keeps surrounding keys, marks, cancellations and compatible partial credit', () => {
  const paper = three()
  paper.questions[1] = {
    ...newQuestion(),
    mode: 'all',
    correct: 'AD',
    partial: 'balanced',
    voided: 'credit',
    right: 5,
    wrong: -1,
    blank: 0.5,
  }
  const block = blockDraft(paper, sections(paper)[1])
  const original = structuredClone(paper)
  const saved = buildBlock(paper, { ...block, key: 'bc' }, false)
  assert.equal(saved[0], paper.questions[0])
  assert.equal(saved[2], paper.questions[2])
  assert.deepEqual(saved[1], { ...paper.questions[1], correct: 'BC' })
  const inserted = buildBlock(
    paper,
    { ...block, mode: 'integer', key: '0 -7', signed: true, count: '2' },
    false
  )
  assert.equal(inserted.length, 4)
  assert.equal(inserted[1].right, 5)
  assert.equal(inserted[1].wrong, -1)
  assert.equal(inserted[1].blank, 0.5)
  assert.equal(inserted[1].voided, 'credit')
  assert.equal(inserted[1].partial, undefined)
  assert.equal(inserted[2].voided, undefined)
  assert.equal(inserted[2].right, 1)
  assert.equal(inserted[3], paper.questions[2])
  assert.deepEqual(paper, original)
})

test('Written ranges keep varied maxima, discard choice parameters and reject invalid new marks', () => {
  const p = three()
  p.questions[0] = { ...p.questions[0], wrong: -2, blank: 1 }
  const written = edit(p, { mode: 'written', points: '4.125' })
  assert.deepEqual(written[0], { mode: 'written', correct: '', right: 4.125, wrong: 0, blank: 0 })
  written[1].right = 2
  const varied = { ...p, questions: written }
  assert.deepEqual(edit(varied), written)
  assert.throws(() => edit(varied, { count: '4' }), /maximum mark/)
  for (const points of ['1e3', '0.00001', '', '0', '-1', '10001'])
    assert.throws(() => edit(p, { mode: 'written', points }))
  assert.equal(edit(p, { mode: 'written', points: '.25' })[0].right, 0.25)
  const append = { ...blockDraft(p), mode: 'written' as const, points: '7', count: '2' }
  assert.deepEqual(
    buildBlock(p, append, false).map((q) => q.right),
    [1, 1, 1, 7, 7]
  )
})

test('Count, best N and protected layout constraints cannot be bypassed by range edits', () => {
  const p = three()
  assert.throws(() => edit(p, { count: '2', key: 'AB' }, true), /fixed question count/)
  assert.throws(() => edit(p, { mode: 'all' }, true), /fixed question types/)
  assert.throws(() => edit(p, { starter: true }, true), /actual key/)
  const numeric = { ...p, questions: edit(p, { mode: 'integer', key: '011 012 013' }) }
  assert.throws(() => edit(numeric, { grid: true }, true))
  assert.throws(() => edit(numeric, { digits: 4 }, true))
  assert.throws(() => edit(numeric, { signed: true }, true))
  assert.deepEqual(
    edit(numeric, { key: '0 1 2' }, true).map((q) => q.correct),
    ['0', '1', '2']
  )
  for (const count of ['0', '101', '2.1', '02e0', '−1', ' '])
    assert.throws(() => edit(p, { count, starter: true }))
  for (const patch of [{ start: -1 }, { start: 2, remove: 2 }, { start: 2, remove: 0 }, { start: 0.5 }])
    assert.throws(() => edit(p, patch), /existing range/)
  const all = { ...p, questions: edit(p, { count: '100', starter: true }) }
  assert.throws(() => buildBlock(all, blockDraft(all), false), /already has 100/)
  p.scoring = { ...standardScoring, best: 3 }
  assert.throws(() => edit(p, { count: '2', key: 'AB' }), /before shortening/)
})

test('Group setup supports text and shaded options, validating collisions and reserved headings', () => {
  const { fields } = three()
  const team = groupField(fields, ' Team ', 'Red, Blue\nGreen', true)
  assert.deepEqual(
    { ...team, id: 'test' },
    {
      id: 'test',
      role: 'other',
      label: 'Team',
      kind: 'choice',
      options: ['Red', 'Blue', 'Green'],
      required: true,
    }
  )
  assert.equal(groupField(fields, 'Tutor group', '', false).kind, 'text')
  for (const label of [' name', 'EMAIL', 'code', 'Paper', ' ', 'team', 'a'.repeat(65)])
    assert.throws(() => groupField([...fields, team], label, '', true))
  for (const options of [
    'Red,RED',
    'Red',
    'red, blue,',
    'red,,blue',
    Array.from({ length: 21 }, (_, i) => String(i)).join(','),
  ])
    assert.throws(() => groupField(fields, 'Team', options, true))
  assert.throws(() => groupField(Array(12).fill(team), 'Form', '', false))
})

test('Duplicating a custom paper preserves the scheme and generates a distinct code and ID', () => {
  const p = three()
  p.code = ' p2 '
  p.title = 'A'.repeat(120)
  p.scoring = { ...standardScoring, start: 20 }
  const copy = nextPaper([p], p)
  assert.equal(copy.code, 'P3')
  assert.equal(copy.title.length, 120)
  assert.notEqual(copy.id, p.id)
  assert.deepEqual(copy.questions, p.questions)
  assert.notEqual(copy.questions[0], p.questions[0])
  assert.deepEqual(copy.scoring, p.scoring)
  assert.equal(nextPaper([p]).code, 'P3')
})

test('Fictional scoring uses real marks, reports invalid inputs and never changes the key', () => {
  const p = three()
  p.questions = [
    { ...newQuestion(), correct: 'AD' },
    { ...newQuestion(), mode: 'all', correct: 'AC', partial: 'subset', right: 4 },
    { ...newQuestion(), mode: 'integer', correct: '-3', integerSigned: true, right: 3 },
    { ...newQuestion(), mode: 'written', correct: '', right: 7.25 },
  ]
  const original = structuredClone(p)
  const full = previewAnswers(p, {})
  assert.deepEqual(full.entries, ['A', 'AC', '-3', '7.25'])
  assert.equal(scoreOne(p, exampleScript(p, 'a', full.entries)).score, maxScore(p))
  const sample = previewAnswers(p, { 0: 'D', 1: 'a', 2: '−03', 3: '3.50' })
  assert.deepEqual(sample.invalid, [])
  assert.equal(scoreOne(p, exampleScript(p, 'b', sample.entries)).score, 9.5)
  assert.deepEqual(previewAnswers(p, { 0: 'AB', 1: 'H', 2: '12.2', 3: '7.2501' }).invalid, [0, 1, 2, 3])
  assert.deepEqual(p, original)
})

test('Tie examples use competition rankers including first place and best-N limits', () => {
  const preset = customPreset(),
    p = preset.papers[0]
  const shared = tieExample(preset, p)
  assert.deepEqual(shared.swap, [0, 19])
  assert.deepEqual(
    shared.rows.map((r) => r.rank),
    [1, 1]
  )
  preset.ties = 'first'
  preset.tieBreaks = [{ kind: 'highest', from: 1, to: 1 }]
  const broken = tieExample(preset, p)
  assert.deepEqual(
    broken.rows.map((r) => r.rank),
    [1, 2]
  )
  assert.equal(broken.rows[0].score, broken.rows[1].score)
  p.questions = [{ ...newQuestion(), right: 5, blank: 4 }, newQuestion()]
  p.scoring = { ...standardScoring, best: 1 }
  const fallback = tieExample(preset, p)
  assert.equal(fallback.swap, undefined)
  assert.deepEqual(
    fallback.rows.map((r) => r.rank),
    [1, 1]
  )
})

test('Quick award, participation and invitation rules are scoped and accepted by the full preset reader', () => {
  const preset = customPreset(),
    p = preset.papers[0]
  const form = { scope: 'paper' as const, label: 'Gold', value: '3', kind: 'top' as const }
  const top = planRule(form, p, [])
  assert.deepEqual(top.paperIds, [p.id])
  assert.deepEqual([top.by, top.min, top.max], ['rank', 1, 3])
  const all = planRule({ ...form, kind: 'participation', scope: 'all', label: 'Participation' }, p, [top])
  assert.deepEqual([all.by, all.min, all.max, all.paperIds], ['rank', 1, null, []])
  const percentile = planRule({ ...form, kind: 'percentile', value: '95' }, p, [])
  const score = planRule({ ...form, kind: 'score', value: '−3.5', label: 'Final' }, p, [])
  assert.equal(percentile.min, 95)
  assert.equal(score.min, -3.5)
  assert.doesNotThrow(() => checkPreset({ ...preset, awards: [top, all], rounds: [percentile, score] }))
  assert.throws(() => planRule({ ...form, kind: 'percentile', value: '101' }, p, []))
  assert.throws(() => planRule({ ...form, value: '0' }, p, []))
  assert.throws(() => planRule({ ...form, label: '' }, p, []))
  assert.throws(() => planRule(form, p, Array(200).fill(top)))
  assert.throws(() => pointValue('0.00001', 'Score'))
  assert.throws(() => integerValue('1e2', 0, 100, 'Places'))
})
