import test from 'node:test'
import assert from 'node:assert/strict'
import { rankProject, scoreOne } from '../src/core/scoring'
import type { Issue, Paper, Project, Question, Script } from '../src/core/types'
import { customPreset, createProject, newQuestion } from '../src/data/presets'
import { reviewStateSchema } from '../src/review/decisions'
import { gridSymbols, overlayMark } from '../src/review/highlight'
import {
  approvePage,
  canCompare,
  confirmResponse,
  deferPage,
  excludePage,
  holds,
  issueFor,
  matchesPaper,
  needsDecision,
  parseDraft,
  replacePage,
  restorePage,
  toggleLetter,
  validateResponses,
  wasFlagged,
} from '../src/review/logic'
import { byQuestion, nextPending, remainingByQuestion } from '../src/review/questionSet'
import { locations, reviewQueue } from '../src/review/queue'
import { readResume, rememberReview } from '../src/review/resume'

const at = '2026-01-08T10:00:00.000Z'
const single: Question = { ...newQuestion(), correct: 'A', right: 3, wrong: -1 }
const multi: Question = { ...single, mode: 'all', correct: 'BC' }
const box: Question = { ...single, mode: 'integer', integerSigned: true, integerDigits: 3, correct: '-57' }
const grid: Question = { ...box, integerGrid: true, correct: '0' }
const written: Question = { ...newQuestion(), mode: 'written', correct: '', right: 5 }
const issue = (question: number, message = 'Check the response.'): Issue => ({
  kind: 'answer',
  question,
  message,
})
function fixture(questions: Question[] = [single], patch: Partial<Script> = {}) {
  const project = createProject(customPreset())
  const paper = project.preset.papers[0]
  paper.questions = questions
  const fields = { [paper.fields[0].id]: 'Sample A' }
  const script: Script = {
    id: 'scan-a',
    source: 'Sample.pdf',
    batchId: 'local',
    page: 1,
    image: 'local',
    paperId: paper.id,
    fields,
    email: '',
    studentCode: '',
    status: 'pending',
    answers: questions.map(() => ''),
    rawAnswers: questions.map(() => ''),
    issues: questions.map((_, index) => issue(index)),
    ...patch,
  }
  project.scripts = [script]
  return { project, paper, script }
}
function sibling(script: Script, index: number, patch: Partial<Script> = {}): Script {
  return { ...script, id: 'scan-' + index, page: index, ...patch }
}
function check(project: Project, index: number, input: string) {
  const script = project.scripts[0]
  const checked = confirmResponse(project, script, index, input, at)
  project.scripts = replacePage(project, script, checked)
  return checked
}

test('An untouched numerical field blocks approval even when no issue was imported.', () => {
  const { paper, script } = fixture([single, box, written, grid], { issues: [] })
  assert.match(validateResponses(script, paper), /Q2/)
  assert.throws(() => approvePage(script, script, paper, ''), /Q2/)
  assert.equal(needsDecision(script, grid, 3), false)
  assert.equal(needsDecision(script, box, 1), true)
  assert.equal(needsDecision(script, written, 2), true)
  assert.equal(needsDecision(script, { ...written, voided: 'drop' }, 2), false)
  assert.equal(needsDecision({ ...script, status: 'reviewed' }, written, 2), false)
  assert.equal(needsDecision({ ...script, status: 'ready' }, written, 2), false)
  assert.equal(needsDecision({ ...script, manual: true }, written, 2), false)
  assert.equal(needsDecision({ ...script, review: { checked: [1] } }, box, 1), false)
})
test('Every manual response is a separate decision. Missing, zero and blank are distinct.', () => {
  const { paper, project, script } = fixture([box, written, grid, single, multi])
  const untouched = structuredClone(script)
  assert.deepEqual(remainingByQuestion(project.scripts, paper), [1, 1, 1, 1, 1])
  const first = check(project, 0, '−057')
  assert.equal(first.answers[0], '-57')
  assert.equal(first.status, 'pending')
  assert.deepEqual(first.review?.changes, [{ question: 0, before: '', after: '-57', at }])
  assert.equal(issueFor(first, 0), 'Check the response.')
  assert.ok(wasFlagged(first, 0))
  assert.equal(rankProject(project).length, 0)
  const second = check(project, 1, '0')
  assert.equal(second.answers[1], '0')
  assert.deepEqual(remainingByQuestion(project.scripts, paper), [0, 0, 1, 1, 1])
  assert.match(validateResponses(second, paper), /Q3/)
  check(project, 2, '')
  const fourth = check(project, 3, 'A')
  assert.equal(fourth.status, 'pending')
  const last = check(project, 4, 'c+b')
  assert.equal(last.status, 'reviewed')
  assert.deepEqual(last.review?.checked, [0, 1, 2, 3, 4])
  assert.deepEqual(last.answers, ['-57', '0', '', 'A', 'BC'])
  assert.deepEqual(last.rawAnswers, ['', '', '', '', ''])
  assert.deepEqual(last.issues, [])
  assert.equal(last.review?.flags?.length, 5)
  assert.equal(last.review?.changes?.length, 4)
  assert.equal(scoreOne(paper, last).blank, 1)
  assert.equal(rankProject(project)[0].score, 9)
  assert.deepEqual(script, untouched)
  assert.deepEqual(remainingByQuestion(project.scripts, paper), [0, 0, 0, 0, 0])
  const amend = check(project, 2, '+000')
  assert.equal(amend.answers[2], '0')
  assert.equal(rankProject(project)[0].score, 12)
  check(project, 1, '4.6875')
  assert.equal(rankProject(project)[0].score, 16.6875)
})
test('A forced blank grid with an outstanding flag cannot be accepted from an untouched editor.', () => {
  const { paper, script } = fixture([grid])
  assert.throws(() => approvePage(script, script, paper, ''), /choose Blank/)
  const accepted = approvePage(script, { ...script, review: { checked: [0] } }, paper, ' Empty ', at)
  assert.equal(accepted.notes, 'Empty')
  assert.equal(accepted.status, 'reviewed')
  assert.deepEqual(accepted.review?.checked, [0])
  assert.equal(accepted.review?.changes, undefined)
  assert.equal(accepted.review?.flags?.length, 1)
  assert.equal(accepted.answers[0], '')
})
test('An unflagged digit-grid reading does not force a new decision during an unrelated check.', () => {
  const { paper, script } = fixture([grid], {
    answers: ['0'],
    rawAnswers: ['0'],
    issues: [{ kind: 'identity', message: 'Name' }],
  })
  assert.equal(validateResponses(script, paper), '')
  const accepted = approvePage(script, script, paper, '', at)
  assert.equal(accepted.status, 'reviewed')
  assert.equal(accepted.review, undefined)
})
test('Do not add an unchecked cancellation to the decisions when approving other changes.', () => {
  const { paper, script } = fixture([{ ...box, voided: 'drop' }, { ...written, voided: 'credit' }, single])
  const approved = approvePage(script, { ...script, answers: ['', '', 'A'] }, paper, '', at)
  assert.deepEqual(approved.review?.checked, [2])
})
test('An ambiguous original reading can be retained or replaced and remains visible in evidence.', () => {
  const { project, paper } = fixture([single], {
    answers: ['AB'],
    rawAnswers: ['AB'],
    issues: [issue(0, 'More than one answer'), issue(0, 'Faint mark'), issue(0, 'Faint mark')],
  })
  const accepted = check(project, 0, 'AB')
  assert.equal(accepted.status, 'reviewed')
  assert.equal(scoreOne(paper, accepted).score, -1)
  assert.equal(accepted.review?.flags?.length, 2)
  assert.equal(accepted.review?.changes, undefined)
  const amended = check(project, 0, 'A')
  assert.equal(scoreOne(paper, amended).score, 3)
  assert.equal(amended.rawAnswers?.[0], 'AB')
  assert.deepEqual(amended.review?.changes, [{ question: 0, before: 'AB', after: 'A', at }])
  const reverted = check(project, 0, 'AB')
  assert.equal(reverted.review?.changes?.length, 2)
  assert.deepEqual(byQuestion(project.scripts, paper, 0, 'changed').rows, [reverted])
})
test('A single correction cannot approve an unrelated issue, hold or a second person sharing the same code.', () => {
  const blockers: Partial<Script>[] = [
    { issues: [issue(0), { kind: 'quality', message: 'Check page' }] },
    { issues: [issue(0), { kind: 'identity', message: 'Check name' }] },
    { issues: [issue(0), { kind: 'duplicate', message: 'Another scan' }] },
    { issues: [issue(0), { kind: 'field', message: 'Check' }] },
    { issues: [issue(0), { kind: 'answer', message: 'Unknown answer' }] },
    { fields: {} },
    { email: 'incomplete' },
    { studentCode: '0' },
    { review: { hold: 'later' } },
    { review: { hold: 'rescan' } },
  ]
  for (const blocker of blockers) {
    const { project } = fixture([single], blocker)
    assert.equal(check(project, 0, 'A').status, 'pending')
    assert.equal(rankProject(project).length, 0)
  }
  const { project, script } = fixture([single], { studentCode: '701' })
  project.scripts.push(sibling(script, 2, { status: 'reviewed' }))
  assert.equal(check(project, 0, 'A').status, 'pending')
  assert.equal(rankProject(project).length, 1)
})
test('Changing an answer cannot bypass a retired code or a register mismatch.', () => {
  const { project, paper } = fixture([single], { studentCode: '12' })
  project.retiredCodes = ['12']
  assert.equal(check(project, 0, 'B').status, 'pending')
  const other = fixture([single], { studentCode: '17' })
  other.project.roster = [{ code: '17', paperId: other.paper.id, fields: {}, email: '', name: 'Sample B' }]
  assert.equal(check(other.project, 0, 'A').status, 'pending')
  assert.ok(paper.fields.length)
})
test('An untouched unrelated pending page never becomes approved through comparison.', () => {
  const { project } = fixture([single], { issues: [] })
  assert.equal(check(project, 0, 'A').status, 'pending')
})
test('Do not turn a manually assigned unaligned page or a manual record into an optical comparison.', () => {
  const { project, script, paper } = fixture()
  const rows = [
    sibling(script, 1, { paperId: 'unknown' }),
    sibling(script, 2, { issues: [{ kind: 'registration', message: 'Corners missing' }] }),
    sibling(script, 3, { issues: [{ kind: 'paper', message: 'Missing strip' }] }),
    sibling(script, 4, { manual: true }),
    sibling(script, 5, { image: '' }),
    sibling(script, 6, { status: 'excluded' }),
    sibling(script, 7, { answers: [] }),
  ]
  for (const s of rows) {
    assert.equal(canCompare(s, paper), false)
    assert.throws(() => confirmResponse(project, s, 0, 'B'), /full Review/)
  }
  assert.deepEqual(byQuestion(rows, paper, 0, 'all'), { rows: [], waiting: [], eligible: 0, fullPage: 4 })
  assert.deepEqual(remainingByQuestion(rows, paper), [0])
  assert.throws(() => confirmResponse(project, script, -1, 'C'))
  assert.throws(() => confirmResponse(project, script, 1, 'C'))
  assert.throws(() => confirmResponse(project, script, 0.5, 'C'))
})
test('A pending answer on a reviewed script cannot be cleared if that paper no longer fits.', () => {
  const { paper, script } = fixture([box], { answers: ['-002'] })
  assert.ok(!matchesPaper(script, paper))
  assert.match(validateResponses(script, paper), /response to Q1/)
  assert.throws(() => approvePage(script, script, paper, ''))
  const valid = { ...script, answers: ['-2'] }
  assert.ok(matchesPaper(valid, paper))
  assert.ok(!matchesPaper(valid, { ...paper, id: 'another' }))
  assert.ok(!matchesPaper({ ...valid, answers: [] }, paper))
  assert.throws(() => approvePage(valid, { ...valid, id: 'another' }, paper, ''))
  assert.throws(() => approvePage(valid, { ...valid, manual: true }, paper, ''))
})
test('Deferring keeps checked answers and evidence, leaves other questions unresolved and blocks ranking.', () => {
  const { project, paper, script } = fixture([box, written])
  const edited = { ...script, answers: ['-2', ''], review: { checked: [0] } }
  const saved = deferPage(script, 'later', ' Ask the marker ', edited, at)
  assert.equal(saved.notes, 'Ask the marker')
  assert.equal(saved.status, 'pending')
  assert.equal(saved.review?.hold, 'later')
  assert.equal(saved.review?.changes?.[0].after, '-2')
  assert.deepEqual(saved.answers, ['-2', ''])
  assert.deepEqual(saved.issues, [issue(1), { kind: 'quality', message: holds.later }])
  const rescan = deferPage(saved, 'rescan', 'Scan again')
  assert.equal(rescan.review?.hold, 'rescan')
  assert.deepEqual(rescan.issues, [issue(1), { kind: 'quality', message: holds.rescan }])
  project.scripts = [rescan]
  assert.equal(reviewQueue(project.scripts, [paper], '', 'later').list.length, 0)
  assert.equal(reviewQueue(project.scripts, [paper], '', 'rescan').list.length, 1)
  const checked = check(project, 1, '3.5')
  assert.equal(checked.status, 'pending')
  assert.equal(rankProject(project).length, 0)
  const approved = approvePage(checked, checked, paper, 'Done', at)
  assert.deepEqual(approved.issues, [])
  assert.equal(approved.review?.hold, undefined)
  assert.deepEqual(approved.answers, ['-2', '3.5'])
  assert.equal(approved.review?.changes?.length, 2)
  assert.equal(script.review, undefined)
})
test('Deferring or excluding manual entries is reserved for Mark entry. Holds and notes respect archive limits.', () => {
  const { script } = fixture([box])
  const manual = { ...script, manual: true }
  assert.throws(() => deferPage(manual, 'later', ''))
  assert.throws(() => excludePage(manual, ''))
  assert.throws(() => deferPage({ ...script, status: 'excluded' }, 'rescan', ''))
  assert.throws(() => deferPage({ ...script, issues: Array(500).fill(issue(0)) }, 'later', ''))
  assert.throws(() => deferPage(script, 'later', '', { ...script, id: 'wrong' }))
  assert.equal(deferPage(script, 'later', 'a'.repeat(1100)).notes?.length, 1000)
})
test('Restoring an obsolete paper retains the original scan, removes scoring eligibility and requires a new assignment.', () => {
  const { paper, script } = fixture([box])
  const deferred = deferPage(script, 'later', '')
  const excluded = excludePage(deferred, 'Keep')
  assert.equal(excluded.status, 'excluded')
  assert.equal(excluded.review?.hold, undefined)
  assert.equal(
    excluded.issues.some((f) => f.message === holds.later),
    false
  )
  const restored = restorePage(excluded, paper)
  assert.equal(restored.paperId, paper.id)
  assert.equal(restored.status, 'pending')
  for (const old of [undefined, { ...paper, questions: [box, single] }, { ...paper, id: 'old' }]) {
    const result = restorePage(excluded, old)
    assert.equal(result.paperId, '')
    assert.equal(result.status, 'pending')
    assert.equal(result.image, script.image)
    assert.equal(result.issues[0].kind, 'paper')
  }
  const invalid = restorePage({ ...excluded, answers: ['C'] }, paper)
  assert.equal(invalid.paperId, '')
  assert.deepEqual(invalid.answers, ['C'])
  assert.throws(() => restorePage(script, paper))
  assert.throws(() => restorePage({ ...excluded, manual: true }, paper))
})
test('Reassignment starts comparisons with the newly scanned original on the new paper.', () => {
  const { paper, script } = fixture([single], { answers: ['C'] })
  const newPaper: Paper = { ...paper, id: 'updated' }
  const reread = { ...script, paperId: newPaper.id, answers: ['A'], rawAnswers: ['D'] }
  const saved = approvePage(script, reread, newPaper, '', at)
  assert.deepEqual(saved.review?.changes, [{ question: 0, before: 'D', after: 'A', at }])
})
test('Question review leaves positions stable as answers are saved. Non-response flags stay in the full editor.', () => {
  const { script, paper, project } = fixture([single, single])
  const other = sibling(script, 2, { issues: [issue(0), issue(0, 'Second check'), issue(1)] })
  const clean = sibling(script, 3, { status: 'ready', issues: [] })
  const field = sibling(script, 4, { issues: [{ kind: 'field', fieldId: 'name', message: 'Missing name' }] })
  project.scripts = [script, other, clean, field]
  assert.deepEqual(remainingByQuestion(project.scripts, paper), [2, 2])
  const first = check(project, 0, 'B')
  const set = byQuestion(project.scripts, paper, 0, 'flagged')
  assert.deepEqual(set.rows, [first, other])
  assert.deepEqual(set.waiting, [1])
  assert.deepEqual(remainingByQuestion(project.scripts, paper), [1, 2])
  assert.equal(byQuestion(project.scripts, paper, 0, 'all').rows.length, 4)
  assert.equal(byQuestion(project.scripts, paper, 0, 'changed').rows.length, 1)
  assert.equal(byQuestion(project.scripts, paper, 33, 'flagged').rows.length, 0)
})
test('A missing numeric check still has a stable position once it has been entered.', () => {
  const { script, paper, project } = fixture([box], { issues: [] })
  assert.deepEqual(byQuestion([script], paper, 0, 'flagged').waiting, [0])
  const result = check(project, 0, '-3')
  assert.deepEqual(byQuestion([result], paper, 0, 'flagged').waiting, [])
  assert.deepEqual(byQuestion([result], paper, 0, 'flagged').rows, [result])
  assert.equal(result.status, 'pending')
})
test('Keyboard movement skips completed cards, wraps once and stops when no other flag remains.', () => {
  assert.equal(nextPending(1, [0, 1, 5]), 5)
  assert.equal(nextPending(5, [0, 1, 5]), 0)
  assert.equal(nextPending(0, [0]), undefined)
  assert.equal(nextPending(0, []), undefined)
})
test('Queue filters count scans only once and keep optical disagreement and historical flags discoverable.', () => {
  const { script, paper } = fixture([single, box], {
    answers: ['CD', ''],
    rawAnswers: ['CD', ''],
    optical: { answers: ['D', ''], caution: [0], quality: 60, aligned: 1, resolution: 174 },
    issues: [issue(0, 'Faint mark'), issue(0, 'Multiple responses'), issue(0, 'Possible erasure'), issue(1)],
  })
  for (const key of ['disagreement', 'faint', 'multiple', 'erasure', 'answer', 'q:0'] as const)
    assert.equal(locations(script, paper).get(key), 'q:0')
  const verified = approvePage(
    script,
    { ...script, answers: ['D', '0'], review: { checked: [1] } },
    paper,
    '',
    at
  )
  assert.deepEqual(verified.optical, script.optical)
  assert.deepEqual(verified.rawAnswers, script.rawAnswers)
  const manual = sibling(script, 2, { manual: true, issues: [], image: '' })
  const scripts = [script, verified, manual]
  const pending = reviewQueue(scripts, [paper], '', 'numeric')
  assert.deepEqual(pending.list, [script])
  assert.equal(pending.focus.get(script.id), 'q:1')
  assert.equal(pending.counts.get('manual'), 1)
  const all = reviewQueue(scripts, [paper], '', 'disagreement', true)
  assert.deepEqual(all.list, [script, verified])
  assert.equal(all.counts.get('faint'), 2)
  assert.equal(all.counts.get('reviewed'), 1)
  assert.equal(all.counts.get('edited'), 1)
})
test('All scripts mode can surface excluded, empty and unusually repetitive response patterns.', () => {
  const { paper, script } = fixture(Array(14).fill(single), {
    status: 'ready',
    issues: [],
    answers: Array(14).fill('A'),
  })
  const blocked = sibling(script, 2, { status: 'excluded', answers: Array(14).fill('') })
  const all = reviewQueue([script, blocked], [paper], '', 'repeated', true)
  assert.deepEqual(all.list, [script])
  assert.equal(all.focus.get(script.id), 'q:0')
  assert.equal(all.counts.get('excluded'), 1)
  assert.equal(all.counts.get('ready'), 1)
  assert.equal(all.counts.get('empty'), 1)
})
test('Concurrent imports are retained and edits never overwrite another change to the open scan.', () => {
  const { script, project } = fixture()
  const other = sibling(script, 12)
  project.scripts.push(other)
  const next = deferPage(script, 'rescan', '')
  assert.deepEqual(replacePage(project, script, next), [next, other])
  assert.equal(project.scripts[0], script)
  assert.throws(() => replacePage(project, { ...script }, next), /changed/)
  assert.throws(() => replacePage(project, script, other), /changed/)
  assert.throws(() => replacePage({ ...project, scripts: [other] }, script, next), /changed/)
})
test('A long correction trail keeps the latest 200 saved changes and records no extra change for checking the same value.', () => {
  const { project } = fixture()
  for (let i = 0; i < 205; i++) check(project, 0, i % 2 === 0 ? 'A' : 'B')
  const first = project.scripts[0].review?.changes
  assert.equal(first?.length, 200)
  assert.deepEqual(first?.at(-1), { question: 0, before: 'B', after: 'A', at })
  assert.deepEqual(check(project, 0, 'A').review?.changes, first)
  assert.ok(reviewStateSchema.safeParse(project.scripts[0].review).success)
})
test('Archived decisions reject out-of-range indices, repeated check identifiers and malformed data.', () => {
  const change = { question: 0, before: '-999999999', after: '0', at }
  const state = {
    hold: 'rescan',
    checked: [0, 99],
    flags: [{ question: 1, message: 'Evidence' }],
    changes: [change],
  }
  assert.ok(reviewStateSchema.safeParse(state).success)
  for (const value of [
    { hold: 'permanent' },
    { checked: [0, 0] },
    { checked: [100] },
    { checked: [-1] },
    { checked: [0.5] },
    { flags: [{ question: 100, message: 'bad' }] },
    { flags: [{ question: 1, message: 'a'.repeat(1001) }] },
    { changes: [{ ...change, at: 'yesterday' }] },
    { changes: [{ ...change, after: '2.43567' }] },
    { changes: [{ ...change, before: '=SUM(A1)' }] },
    { changes: Array(201).fill(change) },
  ])
    assert.equal(reviewStateSchema.safeParse(value).success, false)
})
test('Resume pointers store only the local position, validate question and field references, and tolerate unavailable storage.', () => {
  const { project, script } = fixture([single, box])
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  })
  try {
    const input = {
      id: script.id,
      focus: 'q:1',
      grid: true,
      source: 'private',
      answer: 'A',
      name: 'Sample A',
    }
    rememberReview(project.id, input)
    assert.deepEqual(readResume(project), { id: script.id, focus: 'q:1', grid: true })
    assert.equal(readResume({ ...project, id: 'other' }), undefined)
    assert.deepEqual(JSON.parse(Array.from(data.values())[0]), { id: script.id, focus: 'q:1', grid: true })
    for (const patch of [{ manual: true }, { status: 'excluded' as const }]) {
      assert.equal(readResume({ ...project, scripts: [{ ...script, ...patch }] })?.grid, false)
    }
    rememberReview(project.id, { id: script.id, focus: 'name', grid: true })
    assert.equal(readResume(project)?.focus, 'name')
    assert.equal(readResume(project)?.grid, false)
    for (const focus of ['q:42', 'q:01', 'q:-1', 'q:null', 'other']) {
      rememberReview(project.id, { id: script.id, focus, grid: true })
      assert.equal(readResume(project)?.focus, undefined)
      assert.equal(readResume(project)?.grid, false)
    }
    rememberReview(project.id, { id: 'gone', focus: 'q:0' })
    assert.equal(readResume(project), undefined)
    const key = Array.from(data.keys())[0]
    for (const malformed of ['{', 'null', '5', '{}', 'a'.repeat(513)]) {
      data.set(key, malformed)
      assert.equal(readResume(project), undefined)
    }
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('Locked')
      },
    })
    assert.doesNotThrow(() => rememberReview(project.id, { id: script.id }))
    assert.equal(readResume(project), undefined)
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('Letter shortcuts replace a single response and toggle a sorted multiple response.', () => {
  assert.equal(toggleLetter(single, 'A', 'C'), 'C')
  assert.equal(toggleLetter(single, 'C', 'C'), '')
  assert.equal(toggleLetter(multi, 'C', 'A'), 'AC')
  assert.equal(toggleLetter(multi, 'AC', 'C'), 'A')
  assert.equal(toggleLetter(multi, 'AC', ''), '')
  assert.throws(() => toggleLetter(grid, '0', 'C'))
})
for (const [question, input, expected] of [
  [box, '-001', '-1'],
  [box, ' +007 ', '7'],
  [box, '−057', '-57'],
  [box, '-000', '0'],
  [box, '+000', '0'],
  [box, '-999', '-999'],
  [box, '999', '999'],
  [box, '', ''],
  [grid, '-009', '-9'],
  [written, '', ''],
  [written, '0', '0'],
  [written, ' .0625 ', '0.0625'],
  [written, '05.0000', '5'],
  [written, '1.0001', '1.0001'],
  [written, '4.9999', '4.9999'],
  [single, 'a', 'A'],
  [single, 'ab', 'AB'],
  [multi, 'D+b/A', 'ABD'],
] as const) {
  test('Canonical ' + question.mode + ' entry ' + JSON.stringify(input), () => {
    assert.deepEqual(parseDraft(question, 4, input), { error: '', value: expected })
  })
}
for (const [question, invalid] of [
  [box, ['-', '+', '--1', '0000', '-1000', '3.0', '7.25', '2e2', 'A', '2 0', '1,2', '−', '12+', 'Infinity']],
  [{ ...box, integerSigned: false }, ['-3', '−0', '−42']],
  [written, ['-1', '+1', '5.0001', '5.00001', '5.', '1e0', '1.0.1', '4,5', '4/5', 'NaN', '.']],
  [single, ['E', 'A,A', '11', '<B>', 'A-', 'AA', 'Q', 'a+']],
] as const)
  for (const input of invalid) {
    test('Reject invalid ' + question.mode + ' draft ' + JSON.stringify(input), () => {
      const parsed = parseDraft(question, 4, input)
      assert.equal(parsed.value, undefined)
      assert.ok(parsed.error)
      const { project, script } = fixture([question])
      assert.throws(() => confirmResponse(project, script, 0, input))
      assert.equal(script.answers[0], '')
      assert.equal(script.review, undefined)
    })
  }
for (const [question, answer, rows] of [
  [grid, '', []],
  [grid, '0', ['+', '0', '0', '0']],
  [grid, '-52', ['-', '0', '5', '2']],
  [grid, '8', ['+', '0', '0', '8']],
  [{ ...grid, integerSigned: false }, '8', ['0', '0', '8']],
  [{ ...grid, integerSigned: false }, '-8', []],
  [grid, '1000', []],
  [box, '-5', []],
  [single, 'D', []],
  [grid, '1.2', []],
] as const) {
  test(
    'Overlay symbols respect ' + question.mode + ' ' + JSON.stringify(answer) + ' as ' + rows.join(''),
    () => {
      assert.deepEqual(gridSymbols(question, answer), rows)
    }
  )
}

test('The optional key overlay hides assessment in normal or blind preview and gives a pending decision priority.', () => {
  assert.deepEqual(overlayMark(single, 'C', 4, false, false), { state: 'selected', symbol: '' })
  assert.deepEqual(overlayMark(single, 'A', 4, false, false), { state: 'selected', symbol: '' })
  assert.deepEqual(overlayMark(written, '9', 4, false, true), { state: 'uncertain', symbol: '?' })
  assert.equal(overlayMark(single, 'A', 4, true, true).state, 'uncertain')
  assert.equal(overlayMark(box, '-57', 4, false, true).state, 'correct')
  assert.equal(overlayMark(grid, '0', 4, false, true).state, 'correct')
  assert.equal(overlayMark(grid, '', 4, false, true).state, 'blank')
  assert.equal(overlayMark(written, '0', 4, false, true).state, 'wrong')
  assert.equal(overlayMark(written, '2.5', 4, false, true).state, 'partial')
  assert.equal(overlayMark({ ...multi, partial: 'subset' }, 'B', 4, false, true).state, 'partial')
  assert.equal(overlayMark({ ...single, voided: 'drop' }, '', 4, false, true).state, 'voided')
})
