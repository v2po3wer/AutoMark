import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { packProject, unpackProject } from '../src/core/archive'
import { rankProject } from '../src/core/scoring'
import type { Project, Question, RosterEntry, Script } from '../src/core/types'
import { createProject, customPreset, newPaper, newQuestion } from '../src/data/presets'
import { checkPaper, eligible, wrongChoice } from '../src/similarity/check'
import { verificationAdvice } from '../src/verification/advice'
import { attendanceCsv } from '../src/verification/AttendancePanel'
import { sampleCsv } from '../src/verification/Sampling'
import {
  applyAttendance,
  attendanceFor,
  attendanceReport,
  attendanceSignals,
  previewAttendance,
  recordAttendance,
} from '../src/verification/attendance'
import { checklistStatus, eventChecklist, signOff } from '../src/verification/checklist'
import { tasks, verificationSchema } from '../src/verification/model'
import { verificationPdf } from '../src/verification/report'
import {
  autoPool,
  closeSample,
  drawSample,
  resolveBlind,
  sampleProgress,
  submitBlind,
} from '../src/verification/sample'
import { verificationCsv, verificationSummary } from '../src/verification/summary'

const at = '2026-03-04T09:00:00.000Z'
const later = '2026-03-04T09:10:00.000Z'
const after = '2026-03-04T09:11:00.000Z'
const integer: Question = {
  ...newQuestion(),
  mode: 'integer',
  correct: '-91',
  integerSigned: true,
  integerGrid: true,
}
const written: Question = { ...newQuestion(), mode: 'written', correct: '', right: 5 }
const multiselect: Question = { ...newQuestion(), mode: 'all', correct: 'AC' }
const jpeg = 'data:image/jpeg;base64,/9j/2Q=='

function make(n: number, questions = [newQuestion(), multiselect, integer]) {
  const p = createProject(customPreset(), 'Fictional event')
  const paper = p.preset.papers[0]
  paper.questions = questions.map((q) => ({ ...q }))
  for (let index = 1; index <= n; index++) {
    const person: RosterEntry = {
      code: String(index),
      name: 'Candidate ' + index,
      email: '',
      fields: {},
      paperId: paper.id,
    }
    const script: Script = {
      id: 's' + index,
      fields: { name: person.name },
      email: '',
      studentCode: person.code,
      answers: questions.map((q) => q.correct),
      issues: [],
      image: jpeg,
      batchId: 'batch',
      page: index,
      source: 'scanner',
      paperId: paper.id,
      status: 'ready',
    }
    p.roster.push(person)
    p.scripts.push(script)
  }
  return p
}
function manual(s: Script, absent = false): Script {
  return {
    ...s,
    manual: true,
    absent,
    image: '',
    status: absent ? 'excluded' : 'reviewed',
    answers: absent ? s.answers.map(() => '') : [...s.answers],
  }
}
function draw(p: Project) {
  p.verification = drawSample(p, 100, undefined, at, () => 0)
  return p.verification.active!.id
}

test('Only a pupil code on its assigned paper establishes attendance, even for repeated names', () => {
  const p = make(6)
  p.preset.papers.push(newPaper(2))
  p.roster[0].name = p.roster[1].name
  p.scripts[0].studentCode = ''
  p.scripts[1].paperId = p.preset.papers[1].id
  p.scripts[2].status = 'excluded'
  p.scripts[3].status = 'pending'
  p.scripts[4] = manual(p.scripts[4])
  p.scripts.push({ ...p.scripts[4], id: 'duplicate' })
  p.scripts[5] = manual(p.scripts[5], true)
  p.verification = recordAttendance(p, [p.roster[0]], 'present', at)
  p.verification = recordAttendance(p, [p.roster[2]], 'absent', later)
  const report = attendanceReport(p)
  assert.deepEqual(
    report.entries.map((r) => r.state),
    ['missing', 'missing', 'absent', 'pending', 'duplicate', 'absent']
  )
  assert.deepEqual(
    report.outstanding.map((s) => s.id),
    ['s1', 's2']
  )
  assert.deepEqual([report.received, report.absent, report.missing, report.duplicates], [2, 2, 2, 1])
  assert.deepEqual(
    [...attendanceFor(p)],
    [
      ['1', 'present'],
      ['3', 'absent'],
      ['6', 'absent'],
    ]
  )
  assert.equal(report.entries[2].at, later)
  assert.equal(verificationAdvice(p).block, '')
  assert.equal(verificationAdvice(p).tab, 'attendance')
})

test('Attendance conflicts reopen confirmation without altering marks, including manual absences off the register', () => {
  const p = make(2)
  const before = structuredClone(p.scripts)
  p.verification = recordAttendance(p, [p.roster[0]], 'absent', at)
  assert.equal(verificationAdvice(p).tab, 'attendance')
  assert.match(verificationAdvice(p).block, /conflicting attendance/i)
  assert.deepEqual(p.scripts, before)
  p.confirmed = true
  assert.equal(unpackProject(packProject(p)).confirmed, false)
  p.verification = recordAttendance(p, [p.roster[0]], 'clear', later)
  assert.equal(verificationAdvice(p).block, '')
  p.scripts[0] = manual(p.scripts[0], true)
  p.verification = recordAttendance(p, [p.roster[0]], 'present', after)
  assert.equal(attendanceReport(p).conflicts, 1)
  assert.equal(attendanceFor(p).get('1'), 'absent')
  p.verification = recordAttendance(p, [p.roster[0]], 'clear', later)
  p.roster.shift()
  const offRoll = attendanceReport(p)
  assert.equal(offRoll.otherAbsences.length, 1)
  assert.equal(offRoll.absent, 0)
  assert.equal(verificationAdvice(p).block, '')
  p.scripts.push({ ...before[0], id: 'later' })
  assert.equal(attendanceReport(p).orphanConflicts[0].id, 's1')
  assert.equal(attendanceReport(p).conflicts, 1)
  assert.match(verificationAdvice(p).block, /attendance/)
})

test('Code reuse and reassignment invalidate an earlier absence while canonical Unicode spelling is stable', () => {
  const p = make(1)
  p.scripts = []
  const person = { ...p.roster[0], name: 'Zoë' }
  p.roster = [person]
  p.verification = recordAttendance(p, [person], 'absent', at)
  p.roster = [{ ...person, name: 'Zoe\u0308' }]
  assert.equal(attendanceReport(p).absent, 1)
  for (const replacement of [
    { ...person, paperId: 'other' },
    { ...person, name: 'Another pupil' },
  ]) {
    p.roster = [replacement]
    assert.equal(attendanceFor(p).size, 0)
    assert.equal(attendanceReport(p).entries[0].state, 'stale')
    assert.throws(() => recordAttendance(p, [person], 'present', later), /register has changed/)
  }
  p.verification = recordAttendance(p, p.roster, 'clear', later)
  assert.equal(attendanceReport(p).entries[0].state, 'missing')
})

test('The random draw excludes edited, manual, duplicate and unresolved pages and respects paper scope', () => {
  const p = make(13)
  const [a, b, c, d, e, f, g, h, i, j, k, l, m] = p.scripts
  a.status = 'pending'
  b.status = 'reviewed'
  c.status = 'excluded'
  Object.assign(d, manual(d))
  e.issues = [{ kind: 'quality', message: 'Check' }]
  f.rawAnswers = ['B', 'AC', '-91']
  g.fingerprint = h.fingerprint = 'same'
  i.studentCode = j.studentCode
  k.image = ''
  const paper = newPaper(2)
  paper.questions = p.preset.papers[0].questions
  p.preset.papers.push(paper)
  m.paperId = paper.id
  assert.deepEqual(autoPool(p).scripts, [l, m])
  assert.deepEqual(autoPool(p, paper.id).scripts, [m])
  for (const pct of [0, 101, 1.5, NaN, Infinity])
    assert.throws(() => drawSample(p, pct, undefined, at), /percentage/)
  assert.throws(() => drawSample(p, 5, 'unknown', at), /No automatically/)
  p.verification = drawSample(p, 5, paper.id, at)
  assert.equal(p.verification.active?.draws[0].scriptId, m.id)
  assert.equal(p.verification.active?.paperCode, paper.code)
  assert.throws(() => drawSample(p, 5, paper.id, at), /Close/)
})

test('Sampling rounds up without replacement and saves only the blind draw before transcription', () => {
  const p = make(101)
  const order = p.scripts.map((s) => s.id)
  for (const pct of [1, 5, 50, 100]) {
    const sample = drawSample(p, pct, undefined, at, () => 0.999999).active!
    const scripts = sample.draws.map((d) => d.scriptId)
    assert.equal(new Set(scripts).size, Math.ceil(pct * 1.01))
    assert.equal(scripts[0], 's101')
    assert.deepEqual(Object.keys(sample.draws[0]).sort(), ['scriptId', 'stamp'])
    assert.doesNotMatch(JSON.stringify(sample), /Candidate|data:image|answers|correct/)
    assert.deepEqual(
      p.scripts.map((s) => s.id),
      order
    )
  }
})

test('Blind entry honours integers, multiple selections and explicit blanks while omitting manual and cancelled questions', () => {
  const p = make(1, [
    integer,
    multiselect,
    written,
    { ...integer, integerGrid: false },
    { ...newQuestion(), voided: 'drop' },
    newQuestion(),
  ])
  p.scripts[0].answers = ['0', 'AC', '3', '17', 'A', '']
  const id = draw(p)
  assert.deepEqual(sampleProgress(p)!.rows[0].item?.questions, [0, 1, 5])
  for (const invalid of [undefined, '-0', '00', '1234', '1.1', '1e2', 'C']) {
    assert.throws(() => submitBlind(p, id, 's1', [invalid, 'AC', , , , ''], later), /question 1/)
  }
  assert.throws(() => submitBlind(p, id, 's1', ['0', 'AC'], later), /question 6/)
  assert.throws(() => submitBlind(p, id, 's1', ['0', 'CA', , , , ''], later), /question 2/)
  const answers = [...p.scripts[0].answers]
  p.verification = submitBlind(p, id, 's1', ['0', 'AC', , , , ''], later)
  assert.deepEqual(sampleProgress(p)!.rows[0].draw.receipt, { count: 3, at: later, differences: [] })
  assert.deepEqual(p.scripts[0].answers, answers)
  assert.equal(sampleProgress(p)!.rows[0].status, 'agreed')
  assert.throws(() => submitBlind(p, id, 's1', answers, after), /changed/)
  assert.equal(autoPool(make(1, [written])).scripts.length, 0)
})

test('A mismatch and an unclear response require a saved review and explicit decision before confirmation', () => {
  let p = make(1)
  const id = draw(p)
  const original = structuredClone(p.scripts)
  p.verification = submitBlind(p, id, 's1', ['B', null, '-91'], later)
  assert.deepEqual(p.scripts, original)
  const progress = sampleProgress(p)!
  assert.deepEqual(
    [progress.responses, progress.mismatchCount, progress.unclearCount, progress.discrepancyScripts],
    [3, 1, 1, 1]
  )
  assert.deepEqual(progress.rows[0].draw.receipt?.differences, [
    { index: 0, read: 'A', blind: 'B' },
    { index: 1, read: 'AC', blind: null },
  ])
  assert.equal(verificationAdvice(p).tab, 'sample')
  assert.match(verificationAdvice(p).block, /discrepancy/)
  assert.throws(() => closeSample(p, id, after), /differences/)
  assert.throws(() => resolveBlind(p, id, 's1', progress.rows[0].stamp, after), /Review/)
  p.confirmed = true
  p = unpackProject(packProject(p))
  assert.equal(p.confirmed, false)
  p.scripts[0].status = 'reviewed'
  const prior = sampleProgress(p)!.open[0]
  assert.equal(prior.status, 'confirm')
  p.scripts[0].answers[0] = 'B'
  assert.throws(() => resolveBlind(p, id, 's1', prior.stamp, after), /Review/)
  p.verification = resolveBlind(p, id, 's1', sampleProgress(p)!.open[0].stamp, after)
  assert.equal(verificationAdvice(p).block, '')
  assert.equal(sampleProgress(p)?.changed, false)
  p.confirmed = true
  p = unpackProject(packProject(p))
  assert.equal(p.confirmed, true)
  assert.equal(sampleProgress(p)?.rows[0].status, 'resolved')
  p.scripts[0].answers[1] = 'A'
  assert.equal(sampleProgress(p)?.rows[0].status, 'confirm')
  p.scripts[0].answers[1] = 'AC'
  p.verification = closeSample(p, id, after)
  const record = unpackProject(packProject(p)).verification!.history![0]
  assert.deepEqual(
    [
      record.started,
      record.closed,
      record.checked,
      record.differences,
      record.mismatchCount,
      record.unclearCount,
    ],
    [at, after, 1, 1, 1, 1]
  )
  assert.doesNotMatch(JSON.stringify(record), /Candidate|scriptId|blind|answer/)
})

test('A stale draw cannot be submitted against an edited or replacement script', () => {
  const p = make(2)
  const id = draw(p)
  const answers = p.scripts[0].answers
  assert.throws(() => submitBlind(p, 'wrong-sample', 's1', answers, later), /changed/)
  p.preset.papers[0].questions[0].correct = 'D'
  assert.equal(sampleProgress(p)?.waiting.length, 2)
  const original = p.scripts[0]
  for (const patch of [
    { image: 'replacement' },
    { studentCode: '17' },
    { answers: ['B', 'AC', '-91'] },
    { status: 'reviewed' as const },
  ]) {
    p.scripts[0] = { ...original, ...patch }
    assert.equal(sampleProgress(p)?.rows[0].status, 'outdated')
    assert.throws(() => submitBlind(p, id, 's1', answers, later), /changed/)
  }
  p.scripts[0] = original
  p.preset.papers[0].questions[2].integerDigits = 4
  assert.equal(sampleProgress(p)?.waiting.length, 0)
  p.preset.papers[0].questions[2].integerDigits = undefined
  p.scripts.push({ ...original, id: 'late', studentCode: '3' })
  p.roster.push({ ...p.roster[0], code: '3', name: 'Late arrival' })
  assert.equal(sampleProgress(p)?.changed, true)
  assert.equal(sampleProgress(p)?.waiting.length, 2)
  assert.equal(verificationAdvice(p).block, '')
  assert.match(verificationAdvice(p).warn, /unfinished/)
  p.scripts.shift()
  assert.equal(sampleProgress(p)?.rows[0].status, 'removed')
  p.verification = closeSample(p, id, after)
  const record = p.verification.history![0]
  assert.deepEqual([record.checked, record.retired, record.changed], [0, 1, true])
})

test('Saved sample data rejects invalid stamps, repeated scripts, unsupported answer formats and impossible counts', () => {
  const p = make(2)
  const id = draw(p)
  p.verification = submitBlind(p, id, 's1', ['B', 'AC', '-91'], later)
  const active = p.verification.active!
  const [completed, pending] = active.draws
  const difference = completed.receipt!.differences[0]
  assert.equal(verificationSchema.safeParse(p.verification).success, true)
  assert.equal(
    verificationSchema.safeParse({ attendance: { '01': { at, status: 'absent', stamp: completed.stamp } } })
      .success,
    false
  )
  for (const draws of [
    [completed, completed],
    [completed],
    [completed, { ...pending, stamp: 'invalid' }],
    [completed, { ...pending, resolved: { at, stamp: pending.stamp } }],
    [completed, { ...pending, image: jpeg }],
    ...[
      { ...difference, index: 100 },
      { ...difference, blind: 'AA' },
      { ...difference, read: 'B' },
      { ...difference, read: '-000' },
    ].map((d) => [{ ...completed, receipt: { ...completed.receipt, differences: [d] } }, pending]),
    [{ ...completed, receipt: { ...completed.receipt, differences: [difference, difference] } }, pending],
  ])
    assert.equal(verificationSchema.safeParse({ active: { ...active, draws } }).success, false)
  p.scripts[0].status = 'excluded'
  p.verification = closeSample(p, id, after)
  const record = p.verification.history![0]
  for (const patch of [
    { retired: 3 },
    { responses: 300 },
    { unclearCount: 500 },
    { checked: 3 },
    { differences: 2 },
  ]) {
    assert.equal(verificationSchema.safeParse({ history: [{ ...record, ...patch }] }).success, false)
  }
})

test('Event sign-offs survive archive parsing, reopen individually and detect changed inputs', () => {
  let p = make(2)
  for (const item of tasks) p.verification = signOff(p, item, at)
  p = unpackProject(packProject(p))
  assert.deepEqual(
    eventChecklist(p).filter((item) => item.state !== 'done'),
    []
  )
  p.verification = signOff(p, 'backup', later)
  assert.equal(eventChecklist(p).find((item) => item.key === 'backup')?.state, 'open')
  p.preset.papers[0].questions[0].right = 5
  assert.equal(checklistStatus(p, 'key'), 'changed')
  assert.equal(checklistStatus(p, 'scanner'), 'done')
  p.verification = signOff(p, 'key', later)
  assert.equal(checklistStatus(p, 'key'), 'done')
  p.preset.papers[0].code = 'X1'
  assert.equal(checklistStatus(p, 'scanner'), 'changed')
  p.setup = { date: '2026-05-03', papers: {} }
  const changed = eventChecklist(p)
    .filter((v) => v.state === 'changed')
    .map((v) => v.key)
  assert.deepEqual(changed, ['sheets', 'scanner', 'register', 'collection', 'awards', 'documents'])
})

test('Staff counts separate manual marks, exclusions, absences, flags, reserved email recipients and shortfalls', () => {
  const p = make(5)
  const id = p.preset.papers[0].id
  p.expectedScripts = { [id]: 6 }
  p.scripts[1] = manual(p.scripts[1])
  p.scripts[2] = manual(p.scripts[2], true)
  p.scripts[3].status = 'pending'
  p.scripts[3].issues = [
    { kind: 'quality', message: 'Check' },
    { kind: 'quality', message: 'Second flag' },
  ]
  p.scripts[4].status = 'excluded'
  p.scripts[0].fields.name = '=private'
  p.communications = { exclusions: [{ script: 's1' }], jobs: [] }
  p.preset.papers[0].code = '=F5'
  const r = verificationSummary(p, rankProject(p))
  const row = r.papers[0]
  assert.deepEqual(
    [row.scans, row.manual, row.scored, row.pending, row.excluded, row.absent, row.linked, row.missing],
    [2, 1, 2, 1, 2, 1, 3, 1]
  )
  assert.equal(row.balance, '3 short')
  assert.deepEqual(r.issues, [['quality', 1]])
  assert.deepEqual([r.distribution.excluded, r.distribution.missing], [1, 1])
  assert.ok(r.blockers.some((s) => s.includes('script to review')))
  const counts = new TextDecoder().decode(verificationCsv(r))
  assert.doesNotMatch(counts, /Candidate|private|scanner/)
  assert.match(counts, /'=F5,6,2,1,3,2,1,2,5,3,1,1,3 short/)
})

test('Staff report stays on A4 and paginates all 100 paper totals', async () => {
  const p = make(3)
  p.verification = signOff(p, 'register', at)
  for (const total of [1, 5, 6, 100]) {
    while (p.preset.papers.length < total) p.preset.papers.push(newPaper(p.preset.papers.length + 1))
    const bytes = await verificationPdf(p, verificationSummary(p, rankProject(p)), later)
    const doc = await PDFDocument.load(bytes)
    assert.equal(doc.getPageCount(), total <= 5 ? 1 : 1 + Math.ceil(total / 27))
    assert.match(doc.getTitle()!, /Fictional event/)
    for (const page of doc.getPages()) {
      assert.ok(Math.abs(page.getWidth() - 595) < 1)
      assert.ok(Math.abs(page.getHeight() - 842) < 1)
    }
  }
})

test('Similarity compares exact signed integers and excludes written scores, blanks and malformed numbers', () => {
  for (const value of ['', '+12', '-91', '1.0', '1e2', '012', '-0', '-1234'])
    assert.equal(wrongChoice(integer, 4, value), '')
  for (const value of ['121', '112', '-121', '0']) assert.equal(wrongChoice(integer, 4, value), value)
  assert.equal(eligible(written), false)
  const answers = [
    ['112', '2'],
    ['121', '2'],
    ['-121', '2'],
    ['121', '2'],
    ['0', '2'],
  ]
  const r = checkPaper({
    questions: [integer, written],
    options: 4,
    answers,
    rarity: 100,
    minimum: 1,
    comparisons: 10,
  })
  assert.deepEqual(r.frequencies, [{ '112': 1, '121': 2, '-121': 1, '0': 1 }, {}])
  assert.deepEqual(
    r.pairs.map(({ a, b, matches }) => [a, b, matches]),
    [[1, 3, 1]]
  )
})

test('Pasted attendance is previewed against the register as a complete list and never treats omitted codes as absent', () => {
  const p = make(6)
  p.scripts = p.scripts.slice(0, 1)
  p.roster[5].paperId = 'another'
  p.verification = recordAttendance(p, [p.roster[4]], 'present', at)
  const paper = p.preset.papers[0].id
  const report = attendanceReport(p)
  const invalid = '1 2 2 03 5 6 999 invalid'
  const blocked = previewAttendance(report, invalid, 'absent', paper)
  assert.deepEqual(
    blocked.issues.map((i) => i.position),
    [1, 3, 4, 5, 6, 7, 8]
  )
  assert.throws(() => applyAttendance(p, invalid, blocked, later), /checking/)
  assert.deepEqual([...attendanceFor(p)], [['5', 'present']])
  const raw = '2, 3\r\n4'
  const plan = previewAttendance(report, raw, 'absent', paper)
  assert.equal(plan.people.length, 3)
  assert.equal(plan.issues.length, 0)
  assert.throws(() => applyAttendance(p, '2, 3', plan, later), /checking/)
  p.verification = applyAttendance(p, raw, plan, later)
  assert.deepEqual(
    [...attendanceFor(p)],
    [
      ['2', 'absent'],
      ['3', 'absent'],
      ['4', 'absent'],
      ['5', 'present'],
    ]
  )
  assert.equal(previewAttendance(attendanceReport(p), raw, 'absent', paper).unchanged, 3)
  assert.throws(() => previewAttendance(report, '  ', 'present'), /codes/)
})

test('A late scan or a replacement pupil cancels an earlier paste preview', () => {
  const p = make(2)
  const script = p.scripts.pop()!
  const preview = previewAttendance(attendanceReport(p), '2', 'absent')
  p.scripts.push(script)
  assert.throws(() => applyAttendance(p, '2', preview, later), /checking/)
  p.scripts.pop()
  p.roster[1].name = 'Replacement'
  assert.throws(() => applyAttendance(p, '2', preview, later), /checking/)
  assert.equal(attendanceFor(p).size, 0)
})

test('Confirmation counts agree with the detailed register for repeated, anonymous, excluded and missing scripts', () => {
  const p = make(7)
  p.scripts[1].studentCode = ''
  p.scripts[2].status = 'excluded'
  p.scripts[3].studentCode = '1'
  p.scripts[4].paperId = 'different'
  p.scripts[5].status = 'pending'
  for (const status of [undefined, 'absent', 'present'] as const) {
    if (status) p.verification = recordAttendance(p, [p.roster[6]], status, at)
    const { missing, conflicts, stale, outstanding } = attendanceReport(p)
    assert.deepEqual(attendanceSignals(p), { missing, conflicts, stale, unmatched: outstanding.length })
  }
})

test('Paper counts reconcile unassigned pending and withdrawn pages without attaching either to a paper', () => {
  const p = make(3)
  p.scripts[1] = { ...p.scripts[1], paperId: '', status: 'pending' }
  p.scripts[2] = { ...p.scripts[2], paperId: '', status: 'excluded' }
  const summary = verificationSummary(p, rankProject(p))
  assert.equal(summary.papers[0].received, 1)
  assert.deepEqual(summary.unassigned, { scans: 1, manual: 0, excluded: 1 })
  assert.match(new TextDecoder().decode(verificationCsv(summary)), /Unassigned,,1,0,1,0,1,1,,,,,Assign paper/)
})

test('The private attendance export quotes formula prefixes and the blind-check export contains no identifier or response', () => {
  const p = make(1)
  p.preset.papers[0].code = '@CODE'
  p.roster[0].name = '=Confidential'
  p.scripts[0].id = 'private-id'
  const id = draw(p)
  p.verification = submitBlind(p, id, 'private-id', ['B', 'AC', '-61'], later)
  const decoder = new TextDecoder()
  const attendance = decoder.decode(attendanceCsv(p, attendanceReport(p).entries))
  assert.match(attendance, /'@CODE,1,'=Confidential/)
  const sample = decoder.decode(sampleCsv(sampleProgress(p)!))
  assert.match(sample, /'@CODE,1,/)
  assert.match(sample, /Check scan,3,2,0/)
  assert.doesNotMatch(sample, /private-id|Confidential|-61|-91|scanner/)
})
