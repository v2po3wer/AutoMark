import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkPreset, packProject, unpackProject } from '../src/core/archive'
import { rankProject } from '../src/core/scoring'
import { applyReviewed, prepareApply } from '../src/scenarios/apply'
import {
  checkRules,
  checkAwards,
  checkHouses,
  checkTrials,
  checkCsv,
  scenarioFor,
} from '../tools/scale-lab-checks'
import { fixture, checkRanked, flat } from '../tools/scale-lab-reference'
import { checkProgression } from '../tools/scale-lab-rounds'

test('Fixed-point reference scores cover a varied sample of best N, floors, penalties, multiplication and rounding', () => {
  assert.deepEqual(checkRules(false), { distinct: 127, scorecards: 254 })
})

for (const ties of ['share', 'first', 'all'] as const) {
  test(
    'Mixed-length competition preserves co-ranks, paper sizes and exclusions with ' + ties + ' tie policy',
    () => {
      const p = fixture(243)
      p.preset.ties = ties
      p.scripts.reverse()
      // Equal names should not merge scripts or decide ties.
      for (const s of p.scripts) s.fields.name = 'Alex Example'
      p.scripts[30].status = 'pending'
      p.scripts[44].status = 'excluded'
      const scores = rankProject(p)
      assert.equal(scores.length, 241)
      checkRanked(p.preset, p.scripts, scores)
    }
  )
}

test('Boundary hold, share, fit and nearest tie policies respect paper and house team scopes', () => {
  const p = fixture(222)
  const scores = rankProject(p)
  assert.equal(checkAwards(p, scores).crossings, 3)
  assert.equal(checkHouses(p, scores), 5)
  checkRanked(p.preset, p.scripts, scores)
})

test('CSV export preserves signed and zero integers, human awards, blanks and short-paper padding', () => {
  const p = fixture(52)
  assert.equal(checkCsv(rankProject(p)).cells, 52 * 25 * 3)
})

test('Mixed-paper backup rejects cross-assigned responses, invalid sign, excess marks and unfinished cells counted as final', () => {
  const p = fixture(7)
  const before = p.scripts[0]
  assert.deepEqual(unpackProject(packProject(p)), p)
  for (const [question, value] of [
    [0, '12'],
    [5, '-1111'],
    [6, '-2'],
    [7, '4.5001'],
    [8, '1e1'],
  ] as const) {
    const bad = structuredClone(p)
    bad.scripts[0].answers[question] = value
    assert.throws(() => packProject(bad))
  }
  const broken = [
    { ...before, paperId: p.preset.papers[1].id },
    { ...before, unmarked: [0], answers: ['', ...before.answers.slice(1)] },
    { ...before, absent: true },
  ]
  for (const s of broken) assert.throws(() => packProject({ ...p, scripts: [s] }))
})

test('A ten-thousandth separates ranks after reopening, including both signed integer limits and an explicit zero', () => {
  const p = fixture(10)
  const mix = p.preset.papers[0]
  const integer = {
    mode: 'integer' as const,
    integerSigned: true,
    integerDigits: 9,
    right: 1,
    wrong: 0,
    blank: 0,
  }
  const written = { mode: 'written' as const, correct: '', right: 0.5, wrong: 0, blank: 0 }
  mix.questions = [
    { ...integer, correct: '-999999999' },
    { ...integer, correct: '999999999' },
    { ...integer, correct: '0' },
    { ...written },
    { ...written },
  ]
  mix.scoring = { ...flat }
  p.preset = { ...p.preset, ties: 'share', tieBreaks: [], papers: [mix], rounds: [], awards: [] }
  p.scripts = p.scripts.filter((s) => s.paperId === mix.id)
  p.roster = p.roster.filter((s) => s.paperId === mix.id)
  const marks = [
    ['0.2', '0.1'],
    ['0.1001', '0.1999'],
    ['0', '0.3001'],
    ['0.3001', ''],
  ]
  for (const [i, s] of p.scripts.entries()) s.answers = ['-999999999', '999999999', '0', ...marks[i]]
  const reopened = unpackProject(packProject(p))
  const scores = rankProject(reopened)
  assert.deepEqual(
    scores.map((r) => [r.score, r.rank]),
    [
      [3.3001, 1],
      [3.3001, 1],
      [3.3, 3],
      [3.3, 3],
    ]
  )
  assert.deepEqual(scores.map((r) => r.blank).sort(), [0, 0, 0, 1])
  checkRanked(p.preset, p.scripts, scores)
  assert.equal(checkCsv(scores).cells, 60)
  for (const value of ['-1000000000', '1000000000']) {
    p.scripts[0].answers[0] = value
    assert.throws(() => packProject(p))
  }
})

test('Only marked attempts contribute to linked MCQ, integer and hand-marked progress, including after reopening', () => {
  const p = fixture(120)
  const { project, counts } = checkProgression(p, rankProject(p))
  assert.ok(counts.absent > 0 && counts.withdrawn > 0)
  assert.ok(counts.mixed > counts.written)
  assert.deepEqual(unpackProject(packProject(project)), JSON.parse(JSON.stringify(project)))
})

test('Single integer rekey and six combined rule changes recalculate the full cohort while leaving live results intact', () => {
  const p = fixture(250)
  const before = structuredClone(p)
  assert.equal(checkTrials(p, rankProject(p)).combined, p.scripts.length)
  assert.deepEqual(p, before)
})

test('An independent save finishing during scenario approval cannot replace newer entries', async () => {
  const p = fixture(21)
  p.scenarios = [scenarioFor(p)]
  const plan = prepareApply(p, p.scenarios[0].id)
  let current = p,
    changed = 0
  const pending = applyReviewed(plan, {
    current: () => current,
    flush: async () => {},
    check: checkPreset,
    checkpoint: async () => {
      await Promise.resolve()
      current = { ...p, scripts: p.scripts.slice(1) }
    },
    update: () => {
      changed++
    },
  })
  await assert.rejects(pending, /changed|updated|again/i)
  assert.equal(changed, 0)
  assert.equal(current.scripts.length, 20)
})

test('Two approvals of one preview can commit once and the pre-change checkpoint remains restorable', async () => {
  const p = fixture(33)
  p.scenarios = [scenarioFor(p)]
  const plan = prepareApply(p, p.scenarios[0].id)
  const original = packProject(p)
  let current = p
  let commits = 0
  const approve = () =>
    applyReviewed(plan, {
      current: () => current,
      flush: async () => {},
      check: checkPreset,
      checkpoint: async (previous) => {
        assert.equal(previous, p)
        await Promise.resolve()
      },
      update: (patch, _message, invalidate) => {
        assert.equal(invalidate, true)
        commits++
        current = { ...current, ...patch, confirmed: false }
      },
    })
  const completed = await Promise.allSettled([approve(), approve()])
  assert.equal(commits, 1)
  assert.equal(completed.filter((r) => r.status === 'fulfilled').length, 1)
  for (const result of completed)
    if (result.status === 'rejected') assert.match(String(result.reason), /changed|updated|again/i)
  assert.deepEqual(unpackProject(original), JSON.parse(JSON.stringify(p)))
  const applied = unpackProject(packProject(current))
  assert.equal(applied.confirmed, false)
  assert.equal(applied.preset.papers[0].questions[5].correct, '-121')
  assert.equal(p.preset.papers[0].questions[5].correct, '-112')
  checkRanked(applied.preset, applied.scripts, rankProject(applied))
})

test('Concurrent finished PDFs retain marks, partial credit, denominator, zeroes and recipient ownership', async () => {
  const p = fixture(12)
  p.scripts[0].answers[7] = '3.25'
  p.scripts[0].answers[8] = '0'
  const { concurrentPackets } = await import('../tools/scale-lab-documents')
  await concurrentPackets(p.preset, rankProject(p))
})
