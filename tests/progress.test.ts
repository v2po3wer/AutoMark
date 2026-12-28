import test from 'node:test'
import assert from 'node:assert/strict'
import { roundsExample } from '../src/library/example'
import { fixedRound } from '../src/data/follow'
import { eventRows, timeline, fresh, topics, getTags, tagKey, feedback } from '../src/learning/data'
import { initialProof, emptyBook } from '../src/learning/schema'
import { flags, award, scheme } from '../src/learning/proof'
import { corr, spearman, simulate } from '../src/learning/models'
import { packProject, unpackProject } from '../src/core/archive'
import { applyChanges, responseOf } from '../src/rounds/actions'
import { compact } from '../src/core/archive'
import { planSave, recoverParts } from '../src/recovery/timeline'
test('Booklet pages survive portable, recovery and classroom mark changes', () => {
  const p = roundsExample(),
    r = p.progression!.rounds.at(-1)!,
    e = r.entries[0]
  r.proof = initialProof()
  r.proof.books[e.scriptId] = { ...emptyBook(), scan: 'b1', routes: [[0], [1], [1, 2], [101]] }
  p.bookletScans = [{ id: 'b1', pages: Array(4).fill('data:image/jpeg;base64,/9j/2Q==') }]
  p.learning = fresh()
  p.learning.ids[e.scriptId] = '001'
  const restored = unpackProject(packProject(p))
  assert.deepEqual(restored.bookletScans, p.bookletScans)
  assert.deepEqual(restored.progression?.rounds.at(-1)?.proof, r.proof)
  assert.equal(restored.learning?.ids[e.scriptId], '001')
  const saved = planSave(p, compact(p), Date.now(), 'rev1')
  const recovered = recoverParts(saved.ledger.head, saved.parts)
  assert.deepEqual((recovered.data as typeof p).bookletScans, p.bookletScans)
  const before = responseOf(e),
    after = { ...before, answers: before.answers.map((v, i) => (i === 0 ? '0' : v)) }
  assert.equal(applyChanges(r, [{ scriptId: e.scriptId, before, after }], 'mark').entries[0].answers[0], '0')
  p.bookletScans = []
  assert.throws(() => packProject(p))
})
test('ID matching is exact across events and blocks duplicate IDs inside events', () => {
  const [a, b] = eventRows(roundsExample())
  a.id = 'P1'
  b.id = 'P1'
  const c = { ...a, project: 'previous', season: '2018' }
  assert.equal(timeline([a, c]).get('P1')?.length, 2)
  assert.equal(timeline([a, b, c]).has('P1'), false)
  assert.equal(timeline([{ ...a, id: '' }, c]).get('P1')?.length, 1)
})
test('Topics use raw marks, omit voids and offer response-specific advice', () => {
  const p = roundsExample(),
    paper = p.preset.papers[0],
    tags = getTags(p, paper)
  tags.forEach((t) => (t.topic = 'Geometry'))
  p.learning = { ...fresh(), tags: { [tagKey(paper)]: tags } }
  const stage = eventRows(p)[0].stages[0]
  const first = stage.items[0]
  first.tag.misconceptions = 'X=Check units'
  assert.equal(feedback({ ...first, a: 'X', m: 0 }), 'Check units')
  assert.equal(topics([stage])[0].n, paper.questions.length)
  first.q.voided = 'drop'
  assert.equal(topics([stage])[0].n, paper.questions.length - 1)
})
test('Moderation blocks disagreement and detects stale decisions', () => {
  const r = roundsExample().progression!.rounds.at(-1)!,
    e = r.entries[0]
  const p = initialProof()
  r.proof = p
  p.enabled = true
  const d = {
    first: Number(e.answers[0]),
    second: 1,
    secondBy: 'B',
    marker: 'A',
    comment: '',
    private: '',
    special: '',
    review: false,
    parts: [],
    final: undefined as number | undefined,
  }
  p.books[e.scriptId] = { ...emptyBook(), marks: { 0: d } }
  assert.ok(flags(r, e).some((s) => s.includes('disagree')))
  d.final = d.first
  assert.ok(!flags(r, e).some((s) => s.includes('disagree')))
  e.answers[0] = '0'
  assert.ok(flags(r, e).some((s) => s.includes('changed')))
  assert.throws(() => scheme('1 first step', 10))
  if (fixedRound) {
    e.answers = ['10', '7', '6', '0', '0', '0']
    p.books = {}
    assert.equal(award(2, p), 'Merit')
    assert.equal(award(6, p), 'Decision required')
    assert.equal(flags(r, e).length, 2)
  }
})
test('Trial scoring keeps invitation ties, excludes absent and unconfirmed stages and leaves marks intact', () => {
  const a = eventRows(roundsExample()),
    old = a.map((x) => x.result.score)
  const m = simulate(a, {
    places: 1,
    penalty: 0,
    drop: -1,
    topic: '',
    weight: 1,
    minimum: '',
    near: 3,
    stage: '',
  })
  assert.equal(m.cases.filter((x) => x.selected).length, 2)
  assert.equal(m.matched.length, fixedRound ? 0 : 7)
  assert.deepEqual(
    a.map((x) => x.result.score),
    old
  )
  assert.equal(
    corr([
      [1, 5],
      [2, 4],
      [3, 3],
    ]).r,
    -1
  )
  assert.ok(
    Number.isNaN(
      corr([
        [1, 2],
        [1, 7],
        [1, 5],
      ]).r
    )
  )
  assert.equal(
    spearman([
      [1, 2],
      [1, 2],
      [2, 5],
    ]),
    1
  )
})
