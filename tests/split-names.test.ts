import { test } from 'node:test'
import assert from 'node:assert/strict'
import { packProject, unpackProject } from '../src/core/archive'
import { createProject, customPreset } from '../src/data/presets'
import type { Script } from '../src/core/types'
import { nameRegions } from '../src/handwriting/field'
import { adaptivePart, combine, wordGap } from '../src/handwriting/parts'
import { cleanPart } from '../src/handwriting/prepare'
import { NameReader, defaultReader } from '../src/handwriting/reader'
import { projectReadings, pruneReadings, savedReading } from '../src/handwriting/saved'
import { boxChoices, reviewFocus, selectDoubtful } from '../src/names/boxReview'
import { nameBatch } from '../src/names/batch'
import { plan } from '../src/scan/layout'
import { paperTag, singleLine } from '../src/scan/routing'
import { remainingChecks, reviewSteps, nextStepInReview, selectBox } from '../src/names/boxReview'
import { repeatedGroups } from '../src/names/groups'
import { proofPrefix, SessionHistory } from '../src/workspace/history'
import { amendName } from '../src/names/proofEdit'

function sample() {
  const project = createProject(customPreset())
  const paper = project.preset.papers[0]
  const script: Script = {
    id: 's1',
    paperId: paper.id,
    batchId: 'test',
    source: 'First.pdf',
    page: 1,
    fields: { name: '' },
    rawFields: { name: '' },
    studentCode: '',
    email: '',
    status: 'pending',
    fingerprint: 'original',
    image: 'data:image/jpeg;base64,/9j/2Q==',
    nameLayout: 'split',
    answers: paper.questions.map((q) => q.correct),
    issues: [{ kind: 'field', fieldId: 'name', message: 'Transcribe name.' }],
  }
  project.scripts = [script]
  return { project, script, paper }
}

const a = { readings: ['Éva Louise'] },
  b = { readings: ['de la Cruz', 'de la Crux'], flag: 'Readings disagree' }
const suggestion = combine(a, b)

test('Separate, non-overlapping strips preserve the full legacy line when a paper is reprinted', () => {
  const { paper } = sample()
  const row = plan(paper).fields[0]
  const [left, right] = nameRegions(row, { nameLayout: 'split' }, 1400, 1980)
  assert.ok(left.width > 0 && right.width > left.width && right.left > left.left + left.width)
  const old = singleLine(paper)
  assert.notEqual(paperTag(paper), paperTag(old))
  const bare = structuredClone(old)
  delete bare.fields[0].splitName
  assert.equal(paperTag(old), paperTag(bare))
  assert.deepEqual(
    nameRegions(row, { nameLayout: 'single' }, 1400, 1980),
    nameRegions(plan(old).fields[0], {}, 1400, 1980)
  )
})

test('Uncertain component and alternate survive smart casing, accent and compound surnames', () => {
  assert.equal(suggestion.flag, 'Check surname')
  assert.equal(reviewFocus(suggestion), 1)
  assert.deepEqual(suggestion.readings, ['Éva Louise de la Cruz', 'Éva Louise de la Crux'])
  const parts = boxChoices(suggestion, true)!
  assert.deepEqual(parts[1].options, ['de la Cruz', 'de la Crux'])
  assert.equal(parts[0].options[0], 'Éva Louise')
  let selected = ''
  const value = suggestion.readings[0]
  const input = {
    value,
    select() {
      selected = value
    },
    setSelectionRange(i: number, j: number) {
      selected = value.slice(i, j)
    },
  } as HTMLInputElement
  selectDoubtful(input, suggestion)
  assert.equal(selected, 'de la Cruz')
  for (const word of ['O’Connor', 'A.', 'Li', 'Jean-Paul', 'María José']) assert.equal(cleanPart(word), word)
  for (const word of ['<script>', "O'", '', '123', 'Jean--Paul']) assert.equal(cleanPart(word), '')
})

test('A readable half is proposed but never bulk accepted, even in accept-all mode', () => {
  const { project, script } = sample()
  for (const reading of [combine(a, { readings: [] }), combine({ readings: [], error: true }, b)]) {
    assert.deepEqual(reading.readings, [])
    assert.equal(nameBatch(project, new Map([[script.id, reading]]), 'all', true).accepted, 0)
  }
  assert.equal(nameBatch(project, new Map([[script.id, suggestion]]), 'confident', true).accepted, 0)
  const batch = nameBatch(project, new Map([[script.id, suggestion]]), 'all', true)
  assert.equal(batch.uncertain, 1)
  assert.equal(batch.scripts[0].fields.name, 'Éva Louise de la Cruz')
  assert.equal(script.fields.name, '')
})

test('Adaptive reader uses separate early exits, escalates uncertainty and distinguishes failed passes', async () => {
  const log: string[] = []
  const good = async (engine: string, second: boolean) => {
    log.push(engine + Number(second))
    return { text: 'Morgan', mean: 0.999, min: 0.999 }
  }
  const fast = await adaptivePart(good, true, false)
  assert.deepEqual(log, ['fast0', 'fast1'])
  assert.equal(fast.stage, 'quick')
  const complex = await adaptivePart(good, true, true)
  assert.equal(complex.stage, 'extended')
  assert.ok(complex.borderline)
  assert.ok(!log.includes('classic0') && log.includes('enhanced1'))
  assert.equal(log.filter((v) => v === 'enhanced0').length, 2)
  const failed = await adaptivePart(
    async (engine, second) => {
      if (engine === 'enhanced') throw Error('offline')
      return { ...(await good(engine, second)), min: 0.8 }
    },
    true,
    false
  )
  assert.ok(failed.fallback && failed.incomplete && failed.flag)
  const disagree = await adaptivePart(
    async (engine, second) => ({
      ...(await good(engine, second)),
      text: engine === 'fast' ? 'Lee' : 'Lea',
      mean: 0.96,
      min: 0.88,
    }),
    true,
    false
  )
  assert.equal(disagree.readings.length, 2)
  assert.equal(disagree.flag, 'Readings disagree')
  const none = await adaptivePart(
    async () => {
      throw Error('no model')
    },
    true,
    false
  )
  assert.ok(none.error && !none.readings.length)
})

test('Only unusually wide internal gaps trigger an extra view', () => {
  const make = (pattern: string) =>
    wordGap({
      h: 10,
      w: pattern.length,
      tones: Uint8ClampedArray.from(Array.from(pattern.repeat(10), (c) => (c === '*' ? 0 : 255))),
    })
  assert.equal(make('    **      **     '), true)
  assert.equal(make('   * * * * *     '), false)
  assert.equal(make('      ***       '), false)
  assert.equal(make('** **  *        *** *'), true)
})

test('Saved guesses survive project export, reload, acceptance and undo without a reader or a second image', async () => {
  const { project, script, paper } = sample()
  const cache = projectReadings(
    () => project,
    (entries) => {
      project.nameReadings = entries
    }
  )
  cache.remember!(script, paper, defaultReader, suggestion)
  cache.flush!()
  const restored = unpackProject(packProject(project))
  const s = restored.scripts[0],
    p = restored.preset.papers[0]
  const offline = new NameReader(
    projectReadings(
      () => restored,
      () => assert.fail('read-only')
    )
  )
  assert.deepEqual(await offline.read(s, p, defaultReader), suggestion)
  assert.equal(s.fields.name, '')
  assert.equal(savedReading(restored.nameReadings, s, p, { ...defaultReader, model: 'fast' }), undefined)
  assert.equal(savedReading(restored.nameReadings, s, p, { ...defaultReader, multiple: false }), undefined)
  const batch = nameBatch(restored, new Map([[s.id, suggestion]]), 'all', true)
  const updated = pruneReadings({ ...restored, scripts: batch.scripts })
  assert.deepEqual(savedReading(updated.nameReadings, batch.scripts[0], p), suggestion)
  assert.deepEqual(savedReading(updated.nameReadings, s, p), suggestion)
  for (const change of [
    { image: s.image + 'A' },
    { fields: { name: 'Checked name' } },
    { manual: true },
    { status: 'excluded' as const },
    { nameLayout: 'single' as const },
    { registerName: 'Someone Else' },
  ]) {
    const replaced = { ...s, ...change }
    assert.equal(savedReading(restored.nameReadings, replaced, p), undefined)
    assert.equal(pruneReadings({ ...restored, scripts: [replaced] }).nameReadings, undefined)
  }
  assert.equal(savedReading(restored.nameReadings, s, singleLine(p)), undefined)
  assert.equal(pruneReadings({ ...restored, scripts: [] }).nameReadings, undefined)
})

test('A delayed save cannot replace a human decision or cache a failed inference', () => {
  const { project, script, paper } = sample()
  const cache = projectReadings(
    () => project,
    () => assert.fail('stale result stored')
  )
  for (const extra of [{ pending: true }, { error: true }, { incomplete: true }, { fallback: true }]) {
    cache.remember!(script, paper, defaultReader, { ...suggestion, ...extra })
    cache.flush!()
  }
  cache.remember!(script, paper, defaultReader, suggestion)
  project.scripts = [{ ...script, fields: { name: 'Confirmed name' } }]
  cache.flush!()
})

test('F8 visits both uncertain parts and a whole-name check without changing either record', () => {
  const first = combine({ readings: ['Jo Lee'], borderline: true }, b)
  const steps = [
    ...reviewSteps('1', first),
    ...reviewSteps('2', suggestion),
    ...reviewSteps('3', undefined, true),
  ]
  const ids = ['1', '2', '3', '4']
  assert.equal(remainingChecks(steps), '3 names left · 3 boxes to check · 1 full name to check')
  assert.deepEqual(
    steps.map((step) => step.box),
    [0, 1, 1, -1]
  )
  assert.deepEqual(nextStepInReview(steps, ids), steps[0])
  steps.forEach((s, i) => assert.deepEqual(nextStepInReview(steps, ids, s), steps[(i + 1) % steps.length]))
  assert.deepEqual(nextStepInReview(steps, ids, { id: '3', box: 0 }), steps[0])
  assert.equal(nextStepInReview([], ids), undefined)
  let selected = ''
  const input = {
    value: 'Jodi Lee de la Cruz',
    select() {
      selected = this.value
    },
    setSelectionRange(i: number, j: number) {
      selected = this.value.slice(i, j)
    },
  } as HTMLInputElement
  selectBox(input, first, 1)
  assert.equal(selected, 'de la Cruz')
})

test('Compare similar names across papers, retaining the group fields and excluding removed scans', () => {
  const { script, paper } = sample()
  const other = { ...script, id: 'b', fields: { house: 'Blue' } }
  const rows = [
    { script, paper, name: 'Ana-Maria Silva' },
    { script: other, paper: { ...paper, id: 'other', year: '9' }, name: 'ANA MARIA SILVA' },
    { script: { ...script, id: 'c', status: 'excluded' as const }, paper, name: 'Ana Maria Silva' },
  ]
  const groups = repeatedGroups(rows)
  assert.equal(groups.size, 1)
  assert.equal(groups.get('anamariasilva')!.length, 2)
  assert.equal(groups.get('anamariasilva')![1].script.fields.house, 'Blue')
  assert.equal(groups.get('anamariasilva')![1].paper.year, '9')
})

test('Undoing a proof correction restores its flag and suggestion, with unrelated readings and marks intact', () => {
  const { project, script, paper } = sample()
  const cache = projectReadings(
    () => project,
    (entries) => {
      project.nameReadings = entries
    }
  )
  cache.remember!(script, paper, defaultReader, suggestion)
  cache.flush!()
  const { scripts } = nameBatch(project, new Map([[script.id, suggestion]]), 'all', true)
  const batch = { ...project, scripts }
  const history = new SessionHistory()
  const corrected = amendName(batch, scripts[0], 'Corrected spelling')
  history.record(batch, { scripts: corrected }, proofPrefix + 'Edited page 1', true, 1)
  const changed = pruneReadings({ ...batch, scripts: corrected })
  assert.equal(changed.nameReadings, undefined)
  assert.equal(history.peek('undo')?.proofId, script.id)
  const other = project.nameReadings![script.id]
  const previous = history.restore({ ...changed, nameReadings: { other } }, 'undo')!
  assert.equal(previous.scripts[0].fields.name, suggestion.readings[0])
  assert.equal(previous.scripts[0].autoName, 'uncertain')
  assert.deepEqual(previous.scripts[0].answers, script.answers)
  assert.equal(previous.nameReadings!.other, other)
  assert.deepEqual(savedReading(previous.nameReadings, previous.scripts[0], paper), suggestion)
  const redo = history.restore(previous, 'redo')!
  assert.equal(redo.scripts[0].fields.name, 'Corrected spelling')
  assert.equal(redo.nameReadings![script.id], undefined)
  assert.equal(redo.nameReadings!.other, other)
})
