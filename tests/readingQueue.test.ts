import test from 'node:test'
import assert from 'node:assert/strict'
import type { Reading } from '../src/handwriting/reader'
import { firstUnchecked, preRead, readingOrder } from '../src/names/readingQueue'
import { ReadingTime } from '../src/names/readTime'

test('time estimates ignore warm-up, cached results and completed work', () => {
  const timer = new ReadingTime()
  for (const ms of [0, 0.1, 15000, 490, 500, 510, NaN, 0.5]) timer.add(ms)
  assert.equal(timer.estimate(120), '')
  timer.add(500)
  assert.equal(timer.estimate(120), 'About 1 minute left')
  assert.equal(timer.estimate(240), 'About 2 minutes left')
  assert.equal(timer.estimate(42), 'About 25 seconds left')
  assert.equal(timer.estimate(1), 'Under 10 seconds left')
  assert.equal(timer.estimate(0), '')
  for (let i = 0; i < 12; i++) timer.add(1000)
  assert.equal(timer.estimate(120), 'About 2 minutes left')
})

const pages = () => ['a', 'b', 'c', 'd'].map((id) => ({ script: { id }, saved: '' }))
const ordinary = { readings: ['Alex Smith'] }
const different = { readings: ['Abi Jones', 'Ari Jones'], flag: 'Passes disagree' }
const blank = { readings: [], flag: 'Blank strip' }

test('a pre-read collects every unsaved name in order and never accepts a suggestion', async () => {
  const batch = pages()
  batch[1].saved = 'Typed Name'
  const original = structuredClone(batch)
  const results = new Map<string, Reading>()
  const outcome = await preRead(
    batch,
    async ({ script }) => (script.id === 'a' ? ordinary : script.id === 'c' ? different : blank),
    (id, r) => results.set(id, r),
    new AbortController().signal
  )
  assert.equal(outcome, 'complete')
  assert.deepEqual(
    [...results],
    [
      ['a', ordinary],
      ['c', different],
      ['d', blank],
    ]
  )
  assert.deepEqual(batch, original)
  assert.deepEqual(readingOrder(batch, results), { all: [0, 1, 2, 3], flagged: [2, 3] })
})

test('filters preserve page order and Previous can return to a saved flagged name', () => {
  const batch = pages()
  const results = new Map<string, Reading>([
    ['d', blank],
    ['a', ordinary],
    ['b', different],
  ])
  const { flagged, all } = readingOrder(batch, results)
  assert.deepEqual(flagged, [1, 3])
  assert.equal(firstUnchecked(batch, flagged), 1)
  batch[1].saved = 'Ari Jones'
  assert.deepEqual(readingOrder(batch, results).flagged, flagged)
  assert.equal(firstUnchecked(batch, flagged), 3)
  batch[3].saved = 'Sam Smith'
  assert.equal(firstUnchecked(batch, flagged), undefined)
  assert.equal(firstUnchecked(batch, all), 0)
  batch[0].saved = 'Alex Smith'
  assert.equal(firstUnchecked(batch, all), 2)
  assert.deepEqual(readingOrder(batch), { all, flagged: [] })
})

test('cancellation keeps finished pages, ignores late replies and leaves unread names accessible', async () => {
  const batch = pages()
  const controller = new AbortController()
  const results = new Map<string, Reading>()
  const attempted: string[] = []
  const outcome = await preRead(
    batch,
    async ({ script }) => {
      attempted.push(script.id)
      if (script.id === 'b') controller.abort()
      return different
    },
    (id, r) => results.set(id, r),
    controller.signal
  )
  assert.equal(outcome, 'stopped')
  assert.deepEqual(attempted, ['a', 'b'])
  assert.deepEqual([...results.keys()], ['a'])
  assert.deepEqual(readingOrder(batch, results), { all: [0, 1, 2, 3], flagged: [0] })
  assert.equal(
    await preRead(
      batch,
      async () => assert.fail(),
      () => assert.fail(),
      controller.signal
    ),
    'stopped'
  )
  assert.equal(
    await preRead(
      batch,
      async () => undefined,
      () => assert.fail(),
      new AbortController().signal
    ),
    'stopped'
  )
})

test('a hard reader error stops the batch after one failure and retains the reason', async () => {
  for (const read of [
    async () => ({ readings: [], error: true, flag: 'Unavailable' }),
    async () => {
      throw Error('Cannot start')
    },
  ]) {
    const results = new Map<string, Reading>()
    assert.equal(
      await preRead(pages(), read, (id, r) => results.set(id, r), new AbortController().signal),
      'failed'
    )
    assert.deepEqual([...results.keys()], ['a'])
    assert.ok(results.get('a')?.flag)
  }
})

test('an uncertain result, empty strip or failed second pass still allows the next name', async () => {
  const batch = pages()
  const results = new Map<string, Reading>()
  const readings = [
    { ...ordinary, error: true, flag: 'Incomplete second pass' },
    blank,
    { ...ordinary, flag: 'Low support' },
    { ...ordinary, fallback: true },
  ]
  const outcome = await preRead(
    batch,
    async () => readings.shift(),
    (id, r) => results.set(id, r),
    new AbortController().signal
  )
  assert.equal(outcome, 'complete')
  assert.equal(results.size, 4)
  assert.deepEqual(readingOrder(batch, results).flagged, [0, 1, 2])
})

test('resuming a stopped check retains individual results even if stopped again immediately', async () => {
  const batch = pages()
  batch[1].saved = 'Already saved'
  const previous = new Map<string, Reading>([
    ['d', different],
    ['b', blank],
    ['a', { readings: [], error: true }],
  ])
  const results = new Map<string, Reading>()
  const outcome = await preRead(
    batch,
    async (page) => {
      assert.equal(page.script.id, 'a')
      return undefined
    },
    (id, r) => results.set(id, r),
    new AbortController().signal,
    previous
  )
  assert.equal(outcome, 'stopped')
  assert.deepEqual([...results], [['d', different]])
})

test('a failed second pass keeps its flagged first suggestion across cancellation and resume', async () => {
  const batch = pages()
  batch[1].saved = 'Staff correction'
  const original = structuredClone(batch)
  const partial = { ...ordinary, error: true, incomplete: true, flag: 'Second read failed' }
  const previous = new Map<string, Reading>([
    ['a', { readings: ['   '], error: true, flag: 'Reader unavailable' }],
    ['b', partial],
    ['c', { ...ordinary, pending: true }],
    ['d', partial],
  ])
  for (const stop of [true, false]) {
    const results = new Map<string, Reading>()
    const attempted: string[] = []
    const outcome = await preRead(
      batch,
      async ({ script }) => {
        attempted.push(script.id)
        return stop ? undefined : ordinary
      },
      (id, result) => results.set(id, result),
      new AbortController().signal,
      previous
    )
    assert.equal(outcome, stop ? 'stopped' : 'complete')
    assert.deepEqual(attempted, stop ? ['a'] : ['a', 'c'])
    assert.equal(results.size, stop ? 1 : 3)
    assert.equal(results.get('d'), partial)
    assert.deepEqual(readingOrder(batch, results).flagged, [3])
    assert.deepEqual(batch, original)
  }
})

test('a pending first pass cannot count as a checked name', async () => {
  const outcome = await preRead(
    pages(),
    async () => ({ ...ordinary, pending: true }),
    () => assert.fail('A pending suggestion entered the queue'),
    new AbortController().signal
  )
  assert.equal(outcome, 'stopped')
})

test('Including borderline names preserves the standard review flags and original readings', async () => {
  const { reviewResults } = await import('../src/names/readingQueue')
  const raw = new Map<string, Reading>([
    ['one', { readings: ['Ali Tai'], borderline: true }],
    ['two', { readings: [], flag: 'No clear reading' }],
    ['three', { readings: ['JAY WU'] }],
  ])
  const more = reviewResults(raw, true)
  assert.equal(more.get('one')?.flag, 'Borderline reading')
  assert.equal(more.get('two')?.flag, 'No clear reading')
  assert.equal(more.get('three')?.flag, undefined)
  assert.equal(raw.get('one')?.flag, undefined)
  assert.equal(reviewResults(raw, false), raw)
})
