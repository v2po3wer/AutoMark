import assert from 'node:assert/strict'
import test from 'node:test'
import { applyChanges, createRound, amendDefinition, undoMarks } from '../src/rounds/actions'
import { standings, progressionSchema, type Round, type RoundDefinition } from '../src/rounds/model'
import { displayCell, parseCell, marksCsv, parseMarksCsv, parsePaste } from '../src/rounds/table'
import { fixedRoundProblem } from '../src/rounds/fixed'
import { fixedRound } from '../src/data/follow'
import type { Candidate } from '../src/rounds/link'
import { newQuestion } from '../src/data/presets'

const mixed: RoundDefinition = {
  title: 'Practice',
  date: '',
  options: 5,
  questions: [
    { ...newQuestion(), correct: 'B', right: 3, wrong: -1 },
    { ...newQuestion(), mode: 'all', correct: 'AC', right: 2 },
    { ...newQuestion(), mode: 'integer', correct: '-15', integerDigits: 3, integerSigned: true, right: 5 },
    { ...newQuestion(), mode: 'written', correct: '', right: 10 },
  ],
}
const proof = fixedRound ?? {
  title: 'Proofs',
  date: '',
  options: 4,
  questions: Array.from({ length: 6 }, () => ({
    ...newQuestion(),
    mode: 'written' as const,
    correct: '',
    right: 10,
  })),
}
function make(d: RoundDefinition = mixed) {
  const pool: Candidate[] = ['Ada Case', 'Ada Case', '=1+2'].map((name, i) => ({
    scriptId: 's' + i,
    name,
    paper: 'Opening',
    paperId: 'initial',
    score: 13 - i,
    maximum: 20,
    rank: i + 1,
    size: 3,
    code: String(i + 20),
    groups: [],
    invites: ['inv'],
  }))
  return createRound(d, undefined, { kind: 'all' }, pool, new Set(pool.map((c) => c.scriptId)))
}
const csv = (r: Round) => new TextDecoder().decode(marksCsv(r))
function filled() {
  const r = make()
  const { changes } = parsePaste(r, r.entries, 0, 'b\tc+a\t-015\t2.4500\r\nb\t.\t-0\t0\r\n\t\t+7\t\r\n')
  return applyChanges(r, changes, 'csv')
}

test('Each response type distinguishes a missing mark, an explicit blank and a literal zero', () => {
  assert.deepEqual([null, '', '0'].map(displayCell), ['', '.', '0'])
  for (const q of mixed.questions) {
    assert.equal(parseCell(q, '  ', 5), null)
    assert.equal(parseCell(q, 'blank', 5), '')
    assert.equal(parseCell(q, '.', 5), '')
  }
  const [one, all, integer, written] = mixed.questions
  assert.equal(parseCell(one, 'e', 5), 'E')
  assert.equal(parseCell(all, 'D/C A', 5), 'ACD')
  assert.throws(() => parseCell(one, 'AB', 5), /one letter/)
  assert.throws(() => parseCell(all, 'FF', 5))
  assert.throws(() => parseCell(one, 'F', 5), /A to E/)
  assert.throws(() => parseCell(integer, '-0150', 5))
  assert.throws(() => parseCell(integer, '7.5', 5))
  assert.throws(() => parseCell(written, '10.0001', 5))
  assert.throws(() => parseCell(written, '1e0', 5))
  assert.throws(() => parseCell(written, '5.01234', 5))
  assert.throws(() => parseCell(written, '-1', 5))
  assert.equal(parseCell(integer, '−009', 5), '-9')
  assert.equal(parseCell(written, '.75', 5), '0.75')
})

test('A rectangular paste normalises signed values, respects the visible order and stages changes', () => {
  const r = filled()
  assert.deepEqual(
    r.entries.map((e) => e.answers),
    [
      ['B', 'AC', '-15', '2.45'],
      ['B', '', '0', '0'],
      [null, null, '7', null],
    ]
  )
  assert.deepEqual(
    standings(r).map((s) => s.score),
    [12.45, 3]
  )
  const targets = [r.entries[2], r.entries[0]]
  const preview = parsePaste(r, targets, 2, '-1\t9\n\t?')
  assert.deepEqual(
    preview.changes.map((c) => [c.scriptId, c.after.answers]),
    [
      ['s2', [null, null, '-1', '9']],
      ['s0', ['B', 'AC', '-15', null]],
    ]
  )
  assert.equal(preview.omitted, 1)
  assert.equal(r.entries[0].answers[3], '2.45')
  const marked = applyChanges(r, preview.changes, 'csv')
  assert.deepEqual(undoMarks(marked).entries, r.entries)
  assert.deepEqual(parsePaste(r, targets, 0, '\t\t\t').changes, [])
})

test('A paste fails as a whole on invalid values, non-attendance, overrun or a locked round', () => {
  const r = make()
  assert.throws(() => parsePaste(r, r.entries, 0, 'B\nZ'), /Candidate 2/)
  assert.throws(() => parsePaste(r, r.entries, 0, 'B\nC\nD\nE'), /beyond/)
  assert.throws(() => parsePaste(r, r.entries, 3, '2\t3'), /beyond/)
  assert.throws(() => parsePaste(r, r.entries, 0, 'a'.repeat(1000001)), /smaller/)
  assert.throws(
    () => parsePaste({ ...r, confirmedAt: new Date().toISOString() }, r.entries, 0, 'B'),
    /Reopen/
  )
  r.entries[1].status = 'absent'
  assert.throws(() => parsePaste(r, r.entries, 0, 'C\nB'), /attendance/)
  assert.equal(r.entries[0].status, 'pending')
})

test('An exported CSV reimports without change, neutralises formula-like text and retains numeric negatives', () => {
  const r = filled()
  r.entries[0].notes = '=1+2'
  r.entries[1].notes = '@Name, "a"\nline two'
  const body = csv(r)
  assert.match(body, /'=1\+2/)
  assert.match(body, /'@Name/)
  assert.match(body, /,-15,/)
  assert.doesNotMatch(body, /,-?'-15,/)
  assert.deepEqual(parseMarksCsv(r, body), { received: 3, omitted: 0, changes: [] })
})

test('CSV preview checks original script identity, number and name, and rejects ambiguous columns or rows', () => {
  const r = make()
  const [head, a, b] = csv(r).split('\r\n')
  const parse = (...rows: string[]) => parseMarksCsv(r, [head, ...rows].join('\r\n'))
  assert.throws(() => parse(a.replace('S-s0', 'S-s1')), /identifier/)
  assert.throws(() => parse(a.replace(r.id, 'other')), /another round/)
  assert.throws(() => parse(a.replace('Ada Case', 'Alex Case')), /identifier/)
  assert.throws(() => parse(a, a), /twice/)
  assert.throws(() => parse(a + ',B'), /columns/)
  assert.throws(() => parse(a, b.replace('pending', 'missing')), /present/)
  assert.throws(() => parse(a.replace('pending,', 'absent,B')), /non-attendee/)
  assert.throws(() => parse(a.replace('pending,', 'present,Z')), /Q1/)
  assert.throws(() => parseMarksCsv(r, csv(r).replace('Q4', 'Q3')), /headings/)
  assert.throws(() => parseMarksCsv(r, csv(r).replace('Q3', 'Trial')), /headings/)
  assert.throws(() => parseMarksCsv({ ...r, confirmedAt: new Date().toISOString() }, csv(r)), /Reopen/)
})

test('Table import allows subsets, reordering and UTF-8 tab files, while ignoring asserted scores', () => {
  const r = make()
  const [head, a, b] = csv(r).split('\r\n')
  const row = b.split(',')
  row.splice(5, 4, 'B', 'CA', '-015', '2.25')
  row.splice(-3, 3, '10000', '10000', '1')
  const data =
    '\uFEFF' + [head, row.join(','), a.replace('pending', 'withdrawn')].join('\n').replaceAll(',', '\t')
  const summary = parseMarksCsv(r, data)
  assert.equal(summary.received, 2)
  assert.equal(summary.omitted, 1)
  const marked = applyChanges(r, summary.changes, 'csv')
  assert.deepEqual(
    marked.entries.map((e) => e.status),
    ['withdrawn', 'present', 'pending']
  )
  assert.deepEqual(
    standings(marked).map((s) => [s.score, s.maximum]),
    [[12.25, 20]]
  )
})

test('Proof register accepts exactly six 10-mark human awards and a maximum of sixty', () => {
  const r = make(proof)
  assert.equal(r.questions.length, 6)
  assert.ok(r.questions.every((q) => q.mode === 'written' && q.right === 10))
  const edited = applyChanges(
    r,
    parsePaste(r, r.entries, 0, '10\t10\t10\t10\t10\t10\n0\t.\t3.125\t7\t10\t0').changes,
    'mark'
  )
  assert.deepEqual(
    standings(edited).map((s) => [s.score, s.maximum]),
    [
      [60, 60],
      [20.125, 60],
    ]
  )
  for (let i = 0; i < 6; i++) assert.throws(() => parsePaste(r, r.entries, i, '10.1'), /from 0 to 10/)
  assert.equal(fixedRoundProblem({ progression: { rounds: [edited] } }, proof), '')
  assert.equal(fixedRoundProblem({}, proof), '')
  assert.match(fixedRoundProblem({ progression: { rounds: [r, edited] } }, proof), /Community/)
  const invalid: Partial<Round>[] = [
    { sourceId: 'earlier' },
    { questions: r.questions.slice(1) },
    { title: 'New' },
    { totalOnly: true },
    ...[{ right: 9 }, { voided: 'credit' as const }, { wrong: -1 }, { mode: 'integer' as const }].map(
      (p) => ({ questions: r.questions.map((q, i) => (i ? q : { ...q, ...p })) })
    ),
  ]
  for (const change of invalid)
    assert.match(fixedRoundProblem({ progression: { rounds: [{ ...r, ...change }] } }, proof), /Community/)
  assert.equal(!!fixedRoundProblem({ progression: { rounds: [make()] } }), !!fixedRound)
  assert.match(
    fixedRoundProblem(
      {
        roundLink: {
          roundId: 'child',
          parentName: 'Opening',
          paperCode: 'F00000000000000',
          participants: [{ code: '1', scriptId: 's0' }],
        },
      },
      proof
    ),
    /Community/
  )
})

test('Scoring edits to all 100 questions remain portable and malformed change history is rejected', () => {
  const original = { ...mixed, questions: Array.from({ length: 100 }, () => mixed.questions[0]) }
  const r = amendDefinition(make(original), {
    ...original,
    questions: original.questions.map((q) => ({ ...q, correct: 'C' })),
  })
  assert.ok(progressionSchema.safeParse({ rounds: [r] }).success)
  const malformed = filled()
  malformed.history.at(-1)!.changes![0].before.answers.pop()
  assert.equal(progressionSchema.safeParse({ rounds: [malformed] }).success, false)
})
