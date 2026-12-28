import test from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { rankProject } from '../src/core/scoring'
import { fixedRound } from '../src/data/follow'
import type { Question, Script } from '../src/core/types'
import { createProject, customPreset, newPaper, newQuestion } from '../src/data/presets'
import { createRound } from '../src/rounds/actions'
import { sourcePool } from '../src/rounds/link'
import { progressionSchema, type Round } from '../src/rounds/model'
import {
  baselines,
  buildIndex,
  compareGroups,
  distribution,
  eligibility,
  entrants,
  history,
  matchedTrack,
  pairedCorrelation,
  percentage,
  roundSummary,
} from '../src/rounds/analytics/cohort'
import { slice, visibleRows } from '../src/rounds/analytics/grouping'
import { transitions } from '../src/rounds/analytics/transitions'
import { roundItems, responseBins } from '../src/rounds/analytics/items'
import { comparisonCSV, historyCSV, staffSummary, summaryCSV } from '../src/rounds/analytics/summary'
import { performancePdf } from '../src/rounds/analytics/report'
import { fraction, metric, pp, rate } from '../src/rounds/analytics/format'

const verified = '2027-05-06T08:00:00.000Z'
function written(right: number): Question {
  return { mode: 'written', right, wrong: 0, blank: 0, correct: '' }
}
function fixture() {
  const preset = customPreset()
  preset.name = 'PRIVATE-COMPETITION'
  preset.logo = 'PRIVATE-LOGO'
  preset.organisation = 'PRIVATE-SCHOOL'
  const a = newPaper(1),
    b = newPaper(2)
  for (const [i, p] of [a, b].entries()) {
    p.year = 'Year ' + (i + 1)
    p.questions = [written(i ? 8 : 4)]
    p.fields.push({
      id: 'team' + i,
      label: 'Team',
      kind: 'choice',
      role: 'other',
      required: false,
      options: ['Red', 'Blue'],
    })
  }
  preset.papers = [a, b]
  const project = createProject(preset, 'PRIVATE-TITLE')
  project.confirmed = true
  project.scripts = Array.from({ length: 12 }, (_, i): Script => ({
    id: 'PRIVATE-ID-' + i,
    status: 'reviewed',
    paperId: i < 6 ? a.id : b.id,
    page: 1,
    source: 'PRIVATE-SCAN',
    batchId: 'batch',
    image: 'PRIVATE-IMAGE',
    email: 'PRIVATE@example.invalid',
    registerName: 'PRIVATE-REGISTER',
    studentCode: String(i + 500),
    fields: {
      name: i < 2 ? 'PRIVATE-SAME' : 'PRIVATE-NAME-' + i,
      [i < 6 ? 'team0' : 'team1']: i % 2 ? 'Red' : 'Blue',
    },
    answers: [String((i % 5) * (i < 6 ? 1 : 2))],
    issues: [],
  }))
  const results = rankProject(project)
  const rounds: Round[] = []
  const pool = sourcePool(undefined, rounds, results)
  const intake = new Set(pool.map((c) => c.scriptId))
  const first = createRound(
    { title: 'Written qualifier', options: 4, totalOnly: true, date: '2027-05-06', questions: [written(20)] },
    undefined,
    { kind: 'all' },
    pool,
    intake
  )
  for (const e of first.entries) {
    e.status = 'present'
    e.answers = [String((e.source.score / e.source.maximum) * 20)]
    e.notes = 'PRIVATE-NOTE'
  }
  first.confirmedAt = verified
  rounds.push(first)
  const questions: Question[] = [
    { ...newQuestion(), mode: 'integer', integerSigned: true, correct: '-12', right: 2, wrong: -1 },
    written(4),
    { ...newQuestion(), correct: 'B', right: 2 },
    { ...newQuestion(), mode: 'all', correct: 'AC', right: 2, partial: 'balanced' },
  ]
  const final = createRound(
    { title: 'Mixed final', options: 4, date: '2027-06-01', questions },
    first.id,
    { kind: 'all' },
    sourcePool(first.id, rounds, results),
    intake
  )
  for (const e of final.entries) {
    const i = Number(e.scriptId.split('-').at(-1))
    e.status = 'present'
    e.answers = ['-12', '4', 'B', 'AC']
    if (i === 0) e.answers = ['0', '0', '', '']
    if (i === 1) e.answers = ['', '0.25', 'B', 'A']
    if (i === 2) e.answers = ['-12', '', 'A', 'AC']
    if (i === 3) e.answers = ['-12', null, 'B', 'AC']
    if (i === 4) e.status = 'absent'
    if (i === 5) e.status = 'withdrawn'
    if (i === 6) {
      e.status = 'pending'
      e.answers = [null, null, null, null]
    }
  }
  rounds.push(final)
  project.progression = { rounds }
  progressionSchema.parse(project.progression)
  const index = buildIndex(project, results)
  const baseline = index.stages.get(first.id)!,
    target = index.stages.get(final.id)!
  const rows = entrants(index, target, baseline)
  return { project, results, index, first, final, target, baseline, rows }
}

test('Reports distinguish present, unentered, zero, absent, pending and withdrawn entries', () => {
  const { rows, baseline } = fixture()
  const t = roundSummary(rows, baseline.scores.size)
  assert.deepEqual(t.statuses, { scored: 8, unfinished: 1, pending: 1, absent: 1, withdrawn: 1 })
  assert.equal(t.sourceMembers, 12)
  assert.equal(t.active, 11)
  assert.equal(t.present, 9)
  assert.equal(t.pairs, 8)
  assert.equal(t.marks?.min, -1)
  assert.equal(t.marks?.max, 10)
  assert.equal(t.marks?.mean, 56.25 / 8)
  assert.equal(t.marks?.median, 10)
  assert.equal(t.correlation, null)
  assert.deepEqual(t.changes, { higher: 5, equal: 1, lower: 2, unpaired: 4 })
})

test('Every pair uses stable identity, correct denominator and whole-cohort rank', () => {
  const { index, rows, target, baseline } = fixture()
  const a = rows.find((r) => r.id === 'PRIVATE-ID-0')!,
    b = rows.find((r) => r.id === 'PRIVATE-ID-1')!
  assert.equal(a.name, b.name)
  assert.equal(a.after, -10)
  assert.equal(b.after, 32.5)
  assert.equal(a.delta, -10)
  assert.equal(b.delta, 7.5)
  assert.deepEqual([a.earlier?.rank, a.earlier?.size, a.later?.rank, a.later?.size], [10, 12, 8, 8])
  const track = history(index, a.id)
  assert.equal(track.length, 3)
  assert.deepEqual(
    track.map((c) => c.pct),
    [0, 0, -10]
  )
  assert.deepEqual(
    track.map((c) => c.delta),
    [null, 0, -10]
  )
  assert.equal(track[0].score?.size, 6)
  assert.equal(track[1].score?.size, 12)
  assert.equal(track[2].score?.size, 8)
  assert.deepEqual(
    baselines(index, target).map((r) => r.id),
    [baseline.id, '']
  )
  assert.equal(percentage({ ...a.later!, maximum: 0 }), null)
  assert.equal(percentage({ ...a.later!, maximum: -1 }), null)
})

test('Matched averages exclude every unmatched candidate and retain negative scores', () => {
  const { rows } = fixture()
  const s = roundSummary(rows, 12)
  const before = [0, 25, 50, 50, 75, 100, 0, 25],
    after = [-10, 32.5, 40, 100, 100, 100, 100, 100]
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  assert.equal(s.before?.mean, avg(before))
  assert.equal(s.after?.mean, avg(after))
  assert.equal(s.change?.mean, avg(after) - avg(before))
  assert.equal(s.change?.median, (25 + 7.5) / 2)
})

test('An empty cohort yields genuinely missing means and unavailable correlation', () => {
  const s = roundSummary([], 20)
  assert.equal(s.marks, null)
  assert.equal(s.before, null)
  assert.equal(s.after, null)
  assert.equal(s.change, null)
  assert.equal(s.correlation, null)
  assert.equal(rate(undefined), '—')
  assert.equal(metric(0), '0')
  assert.equal(pp(0), '0 pp')
  assert.equal(fraction(19999, 20000), '<100%')
  assert.equal(fraction(1, 20000), '0.005%')
})

test('A full track follows a fixed cohort even if different scores are missing in earlier rounds', () => {
  const { rows, index, target, baseline, final } = fixture()
  const stages = baselines(index, target)
  const complete = matchedTrack(stages, target, rows)
  assert.equal(complete.matched.length, 8)
  assert.equal(complete.stages[1].change, 0)
  assert.equal(complete.stages[2].change, roundSummary(rows, 12).change?.mean)
  const ids = complete.matched.map((r) => r.id)
  baseline.scores.delete(ids[0])
  const opening = index.stages.get('')!
  opening.scores.set(ids[1], { ...opening.scores.get(ids[1])!, maximum: 0 })
  const limited = matchedTrack(stages, target, rows)
  assert.deepEqual(
    limited.matched.map((r) => r.id),
    ids.slice(2)
  )
  assert.deepEqual(
    limited.stages.map((s) => s.count),
    [6, 6, 6]
  )
  assert.equal(limited.stages[0].mean, limited.stages[1].mean)
  assert.equal(limited.stages[2].mean, roundSummary(limited.matched, 12).percentages?.mean)
  const report = staffSummary(
    target,
    baseline,
    roundSummary(rows, 12),
    roundItems(final, rows),
    true,
    limited.stages
  )
  const csv = new TextDecoder().decode(summaryCSV(report))
  assert.match(csv, /Matched across all stages · 3 · Mixed final/)
  assert.doesNotMatch(csv, /PRIVATE|@/)
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|@/)
  const empty = matchedTrack(stages, target, [])
  assert.equal(empty.stages[2].mean, null)
  assert.equal(empty.stages[2].change, null)
})

test('Written totals can pair different opening maxima without treating raw marks as comparable', () => {
  const { index, baseline, first } = fixture()
  const rows = entrants(index, baseline, index.stages.get('')!)
  const t = roundSummary(rows, 12)
  assert.equal(t.change?.mean, 0)
  assert.equal(t.changes.equal, 12)
  assert.equal(t.correlation, 1)
  assert.equal(roundItems(first, rows).length, 0)
  assert.equal(baseline.confirmed, true)
})

test('Six manually marked questions preserve recorded zeros and fractional awards for each candidate', () => {
  const { project, results } = fixture()
  const source = sourcePool(undefined, [], results)
  const round = createRound(
    fixedRound ?? {
      title: 'Proof round',
      date: '',
      options: 4,
      questions: Array.from({ length: 6 }, () => written(10)),
    },
    undefined,
    { kind: 'all' },
    source,
    new Set(source.map((r) => r.scriptId))
  )
  for (const entry of round.entries) {
    entry.status = 'present'
    entry.answers = ['10', '6.25', '0', '', '8', '10']
  }
  round.confirmedAt = verified
  project.progression = progressionSchema.parse({ rounds: [round] })
  const index = buildIndex(project, results)
  const target = index.stages.get(round.id)!
  const opening = index.stages.get('')!
  const rows = entrants(index, target, opening)
  const stats = roundSummary(rows, opening.scores.size)
  assert.equal(target.confirmed, true)
  assert.equal(stats.pairs, 12)
  assert.equal(stats.marks?.mean, 34.25)
  assert.ok(Math.abs(stats.percentages!.mean - (34.25 / 60) * 100) < 1e-10)
  assert.equal(stats.correlation, null)
  assert.ok(rows.every((r) => r.later?.rank === 1 && r.later.size === 12))
  const questions = roundItems(round, rows)
  for (const question of questions)
    assert.equal(question.full + question.partial + question.writtenZeros + question.blanks, 12)
  assert.equal(questions[1].partial, 12)
  assert.equal(questions[2].writtenZeros, 12)
  assert.equal(questions[3].blanks, 12)
  const text = new TextDecoder().decode(summaryCSV(staffSummary(target, opening, stats, questions, false)))
  assert.match(text, /Q3 · Written,Recorded zero,12,entries,12/)
  assert.match(text, /Q4 · Written,Blank,12,entries,12/)
})

test('Comparison stages follow one branch while individual histories include other entries', () => {
  const { project, results, first, final } = fixture()
  const branch = { ...first, id: 'branch', title: 'Other entry', entries: [first.entries[0]] }
  project.progression = { rounds: [first, branch, final] }
  const index = buildIndex(project, results)
  assert.deepEqual(
    baselines(index, index.stages.get(final.id)!).map((s) => s.title),
    ['Written qualifier', 'Opening papers']
  )
  assert.equal(history(index, first.entries[0].scriptId).length, 4)
  assert.equal(history(index, first.entries[1].scriptId).length, 3)
})

test('Name corrections, missing scripts and unconfirmed source results mark descendants provisional', () => {
  const { project, results, first, final } = fixture()
  final.confirmedAt = verified
  for (const row of final.entries)
    if (row.status === 'pending' || row.answers.includes(null)) row.status = 'absent'
  const stages = buildIndex(project, results).stages
  assert.equal(stages.get(final.id)?.confirmed, true)
  const id = results[0].script.id
  const changed = results.map((r) => (r.script.id === id ? { ...r, student: 'Updated name' } : r))
  const index = buildIndex(project, changed)
  const target = index.stages.get(final.id)!
  assert.equal(target.confirmed, false)
  const refreshed = entrants(index, target, index.stages.get(first.id)!)
  assert.equal(refreshed.find((r) => r.id === id)?.name, 'Updated name')
  const missing = buildIndex(project, results.slice(1))
  const rows = entrants(missing, missing.stages.get(final.id)!, missing.stages.get('')!)
  assert.equal(rows.find((r) => r.id === id)?.delta, null)
  assert.equal(rows.find((r) => r.id === id)?.name, results[0].student)
  assert.equal(history(missing, id)[0].status, 'Unavailable')
  assert.equal(buildIndex({ ...project, confirmed: false }, results).stages.get(final.id)?.confirmed, false)
})

test('Group comparisons match choice labels across papers and retain groups without entrants', () => {
  const { index, rows, baseline } = fixture()
  const team = index.groups.find((g) => g.label === 'Team')!
  const groups = compareGroups(index, rows, baseline, team)
  assert.deepEqual(
    groups.map((g) => [g.label, g.stats.entered, g.stats.pairs]),
    [
      ['Blue', 6, 4],
      ['Red', 6, 4],
    ]
  )
  assert.deepEqual(
    groups.map((g) => g.sourceCount),
    [6, 6]
  )
  const reduced = compareGroups(index, groups[0].rows, baseline, team)
  assert.equal(reduced[1].stats.entered, 0)
  assert.equal(reduced[1].stats.sourceCount, 6)
  assert.equal(reduced[0].rows.find((r) => r.later)?.later?.size, 8)
})

test('Invitation conversion uses the saved list, including invitees not entered and entrants outside the list', () => {
  const { project, results } = fixture()
  const pool = sourcePool(undefined, [], results)
  for (const c of pool) if (Number(c.scriptId.split('-').at(-1)) < 6) c.invites = ['invite']
  const intake = new Set([0, 1, 3, 4, 7].map((i) => 'PRIVATE-ID-' + i))
  const round = createRound(
    { title: 'Invited proof round', date: '', options: 4, questions: [written(10)] },
    undefined,
    { kind: 'invite', inviteId: 'invite' },
    pool,
    intake
  )
  for (const e of round.entries) {
    const i = Number(e.scriptId.split('-').at(-1))
    e.status = i === 3 ? 'withdrawn' : i === 4 ? 'absent' : 'present'
    e.answers = [i === 1 ? null : '10']
  }
  project.progression = progressionSchema.parse({ rounds: [round] })
  const index = buildIndex(project, results)
  const target = index.stages.get(round.id)!
  const opening = index.stages.get('')!
  const rows = entrants(index, target, opening)
  const register = eligibility(index, round, rows)
  assert.deepEqual(register, { invited: true, eligible: 6, entered: 4, present: 2, scored: 1, extra: 1 })
  const group = index.groups.find((g) => g.label === 'Team')!
  const red = compareGroups(index, rows, opening, group).find((g) => g.label === 'Red')!
  const redRegister = eligibility(index, round, red.rows, { group, key: red.key })
  assert.deepEqual(redRegister, { invited: true, eligible: 3, entered: 2, present: 1, scored: 0, extra: 1 })
  const report = staffSummary(
    target,
    opening,
    roundSummary(rows, 12),
    roundItems(round, rows),
    true,
    [],
    register
  )
  const csv = new TextDecoder().decode(summaryCSV(report))
  assert.match(csv, /Invitation list,Entered,4,candidates,6/)
  assert.match(csv, /Invitation list,Entries outside list,1,entries,5/)
  assert.doesNotMatch(csv, /PRIVATE|@|Red|Blue/)
})

test('Written partial credit, a marked zero, blank and missing entries stay distinct', () => {
  const { final, rows } = fixture()
  const [integer, w, one, all] = roundItems(final, rows)
  assert.deepEqual([integer.count, integer.full, integer.blanks, integer.mean], [8, 6, 1, 11 / 8])
  assert.deepEqual([w.count, w.full, w.partial, w.blanks, w.mean], [8, 5, 1, 1, 20.25 / 8])
  assert.equal(w.writtenZeros, 1)
  assert.equal(w.full + w.partial + w.writtenZeros + w.blanks, w.count)
  assert.deepEqual([one.full, one.blanks, one.partial], [6, 1, 0])
  assert.deepEqual([all.full, all.blanks, all.partial], [6, 1, 1])
  assert.deepEqual(
    responseBins(rows, w).map((b) => [b.label, b.rows.length]),
    [
      ['4 marks', 5],
      ['0.25 marks', 1],
      ['0 marks', 1],
      ['Blank', 1],
    ]
  )
  assert.deepEqual(
    responseBins(rows, integer).map((b) => b.answer),
    ['-12', '0', '']
  )
  const updated = { ...final, questions: final.questions.map((q) => ({ ...q, voided: 'drop' as const })) }
  assert.deepEqual(responseBins(rows, roundItems(updated, rows)[0]), [])
})

test('The participant browser sorts by real change, filters by status and scopes drill-downs', () => {
  const { rows } = fixture()
  assert.equal(visibleRows(rows, 'all', 'private-same', 'rank').length, 2)
  assert.equal(visibleRows(rows, 'present', '', 'name').length, 9)
  assert.equal(visibleRows(rows, 'scored', '', 'gain')[0].delta, 100)
  assert.equal(visibleRows(rows, 'higher', '', 'loss')[0].delta, 7.5)
  assert.equal(visibleRows(rows, 'unpaired', '', 'gain').length, 4)
  assert.equal(visibleRows(rows, 'all', '', 'code', slice('One', [rows[0]])).length, 1)
  assert.equal(visibleRows(rows, 'all', '500', 'code')[0].id, 'PRIVATE-ID-0')
})

test('Partial selection remains distinguishable even when the same points are awarded for a wrong response', () => {
  const { final, project, results, first } = fixture()
  final.questions[3].wrong = 1
  final.entries.find((e) => e.scriptId === 'PRIVATE-ID-0')!.answers[3] = 'D'
  const index = buildIndex(project, results)
  const rows = entrants(index, index.stages.get(final.id)!, index.stages.get(first.id)!)
  const all = roundItems(final, rows)[3]
  assert.deepEqual([all.partial, all.blanks, all.full], [1, 0, 6])
})

test('CSV aggregate excludes identifying information and attack-like formula prefixes are escaped', () => {
  const { target, baseline, index, rows, final } = fixture()
  const report = staffSummary(target, baseline, roundSummary(rows, 12), roundItems(final, rows), true)
  report.title = '=1+1'
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
  const aggregate = decode(summaryCSV(report))
  assert.doesNotMatch(aggregate, /PRIVATE|@|NaN|Infinity|undefined|-12/)
  assert.match(aggregate, /'=1\+1/)
  assert.match(aggregate, /Provisional/)
  assert.equal(
    Papa.parse<string[]>(aggregate, { delimiter: ',' }).data.every((r) => r.length === 10),
    true
  )
  const candidate = rows.find((r) => r.id === 'PRIVATE-ID-0')!
  const other = rows.find((r) => r.status === 'absent')!
  const comparison = decode(comparisonCSV([{ ...candidate, name: '  +42' }, other], target, baseline, true))
  assert.match(comparison, /'  \+42/)
  assert.doesNotMatch(comparison, /PRIVATE-(ID|NOTE|IMAGE)|@/)
  assert.match(comparison, /,-1,10,-10,/)
  const list = Papa.parse<string[]>(comparison, { delimiter: ',' }).data
  assert.equal(list.length, 3)
  assert.equal(list[2][11], '')
  const path = Papa.parse<string[]>(decode(historyCSV(index, candidate)), { delimiter: ',' }).data
  assert.equal(path.length, 4)
  assert.equal(path[1][4], '0')
  assert.equal(path[1].at(-1), '500')
  assert.equal(path.at(-1)!.at(-1), candidate.entry.code)
  assert.deepEqual(
    path.slice(1).map((row) => row[7]),
    ['5', '10', '8']
  )
})

test('Pearson r requires enough pairs and genuine variation, including repeated fractional values', () => {
  const x = Array.from({ length: 10 }, (_, i) => i)
  assert.equal(pairedCorrelation(x, x), 1)
  assert.equal(
    pairedCorrelation(
      x,
      x.map((v) => 18 - 2 * v)
    ),
    -1
  )
  assert.equal(
    pairedCorrelation(
      x,
      x.map(() => 0.1)
    ),
    null
  )
  assert.equal(pairedCorrelation(x.slice(1), x.slice(1)), null)
  assert.equal(
    pairedCorrelation(
      x,
      x.map((i) => (i % 2 ? (0.6 / 1.5) * 100 : 40))
    ),
    null
  )
  assert.equal(pairedCorrelation(x, x.slice(1)), null)
  assert.ok(
    Math.abs(
      pairedCorrelation(
        x,
        x.map((v) => v * v)
      )! - 0.9626907371412557
    ) < 1e-10
  )
})

test('Score intervals partition complete rows including fractional, negative and tied scores', () => {
  const { rows } = fixture()
  const entrants = rows.filter((r) => r.later)
  for (let scenario = 0; scenario < 100; scenario++) {
    const values = entrants.map((r, i) => ({
      ...r,
      later: {
        ...r.later!,
        score:
          scenario % 5 === 0 ? 0 : (((scenario * 173 + i * 127) % 113) - 50) / Math.pow(10, scenario % 5),
      },
    }))
    const bins = distribution(values)
    const all = bins.flatMap((b) => b.rows)
    assert.equal(all.length, entrants.length)
    assert.equal(new Set(all.map((r) => r.id)).size, entrants.length)
    for (const bin of bins)
      for (const row of bin.rows) {
        assert.ok(row.later!.score >= bin.low - 1e-8)
        assert.ok(bin.exclusive ? row.later!.score < bin.high : row.later!.score <= bin.high + 1e-8)
      }
  }
})

test('The score-band grid covers only pairs and separates penalties, exact boundaries and bonus marks', () => {
  const { rows } = fixture()
  const t = transitions(rows)
  assert.equal(t.labels.length, 6)
  assert.equal(t.labels[0], 'Below 0%')
  assert.equal(
    t.totals.reduce((a, b) => a + b, 0),
    8
  )
  assert.equal(new Set(t.cells.flat(2).map((r) => r.id)).size, 8)
  assert.equal(t.cells[1][0][0].id, 'PRIVATE-ID-0')
  assert.equal(t.cells[5][5].length, 1)
  const edge = transitions([
    { ...rows[0], before: (0.6 / 1.5) * 100, after: 20 },
    { ...rows[1], before: 100, after: 120 },
    { ...rows[2], before: null, after: 100 },
  ])
  assert.equal(edge.labels.at(-1), 'Over 100%')
  assert.equal(edge.cells[2][1].length, 1)
  assert.equal(edge.cells[4][5].length, 1)
  assert.deepEqual(edge.totals, [0, 0, 1, 0, 1, 0])
})

test('The staff PDF has a readable structure, fits long titles and 100 items, and contains only aggregates', async () => {
  const { project, target, baseline, rows, final } = fixture()
  const list = roundItems(final, rows)
  const items = Array.from({ length: 100 }, (_, i) => ({ ...list[i % 4], number: i + 1 }))
  const report = staffSummary(target, baseline, roundSummary(rows, 12), items, true)
  report.title = 'Long stage '.repeat(10)
  report.baseline = 'W'.repeat(120)
  const doc = await getDocument({
    data: await performancePdf(project.preset, report),
    isEvalSupported: false,
  }).promise
  try {
    assert.equal(doc.numPages, 4)
    assert.doesNotMatch(JSON.stringify((await doc.getMetadata()).info), /PRIVATE|@/)
    const pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      assert.match(JSON.stringify(await page.getStructTree()), /"role":"Table"/)
      const { items } = await page.getTextContent()
      const output: string[] = []
      for (const item of items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [, , , , x, y] = item.transform
        assert.ok(x >= 28 && x + item.width <= 570 && y >= 24 && y <= 812, item.str)
        output.push(item.str)
      }
      const text = output.join(' ').replace(/\s+/g, ' ')
      assert.match(text, /PROVISIONAL/)
      assert.match(text, /Small groups may reveal individual results/)
      assert.doesNotMatch(text, /PRIVATE|@|NaN|Infinity|undefined|-12/)
      pages.push(text)
    }
    assert.match(pages[0], /Q1 to Q15/)
    assert.match(pages.at(-1)!, /Q80 to Q100/)
  } finally {
    await doc.destroy()
  }
})

test('Written total report prints scored counts, quartiles and mark ranges without a question table', async () => {
  const { project, index, baseline } = fixture()
  const opening = index.stages.get('')!
  const rows = entrants(index, baseline, opening)
  const totals = roundSummary(rows, 12)
  assert.equal(
    totals.bands.reduce((acc, b) => acc + b.n, 0),
    12
  )
  const report = staffSummary(baseline, opening, totals, [], false)
  const doc = await getDocument({
    data: await performancePdf(project.preset, report),
    isEvalSupported: false,
  }).promise
  try {
    assert.equal(doc.numPages, 1)
    const page = await doc.getPage(1)
    const output = (await page.getTextContent()).items
      .flatMap((item) => ('str' in item ? [item.str] : []))
      .join(' ')
    assert.match(output, /Mark distribution/)
    assert.match(output, /Lower quartile/)
    assert.match(output, /Upper quartile/)
    assert.match(output, /CONFIRMED/)
    assert.doesNotMatch(output, /Question analysis|PRIVATE|@/)
  } finally {
    await doc.destroy()
  }
})
