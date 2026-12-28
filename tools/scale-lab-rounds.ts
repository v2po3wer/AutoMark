/** Rehearse a three-stage event, using actual follow-on operations. A synthetic
 * reviewed result stands in for each optical scan. Image recognition belongs
 * to the separate scanner lab. */
import assert from 'node:assert/strict'
import { packProject, unpackProject } from '../src/core/archive'
import type { Project, Question, Result } from '../src/core/types'
import { applyChanges, createRound, diffEntries, lockRound, undoMarks } from '../src/rounds/actions'
import { sourcePool } from '../src/rounds/link'
import { standings, type Round, type Response } from '../src/rounds/model'
import { marksCsv, parseMarksCsv } from '../src/rounds/table'
import { importChild, makeChild } from '../src/rounds/transfer'
import {
  baselines,
  buildIndex,
  compareGroups,
  distribution,
  entrants,
  history,
  openingId,
  roundSummary,
} from '../src/rounds/analytics/cohort'
import { roundItems } from '../src/rounds/analytics/items'
import { staffSummary, summaryCSV } from '../src/rounds/analytics/summary'

function assertPlaces(round: Round, scores: Map<string, number>, maximum: number) {
  const rows = standings(round)
  assert.equal(scores.size, rows.length)
  const ranked = [...scores.values()].sort((a, b) => b - a)
  const first = new Map<number, number>()
  ranked.forEach((s, i) => {
    if (!first.has(s)) first.set(s, i + 1)
  })
  for (const [i, r] of rows.entries()) {
    assert.equal(r.score, ranked[i])
    assert.equal(r.score, scores.get(r.entry.scriptId))
    assert.equal(r.rank, first.get(r.score))
    assert.equal(r.maximum, maximum)
    assert.equal(r.size, ranked.length)
  }
}

/** Link by opening ID, reverse the source order, and vary place ties and
 * signed integer digits. No PDF or real account is needed for this step. */
function secondStage(p: Project, results: Result[]) {
  const selected = new Set(results.filter((r) => r.percentile >= 60).map((r) => r.script.id))
  const questions: Question[] = [
    { mode: 'one', correct: 'D', right: 3, wrong: -1, blank: 0 },
    { mode: 'integer', correct: '-112', integerSigned: true, right: 4, wrong: 0, blank: 0 },
    { mode: 'all', correct: 'AC', right: 2, wrong: 0, blank: 0, partial: 'subset' },
  ]
  const initial = createRound(
    { title: 'Second stage', date: '2026-02-08', questions, options: 4 },
    undefined,
    { kind: 'invite', inviteId: 'Workshop' },
    sourcePool(undefined, [], results),
    selected
  )
  assert.deepEqual(new Set(initial.eligibleIds), selected)
  const child = makeChild(p, initial)
  const expected = new Map<string, number>()
  child.scripts = child.roster
    .map((person, i) => {
      const id = initial.entries[i].scriptId
      const a = ['D', 'D', '', 'C'][i % 4],
        b = ['-112', '-121', '0', '', '-112'][i % 5],
        c = ['AC', 'A', 'BD'][i % 3]
      expected.set(
        id,
        (a === 'D' ? 3 : a === '' ? 0 : -1) + (b === '-112' ? 4 : 0) + (c === 'AC' ? 2 : c === 'A' ? 1 : 0)
      )
      return {
        id: 'sample_' + i,
        batchId: 'rehearsal',
        page: i + 1,
        studentCode: person.code,
        paperId: person.paperId,
        email: '',
        fields: { ...person.fields },
        source: 'Omnibus',
        manual: true,
        image: '',
        answers: [a, b, c],
        issues: [],
        status: 'reviewed' as const,
      }
    })
    .reverse()
  assert.throws(() => importChild(initial, child))
  child.confirmed = true
  const returned = unpackProject(packProject(child))
  assert.ok(returned.confirmed)
  const wrongKey = structuredClone(returned.preset)
  wrongKey.papers[0].questions[1].correct = '-121'
  assert.throws(() => importChild(initial, { ...returned, preset: wrongKey }))
  const moved = [...returned.scripts]
  moved[0] = { ...moved[0], fields: { name: 'Moved candidate' } }
  assert.throws(() => importChild(initial, { ...returned, scripts: moved }))
  const imported = importChild(initial, returned)
  assert.equal(imported.received, selected.size)
  assert.equal(imported.omitted, 0)
  const marked = applyChanges(initial, imported.changes, 'scan')
  assert.throws(
    () => applyChanges(marked, imported.changes, 'scan'),
    'An obsolete preview must not replace a fresh mark'
  )
  const round = lockRound(marked, [], results, true)
  assertPlaces(round, expected, 9)
  return { round, expected }
}

function writtenStage(previous: Round, second: Map<string, number>, results: Result[]) {
  const pool = sourcePool(previous.id, [previous], results)
  const selected = new Set([...second].filter(([, score]) => score >= 4).map(([id]) => id))
  const questions: Question[] = [6, 10].map((right) => ({
    mode: 'written',
    correct: '',
    right,
    wrong: 0,
    blank: 0,
  }))
  const initial = createRound(
    { title: 'Written final', date: '2026-03-14', questions, options: 4 },
    previous.id,
    { kind: 'minimum', cut: 4 },
    pool,
    selected
  )
  assert.deepEqual(new Set(initial.eligibleIds), selected)
  const rows = new Map<string, Response>()
  const expected = new Map<string, number>()
  let absent = 0,
    withdrawn = 0,
    blanks = 0,
    partials = 0
  for (const [i, e] of initial.entries.entries()) {
    const status = i % 17 === 1 ? 'absent' : i % 17 === 2 ? 'withdrawn' : 'present'
    if (status !== 'present') {
      if (status === 'absent') absent++
      else withdrawn++
      rows.set(e.scriptId, { answers: [null, null], status, notes: '' })
      continue
    }
    const first = (i % 13) / 2
    const response = i % 19 === 3 ? '' : String(first)
    if (!response) blanks++
    else if (first > 0 && first < 6) partials++
    const next = (i % 41) / 4
    expected.set(e.scriptId, Number(response) + next)
    rows.set(e.scriptId, { answers: [response, String(next)], status, notes: 'Internal example' })
  }
  const id = initial.entries[0].scriptId
  const partial = applyChanges(
    initial,
    diffEntries(initial, new Map([[id, { answers: ['0', null], status: 'present', notes: '' }]])),
    'mark'
  )
  assert.equal(standings(partial).length, 0)
  assert.throws(() => lockRound(partial, [previous], results, true))
  const filled = applyChanges(initial, diffEntries(initial, rows), 'mark')
  const exported = new TextDecoder().decode(marksCsv(filled))
  // A spreadsheet sort must not change ownership. This fixture has no embedded newlines.
  const [head, ...body] = exported.split(/\r?\n/)
  const upload = parseMarksCsv(initial, [head, ...body.reverse()].join('\n'))
  assert.equal(upload.received, initial.entries.length)
  const imported = applyChanges(initial, upload.changes, 'csv')
  assert.deepEqual(imported.entries, filled.entries)
  assert.deepEqual(undoMarks(imported).entries, initial.entries)
  const round = lockRound(imported, [previous], results, true)
  assertPlaces(round, expected, 16)
  assert.equal(expected.get(id), 0)
  return { round, expected, absent, withdrawn, blanks, partials }
}

export function checkProgression(owner: Project, results: Result[]) {
  const mixed = secondStage(owner, results)
  const written = writtenStage(mixed.round, mixed.expected, results)
  const project: Project = { ...owner, progression: { rounds: [mixed.round, written.round] } }
  const index = buildIndex(project, results)
  const target = index.stages.get(written.round.id)!
  const [baseline, opening] = baselines(index, target)
  assert.equal(baseline.id, mixed.round.id)
  assert.equal(opening.id, openingId)
  assert.ok(target.confirmed && baseline.confirmed)
  const comparison = entrants(index, target, baseline)
  const stats = roundSummary(comparison, baseline.scores.size)
  const count = written.expected.size
  assert.equal(stats.entered, count + written.withdrawn + written.absent)
  assert.equal(stats.statuses.absent, written.absent)
  assert.equal(stats.statuses.withdrawn, written.withdrawn)
  assert.equal(stats.present, count)
  assert.equal(stats.pairs, count)
  assert.equal(stats.changes.unpaired, written.withdrawn + written.absent)
  assert.equal(stats.marks?.min, 0)
  let shift = 0
  for (const pair of comparison) {
    const after = written.expected.get(pair.id)
    if (after === undefined) {
      assert.equal(pair.delta, null)
      continue
    }
    const delta = 100 * (after / 16 - mixed.expected.get(pair.id)! / 9)
    assert.ok(pair.delta !== null && Math.abs(pair.delta - delta) < 1e-9)
    shift += delta
  }
  assert.ok(Math.abs(stats.change!.mean - shift / count) < 1e-9)
  const first = history(index, written.round.entries[0].scriptId)
  assert.equal(first.length, 3)
  assert.equal(first[2].score?.score, 0)
  const values = roundItems(written.round, comparison)
  assert.equal(values[0].count, count)
  assert.equal(values[0].blanks, written.blanks)
  assert.equal(values[0].partial, written.partials)
  const house = index.groups.find((g) => g.label === 'House')!
  const split = compareGroups(index, comparison, baseline, house)
  assert.equal(
    split.reduce((n, g) => n + g.stats.pairs, 0),
    count
  )
  assert.equal(
    split.reduce((n, g) => n + g.sourceCount, 0),
    mixed.expected.size
  )
  assert.equal(
    distribution(comparison).reduce((n, b) => n + b.rows.length, 0),
    count
  )
  const summary = new TextDecoder().decode(summaryCSV(staffSummary(target, baseline, stats, values, false)))
  assert.doesNotMatch(summary, /Example \d{5}|entry_|@example\.invalid|Internal example/)
  const corrected = [...results]
  const winner = results.findIndex((r) => r.script.id === written.round.entries[0].scriptId)
  corrected[winner] = { ...results[winner], score: results[winner].score + 1 }
  const stale = buildIndex(project, corrected)
  assert.equal(stale.stages.get(target.id)?.confirmed, false)
  assert.equal(stale.stages.get(baseline.id)?.confirmed, false)
  return {
    project,
    counts: {
      mixed: mixed.expected.size,
      written: count,
      absent: written.absent,
      withdrawn: written.withdrawn,
    },
  }
}
