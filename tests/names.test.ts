import { ImportNames, type NameProgress } from '../src/names/importNames'
import { amendName } from '../src/names/proofEdit'
import { nameBatch, batchPrefix } from '../src/names/batch'
import { nameProof, proofList, returningView } from '../src/names/proof'
import { SessionHistory } from '../src/workspace/history'
import { fixturePreset } from './fixture'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset } from '../src/data/presets'
import type { Issue, Script } from '../src/core/types'
import { attach, duplicates } from '../src/core/batch'
import { rankProject } from '../src/core/scoring'
import { reviewIssues } from '../src/names/nameIssues'
import { nameQueue, recordName, sameName } from '../src/names/entry'
import { packProject, unpackProject } from '../src/core/archive'

function sample() {
  const project = createProject(fixturePreset())
  project.preset.logo = undefined
  const paper = project.preset.papers[0]
  const script: Script = {
    id: 's1',
    paperId: paper.id,
    batchId: 'mixed',
    source: 'Batch 1.pdf',
    page: 6,
    fields: { name: '', house: 'Red', form: 'B' },
    rawFields: { name: '', house: 'Red', form: 'B' },
    studentCode: '',
    email: '',
    status: 'pending',
    fingerprint: 'original',
    image: 'data:image/jpeg;base64,/9j/2Q==',
    answers: paper.questions.map((q) => q.correct),
    issues: [{ kind: 'field', fieldId: 'name', message: 'Transcribe name.' }],
  }
  project.scripts = [script]
  return { project, paper, script }
}

test('rapid name queue includes only aligned pending sheets with a missing handwritten name', () => {
  const { project, script, paper } = sample()
  const skip: Partial<Script>[] = [
    { status: 'excluded' },
    { status: 'ready' },
    { status: 'reviewed' },
    { registerName: 'John' },
    { studentCode: '25', email: 'existing@example.org' },
    { fields: { name: 'John' } },
    { paperId: '' },
    { issues: [{ kind: 'registration', message: 'Not aligned.' }] },
    { issues: [{ kind: 'paper', message: 'Unknown paper.' }] },
  ]
  project.scripts.push(...skip.map((s, i) => ({ ...script, ...s, id: 'skip' + i })))
  assert.deepEqual(nameQueue(project), [script])
  paper.fields[0].required = false
  project.scripts.push({ ...script, id: 'blank', issues: [] })
  assert.deepEqual(nameQueue(project), [script])
  paper.fields[0].role = 'other'
  assert.deepEqual(nameQueue(project), [])
})

test('Enter on a name-only flag makes the score available, without a register or edits to the scan', () => {
  const { project, script, paper } = sample()
  const entered = recordName(project, script, paper, '  Sam Taylor  ')
  assert.equal(entered.status, 'reviewed')
  assert.deepEqual(entered.issues, [])
  assert.deepEqual(entered.fields, { name: 'Sam Taylor', house: 'Red', form: 'B' })
  assert.equal(entered.rawFields?.name, '')
  assert.equal(script.fields.name, '')
  assert.equal(entered.answers, script.answers)
  assert.equal(entered.studentCode, '')
  project.scripts = [entered]
  const restored = unpackProject(packProject(project))
  assert.equal(rankProject(restored)[0].student, 'Sam Taylor')
  assert.equal(rankProject(restored)[0].score, 125)
  assert.equal(nameQueue(restored).length, 0)
  assert.equal(recordName(project, entered, paper, 'Sam Tyler').fields.name, 'Sam Tyler')
})

test('saving a name preserves every other issue and leaves the script pending even after reopening', () => {
  const { project, script, paper } = sample()
  const flags: Issue[] = [
    { kind: 'answer', question: 1, message: 'Faint mark.' },
    { kind: 'identity', fieldId: 'name', message: 'Check the identity.' },
    { kind: 'field', fieldId: 'form', message: 'Check form.' },
    { kind: 'quality', message: 'Check quality.' },
    { kind: 'duplicate', message: 'Check duplicate.' },
  ]
  for (const flag of flags) {
    const entered = recordName(project, { ...script, issues: [...script.issues, flag] }, paper, 'Ana')
    assert.deepEqual(entered.issues, [flag])
    assert.equal(entered.status, 'pending')
    assert.equal(recordName(project, entered, paper, 'Anne').status, 'pending')
  }
  const entered = recordName(project, { ...script, issues: [...script.issues, ...flags] }, paper, 'Ana')
  project.scripts = [entered]
  const restored = unpackProject(packProject(project))
  assert.deepEqual(restored.scripts[0].issues, flags)
  assert.equal(nameQueue(restored).length, 0)
  assert.equal(rankProject(restored).length, 0)
})

test('full review checks still apply to missing fields, duplicates and email conflicts', () => {
  const { project, script, paper } = sample()
  project.roster = [{ paperId: paper.id, code: '5', fields: {}, email: 'toni@example.org', name: 'Toni' }]
  for (const patch of [
    { fields: { ...script.fields, form: '' } },
    { fields: { ...script.fields, house: 'Unknown' } },
    { answers: [] },
    { email: 'missing@' },
    { email: 'toni@example.org' },
  ])
    assert.equal(recordName(project, { ...script, ...patch }, paper, 'Sam').status, 'pending')
  project.scripts.push({ ...script, id: 'already-marked', status: 'ready' })
  assert.equal(recordName(project, script, paper, 'Sam').status, 'pending')
  assert.throws(() => recordName(project, script, paper, '  '))
  assert.throws(() => recordName(project, script, paper, 'x'.repeat(101)))
  assert.throws(() => recordName(project, { ...script, studentCode: '5' }, paper, 'Sam'))
})

test('same-name alert is specific to another active sheet on the same paper', () => {
  const { project, paper, script } = sample()
  const prior = recordName(project, { ...script, id: 'prior' }, paper, 'Élie Brooks')
  assert.equal(sameName([prior], script, 'name', '  E\u0301LIE   brooks '), prior)
  assert.equal(sameName([prior], prior, 'name', 'Élie Brooks'), undefined)
  assert.equal(sameName([{ ...prior, status: 'excluded' }], script, 'name', 'Élie Brooks'), undefined)
  assert.equal(sameName([{ ...prior, paperId: 'other' }], script, 'name', 'Élie Brooks'), undefined)
})

test('a printed code can be checked from the sheet without a register, including in older projects', () => {
  const { project, script, paper } = sample()
  const coded = attach({ ...script, studentCode: '214', issues: [] }, paper, [])
  assert.equal(coded.status, 'pending')
  assert.match(coded.issues[0].message, /No register needed/)
  const legacy: Script = {
    ...coded,
    issues: [
      { kind: 'identity', message: 'Code 214 has no register match. Import the register or check the name.' },
      { kind: 'identity', message: 'Check the missing Name.', fieldId: 'name' },
    ],
  }
  assert.equal(coded.issues.length, 1)
  assert.equal(coded.issues[0].fieldId, 'name')
  assert.deepEqual(reviewIssues(legacy, paper.fields[0]), coded.issues)
  assert.equal(legacy.issues.length, 2)
  for (const candidate of [coded, legacy]) {
    project.scripts = [candidate]
    const loaded = unpackProject(packProject(project))
    assert.deepEqual(nameQueue(loaded), loaded.scripts)
    assert.equal(rankProject(loaded).length, 0)
    const entered = recordName(loaded, loaded.scripts[0], loaded.preset.papers[0], 'Tess London')
    assert.deepEqual(entered.issues, [])
    assert.equal(entered.status, 'reviewed')
    assert.equal(entered.studentCode, '214')
    assert.equal(entered.registerName, undefined)
    assert.equal(entered.email, '')
    loaded.scripts = [entered]
    const restored = unpackProject(packProject(loaded))
    assert.equal(rankProject(restored)[0].student, 'Tess London')
    assert.equal(restored.scripts[0].studentCode, '214')
    assert.equal(nameQueue(restored).length, 0)
  }
})

test('confirming a name on a coded sheet never resolves a duplicate or an unrelated warning', () => {
  const { project, script, paper } = sample()
  const coded = attach({ ...script, studentCode: '14', issues: [] }, paper, [])
  const other = { ...coded, id: 'other', fingerprint: 'different scan' }
  const duplicate = duplicates(coded, [other])
  const flags: Issue[] = [
    duplicate.issues.find((i) => i.kind === 'duplicate')!,
    { kind: 'identity', fieldId: 'name', message: 'This pupil needs an extra check.' },
    { kind: 'identity', message: 'Code 15 has no register match. Import the register or check the name.' },
    { kind: 'identity', fieldId: 'house', message: 'Check the missing House.' },
    { kind: 'answer', question: 3, message: 'Faint answer.' },
  ]
  for (const flag of flags) {
    const entered = recordName(project, { ...coded, issues: [...coded.issues, flag] }, paper, 'Ana')
    assert.equal(entered.status, 'pending')
    assert.deepEqual(entered.issues, [flag])
    assert.equal(entered.studentCode, '14')
    assert.equal(entered.fields.name, 'Ana')
  }
  project.scripts = [coded, recordName(project, other, paper, 'Already marked')]
  assert.equal(recordName(project, coded, paper, 'Ana').status, 'pending')
})

test('reserved codes, known identities and email addresses still need full review', () => {
  const { project, script, paper } = sample()
  const coded = { ...script, studentCode: '14' }
  project.retiredCodes = ['15']
  project.roster = [{ paperId: paper.id, code: '16', name: 'Jo', email: 'jo@example.org', fields: {} }]
  paper.fields.push({
    id: 'contact',
    role: 'email',
    kind: 'text',
    label: 'Email',
    required: false,
    options: [],
  })
  for (const blocked of [
    { ...coded, studentCode: '15' },
    { ...coded, studentCode: '16' },
    { ...coded, registerName: 'Ana' },
    { ...coded, email: 'a@example.org' },
    { ...coded, fields: { ...coded.fields, contact: 'a@example.org' } },
  ]) {
    project.scripts = [blocked]
    assert.equal(nameQueue(project).length, 0)
    assert.throws(() => recordName(project, blocked, paper, 'Ana'), /Review/)
  }
  project.scripts = [coded]
  assert.deepEqual(nameQueue(project), [coded])
  const matched = attach({ ...coded, studentCode: '16', issues: [] }, paper, project.roster)
  assert.equal(matched.fields.name, 'Jo')
  assert.equal(matched.email, 'jo@example.org')
  assert.equal(matched.status, 'ready')
})

test('custom name fields use the same path and only clear their own prompt', () => {
  const project = createProject(customPreset())
  const paper = project.preset.papers[0]
  paper.fields[0] = { ...paper.fields[0], label: 'Full name', id: 'candidate', required: false }
  const { script } = sample()
  const coded = attach(
    {
      ...script,
      paperId: paper.id,
      fields: {},
      answers: paper.questions.map((q) => q.correct),
      studentCode: '84',
      writtenFields: ['candidate'],
      issues: [],
    },
    paper,
    []
  )
  project.scripts = [coded]
  assert.deepEqual(nameQueue(project), [coded])
  const entered = recordName(project, coded, paper, 'Sam')
  assert.deepEqual(entered.fields, { candidate: 'Sam' })
  assert.equal(entered.status, 'reviewed')
  paper.fields = []
  assert.equal(nameQueue(project).length, 0)
})

test('one click saves usable readings in one undo step, preserving other checks and later proofreading', () => {
  const { project, script, paper } = sample()
  const extra: Issue = { kind: 'answer', question: 1, message: 'Faint mark.' }
  const copy = (id: string, changes: Partial<Script> = {}) => ({ ...script, id, fingerprint: id, ...changes })
  project.scripts.push(
    copy('uncertain'),
    copy('faint', { issues: [...script.issues, extra] }),
    copy('blank'),
    copy('linked', { registerName: 'Existing Pupil' }),
    copy('typed', { fields: { ...script.fields, name: 'Staff Entry' } })
  )
  const before = structuredClone(project)
  const readings = new Map([
    [script.id, { readings: ['Alex Smith'] }],
    ['uncertain', { readings: ['Abi Jones', 'Ari Jones'], flag: 'Passes disagree' }],
    ['faint', { readings: ['JAY WU'] }],
    ['blank', { readings: [] }],
    ['linked', { readings: ['Wrong Person'] }],
    ['typed', { readings: ['Wrong Again'] }],
  ])
  const safe = nameBatch(project, readings, 'confident', true)
  assert.equal(safe.accepted, 2)
  assert.equal(safe.scripts[1].fields.name, '')
  const batch = nameBatch(project, readings, 'all', true)
  assert.deepEqual([batch.accepted, batch.uncertain, batch.pending], [3, 1, 1])
  assert.deepEqual(project, before)
  assert.deepEqual(batch.scripts.slice(3), before.scripts.slice(3))
  assert.equal(batch.scripts[2].fields.name, 'Jay Wu')
  assert.deepEqual(batch.scripts[2].issues, [extra])
  const changes = { scripts: batch.scripts }
  const history = new SessionHistory()
  history.record(project, changes, batchPrefix + batch.accepted, true, 100)
  const edited = { ...project, ...changes }
  const undo = history.restore(edited, 'undo')!
  assert.deepEqual(undo.scripts, before.scripts)
  assert.deepEqual(history.restore(undo, 'redo')!.scripts, edited.scripts)
  const reopened = unpackProject(packProject(edited))
  const rows = nameProof(rankProject(reopened), reopened.roster)
  const view = { filter: 'auto', order: 'source', paper: '', query: '' } as const
  assert.deepEqual(returningView(rows, undefined, view), view)
  assert.equal(proofList(rows, 'auto', '', '', 'source').length, 2)
  assert.equal(proofList(rows, 'uncertain', '', '', 'source')[0].saved, 'Abi Jones')
  assert.equal(recordName(reopened, reopened.scripts[1], paper, 'Ari Jones').autoName, undefined)
})

test('confident mode leaves repeated spellings and incomplete reads for review', () => {
  const { project, script } = sample()
  project.scripts.push({ ...script, id: 'b', fingerprint: 'b' }, { ...script, id: 'c', fingerprint: 'c' })
  const readings = new Map([
    [script.id, { readings: ['Alex Smith'] }],
    ['b', { readings: ['ALEX SMITH'] }],
    ['c', { readings: ['Kim Vale'], incomplete: true }],
  ])
  assert.equal(nameBatch(project, readings, 'confident', true).accepted, 0)
  assert.equal(nameBatch(project, readings, 'all', true).uncertain, 3)
})

test('background reading is serial, scoped to saved imports and rejects stale proposals', async () => {
  const { project, script } = sample()
  const second = { ...script, id: 's2', fingerprint: 'different' }
  const linked = { ...script, id: 's3', registerName: 'Linked Pupil' }
  const old = { ...script, id: 's4' }
  project.scripts = [old, script, second, linked]
  const calls: string[] = []
  const progress: NameProgress[] = []
  const queue = new ImportNames(new WeakMap(), (p) => progress.push(p), {
    read: async (s) => {
      calls.push(s.id)
      await Promise.resolve()
      return { readings: [s.id === 's1' ? 'Mary Rose' : 'Ali Smith'] }
    },
    clear: () => {},
  })
  queue.add(project, [script])
  queue.add(project, [script, second, linked])
  assert.deepEqual(calls, ['s1'])
  assert.equal(queue.results(project).size, 0)
  assert.ok(await queue.finish())
  assert.deepEqual(calls, ['s1', 's2'])
  assert.deepEqual(progress.at(-1), { state: 'complete', done: 2, total: 2 })
  assert.equal(queue.results(project).size, 2)
  assert.equal(script.fields.name, '')
  project.scripts[1] = { ...script, image: 'new image' }
  const batch = nameBatch(project, queue.results(project), 'confident', true)
  assert.equal(batch.accepted, 1)
  assert.equal(batch.scripts[2].fields.name, 'Ali Smith')
  assert.equal(batch.scripts[0], old)
  assert.equal(batch.scripts[1], project.scripts[1])
  assert.equal(batch.scripts[3], linked)
})

test('interruption or reader failure withholds the whole automatic name batch', async () => {
  for (const cancel of [true, false]) {
    const { project, script } = sample()
    const progress: NameProgress[] = []
    const reader = new ImportNames(new WeakMap(), (p) => progress.push(p), {
      read: async () => (cancel ? { readings: ['Ali Smith'] } : { readings: [], error: true }),
      clear: () => {},
    })
    reader.add(project, [script])
    if (cancel) reader.stop()
    assert.equal(await reader.finish(), false)
    assert.equal(reader.results(project).size, 0)
    assert.equal(progress.at(-1)?.state, cancel ? 'stopped' : 'failed')
  }
})

test('grid edits preserve marks and the original scan, protect links and survive a project round trip', () => {
  const { project, script, paper } = sample()
  const saved = { ...recordName(project, script, paper, 'Ali Smith'), autoName: 'uncertain' as const }
  project.scripts = [saved]
  assert.throws(() => amendName(project, saved, '  '))
  assert.throws(() => amendName(project, { ...saved }, 'New Name'))
  const corrected = amendName(project, saved, '  Alex  Smith ')
  assert.equal(corrected[0].fields.name, 'Alex Smith')
  assert.equal(corrected[0].autoName, undefined)
  assert.equal(corrected[0].answers, saved.answers)
  assert.equal(corrected[0].image, saved.image)
  assert.equal(corrected[0].rawFields, saved.rawFields)
  assert.equal(saved.fields.name, 'Ali Smith')
  const copy = unpackProject(packProject({ ...project, scripts: corrected }))
  assert.equal(rankProject(copy)[0].student, 'Alex Smith')
  assert.equal(rankProject(copy)[0].score, rankProject(project)[0].score)
  const linked = { ...saved, registerName: 'Register Name' }
  assert.throws(() => amendName({ ...project, scripts: [linked] }, linked, 'Different Name'))
})
