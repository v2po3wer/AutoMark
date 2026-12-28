import test from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset, newPaper, newQuestion } from '../src/data/presets'
import type { Script } from '../src/core/types'
import {
  checkPaper,
  cohorts,
  displayLimit,
  matchTail,
  rarityLevels,
  wrongChoice,
  type CheckInput,
} from '../src/similarity/check'

function check(answers: string[][], settings: Partial<CheckInput> = {}) {
  return checkPaper({
    questions: Array.from({ length: answers[0]?.length ?? 0 }, newQuestion),
    options: 4,
    answers,
    rarity: 20,
    minimum: 1,
    comparisons: 0,
    ...settings,
  })
}
function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < Math.max(1e-300, Math.abs(b) * 1e-11), a + ' differs from ' + b)
}

test('group by paper, reject pending and excluded scripts, and omit each repeated candidate or scan', () => {
  const project = createProject(customPreset())
  const a = project.preset.papers[0].id
  const b = newPaper(2)
  project.preset.papers.push(b)
  function add(code: string, paperId = a, status: Script['status'] = 'ready', fingerprint?: string) {
    const sheet = project.scripts.length + 1
    project.scripts.push({
      id: String(sheet),
      status,
      paperId,
      studentCode: code,
      batchId: '1',
      fields: {},
      email: '',
      answers: [],
      issues: [],
      image: '',
      source: 'Run.pdf',
      page: sheet,
      fingerprint,
    })
  }
  add('1')
  add('1', b.id, 'reviewed')
  add('1', a, 'pending')
  add('2', a, 'excluded')
  add('2')
  add('3', b.id)
  add('4', a, 'ready', 'repeat')
  add('5', b.id, 'reviewed', 'repeat')
  add('6')
  add('6')
  add('')
  const before = JSON.stringify(project)
  const { papers, comparisons, duplicates } = cohorts(project)
  assert.deepEqual(
    papers.map((p) => p.indices),
    [
      [0, 4, 10],
      [1, 5],
    ]
  )
  assert.equal(duplicates, 4)
  assert.equal(comparisons, 4)
  assert.equal(JSON.stringify(project), before)
})

test('blanks, malformed selections, multiple marks, accepted alternatives and removed questions never count', () => {
  const single = { ...newQuestion(), correct: 'AB' }
  for (const answer of ['', 'A', 'B', 'CD', 'F', '?']) assert.equal(wrongChoice(single, 4, answer), '')
  assert.equal(wrongChoice(single, 4, 'D'), 'D')
  assert.equal(wrongChoice({ ...single, voided: 'drop' }, 4, 'C'), '')
  assert.equal(wrongChoice({ ...single, voided: 'credit' }, 4, 'C'), '')
  const multiple = { ...single, mode: 'all' as const }
  assert.equal(wrongChoice(multiple, 4, 'BA'), '')
  assert.equal(wrongChoice(multiple, 4, 'DB'), 'BD')
  assert.equal(wrongChoice({ ...multiple, partial: 'balanced' }, 4, 'DB'), '')
  const report = check(
    [
      ['BD', 'AC', 'B', ''],
      ['DB', 'AD', 'A', ''],
    ],
    { rarity: 100, questions: [multiple, multiple, multiple, single] }
  )
  assert.equal(report.pairs[0].matches, 1)
  assert.equal(report.pairs[0].bothWrong, 3)
  assert.equal(report.pairs[0].raw, 1)
})

test('the exact upper tail agrees with exhaustive enumeration, including zeros and tiny values', () => {
  const p = [0.1, 1, 0, 0.3, 1 / 60, 0.15, 0.89]
  const weights = Array(p.length + 1).fill(0)
  for (let mask = 0; mask < 2 ** p.length; mask++) {
    let v = 1
    let matches = 0
    p.forEach((value, i) => {
      if (mask & (1 << i)) {
        v *= value
        matches++
      } else v *= 1 - value
    })
    weights[matches] += v
  }
  for (let k = 0; k <= p.length + 1; k++)
    close(
      matchTail(p, k),
      weights.slice(k).reduce((a, b) => a + b, 0)
    )
  close(matchTail(Array(25).fill(0.01), 25), 1e-50)
  close(matchTail(Array(25).fill(0.01), 24), 25 * 0.99 * 1e-48 + 1e-50)
})

test('probabilities condition on the questions both missed, using all qualifying choices without replacement', () => {
  const rows = ['BBC', 'BBC', 'CCA', 'CCA', 'DDA', 'DDA', 'DDA', 'DDA', 'DCA', 'DCA'].map((s) => [...s])
  const report = check(rows, { minimum: 2 })
  assert.equal(report.pairs.length, 1)
  // Q1 has two each of B,C qualifying. Q2 has only two Bs qualifying.
  // Q3 is conditionally certain because just two pupils got it wrong in the same way.
  const pair = report.pairs[0]
  assert.deepEqual([pair.a, pair.b, pair.bothWrong, pair.matches], [0, 1, 3, 3])
  close(pair.expected, 4 / 90 + 2 / 90 + 1)
  close(pair.raw, (4 / 90) * (2 / 90))
  assert.equal(report.multiplier, 45 * rarityLevels.length)
  close(pair.adjusted, pair.raw * report.multiplier)
  assert.equal(check(rows, { minimum: 4 }).found, 0)
  assert.equal(check(rows, { rarity: 10 }).found, 0)
})

test('unusual repeated errors survive correction even when accounting for pairs on other papers', () => {
  const answers = Array.from({ length: 100 }, (_, i) => Array(8).fill(i < 2 ? 'B' : i < 50 ? 'C' : 'D'))
  const report = check(answers, { minimum: 3, comparisons: 9900 })
  assert.equal(report.found, 1)
  assert.equal(report.atOne, 1)
  assert.equal(report.atFive, 1)
  assert.equal(report.pairs[0].matches, 8)
  close(report.pairs[0].raw, (2 / (100 * 99)) ** 8)
  close(report.pairs[0].adjusted, report.pairs[0].raw * 9900 * rarityLevels.length)
  assert.ok(report.pairs[0].adjusted > 0)
})

test('common wrong answers and pairs without alternative errors have no statistical support', () => {
  const answers = Array.from({ length: 500 }, () => Array(12).fill('D'))
  assert.equal(check(answers).found, 0)
  const run = check(answers, { rarity: 100 })
  assert.equal(run.found, (500 * 499) / 2)
  assert.equal(run.pairs.length, displayLimit)
  assert.equal(run.atFive, 0)
  assert.ok(run.pairs.every((p) => p.adjusted === 1 && p.matches === 12))
  assert.equal(check([['D'], ['D']], { rarity: 100 }).pairs[0].raw, 1)
  assert.equal(check([['D']]).found, 0)
  assert.equal(check([]).found, 0)
})

test('sparse 20,000-script check retains the pair at the end and counts all comparisons', () => {
  const answers = Array.from({ length: 20000 }, (_, i) => [i >= 19998 ? 'C' : 'A'])
  const result = check(answers)
  assert.equal(result.found, 1)
  assert.deepEqual([result.pairs[0].a, result.pairs[0].b], [19998, 19999])
  assert.equal(result.multiplier, 199990000 * rarityLevels.length)
})

test('inverted lists agree with an exhaustive pair count across all four frequency settings', () => {
  let seed = 93
  const responses = ['', 'A', 'A', 'B', 'C', 'C', 'C', 'D', 'CD', '']
  const rows = Array.from({ length: 18 }, () =>
    Array.from({ length: 15 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return responses[seed % responses.length]
    })
  )
  for (const rarity of rarityLevels) {
    const expected = new Map<string, number>()
    for (let i = 0; i < rows.length; i++)
      for (let j = i + 1; j < rows.length; j++) {
        const n = rows[i].filter(
          (r, q) =>
            ['B', 'C', 'D'].includes(r) &&
            r === rows[j][q] &&
            rows.filter((row) => row[q] === r).length * 100 <= rarity * rows.length
        ).length
        if (n) expected.set(i + '-' + j, n)
      }
    const report = check(rows, { rarity })
    assert.equal(report.found, expected.size)
    assert.deepEqual(new Map(report.pairs.map((p) => [p.a + '-' + p.b, p.matches])), expected)
  }
})
