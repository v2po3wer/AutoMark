import test from 'node:test'
import assert from 'node:assert/strict'
import type { Issue, Paper, Script } from '../src/core/types'
import {
  checkLabel,
  issueKey,
  locations,
  prioritiseIssues,
  reviewQueue,
  unassigned,
} from '../src/review/queue'

function paper(id: string): Paper {
  return {
    id,
    code: id,
    title: 'Example',
    year: '',
    options: 4,
    instructions: '',
    fields: [
      { id: 'pupil', label: 'Name', role: 'name', kind: 'text', required: true, options: [] },
      { id: 'group', label: 'Group', role: 'other', kind: 'choice', required: true, options: ['A', 'B'] },
      { id: 'contact', label: 'Email', role: 'email', kind: 'text', required: false, options: [] },
    ],
    questions: Array.from({ length: 12 }, () => ({
      mode: 'one',
      correct: 'A',
      right: 1,
      wrong: 0,
      blank: 0,
    })),
  }
}

function script(id: string, paperId: string, issues: Issue[], patch: Partial<Script> = {}): Script {
  return {
    id,
    paperId,
    issues,
    source: 'Practice.pdf',
    page: 1,
    image: '',
    answers: Array(12).fill('A'),
    fields: { pupil: 'Test Pupil', group: 'A' },
    studentCode: '',
    email: '',
    status: 'pending',
    batchId: 'test',
    ...patch,
  }
}

const answer = (question: number): Issue => ({ kind: 'answer', question, message: 'Ambiguous answer' })
const papers = [paper('one'), paper('two')]

test('counts distinct pending scripts per issue and per question, preserving input order and original data', () => {
  const flags = [answer(10), answer(1), answer(1), { kind: 'duplicate', message: 'Check duplicate' } as Issue]
  const scripts = [
    script('a', 'one', flags),
    script('b', 'two', [answer(1)]),
    script('c', 'one', [answer(5)]),
  ]
  for (const status of ['ready', 'reviewed', 'excluded'] as const)
    scripts.push(script(status, 'one', flags, { status }))
  const prior = structuredClone(scripts)
  const list = reviewQueue(scripts, papers, '', 'answer')
  assert.deepEqual(
    list.list.map((s) => s.id),
    ['a', 'b', 'c']
  )
  assert.equal(list.counts.get('answer'), 3)
  assert.equal(list.counts.get('duplicate'), 1)
  assert.equal(list.counts.get('q:1'), 2)
  assert.deepEqual(list.questions, ['q:1', 'q:5', 'q:10'])
  assert.equal(checkLabel('q:10'), 'Question 11')
  assert.equal(list.focus.get('a'), 'q:10')
  const target = reviewQueue(scripts, papers, 'one', 'q:1')
  assert.deepEqual(target.list, [scripts[0]])
  assert.equal(target.focus.get('a'), 'q:1')
  assert.equal(target.counts.get('answer'), 2)
  assert.equal(target.paperCounts.get('two'), 1)
  assert.deepEqual(scripts, prior)
})

test('custom fields classify name, choice and contact checks by their role and focus the correct strip', () => {
  const person = script('a', 'one', [
    { kind: 'identity', fieldId: 'pupil', message: 'Please verify' },
    { kind: 'field', fieldId: 'pupil', message: 'Please verify' },
    { kind: 'field', fieldId: 'group', message: 'Unclear choice' },
    { kind: 'identity', fieldId: 'contact', message: 'Check address' },
  ])
  const checks = locations(person, papers[0])
  assert.equal(checks.get('name'), 'pupil')
  assert.equal(checks.get('choice'), 'group')
  assert.equal(checks.get('details'), 'contact')
  assert.equal(checks.size, 3)
  const restored = script('b', 'one', [], { fields: { pupil: ' ', group: 'unknown' } })
  const missing = locations(restored, papers[0])
  assert.equal(missing.get('name'), 'pupil')
  assert.equal(missing.get('choice'), 'group')
  assert.equal(issueKey({ kind: 'field', fieldId: 'pupil', message: '' }), 'pupil')
  assert.equal(issueKey(answer(0)), 'q:0')
})

test('unassigned scans, blank restored scripts, quality and registration issues stay discoverable', () => {
  const scripts = [
    script('a', '', [{ kind: 'registration', message: 'Corners' }]),
    script('b', 'missing', [{ kind: 'paper', message: 'Check the paper' }]),
    script('c', 'one', []),
    script('d', 'two', [{ kind: 'quality', message: 'Low resolution' }]),
  ]
  const all = reviewQueue(scripts, papers, '', 'all')
  assert.deepEqual(all.list, scripts)
  assert.equal(all.counts.get('other'), 1)
  assert.equal(all.counts.get('quality'), 1)
  assert.equal(all.paperCounts.get(unassigned), 2)
  assert.deepEqual(reviewQueue(scripts, papers, unassigned, 'registration').list, [scripts[0]])
  assert.deepEqual(reviewQueue(scripts, papers, unassigned, 'paper').list, [scripts[1]])
  assert.deepEqual(reviewQueue(scripts, papers, 'one', 'quality').list, [])
})

test('empty groups and invalid question references do not offer invalid mark targets', () => {
  const script1 = script('a', 'one', [answer(99)])
  const invalid = reviewQueue([script1], papers, '', 'answer')
  assert.deepEqual(invalid.list, [script1])
  assert.equal(invalid.focus.size, 0)
  assert.deepEqual(invalid.questions, [])
  const done = reviewQueue([{ ...script1, status: 'reviewed' }], papers, '', 'answer')
  assert.equal(done.list.length, 0)
  assert.equal(done.counts.size, 0)
  assert.equal(done.paperCounts.size, 0)
})

test('the chosen issue is visible first without overwriting flags or their original order', () => {
  const flags: Issue[] = [answer(1), answer(4), { kind: 'duplicate', message: 'Compare pages' }]
  const before = structuredClone(flags)
  assert.deepEqual(prioritiseIssues(flags, 'duplicate'), [before[2], before[0], before[1]])
  assert.deepEqual(prioritiseIssues(flags, 'q:4', 'q:4'), [before[1], before[0], before[2]])
  assert.deepEqual(prioritiseIssues(flags, 'all'), before)
  assert.deepEqual(flags, before)
})
