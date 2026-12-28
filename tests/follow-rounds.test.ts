import assert from 'node:assert/strict'
import test from 'node:test'
import { customPreset, createProject, rankRule, newQuestion } from '../src/data/presets'
import type { Question, Project, Script } from '../src/core/types'
import { rankProject } from '../src/core/scoring'
import { packProject, unpackProject, packPreset, unpackPreset } from '../src/core/archive'
import { selectionIds, sourceChanges, sourcePool, roundWarnings } from '../src/rounds/link'
import {
  complete,
  entryState,
  progressionSchema,
  roundFormat,
  roundMaximum,
  standings,
  type Round,
  type RoundDefinition,
  type EntryStatus,
} from '../src/rounds/model'
import {
  applyChanges,
  amendDefinition,
  createRound,
  diffEntries,
  lockRound,
  reconcile,
  reopenRound,
  undoMarks,
} from '../src/rounds/actions'
import { initialQuestions, parseDefinition, pasteKeys, type Configuration } from '../src/rounds/scheme'

function written(max = 20): Question {
  return { ...newQuestion(), correct: '', mode: 'written', right: max }
}
function setup(): Project {
  const preset = customPreset()
  const paper = preset.papers[0]
  paper.questions = [written()]
  preset.rounds = [rankRule('final', 'Finalists', 1, 2, '#665544')]
  const p = createProject(preset, 'Practice event')
  p.confirmed = true
  p.scripts = [17, 18, 17, 15].map((score, i): Script => ({
    id: 's' + i,
    paperId: paper.id,
    batchId: 'manual',
    source: 'Desk',
    page: i + 1,
    manual: true,
    image: '',
    answers: [String(score)],
    fields: { name: i < 2 ? 'Alex Vale' : 'Lee ' + i },
    studentCode: String(i + 17),
    email: '',
    issues: [],
    status: 'reviewed',
  }))
  return p
}
const total: RoundDefinition = {
  title: 'Essay',
  date: '2027-02-16',
  options: 4,
  totalOnly: true,
  questions: [written(40)],
}
const mixed: RoundDefinition = {
  title: 'Final',
  date: '',
  options: 5,
  questions: [
    { ...newQuestion(), correct: 'AC', right: 2, wrong: -1 },
    { ...newQuestion(), mode: 'all', correct: 'ABE', partial: 'balanced', right: 3 },
    {
      ...newQuestion(),
      mode: 'integer',
      integerDigits: 3,
      integerSigned: true,
      correct: '-15',
      right: 5,
      wrong: -1,
    },
    written(10),
  ],
}
function intake(d: RoundDefinition = total) {
  const project = setup()
  const results = rankProject(project)
  const pool = sourcePool(undefined, [], results)
  const s = { kind: 'invite' as const, inviteId: 'final' }
  const round = createRound(d, undefined, s, pool, new Set(selectionIds(pool, s)))
  return { project, results, pool, round }
}
function change(round: Round, records: [EntryStatus, ...(string | null)[]][]) {
  const patch = new Map(
    records.map(([status, ...answers], i) => [
      round.entries[i].scriptId,
      { status, answers, notes: 'Check ' + i },
    ])
  )
  return applyChanges(round, diffEntries(round, patch), 'mark')
}
function filled() {
  const { project, results, round } = intake()
  const marked = change(round, [
    ['present', '0'],
    ['present', '33.25'],
    ['absent', null],
  ])
  const locked = lockRound(marked, [marked], results, true)
  return { project, results, marked, locked }
}

test('Opening invitations include all shared ranks and retain the original script ID even for identical names', () => {
  const { round, pool } = intake()
  assert.deepEqual(
    round.entries.map((e) => e.scriptId),
    ['s1', 's0', 's2']
  )
  assert.deepEqual(
    round.entries.map((e) => e.code),
    ['1', '2', '3']
  )
  assert.deepEqual(
    round.entries.map((e) => e.source.code),
    ['18', '17', '19']
  )
  assert.deepEqual(selectionIds(pool, { kind: 'rank', cut: 2 }), ['s1', 's0', 's2'])
  assert.deepEqual(selectionIds(pool, { kind: 'minimum', cut: 18 }), ['s1'])
  assert.deepEqual(selectionIds(pool, { kind: 'manual' }), [])
  assert.deepEqual(selectionIds(pool, { kind: 'all', paperId: 'other' }), [])
  assert.deepEqual(standings(round), [])
})
test('Explicit subsets are respected and never silently re-enrolled', () => {
  const { pool } = intake()
  const partial = createRound(total, undefined, { kind: 'all' }, pool, new Set(['s1', 's2']))
  assert.equal(sourceChanges(partial, pool).stale, false)
  const extra = reconcile(partial, pool, new Set(['s0']))
  assert.deepEqual(
    extra.entries.map((e) => [e.code, e.scriptId]),
    [
      ['1', 's1'],
      ['2', 's2'],
      ['3', 's0'],
    ]
  )
  assert.throws(() => reconcile(extra, pool, new Set(['s2'])), /already/)
  assert.throws(() => reconcile(extra, pool, new Set(['unknown'])), /missing/)
})
test('Written totals keep zero, deliberate blanks, attendance and outstanding marks distinct', () => {
  const { results, round } = intake()
  const marked = change(round, [
    ['present', '0'],
    ['present', ''],
    ['present', null],
  ])
  assert.deepEqual(marked.entries.map(complete), [true, true, false])
  assert.deepEqual(marked.entries.map(entryState), ['Marked', 'Marked', 'Part marked'])
  assert.deepEqual(
    standings(marked).map((r) => [r.score, r.rank, r.size]),
    [
      [0, 1, 2],
      [0, 1, 2],
    ]
  )
  assert.throws(() => lockRound(marked, [marked], results, true), /missing marks/)
  assert.equal(roundFormat(marked), 'Written total')
})
test('Mixed scoring supports alternative letters, subset credit, signed integers and four-place human marks', () => {
  const { round } = intake(mixed)
  const marked = change(round, [
    ['present', 'C', 'AB', '-15', '7.1234'],
    ['present', 'A', 'E', '15', '0'],
    ['present', 'B', 'B', '0', '3'],
  ])
  assert.deepEqual(
    standings(marked).map((r) => [r.entry.code, r.score, r.rank]),
    [
      ['1', 16.1234, 1],
      ['2', 2, 2],
      ['3', 2, 2],
    ]
  )
  assert.deepEqual(standings(marked)[0].marks, [2, 2, 5, 7.1234])
  assert.equal(roundMaximum(marked), 20)
  assert.equal(roundFormat(marked), 'Mixed')
})
test('A withdrawn participant retains earlier marks for review but is never ranked', () => {
  const { marked } = filled()
  const next = change(marked, [['withdrawn', '0']])
  assert.equal(next.entries[0].answers[0], '0')
  assert.deepEqual(
    standings(next).map((r) => [r.score, r.size]),
    [[33.25, 1]]
  )
  assert.deepEqual(undoMarks(next).entries, marked.entries)
  assert.throws(() => undoMarks(undoMarks(next)), /latest/)
})
test('A delayed import cannot overwrite a more recent correction', () => {
  const { marked } = filled()
  const scriptId = marked.entries[0].scriptId
  const changes = diffEntries(
    marked,
    new Map([[scriptId, { status: 'present', answers: ['1.125'], notes: '' }]])
  )
  assert.throws(() => applyChanges(change(marked, [['present', '7']]), changes, 'csv'), /changed/)
  assert.throws(() => applyChanges(marked, [...changes, ...changes], 'scan'), /Duplicate/)
})
test('Confirmation is separate from the opening scores and requires explicit reopening', () => {
  const { project, results, marked, locked } = filled()
  assert.equal(project.confirmed, true)
  assert.throws(() => lockRound(marked, [marked], results, false), /opening/)
  assert.throws(() => amendDefinition(locked, total), /Reopen/)
  assert.throws(() => reopenRound(locked, '   '), /reason/)
  assert.throws(() => change(locked, [['present', '2']]), /Reopen/)
  assert.throws(() => reconcile(locked, sourcePool(undefined, [], results), new Set()), /Reopen/)
  const reopened = reopenRound(locked, 'Moderation')
  assert.deepEqual(reopened.entries, locked.entries)
  assert.equal(reopened.confirmedAt, undefined)
  assert.match(reopened.history.at(-1)!.message, /Moderation/)
  assert.ok(locked.confirmedAt)
})
test('Later links can span unequal maxima, chain several rounds and branch from earlier stages', () => {
  const { locked, results } = filled()
  const rounds = [locked]
  for (let i = 0; i < 5; i++) {
    const parent = rounds.at(-1)!
    const pool = sourcePool(parent.id, rounds, results)
    assert.equal(pool.length, 2)
    assert.ok(pool.every((p) => p.paperId === parent.id))
    const q = createRound(
      { ...total, title: 'Additional ' + i, questions: [written(50 + i)] },
      parent.id,
      { kind: 'all' },
      pool,
      new Set(pool.map((c) => c.scriptId))
    )
    const marked = change(q, [
      ['present', '2'],
      ['present', '1'],
    ])
    rounds.push(lockRound(marked, rounds, results, true))
  }
  assert.equal(progressionSchema.safeParse({ rounds }).success, true)
  const branch = sourcePool(locked.id, rounds, results)
  assert.deepEqual(
    branch.map((c) => c.maximum),
    [40, 40]
  )
  assert.deepEqual(
    sourcePool(rounds.at(-1)!.id, rounds, results).map((c) => c.maximum),
    [54, 54]
  )
  assert.ok(!roundWarnings(rounds.at(-1)!, rounds, results, true).length)
  assert.match(
    roundWarnings(
      rounds.at(-1)!,
      [reopenRound(locked, 'Key changed'), ...rounds.slice(1)],
      results,
      true
    ).join(' '),
    /Confirm/
  )
  assert.equal(progressionSchema.safeParse({ rounds: [...rounds].reverse() }).success, false)
})
test('Rescoring the opening round reports candidates gained and lost without changing their follow-on marks', () => {
  const { project, marked, results } = filled()
  const next = rankProject({
    ...project,
    scripts: project.scripts.map((s) => (s.id === 's3' ? { ...s, answers: ['20'] } : s)),
  })
  const pool = sourcePool(undefined, [], next)
  assert.deepEqual(sourceChanges(marked, pool).added, ['s3'])
  assert.deepEqual(sourceChanges(marked, pool).removed, ['s0', 's2'])
  assert.equal(roundWarnings(marked, [marked], results, true).length, 0)
  assert.throws(() => lockRound(marked, [marked], next, true), /changed/)
  const checked = reconcile(marked, pool, new Set(['s3']))
  assert.equal(checked.entries.at(-1)!.code, '4')
  assert.equal(checked.entries.at(-1)!.status, 'pending')
  assert.deepEqual(
    checked.entries.slice(0, 3).map((e) => e.answers),
    marked.entries.map((e) => e.answers)
  )
  assert.equal(sourceChanges(checked, pool).stale, false)
})
test('Reconciliation updates a corrected name by script ID and blocks an unrelated same-named replacement', () => {
  const { results, marked } = filled()
  const pool = sourcePool(undefined, [], results)
  const edited = pool.map((c) => (c.scriptId === 's1' ? { ...c, name: 'Alex Lee' } : c))
  assert.deepEqual([...sourceChanges(marked, edited).relabelled], ['s1'])
  const updated = reconcile(marked, edited, new Set())
  assert.equal(updated.entries[0].name, 'Alex Lee')
  assert.equal(updated.entries[1].name, 'Alex Vale')
  const replaced = pool.map((c) => (c.scriptId === 's1' ? { ...c, scriptId: 'new' } : c))
  assert.throws(() => reconcile(marked, replaced, new Set()), /missing/)
  const withdrawn = change(marked, [['withdrawn', '0']])
  const fixed = reconcile(withdrawn, replaced, new Set(['new']))
  assert.equal(fixed.entries[0].status, 'withdrawn')
  assert.deepEqual(fixed.entries.at(-1)?.answers, [null])
})
test('An edited key rescores entries while a changed response format or invalid maximum is blocked', () => {
  const { round } = intake(mixed)
  const scored = change(round, [['present', 'C', 'ABE', '-15', '5']])
  const edit = structuredClone(mixed)
  edit.questions[0].correct = 'A'
  edit.questions[2].voided = 'drop'
  assert.equal(standings(amendDefinition(scored, edit))[0].score, 7)
  edit.questions[3].right = 4
  assert.throws(() => amendDefinition(scored, edit), /outside/)
  assert.throws(() => amendDefinition(scored, total), /layout/)
})
test('The archive retains consecutive stages without leaking candidate records into reusable presets', () => {
  const { project, locked } = filled()
  project.progression = { rounds: [locked] }
  const opened = unpackProject(packProject(project))
  assert.deepEqual(opened.progression, JSON.parse(JSON.stringify(project.progression)))
  assert.equal(opened.confirmed, true)
  assert.ok(!JSON.stringify(unpackPreset(packPreset(project.preset))).includes('Alex Vale'))
})
test('Reject duplicated source candidates, bogus links and impossible confirmed results in imported rounds', () => {
  const { locked } = filled()
  for (const corrupt of [
    (r: Round) => {
      r.entries[1].scriptId = r.entries[0].scriptId
    },
    (r: Round) => {
      r.entries[1].code = r.entries[0].code
    },
    (r: Round) => {
      r.entries[0].answers = [null]
    },
    (r: Round) => {
      r.entries[0].answers = ['1000']
    },
    (r: Round) => {
      r.entries[0].answers = ['1.99999']
    },
    (r: Round) => {
      r.entries[0].answers = ['-5']
    },
    (r: Round) => {
      r.sourceId = r.id
    },
    (r: Round) => {
      r.entries[0].status = 'pending'
    },
    (r: Round) => {
      r.questions[0].correct = 'B'
    },
    (r: Round) => {
      r.questions[0].right = 0
    },
  ]) {
    const changed = structuredClone(locked)
    corrupt(changed)
    assert.equal(progressionSchema.safeParse({ rounds: [changed] }).success, false)
  }
})
test('Quick setup accepts a pasted mixed key and validates every maximum', () => {
  const form: Configuration = {
    title: 'Mixed paper',
    date: '',
    mode: 'mixed',
    points: '1',
    count: '3',
    options: 4,
  }
  const draft = pasteKeys(initialQuestions(form), 'A 123 5.5')
  assert.deepEqual(
    parseDefinition(form, draft).questions.map((q) => [q.mode, q.correct, q.right]),
    [
      ['one', 'A', 1],
      ['integer', '123', 1],
      ['written', '', 5.5],
    ]
  )
  assert.throws(() => parseDefinition(form, pasteKeys(draft, 'A -1 2')), /Q2/)
  assert.throws(() => parseDefinition(form, pasteKeys(draft, 'B 15 0')), /positive/)
  assert.throws(() => parseDefinition(form, pasteKeys(draft, 'E 15 5')), /letters/)
  assert.throws(() => initialQuestions({ ...form, count: '1.5' }), /100/)
  assert.throws(() => initialQuestions({ ...form, points: '0.12345' }), /decimal/)
  assert.throws(() => pasteKeys(draft, 'A 4'), /exactly/)
  const single = initialQuestions({ ...form, mode: 'one' })
  assert.deepEqual(
    pasteKeys(single, 'ABC').map((q) => q.correct),
    ['A', 'B', 'C']
  )
})
