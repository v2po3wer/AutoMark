/** Cross-feature assertions shared by the normal regression set and the scale command. */
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import type { Result, Rule, Project, Paper } from '../src/core/types'
import { scoreOne } from '../src/core/scoring'
import { resultsCSV } from '../src/core/io'
import { standings, type HouseSettings } from '../src/houses/standings'
import { assess, heldRules, withAwards } from '../src/awards/policy'
import { compareTrial, initialTrial } from '../src/analysis/scoreTrial'
import { compareScenario } from '../src/scenarios/calculations'
import {
  changeQuestion,
  changeScoring,
  changeThreshold,
  changeTies,
  questionValues,
} from '../src/scenarios/rules'
import type { Scenario } from '../src/scenarios/model'
import {
  combinations,
  checkRanked,
  assertMarks,
  houses,
  markingPreset,
  scoreCard,
  scriptFor,
} from './scale-lab-reference'

export function checkRules(large: boolean) {
  const paper = markingPreset().papers[0]
  const unique = new Set<string>()
  let generated = 0
  for (const scoring of combinations()) {
    const i = generated++
    if (!large && i % 79) continue
    const key = JSON.stringify(scoring)
    assert.ok(!unique.has(key))
    unique.add(key)
    const active = { ...paper, scoring }
    // One variable and one deliberately low score exercise each policy.
    const sample = scriptFor(active, i)
    const low = { ...sample, answers: ['A', 'B', 'A', 'B', 'D', '112', '1', '0', '0', '', '', '0'] }
    for (const script of [sample, low]) {
      const expected = scoreCard(active, script)
      try {
        assertMarks(scoreOne(active, script), expected)
      } catch (error) {
        throw new Error('Rule ' + i + ' ' + key, { cause: error })
      }
    }
  }
  assert.equal(generated, 10000)
  assert.equal(unique.size, large ? 10000 : 127)
  return { distinct: unique.size, scorecards: unique.size * 2 }
}

/** Use each top-score tie block as a controlled boundary. Confirm that no
 * alphabetical display ordering silently splits a tie. */
export function checkAwards(p: Project, results: Result[]) {
  const top = p.preset.awards[0]
  let crossings = 0
  for (const paper of p.preset.papers) {
    const members = results.filter((r) => r.paper.id === paper.id)
    const peak = Math.max(...members.map((r) => r.score))
    const leaders = members.filter((r) => r.score === peak)
    if (leaders.length < 2) continue
    crossings++
    for (const boundary of ['fit', 'share', 'review', 'nearest'] as const) {
      const rule = { ...top, paperIds: [paper.id], policy: { boundary } }
      const rules = { ...p.preset, awards: [rule] }
      const scored = withAwards(rules, results)
      // Review shows current provisional recipients but flags the entire
      // crossing, including those displaced by a paper-specific tiebreak.
      const expected =
        boundary === 'fit' || (boundary === 'nearest' && leaders.length > 2)
          ? []
          : boundary === 'review'
            ? leaders.filter((r) => r.rank === 1)
            : leaders
      assert.deepEqual(
        scored.filter((r) => r.certificate).map((r) => r.script.id),
        expected.map((r) => r.script.id)
      )
      assert.equal(heldRules(rules, scored)[0]?.count ?? 0, boundary === 'review' ? leaders.length : 0)
    }
  }
  assert.ok(crossings > 0, 'The scale sample needs a top tie')
  const team: Rule = {
    ...top,
    policy: {
      group: { kind: 'team', field: 'House', method: 'best', top: 3, minimum: 2 },
      boundary: 'share',
    },
  }
  const grouped: Rule = {
    ...top,
    policy: { group: { kind: 'individual', field: 'House' }, boundary: 'share' },
  }
  const teamMap = assess(team, results)
  const groupMap = assess(grouped, results)
  for (const paper of p.preset.papers) {
    const groups = houses.map((house) => {
      const rows = results.filter((r) => r.paper.id === paper.id && r.script.fields.team === house)
      assert.ok(rows.length >= 3)
      const values = rows.map((r) => r.score).sort((a, b) => b - a)
      return { rows, sum: values[0] + values[1] + values[2], best: values[0] }
    })
    const topTotal = Math.max(...groups.map((g) => g.sum))
    for (const group of groups)
      for (const row of group.rows) {
        assert.equal(teamMap.get(row.script.id)?.matches, group.sum === topTotal)
        assert.equal(groupMap.get(row.script.id)?.matches, row.score === group.best)
      }
  }
  return { crossings, people: results.length }
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
function rounded(n: number) {
  const magnitude = Math.floor(Math.abs(n) * 10000 + 0.5)
  return magnitude === 0 ? 0 : (Math.sign(n) * magnitude) / 10000
}
export function checkHouses(p: Project, results: Result[]) {
  const awards = p.preset.awards.map(({ id }, i) => ({ id, points: [5.5, 2, 0.25, 0][i] }))
  const bonus = new Map(awards.map((a) => [a.id, a.points]))
  const papers = p.preset.papers.map(({ id }, i) => ({ id, fieldId: 'team', weight: [1, 1.25, 0.5][i] }))
  const settings: HouseSettings = {
    method: 'sum',
    topN: 4,
    includeTies: false,
    perEntry: -0.25,
    certificates: true,
    awards,
    papers,
  }
  let combinations = 0
  for (const method of ['mean', 'sum', 'best', 'none'] as const) {
    for (const includeTies of method === 'best' ? [false, true] : [false]) {
      const actual = standings(results, { ...settings, method, includeTies })
      assert.equal(actual.skipped + actual.missing.length, 0)
      assert.equal(actual.rows.length, houses.length)
      const expected = houses.map((house) => {
        let entries = 0,
          counted = 0
        const points = papers.map(({ id, weight }) => {
          const rows = results.filter((r) => r.script.fields.team === house && r.paper.id === id)
          const scores = rows.map((r) => r.score).sort((a, b) => b - a)
          const best = includeTies
            ? scores.filter((n) => n >= scores[settings.topN - 1])
            : scores.slice(0, settings.topN)
          const use = method === 'none' ? [] : method === 'best' ? best : scores
          const marks = rounded((sum(use) * weight) / (method === 'mean' ? rows.length : 1))
          const extra = rounded(sum(rows.map((r) => bonus.get(r.certificate!.id)!)) * weight)
          const participation = rounded(rows.length * settings.perEntry * weight)
          entries += rows.length
          counted += use.length
          return marks + extra + participation
        })
        return { house, entries, counted, points: rounded(sum(points)) }
      })
      for (const row of actual.rows) {
        const check = expected.find((e) => e.house === row.house)!
        assert.equal(row.entries, check.entries)
        assert.equal(row.counted, check.counted)
        assert.equal(row.points, check.points)
        assert.equal(row.rank, 1 + expected.filter((e) => e.points > check.points).length)
      }
      combinations++
    }
  }
  return combinations
}

export function scenarioFor(p: Project): Scenario {
  const [mix, choice] = p.preset.papers
  return {
    id: 'trial_1',
    name: 'Revised key and boundaries',
    updated: p.updated,
    edits: [
      changeQuestion(mix, 5, { ...questionValues(mix.questions[5]), correct: '-121' }),
      changeQuestion(mix, 0, { ...questionValues(mix.questions[0]), voided: 'credit' }),
      changeScoring(choice, { ...choice.scoring!, floor: 20 }),
      changeThreshold('rounds', p.preset.rounds[0], { min: 75, max: 100 }),
      changeThreshold('awards', p.preset.awards[1], { min: 90, max: 100 }),
      changeTies(p.preset, { ties: 'share', tieBreaks: [] }),
    ],
  }
}
export function checkTrials(project: Project, results: Result[]) {
  const { preset, scripts } = project
  const [paper] = preset.papers
  const original = structuredClone(preset)
  const candidate = compareTrial(preset, paper, results, {
    ...initialTrial(paper),
    ties: 'share',
    question: { index: 5, action: 'key', answer: '-121' },
  })
  const revised: Paper = structuredClone(paper)
  revised.questions[5].correct = '-121'
  const ordered = candidate.rows.map((row) => row.after).sort((a, b) => a.rank - b.rank)
  checkRanked({ ...preset, papers: [revised], ties: 'share' }, scripts, ordered)
  const scenario = scenarioFor(project)
  const comparison = compareScenario(project, scenario.edits, results)
  const expected = structuredClone(preset)
  expected.papers[0] = revised
  expected.papers[0].questions[0].voided = 'credit'
  expected.papers[1].scoring!.floor = 20
  expected.rounds[0].min = 75
  expected.awards[1].min = 90
  expected.ties = 'share'
  expected.tieBreaks = []
  checkRanked(expected, scripts, comparison.after)
  assert.equal(comparison.scripts, results.length)
  assert.equal(comparison.changed, comparison.rows.filter((r) => r.changed).length)
  assert.ok(comparison.changed > 0)
  for (const pair of comparison.rows) {
    assert.equal(pair.before.script.id, pair.after.script.id)
    assert.equal(pair.score, pair.before.score !== pair.after.score)
    assert.equal(pair.certificate, pair.before.certificate?.id !== pair.after.certificate?.id)
    assert.equal(pair.rank, pair.before.rank !== pair.after.rank)
    assert.equal(
      pair.rounds,
      pair.before.invites.map((i) => i.id).join('|') !== pair.after.invites.map((i) => i.id).join('|')
    )
  }
  assert.deepEqual(preset, original)
  const stale = structuredClone(original)
  stale.papers[0].questions[5].correct = '77'
  assert.throws(() => compareScenario({ ...project, preset: stale }, scenario.edits))
  assert.throws(() =>
    compareTrial(preset, paper, results, {
      ...initialTrial(paper),
      question: { index: 8, action: 'key', answer: '3' },
    })
  )
  return { individual: ordered.length, combined: comparison.rows.length, changed: comparison.changed }
}

/** Read the actual CSV back. In particular, verify every shifted empty cell
 * after a short paper and the difference between zero and a missing answer. */
export function checkCsv(rows: Result[]) {
  const bytes = resultsCSV(rows, false)
  const text = new TextDecoder().decode(bytes)
  assert.doesNotMatch(text, /@example\.invalid/)
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: ',', skipEmptyLines: true })
  assert.deepEqual(errors, [])
  const [head, ...body] = data
  const first = head.indexOf('Q1')
  assert.ok(first >= 0)
  const n = Math.max(...rows.map((row) => row.paper.questions.length))
  assert.equal(head.length, first + 3 * n)
  assert.equal(body.length, rows.length)
  let cells = 0
  for (const [i, record] of body.entries()) {
    const r = rows[i]
    assert.equal(record.length, head.length)
    assert.equal(record[head.indexOf('Code')], r.script.studentCode)
    assert.equal(record[head.indexOf('Paper')], r.paper.code)
    assert.equal(record[head.indexOf('Score')], String(r.score))
    assert.equal(record[head.indexOf('Rank')], String(r.rank))
    for (let q = 0; q < n; q++) {
      const j = first + q * 3
      assert.equal(record[j], r.script.answers[q] ?? '')
      assert.equal(record[j + 1], r.paper.questions[q]?.correct ?? '')
      assert.equal(record[j + 2], String(r.marks[q] ?? ''))
      cells += 3
    }
  }
  return { bytes: bytes.length, cells }
}
