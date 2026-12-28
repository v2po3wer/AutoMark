import { test } from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { customPreset, newPaper, newQuestion, rankRule, createProject } from '../src/data/presets'
import { rankProject, standardScoring } from '../src/core/scoring'
import { checkPreset, packProject, unpackProject } from '../src/core/archive'
import { houseSettings } from '../src/houses/standings'
import { paperTag } from '../src/scan/routing'
import { sheetConflict } from '../src/sheets/issue'
import type { Script } from '../src/core/types'
import { compareRows, compareTrial, initialTrial, trialError } from '../src/analysis/scoreTrial'
import { editSchema, editsSchema, scenariosSchema, type Edit, type Scenario } from '../src/scenarios/model'
import {
  changeQuestion,
  changeScoring,
  changeThreshold,
  changeTies,
  editSummary,
  questionValues,
  removePenalties,
  ruleLabels,
  saveProposal,
  scenarioState,
  targetState,
  trialPreset,
  upsertEdits,
} from '../src/scenarios/rules'
import {
  compareScenario,
  groupCSV,
  groupImpact,
  houseImpact,
  houseImpactCSV,
  membership,
  membershipCSV,
  paperSummary,
  pupilCSV,
  recipientRows,
  rulesCSV,
  summaryCSV,
  summaryLine,
} from '../src/scenarios/calculations'
import { applyReviewed, prepareApply } from '../src/scenarios/apply'

// Two papers use the same house label with different field IDs. Deliberately
// repeated pupil names and a duplicate award label exercise stable identity.
function example() {
  const base = customPreset()
  const paper = base.papers[0],
    other = newPaper(2)
  base.papers.push(other)
  for (const p of base.papers) {
    p.fields.push({
      kind: 'text',
      role: 'other',
      label: 'House',
      id: 'house' + p.code,
      required: false,
      options: [],
    })
    p.questions = [
      { ...newQuestion(), right: 2, wrong: -1 },
      {
        ...newQuestion(),
        mode: 'integer',
        integerSigned: true,
        integerDigits: 3,
        correct: '-24',
        right: 3,
        wrong: -1,
        blank: -0.5,
      },
      { ...newQuestion(), mode: 'written', right: 5, correct: '' },
      { ...newQuestion(), mode: 'all', correct: 'AC', right: 2, partial: 'subset' },
    ]
  }
  const top = rankRule('a1', 'Excellent', 1, 1, '#123456')
  const next = rankRule('a2', 'Excellent', 1, 2, '#345678')
  const final = rankRule('r1', 'Final', 1, 1, '#123456')
  const invitation = {
    ...rankRule('r2', 'Workshop', 0, null, '#345678'),
    by: 'score' as const,
    paperIds: [paper.id],
  }
  base.awards = [top, next]
  base.rounds = [final, invitation]
  const project = createProject(base)
  function mark(
    n: number,
    answers: string[],
    house: string,
    status: Script['status'] = 'reviewed',
    p = paper
  ): Script {
    return {
      id: 's' + n,
      batchId: 'manual',
      source: 'Manual',
      manual: true,
      image: '',
      page: n,
      status,
      paperId: p.id,
      studentCode: String(n),
      email: '',
      issues: [],
      answers,
      fields: { name: 'Fictional candidate', ['house' + p.code]: house },
    }
  }
  project.scripts = [
    mark(1, ['A', '-24', '3', 'A'], 'Red'), // 9
    mark(2, ['A', '15', '5', 'AC'], 'Blue'), // 8
    mark(3, ['B', '15', '1.125', ''], ' red '), // -0.875
    mark(4, ['B', '', '0', 'D'], 'Blue'), // -1.5
    mark(5, ['A', '-24', '5', 'AC'], 'Blue', 'pending'),
    mark(6, ['A', '-24', '5', 'AC'], 'Red', 'excluded'),
    mark(7, ['A', '-24', '5', 'AC'], 'Blue', 'reviewed', other),
  ]
  const key = changeQuestion(paper, 1, { ...questionValues(paper.questions[1]), correct: '+015' })
  const finalLimit = changeThreshold('rounds', final, { min: 1, max: 2 })
  return { project, base, paper, other, top, next, final, invitation, key, finalLimit }
}
const saved = (edits: Edit[], name = 'Proposed key', id = 'test'): Scenario => ({
  id,
  name,
  edits,
  updated: '2026-01-01T01:01:01.000Z',
})
const csv = (bytes: Uint8Array) => Papa.parse<string[]>(new TextDecoder().decode(bytes)).data
const ruleCounts = (items: ReturnType<typeof membership>) =>
  items.map(({ rule, before, after, gained, lost }) => [rule.id, before, after, gained, lost])

test('Proposed rule changes score all active scripts by ID, preserving manual data and project state', () => {
  const { project, base, paper, other, key, finalLimit } = example()
  const before = structuredClone(project)
  const sim = compareScenario(project, [key, finalLimit])
  assert.deepEqual(project, before)
  assert.deepEqual(
    [
      sim.scripts,
      sim.unscored,
      sim.changed,
      sim.higher,
      sim.lower,
      sim.up,
      sim.down,
      sim.awards,
      sim.invitations,
    ],
    [5, 2, 3, 2, 1, 1, 1, 2, 2]
  )
  assert.deepEqual(
    sim.rows.map((r) => [r.before.script.id, r.before.score, r.after.score, r.before.rank, r.after.rank]),
    [
      ['s1', 9, 5, 1, 2],
      ['s2', 8, 12, 2, 1],
      ['s3', -0.875, 3.125, 3, 3],
      ['s4', -1.5, -1.5, 4, 4],
      ['s7', 12, 12, 1, 1],
    ]
  )
  assert.equal(sim.preset.papers[0].questions[1].correct, '15')
  assert.equal(sim.preset.papers[0].questions[1].mode, 'integer')
  assert.deepEqual(sim.after, rankProject({ preset: checkPreset(sim.preset), scripts: project.scripts }))
  assert.equal(sim.rows[0].after.script, project.scripts[0])
  assert.equal(sim.rows[0].after.certificate?.id, 'a2')
  assert.deepEqual(ruleCounts(membership(base, sim.preset, sim.rows, paper.id)), [
    ['a1', 1, 1, 1, 1],
    ['a2', 1, 1, 1, 1],
    ['r1', 1, 2, 1, 0],
    ['r2', 2, 3, 1, 0],
  ])
  assert.deepEqual(ruleCounts(membership(base, sim.preset, sim.rows, other.id)), [
    ['a1', 1, 1, 0, 0],
    ['a2', 0, 0, 0, 0],
    ['r1', 1, 1, 0, 0],
  ])
  assert.throws(() => compareRows(sim.before, sim.after.slice(1)), /cohort/)
  assert.throws(() => compareRows(sim.before, [sim.after[1], ...sim.after.slice(1)]), /cohort/)
})

test('Qualification drill-downs use stable rule IDs when two certificates share a label', () => {
  const { base, project, key, finalLimit } = example()
  const sim = compareScenario(project, [key, finalLimit])
  const label = ruleLabels([...base.awards, ...base.rounds])
  assert.notEqual(label(base.awards[0]), label(base.awards[1]))
  for (const item of membership(base, sim.preset, sim.rows)) {
    for (const movement of ['gained', 'lost'] as const) {
      const rows = recipientRows(sim.rows, { rule: item.rule, movement })
      assert.equal(rows.length, item[movement])
      assert.ok(rows.every((r) => r.changed))
    }
  }
  const leaving = recipientRows(sim.rows, { rule: base.awards[0], movement: 'lost' })
  assert.deepEqual(
    leaving.map((r) => r.before.script.id),
    ['s1']
  )
  const [headers, row] = csv(pupilCSV('New key', leaving, 'Leaving · ' + label(base.awards[0])))
  assert.equal(row[headers.indexOf('Qualification filter')], 'Leaving · Excellent · rule 1')
  assert.equal(row[headers.indexOf('Current certificate ID')], 'a1')
  assert.equal(row[headers.indexOf('Trial certificate ID')], 'a2')
})

test('Manual written marks survive maximum changes, cancellation and award of full credit', () => {
  const { project, paper } = example()
  const change = (right: number, voided?: 'drop' | 'credit') =>
    changeQuestion(paper, 2, { ...questionValues(paper.questions[2]), right, voided })
  const wide = compareScenario(project, [change(5.5)])
  assert.ok(wide.rows.slice(0, 4).every((r) => r.changed && !r.score && !r.marks && r.maximum))
  assert.equal(wide.rows[2].after.marks[2], 1.125)
  assert.equal(wide.rows[2].after.maximum, 12.5)
  const drop = compareScenario(project, [change(5, 'drop')])
  assert.equal(drop.rows[2].after.maximum, 7)
  assert.equal(drop.rows[2].after.score, -2)
  const credit = compareScenario(project, [change(5, 'credit')])
  assert.equal(credit.rows[2].after.marks[2], 5)
  assert.equal(credit.rows[2].after.script.answers[2], '1.125')
  project.scripts[1].answers[2] = '4'
  assert.throws(() => trialPreset(project, [change(4)]), /mark of 5/)
  project.scripts[4].answers[2] = ''
  assert.throws(() => trialPreset(project, [change(4, 'drop')]), /mark of 5/)
  assert.throws(() => changeQuestion(paper, 2, { ...questionValues(paper.questions[2]), wrong: -1 }), /key/)
})

test('Issued mixed paper layouts stay valid when keys, limits, partial credit and scoring change', () => {
  const { project, paper, other, key, finalLimit } = example()
  paper.questions[1].integerGrid = true
  project.issuedSheets = { [paper.id]: paperTag(paper), [other.id]: paperTag(other) }
  const proposal = [
    key,
    finalLimit,
    changeQuestion(paper, 2, { ...questionValues(paper.questions[2]), right: 5.5 }),
    changeQuestion(paper, 3, { ...questionValues(paper.questions[3]), correct: 'BD', partial: 'balanced' }),
    changeScoring(paper, { ...standardScoring, floor: 0 }),
  ]
  const updated = trialPreset(project, proposal)
  assert.equal(sheetConflict(project, updated), '')
  assert.equal(paperTag(updated.papers[0]), project.issuedSheets[paper.id])
  assert.equal(updated.papers[0].questions[1].integerGrid, true)
  assert.equal(updated.papers[1], other)
  assert.equal(trialPreset(project, [finalLimit]).papers, project.preset.papers)
  const roundTrip = unpackProject(packProject({ ...project, preset: updated, scenarios: [saved(proposal)] }))
  assert.deepEqual(roundTrip.issuedSheets, project.issuedSheets)
  assert.equal(scenarioState(roundTrip.preset, roundTrip.scenarios![0].edits), 'inEffect')
})

test('Question cancellations and partial credit round-trip with explicitly cleared optional rules', () => {
  const { project, paper } = example()
  paper.questions[3].voided = 'drop'
  const reopen = changeQuestion(paper, 3, {
    ...questionValues(paper.questions[3]),
    voided: undefined,
    partial: undefined,
  })
  project.scenarios = saveProposal([], saved([reopen]))
  assert.throws(() => trialPreset(project, [reopen]), /fresh marking decision/)
  assert.throws(
    () =>
      compareTrial(project.preset, paper, rankProject(project), {
        ...initialTrial(paper),
        question: { index: 3, action: 'key', answer: 'AC' },
      }),
    /fresh marking decision/
  )
  project.scripts[2].answers[3] = 'A'
  const again = unpackProject(packProject(project))
  const proposal = again.scenarios![0]
  const sim = compareScenario(again, proposal.edits)
  const q = sim.preset.papers[0].questions[3]
  assert.equal(q.voided, undefined)
  assert.equal(q.partial, undefined)
  assert.equal(sim.rows.find((r) => r.before.script.id === 's1')!.after.marks[3], 0)
  assert.equal(sim.rows.find((r) => r.before.script.id === 's2')!.after.marks[3], 2)
  assert.equal(again.preset.papers[0].questions[3].partial, 'subset')
  assert.equal(again.preset.papers[0].questions[3].voided, 'drop')
})

test('Quick preview and named scenarios agree for signed integers and reject malformed keys', () => {
  const { base, paper, project } = example()
  const before = rankProject(project)
  const trial = (answer: string, index = 1) => ({
    ...initialTrial(paper),
    question: { index, action: 'key' as const, answer },
  })
  for (const input of ['−015', '+000', '-999', '101', '110']) {
    const quick = compareTrial(base, paper, before, trial(input))
    const key = changeQuestion(paper, 1, { ...questionValues(paper.questions[1]), correct: input })
    const sim = compareScenario(project, [key])
    assert.equal(quick.questionSummary, 'Q2 key ' + Number(input.replace('−', '-')))
    assert.deepEqual(
      quick.rows.map((r) => r.after.score),
      sim.rows.slice(0, 4).map((r) => r.after.score)
    )
  }
  for (const answer of ['-1000', '0000', '1,0', '--2', '1e2', '0.1', 'A', '0 1', '', '+']) {
    assert.ok(trialError(paper, trial(answer)))
    assert.throws(() => changeQuestion(paper, 1, { ...questionValues(paper.questions[1]), correct: answer }))
  }
  assert.match(trialError(paper, trial('0', 2))!, /no answer key/)
  assert.ok(trialError(paper, trial('AA', 0)))
  assert.ok(trialError(paper, trial('E', 0)))
  paper.questions[1].integerSigned = false
  assert.ok(trialError(paper, trial('-3')))
})

test('Repeat edits preserve the original rule, merge key changes with penalty removal and honour arithmetic order', () => {
  const { base, project, paper, other, key } = example()
  other.questions[0].voided = 'credit'
  other.questions[1].wrong = 2
  const draft = trialPreset(project, [key])
  const edits = upsertEdits([key], removePenalties(base, draft))
  assert.equal(edits.length, 3)
  const trial = trialPreset(project, edits)
  const q = trial.papers[0].questions[1]
  assert.equal(q.correct, '15')
  assert.equal(q.wrong, 0)
  assert.equal(q.blank, 0)
  assert.equal(trial.papers[1].questions[0].wrong, -1)
  assert.equal(trial.papers[1].questions[1].wrong, 2)
  assert.equal(trial.papers[1].questions[1].blank, 0)
  assert.equal(removePenalties(base, draft, paper.id).length, 2)
  assert.equal(removePenalties(base, trial).length, 0)
  assert.equal(scenarioState(base, edits), 'pending')
  const reset = changeQuestion(paper, 1, questionValues(paper.questions[1]))
  assert.equal(upsertEdits(edits, [reset]).length, 2)
  const scoring = changeScoring(paper, {
    ...standardScoring,
    best: 2,
    start: 0.25,
    scale: 1.5,
    rounding: 'nearest',
    step: 0.5,
    ceiling: 11,
    floor: 0.5,
  })
  const sim = compareScenario(project, upsertEdits(edits, [scoring]))
  assert.deepEqual(
    sim.rows.slice(0, 4).map((row) => row.after.score),
    [8, 11, 6.5, 0.5]
  )
  assert.equal(sim.rows[0].after.maximum, 11)
  assert.equal(sim.rows[4].after.score, 12)
  assert.match(editSummary(base, scoring).after, /Best 2/)
})

test('Paper-specific tiebreaks and priority order determine actual awards, with all other papers unchanged', () => {
  const { base, project, paper, other } = example()
  // A tied pair gets the same score by different routes.
  project.scripts[0].answers[2] = '2'
  const tie = (order: number[]) =>
    changeTies(base, {
      ties: 'all',
      tieBreaks: [
        { kind: 'order', from: 1, to: 1, order, paperId: paper.id },
        { kind: 'errors', from: 1, to: 1, paperId: other.id },
      ],
    })
  const a = compareScenario(project, [tie([2, 4])])
  const b = compareScenario(project, [tie([4, 2])])
  assert.deepEqual(
    a.rows.slice(0, 2).map((r) => [r.before.rank, r.after.rank, r.certificate, r.rounds]),
    [
      [1, 1, false, false],
      [1, 2, true, true],
    ]
  )
  assert.deepEqual(
    b.rows.slice(0, 2).map((r) => [r.before.rank, r.after.rank, r.certificate, r.rounds]),
    [
      [1, 2, true, true],
      [1, 1, false, false],
    ]
  )
  assert.equal(a.rows[4].changed, false)
  assert.match(editSummary(base, tie([4, 2])).after, /Q4, Q2/)
  assert.equal(targetState(a.preset, tie([4, 2])), 'outdated')
  assert.equal(targetState(a.preset, tie([2, 4])), 'inEffect')
  assert.equal(editSchema.safeParse(tie([4, 4])).success, false)
  assert.equal(editSchema.safeParse(tie([])).success, false)
})

test('Top-percentage rules preserve strict boundaries, eligibility and award precedence', () => {
  const { base, project, paper, top, final } = example()
  const rule = { ...top, by: 'percentile' as const, min: 75, max: 100, policy: { strictPercentile: true } }
  base.awards[0] = rule
  final.policy = {
    group: { kind: 'individual', field: 'House' },
    filters: [{ field: 'House', test: 'is', value: 'Red' }],
  }
  const award = changeThreshold('awards', rule, { min: 50, max: 100 })
  const invite = changeThreshold('rounds', final, { min: 1, max: 2 })
  const sim = compareScenario(project, [award, invite])
  assert.deepEqual(ruleCounts(membership(base, sim.preset, sim.rows, paper.id)), [
    ['a1', 1, 2, 1, 0],
    ['a2', 1, 0, 0, 1],
    ['r1', 1, 2, 1, 0],
    ['r2', 2, 2, 0, 0],
  ])
  assert.deepEqual(sim.preset.rounds[0].policy, final.policy)
  assert.deepEqual(sim.preset.awards[0].policy, rule.policy)
  assert.match(editSummary(base, award).after, /Top 50%/)
  assert.equal(targetState({ ...base, awards: [top] }, award), 'outdated')
  assert.equal(targetState({ ...base, awards: [{ ...rule, policy: undefined }] }, award), 'outdated')
  assert.equal(editSchema.safeParse(changeThreshold('awards', rule, { min: -1, max: 100 })).success, false)
  assert.equal(editSchema.safeParse(changeThreshold('rounds', final, { min: 1, max: 2.5 })).success, false)
})

test('Rule changes recalculate grouped means, missing fields and house points against the same participants', () => {
  const { base, project, paper, key, finalLimit } = example()
  project.houseSettings = { ...houseSettings(base), certificates: true, perEntry: 1, method: 'best', topN: 1 }
  const sim = compareScenario(project, [key, finalLimit])
  const grouped = groupImpact(sim.rows, 'house')
  assert.deepEqual(
    grouped.map((g) => [g.paper, g.group, g.scripts, g.before, g.after, g.awards, g.invitations]),
    [
      ['P1', 'Blue', 2, 3.25, 5.25, 1, 1],
      ['P1', 'Red', 2, 4.0625, 4.0625, 1, 1],
      ['P2', 'Blue', 1, 12, 12, 0, 0],
    ]
  )
  assert.equal(groupImpact(sim.rows, 'not a field').length, 0)
  assert.equal(groupImpact(sim.rows, 'Name').length, 0)
  const houses = houseImpact(project, sim, paper.id)
  assert.deepEqual(
    houses.rows.map((r) => [
      r.before.house,
      r.before.points,
      r.after.points,
      r.delta,
      r.before.rank,
      r.after.rank,
    ]),
    [
      ['Red', 13, 8, -5, 1, 2],
      ['Blue', 11, 16, 5, 2, 1],
    ]
  )
  project.scripts[2].fields.houseP1 = ' '
  const missing = compareScenario(project, [key, finalLimit])
  assert.equal(houseImpact(project, missing, paper.id).missing, 1)
  assert.equal(groupImpact(missing.rows, 'House').find((g) => !g.group)?.scripts, 1)
})

test('CSV exports distinguish live and trial results, neutralise spreadsheet formulas and omit contact details', () => {
  const { project, base, paper, key, finalLimit } = example()
  project.scripts[0].fields.name = '=2+2'
  project.scripts[0].email = 'example@example.invalid'
  project.scripts[0].fields.houseP1 = '@name'
  const edits = [key, finalLimit]
  const sim = compareScenario(project, edits)
  const name = '+scenario'
  const rules = [...base.awards, ...base.rounds]
  const line = summaryLine(name, sim.rows, rules, paper.id)
  assert.deepEqual(line.totals, [1, 1, 2, 3])
  assert.equal(line.mean, 4.65625)
  const pupils = csv(pupilCSV(name, sim.rows))
  assert.deepEqual(pupils[1].slice(0, 8), ["'+scenario", 'P1', '1', "'=2+2", 's1', '9', '5', '-4'])
  assert.equal(pupils[1].at(-1), 'Q2')
  assert.equal(pupils.flat().join('').includes('@example.invalid'), false)
  const groups = csv(groupCSV(name, 'House', groupImpact(sim.rows, 'House')))
  assert.ok(groups.some((row) => row[2] === "'@name"))
  const houses = csv(houseImpactCSV(name, 'P1', houseImpact(project, sim, paper.id).rows))
  assert.ok(houses.some((row) => row[2] === "'@name"))
  const qualifications = csv(membershipCSV(name, 'P1', membership(base, sim.preset, sim.rows, paper.id)))
  const proposals = csv(rulesCSV(name, base, edits))
  const comparison = csv(summaryCSV('P1', rules, [line]))
  assert.deepEqual(comparison[1].slice(-4), ['1', '1', '2', '3'])
  for (const table of [groups, houses, proposals, qualifications, comparison]) {
    assert.ok(table.slice(1).every((row) => row[0] === "'+scenario" && row.length === table[0].length))
    assert.ok(table.flat().every((cell) => !cell.includes('=2+2') && !cell.includes('example.invalid')))
  }
})

test('Saved proposals have portable unambiguous identities and reject invalid or unsafe fields', () => {
  const { project, base, key, finalLimit, other } = example()
  const draft = saved([key, finalLimit])
  const list = saveProposal([], draft)
  const again = saveProposal(list, saved([key], 'Trial two', 'test2'))
  const renamed = saveProposal(again, { ...draft, name: '  Épreuve  ' })
  assert.deepEqual(
    renamed.map((e) => e.name),
    ['Épreuve', 'Trial two']
  )
  assert.equal(list[0].name, draft.name)
  assert.throws(() => saveProposal(renamed, saved([key], 'e\u0301PREUVE', 'other')), /different name/)
  assert.equal(scenariosSchema.safeParse([draft, { ...draft, name: 'Other' }]).success, false)
  assert.equal(editsSchema.safeParse([key, key]).success, false)
  assert.equal(editsSchema.safeParse([{ ...key, paperId: '__proto__' }]).success, false)
  assert.equal(scenariosSchema.safeParse([{ ...draft, results: [] }]).success, false)
  assert.equal(scenariosSchema.safeParse([{ ...draft, edits: [] }]).success, false)
  assert.equal(editSchema.safeParse({ ...key, after: { ...key.after, integerSigned: false } }).success, false)
  assert.equal(editSchema.safeParse({ ...key, after: { ...key.after, correct: '000' } }).success, false)
  assert.equal(editSchema.safeParse({ ...key, after: { ...key.after, right: 1.00001 } }).success, false)
  assert.equal(editSchema.safeParse(changeScoring(other, { ...standardScoring, scale: 0 })).success, false)
  assert.equal(
    editSchema.safeParse(changeScoring(other, { ...standardScoring, floor: 6, ceiling: 5 })).success,
    false
  )
  assert.equal(targetState(base, changeScoring(other, { ...standardScoring, best: 5 })), 'outdated')
  for (const name of ['   ', 'x\ny', 'a'.repeat(81)])
    assert.throws(() => saveProposal([], saved([key], name)))
  project.scenarios = renamed
  const archive = unpackProject(packProject(project))
  assert.equal(archive.scenarios?.length, 2)
  assert.equal(scenarioState(archive.preset, archive.scenarios![0].edits), 'pending')
  assert.deepEqual(
    compareScenario(archive, archive.scenarios![0].edits).rows.map((r) => r.after.score),
    [5, 12, 3.125, -1.5, 12]
  )
  assert.equal(JSON.stringify(archive.scenarios).includes('Fictional candidate'), false)
  assert.throws(() => packProject({ ...project, scenarios: [{ ...draft, edits: [key, key] }] }))
})

test('Outdated edits fail closed, unchanged targets rebase on later marks and partial applications are idempotent', () => {
  const { project, base, paper, other, key, finalLimit } = example()
  const first = trialPreset(project, [key])
  assert.equal(scenarioState(first, [key, finalLimit]), 'pending')
  const both = trialPreset({ ...project, preset: first }, [key, finalLimit])
  assert.equal(scenarioState(both, [key, finalLimit]), 'inEffect')
  assert.equal(trialPreset({ ...project, preset: both }, [key, finalLimit]), both)
  const moved = structuredClone(base)
  moved.papers[0].questions[1].correct = '25'
  assert.equal(scenarioState(moved, [key, finalLimit]), 'outdated')
  assert.throws(() => trialPreset({ ...project, preset: moved }, [key, finalLimit]), /original rules/)
  assert.equal(targetState({ ...base, papers: [other] }, key), 'outdated')
  assert.equal(targetState({ ...base, rounds: [] }, finalLimit), 'outdated')
  const altered = structuredClone(base)
  altered.papers[0].questions[1].integerDigits = 4
  assert.equal(targetState(altered, key), 'outdated')
  const ties = changeTies(base, {
    ties: 'first',
    tieBreaks: [{ from: 1, to: 3, kind: 'last', paperId: other.id }],
  })
  assert.equal(targetState({ ...base, papers: [paper] }, ties), 'outdated')
  project.scripts[0].answers[2] = '0.125'
  other.questions[2].right = 7
  const sim = compareScenario(project, [key, finalLimit])
  assert.equal(sim.rows.find((r) => r.before.script.id === 's1')!.after.score, 2.125)
  assert.equal(sim.rows.find((r) => r.before.script.id === 's7')!.after.maximum, 14)
})

function approvalFixture() {
  const { project, key, finalLimit } = example()
  project.scripts = project.scripts.filter((s) => s.status === 'reviewed')
  project.confirmed = true
  project.scenarios = saveProposal([], saved([key, finalLimit]))
  const plan = prepareApply(project, 'test')
  const events: string[] = []
  let live = project
  const change = () => {
    live = { ...live, scripts: live.scripts.slice(1) }
  }
  const io: Parameters<typeof applyReviewed>[1] = {
    current: () => live,
    flush: async () => {
      events.push('flush')
    },
    checkpoint: async (p, label) => {
      assert.equal(p, project)
      assert.equal(p.confirmed, true)
      assert.match(label, /Proposed key/)
      assert.equal(p.preset.papers[0].questions[1].correct, '-24')
      events.push('checkpoint')
    },
    check: (p) => {
      events.push('check')
      return checkPreset(p)
    },
    update: (patch, message, invalidate) => {
      assert.deepEqual(Object.keys(patch), ['preset'])
      assert.equal(invalidate, true)
      assert.match(message, /Proposed key/)
      live = { ...live, ...patch, confirmed: !invalidate && live.confirmed }
      events.push('apply')
    },
  }
  return { project, plan, io, events, change }
}

test('Application flushes local saves and checks the complete preset before the recovery point, then reopens confirmed results', async () => {
  const { project, plan, io, events } = approvalFixture()
  const copy = structuredClone(project)
  await applyReviewed(plan, io)
  const current = io.current()
  assert.deepEqual(events, ['flush', 'check', 'checkpoint', 'apply', 'flush'])
  assert.deepEqual(project, copy)
  assert.equal(current.confirmed, false)
  assert.equal(current.scripts, project.scripts)
  assert.equal(current.sent, project.sent)
  assert.equal(current.scenarios, project.scenarios)
  assert.equal(scenarioState(current.preset, current.scenarios![0].edits), 'inEffect')
  assert.deepEqual(rankProject(current), plan.comparison.after)
  assert.throws(() => prepareApply(current, 'test'), /current rules/)
  assert.throws(() => prepareApply(current, 'unknown'), /Save/)
  await assert.rejects(applyReviewed(plan, io), /project changed/)
})

test('A failed save, rejected proposal or recovery failure cannot alter live rules', async () => {
  for (const stage of ['flush', 'check', 'checkpoint'] as const) {
    const { project, plan, io, events } = approvalFixture()
    const fail = () => {
      throw new Error('Cannot ' + stage)
    }
    io[stage] = fail
    await assert.rejects(applyReviewed(plan, io), new RegExp('Cannot ' + stage))
    assert.equal(events.includes('apply'), false)
    assert.equal(io.current(), project)
  }
  const { plan, io } = approvalFixture()
  await assert.rejects(applyReviewed(plan, { ...io, update: () => {} }), /could not be applied/)
})

test('Results arriving before or during recovery invalidate a previously reviewed approval', async () => {
  for (const stage of ['review', 'flush', 'checkpoint']) {
    const { plan, io, events, change } = approvalFixture()
    if (stage === 'review') change()
    if (stage === 'flush') io.flush = async () => change()
    if (stage === 'checkpoint') io.checkpoint = async () => change()
    await assert.rejects(applyReviewed(plan, io), /project changed/)
    assert.equal(events.includes('apply'), false)
    assert.equal(io.current().preset, plan.project.preset)
    assert.equal(io.current().confirmed, true)
  }
})

test('A failed final save distinguishes the in-session change from the durable recovery point', async () => {
  const { plan, io, events } = approvalFixture()
  let savedBefore = false
  io.flush = async () => {
    if (savedBefore) throw new Error('Disk full.')
    savedBefore = true
  }
  await assert.rejects(applyReviewed(plan, io), /this session.*recovery point.*Disk full/)
  assert.deepEqual(events, ['check', 'checkpoint', 'apply'])
  assert.equal(io.current().confirmed, false)
  assert.equal(io.current().preset, plan.comparison.preset)
})

test('Saved comparison recalculates only the selected paper and flags provisional assignments at unresolved ties', () => {
  const { project, base, paper, other, top, key, finalLimit } = example()
  const rules = [...base.awards, ...base.rounds]
  const results = rankProject(project)
  const scenario = saved([key, finalLimit])
  const preview = compareScenario(project, scenario.edits)
  for (const p of [paper, other]) {
    assert.deepEqual(
      paperSummary(project, results, rules, p.id, scenario),
      summaryLine(scenario.name, preview.rows, rules, p.id)
    )
  }
  top.policy = { boundary: 'review' }
  project.scripts[0].answers[2] = '2'
  const tied = rankProject(project)
  assert.equal(paperSummary(project, tied, rules, paper.id).unresolved, 1)
  assert.equal(paperSummary(project, tied, rules, paper.id, scenario).unresolved, 0)
  assert.equal(paperSummary(project, tied, rules, other.id).unresolved, 0)
  paper.questions[1].correct = '12'
  assert.throws(() => paperSummary(project, tied, rules, other.id, scenario), /original rules/)
})
