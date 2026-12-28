import { fixturePreset } from './fixture'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, rankRule } from '../src/data/presets'
import type { Paper, Script } from '../src/core/types'
import { packProject, unpackProject } from '../src/core/archive'
import { rankProject } from '../src/core/scoring'
import { houseSettings, houseSettingsSchema, houseCSV, standings } from '../src/houses/standings'

function example() {
  const preset = fixturePreset()
  delete preset.logo
  const p = createProject(preset)
  const [a, b] = preset.papers
  function enter(paper: Paper, house: string, n: number, status: Script['status'] = 'ready') {
    const id = String(p.scripts.length)
    p.scripts.push({
      id,
      paperId: paper.id,
      status,
      studentCode: '',
      image: 'data:image/jpeg;base64,/9j/2Q==',
      fields: { house, name: 'Pupil ' + id, [paper.fields[1].id]: paper.fields[1].options[0] },
      answers: paper.questions.map((q, i) => (i < n ? q.correct : '')),
      issues: [],
      email: '',
      page: 1,
      source: 'tests.pdf',
      batchId: 'test',
    })
  }
  enter(a, 'Red', 5)
  enter(a, 'Red', 3)
  enter(a, 'Red', 3, 'reviewed')
  enter(a, 'Blue', 2)
  enter(b, 'Blue', 4)
  enter(b, 'Red', 2)
  enter(a, 'Blue', 10, 'pending')
  enter(b, 'Gold', 14, 'excluded')
  const s = houseSettings(preset)
  const r = rankProject(p)
  return { preset, p, s, r, a, b }
}

test('House totals use scored scripts and paper-specific weights, preserve tied ranks and pupil scores', () => {
  const { s, r, a } = example()
  const original = structuredClone(r)
  assert.deepEqual(
    standings(r, s).rows.map((x) => [x.house, x.entries, x.points]),
    [
      ['Red', 4, 65],
      ['Blue', 2, 30],
    ]
  )
  s.papers[1].weight = 4.5
  assert.deepEqual(
    standings(r, s).rows.map((x) => [x.rank, x.points]),
    [
      [1, 100],
      [1, 100],
    ]
  )
  assert.deepEqual(
    standings(r, s, a.id).rows.map((x) => [x.rank, x.points]),
    [
      [1, 55],
      [2, 10],
    ]
  )
  s.papers[1].weight = 0
  assert.equal(standings(r, s).skipped, 2)
  assert.deepEqual(r, original)
})

test('Certificates use actual awards once even with tied ranks, overlapping rules, no award and invitations', () => {
  const { s, p, preset, a } = example()
  preset.awards.unshift({ ...rankRule('special', 'Special', 1, 1, '#FFFFFF'), paperIds: [a.id] })
  preset.awards = preset.awards.slice(0, 3)
  const scores = houseSettings(preset, s)
  scores.certificates = true
  scores.method = 'none'
  scores.awards[0].points = 15
  const ranked = rankProject(p)
  // Red earns one special award and three distinctions. Blue earns a distinction and first place.
  assert.deepEqual(
    standings(ranked, scores).rows.map((x) => [x.house, x.points, x.marks]),
    [
      ['Red', 30, 0],
      ['Blue', 11, 0],
    ]
  )
  preset.awards.pop()
  const updated = houseSettings(preset, scores)
  assert.deepEqual(
    standings(rankProject(p), updated).rows.map((x) => x.points),
    [15, 6]
  )
  updated.certificates = false
  updated.perEntry = 0.1
  assert.deepEqual(
    standings(rankProject(p), updated).rows.map((x) => x.points),
    [0.4, 0.2]
  )
})

test('Top N caps the score component by house and paper with optional cutoff ties, while all entries earn bonuses', () => {
  const { s, r } = example()
  s.method = 'best'
  s.topN = 2
  s.perEntry = 1
  s.certificates = true
  const row = standings(r, s).rows[0]
  assert.deepEqual(
    [row.entries, row.counted, row.marks, row.certificates, row.participation, row.points],
    [4, 3, 50, 21, 4, 75]
  )
  s.includeTies = true
  assert.equal(standings(r, s).rows[0].points, 90)
  s.method = 'mean'
  s.papers[1].weight = 0.25
  const m = standings(r, s).rows.find((h) => h.house === 'Red')!
  assert.deepEqual([m.marks, m.certificates, m.participation, m.points], [20.8333, 17.25, 3.25, 41.3333])
})

test('Removed fields and new awards are reconciled safely by identifier', () => {
  const { s, preset, a } = example()
  a.fields.pop()
  preset.awards.reverse()
  preset.awards.push(rankRule('new', 'Other', 200, null, '#998877'))
  const next = houseSettings(preset, s)
  assert.equal(next.papers[0].fieldId, '')
  assert.deepEqual(
    next.awards.map((a) => a.points),
    [1, 2, 3, 4, 5, 6, 0]
  )
})

test('Group custom field labels and track invalid data, exclude names and guard against spreadsheet formulas', () => {
  const { s, preset, r, a } = example()
  const field = a.fields[1]
  field.kind = 'text'
  s.papers[0].fieldId = field.id
  s.papers[1].fieldId = 'name'
  r[0].script.fields[field.id] = '  =South  House  '
  r[1].script.fields[field.id] = '=south house'
  r[2].script.fields[field.id] = ''
  r[3].script.status = 'excluded'
  const { rows, skipped, missing } = standings(r, s)
  assert.deepEqual(
    [rows.length, rows[0].house, rows[0].points, skipped, missing.length],
    [1, '=South House', 40, 2, 1]
  )
  for (const detail of [true, false]) {
    const text = new TextDecoder().decode(houseCSV(rows, preset, s, false, detail))
    assert.ok(text.includes("Provisional,1,'=South House"))
    assert.ok(!text.includes('Pupil'))
    assert.equal(text.includes('P7'), detail)
  }
})

test('House settings round trip in projects and reject malformed or duplicate rules', () => {
  const { p, s } = example()
  assert.equal(unpackProject(packProject(p)).houseSettings, undefined)
  s.perEntry = 0.25
  s.papers[1].weight = 0.75
  p.houseSettings = s
  assert.deepEqual(unpackProject(packProject(p)).houseSettings, s)
  for (const patch of [
    { perEntry: 0.00001 },
    { method: 'unsafe' },
    { topN: -1 },
    { papers: [{ ...s.papers[0], weight: -1 }] },
    { papers: [{ ...s.papers[0], fieldId: 'constructor' }] },
    { awards: [...s.awards, s.awards[0]] },
    { awards: [{ ...s.awards[0], points: Infinity }] },
  ])
    assert.equal(houseSettingsSchema.safeParse({ ...s, ...patch }).success, false)
  p.houseSettings!.topN = -1
  assert.throws(() => packProject(p), /houseSettings/)
})

test('Fractional weights round half units consistently for positive and negative points', () => {
  const { s, r, a } = example()
  s.papers[0].weight = 0.5
  s.method = 'none'
  for (const sign of [1, -1]) {
    s.perEntry = 0.0007 * sign
    const row = standings(r, s, a.id).rows.find((h) => h.house === 'Blue')!
    assert.equal(row.points, 0.0004 * sign)
  }
})
