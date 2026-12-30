import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { fixedRound } from '../src/data/follow'
import { createProject, customPreset } from '../src/data/presets'
import { packProject, unpackProject, packPreset, unpackPreset } from '../src/core/archive'
import { rankProject } from '../src/core/scoring'
import { confirmationProblem, mergeScripts, projectChanges } from '../src/core/edits'
import { resultsCSV } from '../src/core/io'
import { countedDuplicate } from '../src/core/integrity'
import { roundsExample } from '../src/library/example'
import { rollover } from '../src/library/rollover'
import { complete, unresolved, standings, roundMaximum } from '../src/rounds/model'
import { fixedRoundProblem } from '../src/rounds/fixed'
import { applyChanges, diffEntries, lockRound } from '../src/rounds/actions'
import { nextStep } from '../src/ui/nextStep'

test('The worked example goes from a draft to confirmed linked results and survives reopening', () => {
  const p = unpackProject(packProject(roundsExample()))
  const original = rankProject(p)
  assert.equal(original.length, 12)
  assert.equal(p.confirmed, true)
  assert.equal(confirmationProblem(p), '')
  assert.equal(fixedRoundProblem(p), '')
  const rounds = p.progression!.rounds
  const r = rounds.at(-1)!
  assert.equal(rounds.length, fixedRound ? 1 : 2)
  assert.equal(nextStep(p, 0, original.length, false).id, r.id)
  assert.equal(r.entries.filter(unresolved).length, 1)
  const last = r.entries.find(unresolved)!
  assert.ok(!complete(last))
  if (fixedRound) {
    assert.equal(r.questions.length, 6)
    assert.ok(r.questions.every((q) => q.mode === 'written' && q.right === 10))
    assert.equal(roundMaximum(r), 60)
    assert.match(fixedRoundProblem({ progression: { rounds: [r, r] } }), /one/)
    assert.equal(standings(r).length, 6)
  }
  const delta = diffEntries(
    r,
    new Map([
      [
        last.scriptId,
        { ...last, answers: last.answers.map((a) => (a === null ? (fixedRound ? '9' : '4') : a)) },
      ],
    ])
  )
  const scored = applyChanges(r, delta, 'mark')
  rounds[rounds.length - 1] = lockRound(scored, [...rounds.slice(0, -1), scored], original, true)
  const again = unpackProject(packProject(p))
  assert.ok(again.progression!.rounds.at(-1)!.confirmedAt)
  const rows = standings(again.progression!.rounds.at(-1)!)
  assert.equal(rows.length, fixedRound ? 7 : 4)
  assert.equal(rows.find((t) => t.entry.scriptId === last.scriptId)?.score, fixedRound ? 54 : 16.5)
  assert.equal(rows.filter((t) => t.entry.status === 'absent').length, 0)
  assert.deepEqual(
    rankProject(again).map((r) => r.score),
    original.map((r) => r.score)
  )
  assert.match(new TextDecoder().decode(resultsCSV(original)), /,-12,/)
})

test('New season carries rules forward but clears private records, dates and routing', () => {
  const p = roundsExample()
  const n = rollover(p.preset, 'New season', { season: '2029', refreshCodes: true })
  assert.equal(n.scripts.length + n.roster.length, 0)
  assert.equal(n.progression, undefined)
  assert.equal(n.confirmed, false)
  assert.notEqual(n.preset.papers[0].code, p.preset.papers[0].code)
  assert.deepEqual(n.preset.papers[0].questions, p.preset.papers[0].questions)
  assert.equal(n.preset.season, '2029')
})

test('An import and a correction to another script can both survive a stale editor', () => {
  const p = roundsExample()
  const [a, b, c] = p.scripts
  const change = { ...a, fields: { ...a.fields, name: 'Spelling corrected' } }
  assert.deepEqual(mergeScripts([a, b], [a, b, c], [change, b]), [change, b, c])
  assert.throws(() => mergeScripts([a, b], [{ ...a, page: 8 }, b], [change, b]), /changed/)
  assert.throws(() => projectChanges(p, { ...p, id: 'another' }, { name: 'stale' }), /changed/)
  const digest = 'a'.repeat(64)
  const same = [a, b].map((s) => ({ ...s, manual: false, scanMatch: { sourceDigest: digest }, page: 4 }))
  assert.equal(countedDuplicate(same), same[1])
  assert.equal(countedDuplicate([same[0], { ...same[1], page: 5 }]), undefined)
})

test('Version 1 archives and presets can be loaded, unknown versions and orphan scans are refused', () => {
  const p = createProject(customPreset())
  const z = unzipSync(packProject(p))
  const m = JSON.parse(strFromU8(z['manifest.json']))
  assert.equal(m.version, 5)
  const make = (version: number) =>
    zipSync({ ...z, 'manifest.json': strToU8(JSON.stringify({ ...m, version })) })
  assert.equal(unpackProject(make(1)).name, p.name)
  assert.throws(() => unpackProject(make(99)))
  const preset = JSON.parse(strFromU8(packPreset(p.preset)))
  assert.deepEqual(unpackPreset(strToU8(JSON.stringify({ ...preset, version: 1 }))), preset.preset)
  assert.throws(() =>
    unpackProject(zipSync({ ...z, 'scans/orphan.jpg': new Uint8Array([255, 216, 255, 217]) }))
  )
})

test('A manual absence cannot contain answers and a partial entry cannot be confirmed', () => {
  const p = roundsExample()
  p.scripts[0] = { ...p.scripts[0], absent: true, status: 'excluded' }
  assert.throws(() => packProject(p), /absence/)
  p.scripts[0] = { ...p.scripts[0], absent: false, status: 'pending', unmarked: [0] }
  p.scripts[0].answers[0] = ''
  assert.ok(confirmationProblem(p))
  assert.equal(unpackProject(packProject(p)).confirmed, false)
})
