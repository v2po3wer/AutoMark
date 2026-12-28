import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createProject, customPreset, newPaper, rankRule } from '../src/data/presets'
import { fixedRound, invitationId, invitationLabel } from '../src/data/follow'
import { rankProject } from '../src/core/scoring'
import { packProject, unpackProject } from '../src/core/archive'
import { addLabel, followRows, suggestedRule } from '../src/awards/invitation'
import { contributions, contributionCSV } from '../src/houses/contributions'
import { groupNoun, houseCSV, houseSettings, houseSettingsSchema, standings } from '../src/houses/standings'
import { teamCertificates } from '../src/houses/teamCertificates'

function setup() {
  const preset = customPreset()
  preset.name = 'School contest'
  preset.papers.push(newPaper(2))
  preset.awards = [
    rankRule('winner', 'Champion', 1, 1, '#334455'),
    rankRule('entry', 'Entry', 2, null, '#334455'),
  ]
  for (const [i, paper] of preset.papers.entries()) {
    paper.fields.push({
      id: 'team' + i,
      label: 'Team',
      kind: 'text',
      role: 'other',
      required: false,
      options: [],
    })
    paper.questions = [{ mode: 'written', right: 100, correct: '', wrong: 0, blank: 0 }]
  }
  const project = createProject(preset)
  function add(paper: number, team: string, score: number) {
    const id = 'r' + project.scripts.length
    project.scripts.push({
      id,
      paperId: preset.papers[paper].id,
      status: 'reviewed',
      manual: true,
      studentCode: '',
      image: '',
      fields: { name: 'Private ' + id, ['team' + paper]: team },
      answers: [String(score)],
      issues: [],
      email: '',
      source: 'Manual entry',
      batchId: 'test',
      page: 1,
    })
  }
  add(0, 'Green  Team', 90)
  add(0, 'green team', 59.875)
  add(0, 'Green Team', 59.875)
  add(0, 'Green Team', 20)
  add(0, 'Blue', 80)
  add(1, 'GREEN TEAM', 10)
  add(1, 'Blue', 50)
  add(1, '   ', 4)
  const settings = houseSettings(preset)
  const results = rankProject(project)
  return { project, preset, settings, results }
}

test('House ledger itemises valid members on each paper and shows a shared cut-off without selecting by surname', () => {
  const { preset, settings, results } = setup()
  assert.deepEqual(
    settings.papers.map((s) => s.fieldId),
    ['team0', 'team1']
  )
  Object.assign(settings, { method: 'best', topN: 2, perEntry: 0.5, certificates: true })
  settings.papers[1].weight = 0.75
  const { rows, missing } = standings(results, settings)
  assert.equal(missing.length, 1)
  const green = rows.find((r) => r.house.toLowerCase() === 'green team')!
  const items = contributions(results, settings, green)
  assert.equal(items.length, 5)
  assert.equal(items.filter((a) => a.markShare === 'Tied · 1 of 2 included').length, 2)
  assert.equal(items.find((a) => a.row.score === 20)?.markShare, 'Outside cap')
  assert.equal(items.find((a) => a.row.score === 90)?.award, 2)
  assert.equal(items.find((a) => a.row.score === 20)?.award, 1)
  assert.equal(items.find((a) => a.row.score === 10)?.weight, 0.75)
  assert.equal(green.marks, 90 + 59.875 + 7.5)
  assert.equal(green.certificates, 5.75)
  assert.equal(green.participation, 2.375)
  assert.equal(green.points, 165.5)
  settings.includeTies = true
  const included = standings(results, settings, preset.papers[0].id).rows[0]
  assert.deepEqual(
    contributions(results, settings, included).map((a) => a.markShare),
    ['Included', 'Included', 'Included', 'Outside cap']
  )
  settings.papers[1].weight = 0
  settings.method = 'none'
  settings.certificates = false
  const one = standings(results, settings)
  assert.equal(one.skipped, 3)
  assert.equal(
    contributions(results, settings, one.rows[0]).every((i) => i.markShare === 'Scores off' && i.award === 0),
    true
  )
})

test('Named contribution export escapes spreadsheet formulas and separates provisional records', () => {
  const { settings, results } = setup()
  const row = standings(results, settings).rows[0]
  const items = contributions(results, settings, row)
  items[0].row.student = '=1+1'
  const text = new TextDecoder().decode(contributionCSV(row, items, false))
  assert.match(text, /'=1\+1/)
  assert.match(text, /Provisional/)
  assert.doesNotMatch(text, /Blue/)
  assert.equal(text.trim().split(/\r?\n/).length, items.length + 1)
})

test('Invitation register assigns unused codes and refuses collisions between papers', () => {
  const { results } = setup()
  results[0].script.studentCode = '2'
  results.at(-1)!.script.studentCode = '1'
  const roster = followRows(results)
  assert.equal(roster[0].code, '2')
  assert.equal(roster[1].code, '3')
  assert.equal(new Set(roster.map((r) => r.code)).size, results.length)
  results.at(-1)!.script.studentCode = '2'
  assert.throws(() => followRows(results), /same candidate code/)
})

test('Invitation shortcuts honour the edition and leave custom certificates available', () => {
  const suggestion = suggestedRule('rounds', { label: 'Next round' })
  if (fixedRound) {
    assert.equal(suggestion.id, invitationId)
    assert.equal(suggestion.label, invitationLabel)
    assert.equal(suggestion.max, 20)
    assert.equal(addLabel('rounds', [suggestion]), '')
    assert.ok(addLabel('rounds', []).includes(fixedRound.title))
  } else {
    assert.equal(suggestion.label, 'Next round')
    assert.equal(addLabel('rounds', [suggestion]), 'Add round')
  }
  assert.equal(addLabel('awards', [suggestion]), 'Add certificate')
})

test('Team certificate settings are bounded, optional and survive private project backup', async () => {
  const { project, preset, settings } = setup()
  assert.ok(!Object.hasOwn(settings, 'honours'))
  for (const honours of [
    { title: ' ', places: 2 },
    { title: 'A'.repeat(81), places: 2 },
    { title: 'A', places: 1.5 },
    { title: 'A', places: 0 },
    { title: 'A', places: 101 },
  ])
    assert.equal(houseSettingsSchema.safeParse({ ...settings, honours }).success, false)
  settings.honours = { title: 'Inter-school cup', places: 3 }
  project.houseSettings = settings
  const reopened = await unpackProject(await packProject(project))
  assert.deepEqual(reopened.houseSettings?.honours, settings.honours)
  assert.deepEqual(houseSettings(preset, reopened.houseSettings).honours, settings.honours)
})

async function texts(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
  try {
    const out: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n)
      const view = p.getViewport({ scale: 1 })
      assert.ok(view.width > view.height)
      const parts = await p.getTextContent()
      for (const item of parts.items)
        if ('str' in item && item.str.trim()) {
          const [, , , , x, y] = item.transform
          assert.ok(x >= 0 && x + item.width <= view.width + 1 && y >= 0 && y <= view.height)
        }
      out.push(
        parts.items
          .map((x) => ('str' in x ? x.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
      )
    }
    return out
  } finally {
    await doc.destroy()
  }
}
test('Team PDFs share joint places, mark drafts and withhold names and marks of individual candidates', async () => {
  const { preset, settings, results } = setup()
  const rows = standings(results, settings).rows
  const selection = { title: 'Team challenge', places: 1 }
  const solo = await texts(await teamCertificates(preset, rows, selection, 'All papers', true))
  assert.equal(solo.length, 1)
  assert.match(solo[0], /First place/)
  assert.match(solo[0], /Team challenge/)
  assert.match(solo[0], /239\.75 points/)
  assert.doesNotMatch(solo[0], /PROVISIONAL|Blue|Private|59\.875/)
  const tied = [rows[0], { ...rows[0], house: 'Blue' }, { ...rows[1], house: 'Orange', rank: 3 }]
  const draft = await texts(await teamCertificates(preset, tied, selection, 'All papers', false))
  assert.equal(draft.length, 2)
  for (const p of draft) {
    assert.match(p, /Joint first place/)
    assert.match(p, /PROVISIONAL/)
    assert.doesNotMatch(p, /Orange|Private/)
  }
  assert.match(draft[1], /Blue/)
  await assert.rejects(teamCertificates(preset, [], selection, 'All papers', true), /No groups/)
  await assert.rejects(
    teamCertificates(preset, Array(201).fill(rows[0]), selection, 'All papers', true),
    /200 teams/
  )
  await assert.rejects(
    teamCertificates(preset, [{ ...rows[0], house: 'Q'.repeat(101) }], selection, 'All papers', true),
    /100 characters/
  )
})

test('Team and school labels reflect the chosen paper fields and aggregate exports stay anonymous', () => {
  const { preset, settings, results } = setup()
  assert.equal(groupNoun(preset, settings), 'Team')
  preset.papers[1].fields.find((f) => f.id === 'team1')!.label = 'School'
  assert.equal(groupNoun(preset, settings), 'Group')
  assert.equal(groupNoun(preset, settings, preset.papers[1].id), 'School')
  assert.equal(houseSettings(preset).papers[1].fieldId, 'team1')
  const paperId = preset.papers[1].id
  const rows = standings(results, settings, paperId).rows
  for (const breakdown of [true, false]) {
    const text = new TextDecoder().decode(houseCSV(rows, preset, settings, true, breakdown, paperId))
    assert.match(text, /Results,Rank,School,/)
    assert.doesNotMatch(text, /Private/)
  }
})
