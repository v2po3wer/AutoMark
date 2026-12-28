import test from 'node:test'
import assert from 'node:assert/strict'
import { roundsExample } from '../src/library/example'
import { eventRows, fresh } from '../src/learning/data'
import { provision, decide, suggest, linked } from '../src/learning/matching'
import { packProject, unpackProject } from '../src/core/archive'
import { learningSchema } from '../src/learning/schema'
function pupil(age: number, name = 'Eloïse West', house = 'M', id = '') {
  const x = eventRows(roundsExample())[0]
  x.name = name
  x.season = String(2018 + age)
  x.project = 'event' + age
  x.id = id
  x.automatic = !id
  x.result.paper.year = String(age)
  x.result.paper.fields = [
    { id: 'house', kind: 'choice', options: ['M', 'S'], label: 'House', role: 'other', required: true },
  ]
  x.result.script.fields.house = house
  return x
}
test('IDs generated after confirmation persist across reopens and do not replace school IDs', () => {
  const p = roundsExample()
  p.confirmed = false
  assert.equal(provision(p), p)
  p.confirmed = true
  const sid = eventRows(p)[0].result.script.id
  p.learning = { ...fresh(), ids: { [sid]: '007' } }
  const q = provision(p)
  const ids = eventRows(q).map((x) => x.id)
  assert.ok(ids.includes('007') && ids.some((id) => /^AM-[A-F0-9]{16}$/.test(id)))
  assert.equal(ids.length, new Set(ids).size)
  assert.equal(provision(q), q)
  assert.deepEqual(unpackProject(packProject(q)).learning, q.learning)
})
test('Multi-year match including skipped years and ID-less archives, with stale evidence suspended', () => {
  const a = pupil(9),
    b = pupil(7, 'Eloise  WEST', 'm', '0007'),
    c = pupil(8)
  const old = [b, c],
    plan = suggest([a], old, fresh())
  assert.equal(plan[0].action, 'match')
  const l = learningSchema.parse(decide(plan, {}, fresh()))
  a.id = l.ids[a.result.script.id]
  assert.equal(a.id, '0007')
  assert.deepEqual(
    linked(old, [a], l).history.map((x) => x.id),
    ['0007', '0007']
  )
  assert.equal(c.id, '')
  c.name = 'Someone Else'
  assert.deepEqual(linked(old, [a], l).stale, ['Someone Else'])
})
test('Manual decisions required for spelling changes, year conflicts, missing or different house and duplicates', () => {
  const a = pupil(9),
    b = pupil(8)
  for (const old of [
    [pupil(8, 'Eloise Wast')],
    [pupil(9)],
    [pupil(8, undefined, '')],
    [pupil(8, undefined, 'S')],
    [b, pupil(8)],
  ]) {
    const plan = suggest([a], old, fresh())
    assert.equal(plan[0].action, 'review')
    assert.throws(() => decide(plan, {}, fresh()), /Review each/)
    const key = a.result.script.id
    assert.equal(Object.keys(decide(plan, { [key]: [] }, fresh()).links).length, 0)
    assert.equal(
      Object.keys(decide(plan, { [key]: [plan[0].hits[0].candidate.ref] }, fresh()).links).length,
      1
    )
  }
  const other = pupil(9)
  other.result.script.id = 'distinct'
  const dup = suggest([a, other], [b], fresh())
  assert.ok(dup.every((x) => x.action === 'review'))
  const refs = [dup[0].hits[0].candidate.ref]
  assert.throws(
    () => decide(dup, { [a.result.script.id]: refs, distinct: refs }, fresh()),
    /same earlier script/
  )
})
test('New pupils and conflicts with school IDs', () => {
  const a = pupil(9),
    b = pupil(8, undefined, 'M', 'SCHOOL1')
  assert.equal(suggest([pupil(9, 'Charlotte Jones')], [b], fresh())[0].action, 'new')
  const l = { ...fresh(), ids: { [a.result.script.id]: 'SCHOOL2' } }
  const plan = suggest([a], [b], l)
  assert.equal(plan[0].action, 'review')
  assert.throws(
    () => decide(plan, { [a.result.script.id]: [plan[0].hits[0].candidate.ref] }, l),
    /Conflicting/
  )
})
