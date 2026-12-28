import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset, newQuestion } from '../src/data/presets'
import {
  validKey,
  validResponse,
  normaliseResponse,
  changeResponseMode,
  responseHint,
  maximumDraft,
  responseLabel,
  writtenConflict,
  updateConflicts,
} from '../src/core/response'
import { compareKey, keyTemplate } from '../src/workspace/key'
import {
  outcome,
  questionPoints,
  partialFraction,
  maxScore,
  scoreOne,
  rankProject,
  copyScoring,
  standardScoring,
} from '../src/core/scoring'
import { checkPreset, packPreset, packProject, unpackPreset, unpackProject } from '../src/core/archive'
import { paperTag } from '../src/scan/routing'
import { sheetConflict } from '../src/sheets/issue'
import type { Paper, Question, Script } from '../src/core/types'

const whole: Question = { mode: 'integer', correct: '203', right: 4, blank: 0.5, wrong: -1 }
const signed: Question = { ...whole, integerSigned: true, integerGrid: true, correct: '-11' }
const written: Question = { mode: 'written', correct: '', right: 5, blank: 0, wrong: 0 }
const set: Question = { ...newQuestion(), mode: 'all', correct: 'AC', right: 2, partial: 'subset' }
const sample = [newQuestion(), whole, signed, written, set]
function projectOf(items: Question[] = sample) {
  const preset = customPreset()
  preset.papers[0].questions = structuredClone(items)
  return createProject(preset)
}
function entry(paper: Paper, id: string, answers: string[]): Script {
  return {
    id,
    paperId: paper.id,
    studentCode: id,
    page: 1,
    source: 'Fictional test',
    batchId: 'entry',
    manual: true,
    image: '',
    answers,
    fields: { name: 'Sample ' + id },
    status: 'reviewed',
    email: '',
    issues: [],
  }
}

for (let digits = 1; digits <= 9; digits++) {
  for (const neg of [false, true]) {
    const sign = neg ? 'signed' : 'unsigned'
    test('Integer bounds and zero padding · ' + digits + ' digits ' + sign, () => {
      const high = '9'.repeat(digits)
      const value = (neg ? '-' : '') + high
      const q: Question = { ...whole, integerSigned: neg, integerDigits: digits, correct: value }
      assert.ok(validKey(q, 4))
      assert.ok(validResponse(q, value, 4))
      assert.equal(normaliseResponse(q, '0'.repeat(digits)), '0')
      assert.equal(normaliseResponse(q, '+' + '1'.padStart(digits, '0')), '1')
      if (neg) assert.equal(normaliseResponse(q, '−' + '1'.padStart(digits, '0')), '-1')
      else assert.throws(() => normaliseResponse(q, '-1'))
      assert.equal(questionPoints(q, value), 4)
      assert.equal(questionPoints(q, '0'), -1)
      assert.equal(questionPoints(q, ''), 0.5)
      assert.equal(questionPoints({ ...q, correct: '0' }, '0'), 4)
      assert.ok(!validKey({ ...q, correct: '1' + high }, 4))
      assert.ok(!validKey({ ...q, correct: '' }, 4))
      assert.ok(!validResponse(q, '0' + high, 4))
      assert.throws(() => normaliseResponse(q, '1' + high))
      assert.ok(responseHint(q).includes(high))
    })
  }
}
test('Partial answers remain distinguishable when their award equals the penalty', () => {
  const q = { ...set, wrong: 1 }
  assert.equal(questionPoints(q, 'A'), 1)
  assert.equal(questionPoints(q, 'D'), 1)
  assert.equal(partialFraction(q, 'A'), 0.5)
  assert.equal(partialFraction({ ...q, partial: 'balanced' }, 'ABC'), 0.5)
  for (const a of ['D', 'AC', 'ABC', '']) assert.equal(partialFraction(q, a), 0)
  assert.equal(partialFraction(written, '2.5'), 0.5)
  for (const a of ['0', '5', '']) assert.equal(partialFraction(written, a), 0)
  assert.equal(partialFraction({ ...written, voided: 'credit' }, '2.5'), 0)
  assert.equal(partialFraction(whole, '50'), 0)
})
test('Editing a written maximum cannot silently clamp or round an invalid draft', () => {
  assert.equal(maximumDraft('10000.0000'), 10000)
  assert.equal(maximumDraft('.0001'), 0.0001)
  assert.equal(maximumDraft(' 003.750 '), 3.75)
  for (const s of ['1e2', '1.00001', '10001', '0', '-1', '', '1.', '1,000', '0.00000000001']) {
    assert.equal(maximumDraft(s), 0)
    assert.equal(validKey({ ...written, right: maximumDraft(s) }, 5), false)
  }
})
test('An integer is one number, including repetitions, embedded zeros and its sign', () => {
  assert.equal(normaliseResponse(signed, ' −011 '), '-11')
  assert.equal(normaliseResponse(signed, '+011'), '11')
  assert.equal(normaliseResponse(signed, '-000'), '0')
  assert.equal(normaliseResponse(signed, ' \n '), '')
  for (const [a, b] of [
    ['11', '1'],
    ['211', '121'],
    ['101', '110'],
    ['123', '321'],
    ['-8', '8'],
    ['100', '10'],
    ['-808', '-088'],
  ]) {
    const item = { ...signed, correct: a }
    assert.equal(outcome(item, a), 'correct')
    assert.equal(outcome(item, b), 'wrong')
  }
})
test('Numeric transcriptions reject decimal integers, exponents, bad signs, separators and formula syntax', () => {
  for (const text of [
    '+',
    '-',
    '--1',
    '1-',
    '+ 1',
    '1 2',
    '2/3',
    '3.0',
    '1.2',
    '5.',
    '+1.5',
    '1,000',
    '1e2',
    'NaN',
    '-Infinity',
    '9\n2',
    '0x10',
    '0b11',
    '@A1',
    '=3+1',
    '1\0',
    '1+1',
    '１２',
    'O',
    '−−22',
  ]) {
    assert.throws(() => normaliseResponse(signed, text), text)
    assert.equal(validResponse(signed, text, 5), false, text)
    assert.equal(validKey({ ...signed, correct: text }, 5), false, text)
  }
})
test('Storage rejects non-canonical numeric values and validates response type', () => {
  for (const text of ['+1', '-0', '−1', '000', ' 123', '1 ', '1\n', '0000000000000']) {
    assert.equal(validResponse(signed, text, 4), false, text)
    assert.equal(validKey({ ...signed, correct: text }, 4), false, text)
  }
  for (const q of [whole, written, set]) assert.equal(validResponse(q, '', 4), true)
  assert.equal(validResponse(whole, 'B', 4), false)
  assert.equal(validResponse(written, '1.00', 4), false)
  assert.equal(validResponse(set, '2', 4), false)
  for (const width of [-1, 0, 1.1, 10, Number.NaN, Infinity])
    assert.ok(!validKey({ ...whole, integerDigits: width }, 4))
})
test('All signed three-place digit-grid readings have a lossless canonical representation', () => {
  for (let value = -999; value <= 999; value++) {
    const padded = (value < 0 ? '-' : '+') + String(Math.abs(value)).padStart(3, '0')
    const normal = normaliseResponse(signed, padded)
    assert.equal(normal, String(value))
    assert.ok(validResponse(signed, normal, 4))
    assert.equal(questionPoints(signed, padded), value === -11 ? 4 : -1)
  }
})
test('Written marks retain fractions, distinguish blank from zero and never round an over-award', () => {
  assert.equal(normaliseResponse(written, '.5'), '0.5')
  assert.equal(normaliseResponse(written, ' 003.0750 '), '3.075')
  assert.equal(outcome(written, ''), 'blank')
  assert.equal(outcome(written, '0'), 'wrong')
  assert.equal(outcome(written, '4.9999'), 'wrong')
  assert.equal(outcome(written, '5.0000'), 'correct')
  for (const [input, points] of [
    ['', 0],
    ['0', 0],
    ['0.0001', 0.0001],
    ['3.55', 3.55],
    ['5', 5],
  ] as const) {
    assert.ok(validResponse(written, input, 5))
    assert.equal(questionPoints(written, input), points)
  }
  for (const input of [
    '5.0001',
    '-1',
    '+1',
    '-0',
    '1.00201',
    '1.20000',
    '1/2',
    '1e-2',
    '2+1',
    '1,5',
    'NaN',
    'Infinity',
    '3.',
    'A',
  ]) {
    assert.throws(() => normaliseResponse(written, input))
    assert.throws(() => questionPoints(written, input))
    assert.equal(validResponse(written, input, 4), false)
  }
})
test('Written questions require one valid maximum, no key, penalties, grid or MCQ partial policy', () => {
  assert.ok(validKey(written, 4))
  for (const right of [0, -1, 0.00001, 10000.0001, Infinity, NaN])
    assert.ok(!validKey({ ...written, right }, 4))
  for (const right of [0.0001, 2.5, 9999.9999, 10000]) {
    const q = { ...written, right }
    assert.ok(validKey(q, 4))
    assert.equal(questionPoints(q, String(right)), right)
  }
  for (const patch of [
    { correct: 'A' },
    { correct: '5' },
    { integerDigits: 1 },
    { integerSigned: true },
    { integerGrid: true },
    { wrong: -1 },
    { blank: 1 },
    { partial: 'balanced' as const },
  ])
    assert.ok(!validKey({ ...written, ...patch }, 4))
  assert.ok(!validKey({ ...whole, partial: 'subset' }, 4))
})
test('Integer and written questions respond to cancellation, credit and best N scoring', () => {
  for (const q of [whole, signed, written]) {
    for (const answer of ['', '0', '5']) {
      assert.equal(questionPoints({ ...q, voided: 'drop' }, answer), 0)
      assert.equal(questionPoints({ ...q, voided: 'credit' }, answer), q.right)
    }
  }
  const paper = projectOf().preset.papers[0]
  const script = entry(paper, '1', ['A', '203', '-11', '3.875', 'A'])
  const row = scoreOne(paper, script)
  assert.deepEqual(row.marks, [1, 4, 4, 3.875, 1])
  assert.equal(row.score, 13.875)
  assert.equal(row.maximum, 16)
  assert.deepEqual([row.correct, row.wrong, row.blank], [3, 2, 0])
  paper.scoring = { ...standardScoring, best: 3, start: 2, scale: 2, rounding: 'nearest', step: 0.5 }
  assert.equal(scoreOne(paper, script).score, 28)
  assert.equal(maxScore(paper), 30)
  paper.questions[3].voided = 'drop'
  assert.equal(maxScore(paper), 24)
  assert.equal(scoreOne(paper, script).score, 22)
  paper.questions[3].voided = 'credit'
  assert.equal(scoreOne(paper, script).score, 30)
})
test('Partial written points, intentional blanks and zero attempts stay distinct in ranks and tie-breaks', () => {
  const p = projectOf([written, written])
  const paper = p.preset.papers[0]
  p.scripts = [
    entry(paper, '1', ['2.5', '2.5']),
    entry(paper, '2', ['5', '0']),
    entry(paper, '3', ['', '5']),
    entry(paper, '4', ['0', '']),
  ]
  const before = rankProject(p)
  assert.deepEqual(
    before.map((r) => r.rank),
    [1, 1, 1, 4]
  )
  assert.deepEqual(
    before.map((r) => [r.correct, r.wrong, r.blank]),
    [
      [0, 2, 0],
      [1, 1, 0],
      [1, 0, 1],
      [0, 1, 1],
    ]
  )
  p.preset.ties = 'all'
  p.preset.tieBreaks = [
    { kind: 'correct', from: 1, to: 2 },
    { kind: 'errors', from: 1, to: 2 },
  ]
  assert.deepEqual(
    rankProject(p).map((r) => r.script.id),
    ['3', '2', '1', '4']
  )
  p.preset.tieBreaks = [{ kind: 'countback', from: 1, to: 2 }]
  assert.deepEqual(
    rankProject(p).map((r) => r.script.id),
    ['3', '1', '2', '4']
  )
})
test('Numeric modes clear incompatible options while retaining marks and cancellation', () => {
  const first = { ...set, wrong: -1, voided: 'credit' as const }
  const number = changeResponseMode(first, 'integer')
  assert.deepEqual(number, { ...whole, correct: '0', right: 2, blank: 0, voided: 'credit' })
  const staff = changeResponseMode(
    { ...number, integerDigits: 4, integerSigned: true, integerGrid: true },
    'written'
  )
  assert.deepEqual(staff, { ...written, right: 2, voided: 'credit' })
  assert.deepEqual(changeResponseMode(staff, 'one'), { ...newQuestion(), right: 2, voided: 'credit' })
  assert.equal(changeResponseMode({ ...whole, right: -1 }, 'written').right, 1)
  assert.equal(first.partial, 'subset')
  assert.equal(changeResponseMode(first, 'all'), first)
  assert.equal(responseLabel(whole), 'Integer')
  assert.equal(responseLabel(written), 'Written marks')
  assert.equal(responseLabel({ ...newQuestion(), correct: 'AC' }), 'Any of')
})
test('Copying a maximum cannot convert an automated penalty into a written mark', () => {
  const original = projectOf().preset.papers[0]
  const mix = structuredClone(original)
  mix.questions[3] = whole
  assert.throws(() => copyScoring(original, mix, true, true), /Written/)
  assert.throws(() => copyScoring(mix, original, true, true), /Written/)
  assert.deepEqual(copyScoring(original, mix, false, true).questions, mix.questions)
  const compatible = structuredClone(original)
  compatible.questions[3].right = 10
  assert.equal(copyScoring(compatible, original, true, false).questions[3].right, 10)
  assert.equal(original.questions[3].right, 5)
})
test('Lowering a maximum protects existing awards, including pending, excluded and cancelled records', () => {
  const p = projectOf()
  const paper = p.preset.papers[0]
  p.scripts = [entry(paper, '2', ['A', '0', '', '4.875', ''])]
  const proposed = structuredClone(p.preset)
  const manual = proposed.papers[0].questions[3]
  assert.equal(writtenConflict(p, proposed), '')
  manual.right = 4.875
  assert.equal(writtenConflict(p, proposed), '')
  manual.right = 4.8749
  for (const status of ['pending', 'excluded', 'reviewed', 'ready'] as const) {
    p.scripts[0].status = status
    for (const voided of [undefined, 'drop', 'credit'] as const) {
      manual.voided = voided
      assert.match(writtenConflict(p, proposed), /Q4.*4\.875/)
    }
  }
})
test('Moving an MCQ from shade-all to one-answer reopens only conflicting responses on that paper', () => {
  const p = projectOf()
  const paper = p.preset.papers[0]
  p.scripts = [
    entry(paper, '1', ['A', '123', '-11', '2.34', 'AC']),
    entry(paper, '2', ['A', '123', '-11', '2.34', 'A']),
    entry(paper, '3', ['A', '123', '-11', '2.34', 'AC']),
  ]
  p.scripts[2].status = 'excluded'
  p.scripts[0].review = { checked: [1, 2, 4] }
  const proposed = structuredClone(p.preset)
  assert.equal(updateConflicts(p, proposed), p.scripts)
  proposed.papers[0].questions[4] = newQuestion()
  const changed = updateConflicts(p, proposed)
  assert.deepEqual(
    changed.map((s) => s.status),
    ['pending', 'reviewed', 'excluded']
  )
  assert.deepEqual(
    changed[0].issues.map((i) => i.question),
    [4]
  )
  assert.equal(p.scripts[0].issues.length, 0)
  assert.deepEqual(changed[0].review?.checked, [1, 2])
  assert.deepEqual(p.scripts[0].review.checked, [1, 2, 4])
  p.scripts = changed
  assert.deepEqual(
    updateConflicts(p, proposed)[0].issues.map((i) => i.question),
    [4]
  )
})
test('Absent candidates and outstanding manual entries remain outside the rank denominator during edits', () => {
  const p = projectOf()
  const blank = entry(p.preset.papers[0], '1', ['', '', '', '', ''])
  p.scripts = [blank, { ...blank, id: '2', unmarked: [1] }, { ...blank, id: '3', absent: true }]
  const rows = rankProject(p)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].script.id, '1')
  assert.equal(rows[0].size, 1)
  assert.equal(rows[0].percentile, 100)
})
test('Restoring cancelled questions cannot implicitly score unchecked manual blanks', () => {
  const p = projectOf()
  const paper = p.preset.papers[0]
  const proposed = structuredClone(p.preset)
  for (const q of paper.questions) q.voided = 'drop'
  const blank = entry(paper, '1', ['', '', '', '', ''])
  const full = entry(paper, '2', ['A', '0', '-2', '0', 'AC'])
  const scan = { ...blank, id: '3', manual: false }
  const confirmed = { ...scan, id: '4', review: { checked: [1, 3] } }
  const grid = {
    ...confirmed,
    id: '5',
    issues: [{ kind: 'answer' as const, question: 2, message: 'Digit unclear' }],
  }
  const excluded = { ...blank, id: '6', absent: true, status: 'excluded' as const }
  p.scripts = [blank, full, scan, confirmed, grid, excluded]
  const changed = updateConflicts(p, proposed)
  assert.deepEqual(
    changed.map((s) => s.status),
    ['pending', 'reviewed', 'pending', 'reviewed', 'pending', 'excluded']
  )
  assert.deepEqual(changed[0].unmarked, [0, 1, 2, 3, 4])
  assert.deepEqual(
    changed[2].issues.map((i) => i.question),
    [1, 3]
  )
  assert.deepEqual(
    changed[4].issues.map((i) => i.question),
    [2]
  )
  assert.equal(changed[1], full)
  assert.equal(changed[3], confirmed)
  assert.equal(changed[5], excluded)
  assert.equal(confirmed.issues.length, 0)
  assert.equal(blank.unmarked, undefined)
  p.scripts = [changed[0], full]
  p.preset = proposed
  assert.doesNotThrow(() => packProject(p))
})
test('Mixed paper keys and canonical script values survive portable project export, reload and scoring', () => {
  const p = projectOf()
  delete p.preset.logo
  const paper = p.preset.papers[0]
  p.scripts = [
    entry(paper, '1', ['A', '203', '-11', '1.125', 'AC']),
    entry(paper, '2', ['B', '', '0', '0', 'C']),
  ]
  assert.deepEqual(unpackPreset(packPreset(p.preset)), p.preset)
  const decoded = unpackProject(packProject(p))
  assert.deepEqual(decoded, p)
  assert.deepEqual(
    rankProject(decoded).map((r) => r.score),
    [12.125, 0.5]
  )
  const before = paperTag(paper)
  const changed = structuredClone(p.preset)
  changed.papers[0].questions[1].correct = '302'
  assert.equal(paperTag(changed.papers[0]), before)
  assert.equal(sheetConflict(p, changed), '')
  changed.papers[0].questions[1].integerGrid = true
  assert.match(sheetConflict(p, changed), /layout/)
  p.issuedSheets = { [paper.id]: before }
  p.scripts = []
  assert.match(sheetConflict(p, changed), /printed/)
})
test('Portable validation catches inappropriate question settings and out-of-range answers', () => {
  for (const q of [
    { ...whole, correct: '1000' },
    { ...signed, correct: '-011' },
    { ...whole, correct: '-1' },
    { ...written, wrong: -1 },
    { ...written, right: 0 },
    { ...written, right: 1e-13 },
    { ...written, right: 1.00000000001 },
    { ...written, correct: '5' },
    { ...whole, integerDigits: 10 },
  ]) {
    assert.throws(() => checkPreset(projectOf([q]).preset))
  }
  const p = projectOf()
  for (const answers of [
    ['A', '203', '-11', '5.1', 'AC'],
    ['A', '002', '-11', '3', 'A'],
    ['A', '-10', '1', '0', 'AC'],
    ['422', '203', '-11', '1', 'A'],
    ['A', '1', '-11', '5', 'CA'],
  ]) {
    p.scripts = [entry(p.preset.papers[0], '1', answers)]
    assert.throws(() => packProject(p))
  }
})

test('Mixed independent checks preserve signed values and written columns across input formats', () => {
  const paper = projectOf().preset.papers[0]
  for (const values of [
    'A 203 -11 W AC',
    'a,203,−011,w,c+a',
    'A\n203\n-11\nW\nCA',
    '1. A\n2. 203\n3. -11\n4. W\n5. AC',
    '1 A\n2 203\n3 -11\n4 W\n5 AC',
    '1-A\nQ2: 203\n3) -011\nQ4 W\n5-C+A',
    'Answer\nA\n203\n-11\nW\nAC',
    '\uFEFFQuestion,Answer\r\n1,A\r\n2,203\r\n3,-11\r\n4,W\r\n5,AC\r\n',
    'Q;Key\n1;A\n2;203\n3;-11\n4;W\n5;AC',
    '"Question","Answer"\n"1","A"\n"2","203"\n"3","-11"\n"4","W"\n"5","AC"',
  ]) {
    const result = compareKey(paper, values)
    assert.equal(result.error, '', values)
    assert.deepEqual(result.values, ['A', '203', '-11', '', 'AC'])
    assert.deepEqual(result.differences, [])
  }
  const diff = compareKey(paper, 'A 302 11 W AC')
  assert.deepEqual(diff.differences, [
    { index: 1, current: '203', entered: '302' },
    { index: 2, current: '-11', entered: '11' },
  ])
})
test('No decimal, repeated number, malformed manual placeholder or empty key cell can shift a mixed key', () => {
  const paper = projectOf().preset.papers[0]
  for (const text of [
    'A,203,-11,,AC',
    'A 203 -11 0 AC',
    'A 203 -11 AC',
    'A 203 -11 W AA',
    'A -203 -11 W AC',
    'A 2.03 -11 W AC',
    '1,A\n2,203\n2,-11\n4,W\n5,AC',
    'A\n\n203\n-11\nW\nAC',
    'A\t203\t-11\tW\tAC\t',
    '\tA 203 -11 W AC',
    'A,203,+1+1,W,AC',
    'A,203,-11,W,"A,C"',
  ]) {
    const result = compareKey(paper, text)
    assert.ok(result.error, text)
    assert.deepEqual(result.values, [])
  }
  const one = { options: 4, questions: [whole] }
  for (const s of ['1.5', '1,234', '-2.0', '1E2', '-1', '2+3']) assert.ok(compareKey(one, s).error, s)
  assert.deepEqual(compareKey(one, '1. 203').values, ['203'])
  assert.deepEqual(compareKey(one, 'Question,Answer\n1,203').values, ['203'])
})
test('Exporting a blank independent check template never discloses the actual key', () => {
  const paper = projectOf().preset.papers[0]
  const template = new TextDecoder().decode(keyTemplate(paper))
  assert.equal(template, 'Question,Answer\r\n1,\r\n2,\r\n3,\r\n4,W\r\n5,')
  assert.ok(compareKey(paper, template).error)
  const filled = template
    .replace('1,', '1,A')
    .replace('2,', '2,203')
    .replace('3,', '3,-11')
    .replace('5,', '5,AC')
  assert.deepEqual(compareKey(paper, filled).values, ['A', '203', '-11', '', 'AC'])
})
