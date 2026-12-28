import assert from 'node:assert/strict'
import test from 'node:test'
import { packProject, unpackProject } from '../src/core/archive'
import { projectChanges } from '../src/core/edits'
import { standardScoring } from '../src/core/scoring'
import type { Project, RosterEntry } from '../src/core/types'
import { createProject, customPreset, newPaper, newQuestion, rankRule } from '../src/data/presets'
import { paperTag } from '../src/scan/routing'
import { exampleScript, groupField, shapeLock } from '../src/setup/builder'
import { inspect, layoutError, pendingChanges, recommendations } from '../src/setup/checks'
import {
  draftOf,
  expectedOf,
  planOf,
  runningOrder,
  sameSettings,
  sitting,
  stillCurrent,
  timetable,
  withPaper,
  withSitting,
  withoutAddedPaper,
  type Draft,
} from '../src/setup/draft'
import { activeSetup, endTime, eventWhen, setupPlanSchema, type SetupPlan } from '../src/setup/plan'

function sample(count = 1) {
  const preset = customPreset()
  preset.name = 'Example Challenge'
  preset.season = '2028'
  while (preset.papers.length < count) preset.papers.push(newPaper(preset.papers.length + 1))
  const project = createProject(preset)
  const [first, second, third] = preset.papers
  return { project, first, second, third, draft: draftOf(project) }
}

function candidate(paperId: string): RosterEntry {
  return {
    paperId,
    name: 'Example Person',
    code: '1',
    fields: { name: 'Example Person' },
    email: 'sample@example.invalid',
  }
}

function ready(draft: Draft) {
  const result = inspect(draft, draft.source)
  assert.ok(result.prepared, JSON.stringify(result.findings))
  return result.prepared
}

test('Local date, start, duration and overnight finish are bounded and timezone-independent', () => {
  const plan: SetupPlan = {
    date: '2028-02-29',
    time: '23:30',
    papers: { a: { registration: 'mixed', duration: 1440 } },
  }
  assert.equal(eventWhen(plan), 'Tue, 29 Feb 2028 · 23:30')
  assert.equal(endTime('23:30', 60), '00:30 (+1 day)')
  assert.equal(endTime('08:01', 1440), '08:01 (+1 day)')
  assert.equal(endTime('00:00', 1), '00:01')
  assert.equal(endTime(undefined, 10), '')
  assert.equal(eventWhen(), '')
  assert.deepEqual(setupPlanSchema.parse(plan), plan)
  for (const date of ['0000-01-01', '2029-02-29', '2028-02-30', '2028-2-3', '10000-01-01'])
    assert.equal(setupPlanSchema.safeParse({ ...plan, date }).success, false)
  for (const time of ['1:00', '24:00', '00:60', '12:34:56', '12:30Z'])
    assert.equal(setupPlanSchema.safeParse({ ...plan, time }).success, false)
  for (const duration of [-1, 0, 1.5, 1441])
    assert.equal(
      setupPlanSchema.safeParse({ ...plan, papers: { a: { registration: 'open', duration } } }).success,
      false
    )
  for (const id of ['__proto__', 'constructor', 'prototype', 'illegal space', 'a'.repeat(91)])
    assert.equal(setupPlanSchema.safeParse({ ...plan, papers: { [id]: plan.papers.a } }).success, false)
  assert.equal(
    setupPlanSchema.safeParse({ ...plan, papers: { p: { registration: 'other' } } }).success,
    false
  )
})

test('Schedule and headcounts are optional on legacy projects with a custom preset', () => {
  const { project, first } = sample()
  first.questions[1] = {
    ...newQuestion(),
    mode: 'all',
    correct: 'AC',
    partial: 'balanced',
    right: 5,
    wrong: -1,
  }
  first.scoring = { ...standardScoring, best: 10 }
  project.preset.awards.push(rankRule('top', 'Place', 1, 4, '#00ff66'))
  project.preset.tieBreaks = [{ kind: 'countback', from: 1, to: 1 }]
  project.preset.ties = 'first'
  project.confirmed = true
  const base = draftOf(project)
  const original = structuredClone(project)
  const noop = ready(base)
  assert.deepEqual(noop.patch, {})
  assert.equal(noop.invalidate, false)
  assert.deepEqual(project, original)
  assert.equal(noop.project.preset, project.preset)
  const reordered = { ...first.questions[1], right: 5 }
  const others = withPaper(base, first.id, {
    questions: first.questions.map((q, i) => (i === 1 ? reordered : q)),
  })
  assert.deepEqual(ready(others).patch, {})
  assert.equal(sameSettings({ left: 1, right: 2, nothing: undefined }, { right: 2, left: 1 }), true)
  assert.equal(sameSettings([{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 1 }]), false)
  assert.equal(sameSettings({}, []), false)
})

test('Adding schedule and zero headcount preserves the original scheme and confirmed status', () => {
  const { project, first } = sample()
  project.confirmed = true
  project.roster = [candidate(first.id)]
  const original = structuredClone(project)
  const draft = draftOf(project)
  assert.equal(sitting(draft, first.id).registration, 'register')
  const next = withSitting(
    {
      ...draft,
      plan: { ...draft.plan, date: '2028-02-29', time: '09:30', venue: ' Hall A ' },
      targets: { [first.id]: '0' },
      durations: { [first.id]: '60' },
    },
    first.id,
    { time: '10:00' }
  )
  const { patch, project: preview, invalidate } = ready(next)
  assert.equal(invalidate, false)
  assert.deepEqual(Object.keys(patch).sort(), ['expectedScripts', 'setup'])
  assert.equal(preview.confirmed, true)
  assert.equal(preview.preset, project.preset)
  assert.deepEqual(preview.expectedScripts, { [first.id]: 0 })
  assert.deepEqual(preview.setup, {
    date: '2028-02-29',
    time: '09:30',
    venue: 'Hall A',
    papers: { [first.id]: { time: '10:00', registration: 'register', duration: 60 } },
  })
  assert.deepEqual(project, original)
  assert.deepEqual(ready(draftOf(preview)).patch, {})
})

test('Removing existing optional setup and counts emits explicit clears', () => {
  const { project, first } = sample()
  project.setup = { date: '2028-02-01', time: '11:00', papers: {} }
  project.expectedScripts = { [first.id]: 2 }
  const draft = { ...draftOf(project), plan: { papers: {} }, targets: { [first.id]: '' } }
  const prepared = ready(draft)
  assert.deepEqual(prepared.patch, { setup: undefined, expectedScripts: undefined })
  assert.equal(prepared.invalidate, false)
})

test('Timetable sorts by effective start, lists simultaneous papers in source order and protects CSV', () => {
  const { project, first, second, third } = sample(3)
  second.title = '=formula()'
  first.questions[0] = { ...newQuestion(), mode: 'integer', integerDigits: 9, correct: '123456789' }
  project.roster.push(candidate(first.id))
  const draft = withSitting(draftOf(project), second.id, { time: '08:30', registration: 'mixed' })
  draft.targets[first.id] = '18'
  draft.durations[first.id] = '45'
  draft.durations[second.id] = '30'
  draft.plan.venue = '@venue'
  assert.deepEqual(
    runningOrder(draft).map((row) => row.paper.id),
    [second.id, first.id, third.id]
  )
  draft.plan.time = '09:00'
  assert.deepEqual(
    runningOrder(draft).map((row) => [row.start, row.end]),
    [
      ['08:30', '09:00'],
      ['09:00', '09:45'],
      ['09:00', ''],
    ]
  )
  const csv = new TextDecoder().decode(timetable(draft))
  const [header, a, b, c] = csv.split('\r\n')
  assert.match(header, /Start,Minutes,Finish/)
  assert.match(a, /P2,'=formula\(\)/)
  assert.match(a, /'@venue,08:30,30,09:00,Both types/)
  assert.match(b, /09:00,45,09:45,Personalised sheets,18/)
  assert.match(c, /P3,Paper 3/)
  assert.doesNotMatch(csv, /Example Person|sample@example|123456789/)
})

test('Mixed papers, group fields, multiple sitting times and planning rules round trip through the project archive', () => {
  const { project, draft, first, second } = sample(2)
  const revised = withPaper(draft, first.id, {
    questions: [
      newQuestion(),
      { ...newQuestion(), mode: 'all', correct: 'BC', partial: 'subset' },
      {
        ...newQuestion(),
        mode: 'integer',
        correct: '-12',
        integerSigned: true,
        integerGrid: true,
        integerDigits: 2,
      },
      { ...newQuestion(), mode: 'integer', correct: '0' },
      { ...newQuestion(), mode: 'written', correct: '', right: 8.75 },
    ],
    fields: [...first.fields, groupField(first.fields, 'Team', 'Blue,Green', true)],
  })
  revised.preset.awards = [rankRule('all', 'Participation', 1, null, '#332233')]
  revised.preset.rounds = [rankRule('next', 'Final', 1, 8, '#332233')]
  const next = withSitting(
    withSitting(revised, first.id, { time: '10:00', registration: 'mixed' }),
    second.id,
    { time: '11:00' }
  )
  next.plan.date = '2028-03-01'
  next.targets[first.id] = '41'
  next.durations[second.id] = '55'
  const prepared = ready(next)
  assert.equal(prepared.invalidate, true)
  const updated = { ...project, ...projectChanges(project, project, prepared.patch) }
  const restored = unpackProject(packProject(updated))
  assert.equal(sameSettings(restored.setup, planOf(next)), true)
  assert.deepEqual(restored.expectedScripts, { [first.id]: 41 })
  assert.deepEqual(restored.preset.papers[0].questions, next.preset.papers[0].questions)
  assert.deepEqual(restored.preset.rounds, next.preset.rounds)
  assert.equal(restored.preset.papers[0].fields[1].label, 'Team')
  assert.deepEqual(ready(draftOf(restored)).patch, {})
})

test('Headcounts cap the full project. Bad durations, dates and counts block apply and export', () => {
  const { draft, first, second } = sample(2)
  draft.targets[first.id] = '20000'
  draft.targets[second.id] = '1'
  assert.throws(() => expectedOf(draft), /exceeds/)
  assert.throws(() => timetable(draft))
  assert.equal(inspect(draft, draft.source).prepared, undefined)
  draft.targets[second.id] = '0'
  assert.equal(expectedOf(draft)?.[first.id], 20000)
  for (const input of ['0', '1.5', '1e2', '1441']) {
    draft.durations[first.id] = input
    assert.throws(() => planOf(draft), /duration/)
    assert.equal(inspect(draft, draft.source).prepared, undefined)
  }
  draft.durations[first.id] = '60'
  draft.plan.date = '2028-13-06'
  assert.throws(() => planOf(draft), /sitting date/)
  assert.equal(inspect(draft, draft.source).prepared, undefined)
})

test('Changing competition details updates the automatic project title while preserving a custom title', () => {
  const { draft, project } = sample()
  const preset = { ...draft.preset, name: '  Skills Contest  ' }
  const set = ready({ ...draft, preset })
  assert.equal(set.patch.name, 'Skills Contest 2028')
  assert.equal(set.patch.preset?.name, 'Skills Contest')
  assert.equal(set.invalidate, true)
  const personal = createProject(project.preset, 'Saved under this title')
  assert.equal(ready({ ...draftOf(personal), preset }).patch.name, undefined)
})

test('A stale draft cannot replace changes to results, roster, scripts, layout locks or plans', () => {
  const { project, draft } = sample()
  assert.equal(stillCurrent(draft, { ...project, log: [...project.log] }), true)
  for (const patch of [
    { id: 'different' },
    { confirmed: true },
    { preset: { ...project.preset } },
    { roster: [] },
    { scripts: [] },
    { issuedSheets: {} },
    { expectedScripts: {} },
    { setup: { papers: {} } },
  ]) {
    const live = { ...project, ...patch }
    assert.equal(stillCurrent(draft, live), false)
    const result = inspect(draft, live)
    assert.equal(result.prepared, undefined)
    assert.match(result.findings[0].message, /changed/)
  }
})

test('Saved and rule-bound papers cannot be discarded. New paper removal cleans the timetable and expected totals', () => {
  const { draft, first } = sample()
  const added = newPaper(2)
  assert.throws(() => withoutAddedPaper(draft, first.id), /saved paper/)
  const next = withSitting({ ...draft, preset: { ...draft.preset, papers: [first, added] } }, added.id, {
    time: '11:00',
  })
  next.targets[added.id] = '8'
  next.durations[added.id] = '30'
  const bound = {
    ...next,
    preset: {
      ...next.preset,
      rounds: [{ ...rankRule('x', 'Final', 1, 8, '#123456'), paperIds: [added.id] }],
    },
  }
  assert.throws(() => withoutAddedPaper(bound, added.id), /new rules/)
  const removed = withoutAddedPaper(next, added.id)
  assert.equal(removed.preset.papers.length, 1)
  assert.deepEqual(removed.plan.papers, {})
  assert.equal(removed.durations[added.id], undefined)
  assert.equal(removed.targets[added.id], undefined)
  assert.deepEqual(activeSetup(draft.preset, next.plan)?.papers, {})
  assert.equal(activeSetup(next.preset, next.plan), next.plan)
  assert.deepEqual(ready(removed).patch, {})
})

test('Roster, recorded scripts and issued layouts lock structural edits without preventing key corrections', () => {
  for (const source of ['roster', 'scripts', 'issued'] as const) {
    const { project, first } = sample()
    if (source === 'roster') project.roster = [candidate(first.id)]
    if (source === 'scripts')
      project.scripts = [
        exampleScript(
          first,
          'one',
          first.questions.map(() => '')
        ),
      ]
    if (source === 'issued') project.issuedSheets = { [first.id]: paperTag(first) }
    const draft = draftOf(project)
    assert.ok(shapeLock(project, first.id))
    for (const patch of [
      { code: 'New' },
      { options: 5 },
      { fields: [] },
      { questions: first.questions.slice(1) },
      { questions: first.questions.map((q) => ({ ...q, mode: 'all' as const })) },
    ]) {
      const result = inspect(withPaper(draft, first.id, patch), project)
      assert.equal(result.prepared, undefined)
      assert.ok(result.findings.some((f) => f.message.includes('protect')))
    }
    const corrected = withPaper(draft, first.id, {
      questions: first.questions.map((q, i) => (i === 2 ? { ...q, correct: 'D' } : q)),
    })
    assert.equal(ready(corrected).invalidate, true)
  }
})

test('Written maxima must cover every existing mark, including on a manual record', () => {
  const { project, first } = sample()
  first.questions = [{ ...newQuestion(), mode: 'written', correct: '', right: 10 }]
  project.scripts = [{ ...exampleScript(first, 'one', ['8.25']), manual: true }]
  const draft = draftOf(project)
  const result = inspect(
    withPaper(draft, first.id, { questions: [{ ...first.questions[0], right: 8 }] }),
    project
  )
  assert.equal(result.prepared, undefined)
  assert.ok(result.findings.some((f) => f.step === 'scoring' && f.message.includes('8.25')))
})

test('A linked follow-on sitting can be scheduled but cannot change its source scheme', () => {
  const { project, first } = sample()
  const linked: Project = {
    ...project,
    roundLink: {
      roundId: 'round',
      parentName: 'Example',
      paperCode: 'F123456789abcde',
      participants: [{ code: '1', scriptId: 'sample' }],
    },
  }
  const draft = draftOf(linked)
  assert.equal(ready(withSitting(draft, first.id, { time: '12:15' })).invalidate, false)
  const changed = inspect(withPaper(draft, first.id, { title: 'Modified paper' }), linked)
  assert.equal(changed.prepared, undefined)
  assert.ok(changed.findings.some((f) => f.message.includes('linked')))
})

test('Invalid or duplicate codes, inaccessible keys, insufficient page area and impossible totals prevent apply', () => {
  const { project, first, second, draft } = sample(2)
  const many = Array.from({ length: 100 }, () => ({
    ...newQuestion(),
    mode: 'integer' as const,
    integerGrid: true,
    integerDigits: 9,
    correct: '0',
  }))
  assert.ok(layoutError({ ...first, questions: many }))
  for (const patch of [
    { code: '  ' },
    { title: '' },
    { code: ' ' + second.code.toLowerCase() + ' ' },
    { questions: [{ ...newQuestion(), correct: 'Z' }] },
    { questions: many },
    { scoring: { ...standardScoring, floor: 20, ceiling: 10 } },
  ]) {
    const result = inspect(withPaper(draft, first.id, patch), project)
    assert.equal(result.prepared, undefined)
    assert.ok(result.findings.some((f) => f.severity === 'error'))
  }
})

test('Preflight distinguishes practical checks from errors for starters, anonymous printing and rule priority', () => {
  const { draft, first, second } = sample(2)
  const next = withSitting(
    withPaper(draft, first.id, {
      fields: [],
      questions: [...first.questions, { ...newQuestion(), mode: 'integer', correct: '0' }],
    }),
    second.id,
    { registration: 'register' }
  )
  next.preset.awards = [
    rankRule('all', 'Participation', 1, null, '#001122'),
    rankRule('first', 'Winner', 1, 1, '#123456'),
  ]
  const messages = recommendations(next)
    .map((f) => f.message)
    .join('\n')
  assert.match(messages, /starter/)
  assert.match(messages, /transcription/)
  assert.match(messages, /name field/)
  assert.match(messages, /register/)
  assert.match(messages, /participation rule/)
  assert.ok(ready(next))
})

test('Change preview reports actual edited positions and new papers without showing answers', () => {
  const { project, first, draft } = sample()
  const before = pendingChanges(project, project)
  assert.deepEqual(before.general, [])
  assert.equal(before.papers.size, 0)
  const next = withPaper(draft, first.id, {
    questions: first.questions.map((q, i) =>
      i === 3 ? { ...q, mode: 'integer', integerDigits: 8, correct: '87654321' } : q
    ),
  })
  next.preset.name = 'Different'
  const added = newPaper(2)
  next.preset.papers.push(added)
  next.targets[added.id] = '15'
  next.preset.rounds = [rankRule('round', 'Final', 1, 2, '#336699')]
  const after = pendingChanges(project, ready(next).project)
  assert.deepEqual(after.general, ['Competition details', 'Headcounts', 'Invitations'])
  assert.deepEqual(after.papers.get(first.id), ['Q4 edited'])
  assert.deepEqual(after.papers.get(added.id), ['New paper'])
})

test('Backup validation rejects unfamiliar sitting IDs and plans larger than the project limit', () => {
  const { project } = sample()
  project.setup = { papers: { extra: { registration: 'open' } } }
  assert.throws(() => packProject(project), /unknown paper/)
  const papers = Object.fromEntries(
    Array.from({ length: 101 }, (_, i) => ['p' + i, { registration: 'open' }])
  )
  assert.equal(setupPlanSchema.safeParse({ papers }).success, false)
})

test('Schedule order, defaults and optional settings tolerate legal IDs colliding with object names', () => {
  const { project, first } = sample()
  first.id = 'toString'
  const draft = draftOf(project)
  const plan = withSitting(draft, first.id, { time: '07:45' })
  plan.targets[first.id] = '8'
  assert.equal(ready(plan).project.expectedScripts?.[first.id], 8)
  assert.equal(runningOrder(plan)[0].start, '07:45')
  assert.equal(planOf(plan)?.papers[first.id].registration, 'open')
})
