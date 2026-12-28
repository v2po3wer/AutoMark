import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newQuestion } from '../src/data/presets'
import { compareKey } from '../src/workspace/key'

const sample = (keys: string[]) => ({
  questions: keys.map((correct) => ({ ...newQuestion(), correct })),
  options: 5,
})
test('Independent key check accepts compact, tabular and numbered input and reports exact question differences', () => {
  const paper = sample(['A', 'B', 'C', 'E'])
  for (const entry of [
    'abce',
    'a b c e',
    ' A, B,C,E ',
    '1. A\n2) B\nQ3: C\n4-E',
    'A\tB\tC\tE',
    '1\tA\r\n2\tB\r\n3\tC\r\n4\tE\r\n',
  ]) {
    const result = compareKey(paper, entry)
    assert.equal(result.error, '', entry)
    assert.deepEqual(result.differences, [])
    assert.deepEqual(result.values, ['A', 'B', 'C', 'E'])
  }
  assert.deepEqual(compareKey(paper, 'abbE').differences, [{ index: 2, current: 'C', entered: 'B' }])
  assert.equal(paper.questions[2].correct, 'C')
})
test('Blank cells, out-of-range letters, duplicated letters and skipped or repeated question numbers are errors', () => {
  for (const bad of [
    'AB',
    'A,,B,C',
    'A, ,B,C',
    'A\t\tB\tC',
    'A\n\nB\nC',
    'ABF',
    'AA B C',
    'A B 1',
    'A A+ C',
    'A +C D',
    '1 A\n3 C\n2 B',
    '1 A\n1 A\n3 B',
  ]) {
    const result = compareKey(sample(['A', 'B', 'C']), bad)
    assert.ok(result.error, bad)
    assert.equal(result.values.length, 0)
  }
})
test('Multi-response entries keep letter sets, mark modes and exceptions separate', () => {
  const paper = sample(['AC', 'BD', 'A'])
  paper.questions[0].mode = 'all'
  paper.questions[2].voided = 'drop'
  const copy = structuredClone(paper)
  const result = compareKey(paper, 'CA,D+B,E')
  assert.deepEqual(result.values, ['AC', 'BD', 'E'])
  assert.deepEqual(result.differences, [{ index: 2, current: 'A', entered: 'E' }])
  assert.deepEqual(paper, copy)
  assert.deepEqual(compareKey(sample(['AC']), 'CA').values, ['AC'])
})
