import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createProject, customPreset, newPaper, rankRule } from '../src/data/presets'
import type { Paper, Result, Rule, Script } from '../src/core/types'
import { describeRule, eligible, rankProject } from '../src/core/scoring'
import {
  assess,
  awardPolicySchema,
  heldRules,
  reason,
  unresolvedAwards,
  withAwards,
  type AwardPolicy,
  type Boundary,
} from '../src/awards/policy'
import {
  applyDraft,
  awardFields,
  gapSummary,
  linkedNeighbours,
  linkError,
  missingColumns,
  nearestScore,
  previewRule,
  removalEffect,
  unavailableRules,
  tiers,
} from '../src/awards/boundaryMath'
import { packPreset, unpackPreset, packProject, unpackProject } from '../src/core/archive'

function setup() {
  const preset = customPreset()
  function prepare(p: Paper, id: string) {
    p.id = id
    p.code = id.toUpperCase()
    p.fields.push(
      { id: id + '-group', label: 'Group', kind: 'text', role: 'other', options: [], required: false },
      {
        id: id + '-track',
        label: 'Track',
        kind: 'choice',
        role: 'other',
        options: ['A', 'B'],
        required: false,
      }
    )
    p.questions = [
      { mode: 'written', right: 1000, correct: '', wrong: 0, blank: 0 },
      { mode: 'integer', right: 5, correct: '-41', integerSigned: true, wrong: 0, blank: 0 },
    ]
    return p
  }
  const a = prepare(preset.papers[0], 'a')
  const b = prepare(newPaper(2), 'b')
  preset.papers.push(b)
  const project = createProject(preset)
  const enter = (n: number, group = 'Blue', track = 'A', paper = a): Script => {
    const id = 's' + (project.scripts.length + 1)
    const s: Script = {
      manual: true,
      id,
      source: 'Manual entry',
      page: 1,
      paperId: paper.id,
      answers: [String(n), ''],
      status: 'reviewed',
      image: '',
      issues: [],
      email: '',
      fields: { name: 'Pupil ' + id, [paper.id + '-group']: group, [paper.id + '-track']: track },
      studentCode: '',
      batchId: 'manual',
    }
    project.scripts.push(s)
    return s
  }
  return { preset, a, b, project, enter, run: () => rankProject(project) }
}
const cert = (policy?: AwardPolicy, min = 1, max: number | null = 1): Rule => ({
  ...rankRule('award', 'Gold', min, max, '#11775a'),
  ...(policy ? { policy } : {}),
})
const names = (rows: Result[]) =>
  rows
    .filter((r) => r.certificate)
    .map((r) => r.script.id)
    .sort()
const byGroup: AwardPolicy = { group: { kind: 'individual', field: 'Group' } }
const team: Extract<Required<AwardPolicy>['group'], { kind: 'team' }> = {
  kind: 'team',
  method: 'sum',
  field: 'Group',
  minimum: 1,
  top: 1,
}
const round = (rule: Rule) => ({ ...rule, id: 'invitation', label: 'Final' })
test('Per-group winners are selected by the right column even when field IDs differ between papers', () => {
  const { preset, a, b, enter, run } = setup()
  preset.awards = [cert(byGroup)]
  enter(96, ' Blue ')
  enter(81, 'blue')
  enter(70, 'Violet', 'A', a)
  enter(23, 'Blue', 'A', b)
  enter(24, 'Violet', 'A', b)
  const ranked = run()
  assert.deepEqual(names(ranked), ['s1', 's3', 's4', 's5'])
  assert.equal(ranked.find((r) => r.script.id === 's3')?.rank, 3)
  assert.deepEqual(awardFields(preset.papers), ['Group', 'Track'])
  assert.ok(eligible(preset.awards[0], ranked[2], ranked))
  assert.throws(() => eligible(preset.awards[0], ranked[2]), /full ranked paper/)
  preset.awards[0].paperIds = ['b']
  assert.deepEqual(names(run()), ['s4', 's5'])
})
test('Field filters cannot select pupils by identity, nor absorb missing values into an excluded group', () => {
  const { preset, enter, run } = setup()
  enter(11, 'Violet', 'A')
  enter(12, 'Violet', '')
  enter(13, 'Violet', 'C')
  enter(14, 'Violet', 'B')
  const filters: AwardPolicy['filters'] = [{ field: 'Track', test: 'except', value: ' b ' }]
  preset.awards = [cert({ filters })]
  assert.deepEqual(names(run()), ['s1'])
  filters[0].field = 'Name'
  assert.deepEqual(names(run()), [])
  assert.equal(missingColumns(preset.awards[0], preset.papers).length, 2)
})
test('Eligibility applies before rank calculation and keeps individual ranks unchanged', () => {
  const { preset, enter, run } = setup()
  const first = enter(100)
  const second = enter(80, 'Blue', 'B')
  second.answers[1] = '-41'
  const third = enter(79, 'Blue', 'B')
  third.answers[1] = '-41'
  preset.awards = [
    cert({ filters: [{ field: 'Track', test: 'is', value: 'b' }], minScore: 85, minCorrect: 1, maxBlank: 0 }),
  ]
  const ranked = run()
  assert.deepEqual(names(ranked), [second.id])
  assert.equal(ranked[0].script.id, first.id)
  assert.equal(ranked[1].rank, 2)
  assert.equal(ranked[1].score, 85)
  third.answers[0] = '90'
  second.answers[1] = ''
  assert.deepEqual(names(run()), [third.id])
})
test('Pending, excluded and absent entries never count toward team eligibility or ranking', () => {
  const { preset, enter, run } = setup()
  const first = enter(10)
  enter(9)
  enter(20, 'Green')
  enter(80, 'Green').status = 'pending'
  enter(100, 'Green').status = 'excluded'
  const absent = enter(0, 'Green')
  Object.assign(absent, { absent: true, status: 'excluded', answers: ['', ''] })
  preset.awards = [cert({ group: { ...team, minimum: 2 } })]
  assert.deepEqual(names(run()), [first.id, 's2'])
  assert.equal(run().length, 3)
})
for (const [method, expected] of [
  ['sum', ['s1', 's2', 's3']],
  ['mean', ['s4', 's5']],
  ['best', ['s1', 's2', 's3']],
] as const) {
  test('Team ' + method + ' uses occupied team places and includes each eligible member', () => {
    const { preset, enter, run } = setup()
    enter(90, 'north')
    enter(10, 'North')
    enter(40, 'NORTH')
    enter(60, 'south')
    enter(60, 'South')
    preset.awards = [cert({ group: { ...team, method } })]
    preset.rounds = [round(preset.awards[0])]
    const ranked = run()
    assert.deepEqual(names(ranked), expected)
    assert.deepEqual(
      ranked
        .filter((r) => r.invites.length)
        .map((r) => r.script.id)
        .sort(),
      expected
    )
    const decisions = assess(preset.awards[0], ranked)
    const x = decisions.get('s1')!
    assert(!('blocked' in x))
    assert.equal(x.size, 2)
    assert.equal(x.teamSize, 3)
    assert.match(reason(x, preset.awards[0]), /3 team members/)
  })
}
test('Team ties never fall back to names and places count teams, not members', () => {
  const { preset, enter, run } = setup()
  enter(10, 'Blue')
  enter(10, 'Blue')
  enter(20, 'Green')
  enter(18, 'Rose')
  preset.awards = [cert({ group: team, boundary: 'review' })]
  const ranked = run()
  assert.deepEqual(names(ranked), ['s1', 's2', 's3'])
  assert.equal(heldRules(preset, ranked)[0].count, 3)
  preset.awards = [cert({ group: team, boundary: 'fit' })]
  assert.deepEqual(names(run()), [])
})
test('Half of the last decimal place in a team mean rounds away from zero', () => {
  const { preset, enter, run } = setup()
  enter(1)
  enter(1.0001)
  preset.awards = [{ ...cert({ group: { ...team, method: 'mean' } }, 1.0001, null), by: 'score' }]
  assert.equal(names(run()).length, 2)
  const rows = run().map((r) => ({ ...r, score: -r.score }))
  const score = assess(preset.awards[0], rows).get('s1')!
  assert(!('blocked' in score))
  assert.equal(score.score, -1.0001)
})
for (const [boundary, expected] of [
  ['paper', 2],
  ['share', 4],
  ['fit', 1],
  ['nearest', 1],
  ['review', 2],
] as const) {
  test('Boundary ' + boundary + ' compares a three-way tie split by a final-question tiebreak', () => {
    const { preset, enter, run } = setup()
    enter(90)
    enter(80)
    enter(75).answers[1] = '-41'
    enter(80)
    enter(42)
    preset.ties = 'all'
    preset.tieBreaks = [{ kind: 'correct', from: 1, to: 1 }]
    preset.awards = [cert({ boundary }, 1, 2)]
    const ranked = run()
    assert.deepEqual(
      ranked.map((r) => r.rank),
      [1, 2, 3, 3, 5]
    )
    assert.equal(names(ranked).length, expected)
    assert.equal(unresolvedAwards(preset, ranked), Number(boundary === 'review'))
    if (boundary === 'review') assert.equal(heldRules(preset, ranked)[0].count, 3)
    assert.deepEqual(assess(preset.awards[0], ranked), assess(preset.awards[0], [...ranked].reverse()))
  })
}
test('Manual review only blocks confirmation where assignment priorities could matter', () => {
  const { preset, enter, run } = setup()
  enter(100)
  enter(100)
  const shadowed = { ...cert({ boundary: 'review' }), id: 'later', label: 'Later' }
  preset.awards = [cert(), shadowed]
  assert.equal(unresolvedAwards(preset, run()), 0)
  preset.rounds = [round(shadowed)]
  assert.equal(heldRules(preset, run())[0].kind, 'rounds')
  assert.equal(unresolvedAwards(preset, run()), 1)
})
test('Nearest whole group includes half the boundary, including negative score ties', () => {
  const { preset, enter, run } = setup()
  enter(1)
  enter(1)
  preset.awards = [cert({ boundary: 'nearest' })]
  const ranked = run().map((r) => ({ ...r, score: -1 }))
  assert.deepEqual(names(withAwards(preset, ranked)), ['s1', 's2'])
})
test('Linked changes to contiguous rank tiers include immediate neighbours only, with a preview of every change', () => {
  const { preset, enter, run } = setup()
  for (let i = 0; i < 10; i++) enter(100 - i)
  const first = cert(undefined, 1, 3)
  const second = { ...cert(undefined, 4, 6), id: 'silver', label: 'Silver' }
  const third = { ...cert(undefined, 7, null), id: 'bronze', label: 'Bronze' }
  preset.awards = [first, second, third]
  const original = run()
  const patch = { ...second, min: 3, max: 7 }
  assert.deepEqual(linkedNeighbours(preset.awards, patch), { prev: first, next: third })
  const preview = previewRule(preset, original, 'awards', patch, true)
  assert.equal(preview.gained, 2)
  assert.equal(preview.receives, 5)
  assert.equal(preview.changed, 2)
  assert.deepEqual(
    preview.list.map((r) => [r.min, r.max]),
    [
      [1, 2],
      [3, 7],
      [8, null],
    ]
  )
  assert.deepEqual(
    tiers(preview.list, preview.fresh).map((r) => r.count),
    [2, 5, 3, 0]
  )
  assert.equal(gapSummary(preview.fresh, 'awards', preview.list).unmatched, 0)
  assert.equal(linkError(preset.awards, { ...patch, min: 1 }, true).length > 0, true)
  assert.equal(applyDraft(preset.awards, patch, false)[0].max, 3)
  assert.equal(previewRule(preset, original, 'awards', patch, false).higher, 1)
  assert.deepEqual(run(), original)
})
test('A group change detaches neighbouring ranks and identifies gaps', () => {
  const { preset, enter, run } = setup()
  for (let i = 0; i < 12; i++) enter(12 - i)
  const draft = cert(byGroup, 1, 2)
  const lower = { ...cert(undefined, 3, 8), id: 'other' }
  preset.awards = [cert(undefined, 1, 2), lower]
  assert.deepEqual(linkedNeighbours(preset.awards, draft), {})
  assert.equal(gapSummary(run(), 'awards', preset.awards).unmatched, 4)
})
test('Distinct score stepping works for ties and boundaries outside the observed range', () => {
  const { preset, enter, run } = setup()
  enter(5)
  enter(7)
  enter(7)
  enter(8)
  preset.awards = [{ ...cert(undefined, 7, null), by: 'score' }]
  const x = previewRule(preset, run(), 'awards', preset.awards[0], false)
  assert.deepEqual(x.scores, [5, 7, 8])
  assert.equal(nearestScore(x.scores, 7, -1), 5)
  assert.equal(nearestScore(x.scores, 7, 1), 8)
  assert.equal(nearestScore(x.scores, 5, -1), undefined)
  assert.equal(nearestScore(x.scores, 8, 1), undefined)
})
test('Old inclusive percentile and strict top percentage remain distinct', () => {
  const { preset, enter, run } = setup()
  for (let i = 0; i < 100; i++) enter(i)
  const p: Rule = { ...cert(undefined, 75, 100), by: 'percentile' }
  preset.awards = [p]
  assert.equal(names(run()).length, 26)
  preset.awards = [{ ...p, policy: { strictPercentile: true } }]
  assert.equal(names(run()).length, 25)
  assert.equal(describeRule(preset.awards[0]), 'Top 25%')
})
test('Round invitation and award rules survive reusable preset export without private names', () => {
  const { preset, enter, project } = setup()
  enter(15)
  enter(15)
  preset.awards = [
    cert({
      group: team,
      filters: [{ field: 'Track', test: 'is', value: 'A' }],
      minCorrect: 0,
      maxBlank: 1,
      minScore: 1,
    }),
  ]
  preset.rounds = [round(cert({ boundary: 'review' }))]
  project.confirmed = true
  const presetBytes = packPreset(preset)
  assert.deepEqual(unpackPreset(presetBytes).awards, preset.awards)
  assert.doesNotMatch(new TextDecoder().decode(presetBytes), /Pupil s1/)
  const restored = unpackProject(packProject(project))
  assert.equal(restored.confirmed, false)
  assert.deepEqual(restored.preset.rounds, preset.rounds)
  assert.equal(heldRules(restored.preset, rankProject(restored)).length, 1)
})
test('Invalid and unsupported policies are rejected before import', () => {
  for (const policy of [
    { group: { ...team, minimum: 0 } },
    { group: { ...team, field: '' } },
    { group: { ...team, top: 2.5 } },
    { filters: [{ field: 'Form', test: 'is', value: ' ' }] },
    { maxBlank: 101 },
    { minScore: Infinity },
    { boundary: 'alphabetical' },
    { unexpected: true },
  ])
    assert.equal(awardPolicySchema.safeParse(policy).success, false)
})
for (const n of [1, 2, 3, 7, 13, 25, 99, 100, 201]) {
  test('Percentage places round up on a paper with ' + n + ' participants', () => {
    const { preset, enter, run } = setup()
    for (let i = 0; i < n; i++) enter(i)
    const rows = run()
    for (const percent of [0.1, 1, 2.5, 5, 10, 20, 25, 33.3, 50, 70, 75, 95, 100]) {
      preset.awards = [{ ...cert({ strictPercentile: true }, 100 - percent, 100), by: 'percentile' }]
      const ranked = withAwards(preset, rows)
      assert.equal(names(ranked).length, Math.ceil((n * percent) / 100))
    }
  })
}
for (const boundary of ['fit', 'share', 'nearest', 'review', 'paper'] as Boundary[]) {
  test('All rank cutoffs for repeated scores agree with an independent place count · ' + boundary, () => {
    const { preset, enter, run } = setup()
    for (let i = 0; i < 32; i++) enter(Math.floor(i / 4))
    const rows = run()
    for (let lo = 1; lo <= 32; lo++) {
      for (let hi = lo; hi <= 32; hi++) {
        preset.awards = [cert({ boundary }, lo, hi)]
        const ranked = withAwards(preset, rows)
        for (const r of ranked) {
          const first = 1 + 4 * (7 - r.score)
          const inside = Math.max(0, Math.min(first + 3, hi) - Math.max(first, lo) + 1)
          const expected =
            boundary === 'fit'
              ? inside === 4
              : boundary === 'nearest'
                ? inside >= 2
                : first >= lo && first <= hi
          assert.equal(!!r.certificate, expected)
        }
      }
    }
  })
}

test('A newly created group certificate displaces existing awards only when explicitly prioritised', () => {
  const { preset, enter, run } = setup()
  enter(9, 'Blue')
  enter(4, 'Blue')
  enter(6, 'Red')
  preset.awards = [rankRule('all', 'Participation', 1, null, '#334455')]
  const before = run()
  const draft = cert({ group: { kind: 'individual', field: 'Group' } }, 1, 1)
  const last = previewRule(preset, before, 'awards', draft, true)
  assert.equal(last.higher, 2)
  assert.equal(last.gained, 0)
  const first = previewRule(preset, before, 'awards', draft, true, true)
  assert.equal(first.gained, 2)
  assert.equal(first.changed, 2)
  assert.equal(first.list[0].id, draft.id)
  assert.equal(first.list[1].id, 'all')
  assert.ok(before.every((r) => r.certificate?.id === 'all'))
  assert.deepEqual(withAwards({ ...preset, awards: first.list }, before), first.fresh)
})

test('Field matching normalises labels across papers and identifies rules without a usable field', () => {
  const { preset, enter, run } = setup()
  enter(6)
  const rule = cert({ group: { kind: 'individual', field: 'group' } })
  preset.awards = [rule]
  assert.deepEqual(unavailableRules(preset), [])
  preset.papers[0].fields.find((f) => f.label === 'Group')!.label = ' Group  '
  assert.equal(names(run()).length, 1)
  assert.equal(missingColumns(rule, preset.papers).length, 0)
  preset.papers[0].fields.find((f) => f.label === ' Group  ')!.label = 'Year'
  assert.deepEqual(unavailableRules(preset), [])
  rule.paperIds = ['a']
  assert.deepEqual(unavailableRules(preset), [{ kind: 'awards', rule }])
  assert.equal(names(run()).length, 0)
})
test('Removal preview rechecks complete cohorts for replacement prizes and keeps invitations independent', () => {
  const { preset, enter, run } = setup()
  enter(100, 'Blue')
  enter(99, 'Blue')
  enter(98, 'Red')
  const certificate = rankRule('champion', 'Champion', 1, 3, '#334455')
  const fallback = cert({ group: { kind: 'individual', field: 'Group' } }, 1, 1)
  const invite = rankRule('invite', 'Invitation', 1, 1, '#334455')
  preset.awards = [certificate, fallback]
  preset.rounds = [invite]
  const ranked = run()
  assert.deepEqual(removalEffect(preset, ranked, 'awards', certificate), {
    count: 3,
    replaced: 2,
    unawarded: 1,
  })
  assert.deepEqual(removalEffect(preset, ranked, 'awards', fallback), { count: 0, replaced: 0, unawarded: 0 })
  assert.deepEqual(removalEffect(preset, ranked, 'rounds', invite), { count: 1, replaced: 0, unawarded: 0 })
  assert.deepEqual(preset.awards, [certificate, fallback])
})
