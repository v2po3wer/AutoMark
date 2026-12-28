import test from 'node:test'
import assert from 'node:assert/strict'
import { roundsExample } from '../src/library/example'
import { eventRows, fresh } from '../src/learning/data'
import { emptyBook, initialProof } from '../src/learning/schema'
import { evaluate, trajectory } from '../src/learning/evidence'
import { associate, linked } from '../src/learning/matching'
import { annual, development, topicGrids } from '../src/learning/publications'
import { programme } from '../src/learning/programme'
import { packProject, unpackProject } from '../src/core/archive'

test('A portable project retains targets, estimates, private marks and standardisation attempts', () => {
  const p = roundsExample()
  const round = p.progression!.rounds.at(-1)!
  const sid = round.entries[0].scriptId
  const image = 'data:image/jpeg;base64,/9j/2Q=='
  p.learning = {
    ...fresh(),
    targets: { [sid]: ['Justify', 'Check', 'Conclude'] },
    estimates: { opening: [null, 42] },
    detached: { previous: true },
  }
  const proof = initialProof()
  proof.books[sid] = {
    ...emptyBook(),
    scan: 'b',
    routes: [[1]],
    marks: {
      0: {
        first: 1,
        marker: 'AA',
        private: 'Staff',
        comment: 'Your reasoning',
        parts: [],
        review: false,
        special: '',
        ink: [{ page: 0, tool: 'Note', points: [[0.23, 0.56]], private: true, text: 'Check' }],
      },
    },
  }
  proof.standards = [
    {
      id: 'b1',
      question: 0,
      image,
      expected: 1,
      max: 2,
      rationale: 'Partial',
      attempts: [{ marker: 'AA', mark: 1, at: '2027' }],
    },
  ]
  round.proof = proof
  p.bookletScans = [{ id: 'b', pages: [image] }]
  const q = unpackProject(packProject(p))
  assert.deepEqual(q.learning, p.learning)
  assert.deepEqual(q.progression!.rounds.at(-1)!.proof, proof)
  assert.deepEqual(programme(eventRows(q).find((r) => r.result.script.id === sid)!).goals, [
    'Justify',
    'Check',
    'Conclude',
  ])
})

test('Item statistics keep tied groups together, handle no variation and omit void questions', () => {
  const stage = eventRows(roundsExample())[0].stages[0]
  const rows = Array.from({ length: 10 }, (_, i) => ({
    ...stage,
    items: stage.items.map((v) => ({ ...v, m: i < 5 ? 0 : v.q.right, a: i < 5 ? '' : v.q.correct })),
  }))
  rows[0].items[1].q = { ...rows[0].items[1].q, voided: 'drop' }
  const metrics = evaluate(rows, [90])
  assert.equal(metrics.k, stage.items.length - 1)
  const a = metrics.items[0]
  assert.deepEqual([a.blank, a.full, a.low, a.high, a.facility, a.discrimination], [5, 5, 5, 5, 50, 1])
  assert.ok(a.alerts.includes('Harder than expected'))
  const same = evaluate(Array(10).fill(rows[0]))
  assert.ok(Number.isNaN(same.alpha) && Number.isNaN(same.items[0].discrimination))
  assert.deepEqual(evaluate(rows.slice(1, 7)).items[0].alerts, [])
})

test('Directory corrections never alter earlier events or silently combine a duplicate', () => {
  const [first, second] = eventRows(roundsExample())
  const now = { ...first, id: 'TEST' }
  const old = [
    { ...first, project: 'earlier', id: 'OLD' },
    { ...second, project: 'earlier', id: 'OTHER' },
  ]
  const joined = associate(fresh(), [now], old, now, 0, true)
  assert.equal(linked(old, [now], joined).history[0].id, 'TEST')
  assert.throws(() => associate(joined, [now], old, now, 1, true), /Separate/)
  const split = associate(joined, [now], old, now, 0, false)
  assert.equal(linked(old, [now], split).history[0].id, '')
  assert.equal(old[0].id, 'OLD')
  assert.equal(trajectory([now, old[0]]).enough, false)
})

test('Pupil reports compare recorded questions, with missing topics distinct from zero', () => {
  const [a, b] = eventRows(roundsExample())
  a.season = '2026'
  b.season = '2027'
  const item = a.stages[0].items[0]
  item.tag = { ...item.tag, topic: 'Angles' }
  item.m = 0
  assert.deepEqual(
    topicGrids([a, b])[0].rows.find((row) => row[0] === 'Angles'),
    ['Angles', '0 / 1', '—']
  )
  const report = development(b, [a, b])
  assert.ok(report.blocks.some((x) => x.kind === 'chart' && x.trend))
  assert.doesNotMatch(JSON.stringify(report), /practice (pack|problem|question)|exercise bank/i)
  assert.equal(programme(b).goals.length, 3)
})

test('Aggregate edition omits free text, pupil identities and small groups', () => {
  const p = roundsExample()
  p.name = 'SENSITIVE event'
  const rows = eventRows(p)
  for (const row of rows) {
    row.name = 'SENSITIVE pupil'
    row.id = 'SENSITIVE ID'
    row.stages[0].title = 'SENSITIVE paper'
    row.stages[0].items[0].tag = { ...row.stages[0].items[0].tag, topic: 'SENSITIVE tag' }
  }
  assert.throws(() => annual(p, rows.slice(0, 9), rows, true), /ten/)
  assert.doesNotMatch(JSON.stringify(annual(p, rows, rows, true)), /SENSITIVE/)
  assert.match(JSON.stringify(annual(p, rows, rows, false)), /SENSITIVE event/)
})
