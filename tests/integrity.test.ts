import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { zipSync, unzipSync } from 'fflate'
import { createProject, customPreset } from '../src/data/presets'
import type { Script } from '../src/core/types'
import { countedDuplicate, identityWarning, otherScoredCopy } from '../src/core/integrity'
import { packProject, unpackProject, packPreset } from '../src/core/archive'
import { filename } from '../src/core/io'
import { emailProblems } from '../src/core/mail'
import { rankProject } from '../src/core/scoring'

const make = () => {
  const project = createProject(customPreset())
  const paper = project.preset.papers[0]
  const person = {
    code: '24',
    paperId: paper.id,
    name: 'Tim Young',
    email: 't24@school.example.org',
    fields: { name: 'Tim Young' },
  }
  const script: Script = {
    id: 'a',
    paperId: paper.id,
    source: 'Marking.pdf',
    page: 1,
    batchId: '1',
    status: 'reviewed',
    image: 'data:image/jpeg;base64,/9j/2Q==',
    studentCode: person.code,
    email: person.email,
    fields: { name: person.name },
    answers: paper.questions.map((q) => q.correct),
    issues: [],
    fingerprint: 'unique',
  }
  project.roster = [person]
  project.scripts = [script]
  return { project, person, paper, script }
}
test('a pending or excluded copy cannot hide another accepted copy', () => {
  const { project, script } = make()
  const pending: Script = { ...script, id: 'b', status: 'pending' }
  const candidate: Script = { ...script, id: 'c', status: 'pending' }
  project.scripts = [pending, script, candidate]
  assert.equal(otherScoredCopy(candidate, project.scripts), script)
  assert.equal(countedDuplicate(project.scripts), undefined)
  pending.status = 'excluded'
  candidate.status = 'reviewed'
  assert.equal(countedDuplicate(project.scripts), candidate)
  candidate.paperId = 'elsewhere'
  assert.equal(otherScoredCopy(candidate, project.scripts), script)
  candidate.fingerprint = 'another file'
  assert.equal(otherScoredCopy(candidate, project.scripts), undefined)
  candidate.paperId = script.paperId
  assert.equal(otherScoredCopy(candidate, project.scripts), script)
  project.confirmed = true
  assert.equal(unpackProject(packProject(project)).confirmed, false)
})
test('identity changes trigger a check, including a reused contact or code', () => {
  const { project, paper, script, person } = make()
  assert.equal(identityWarning(project, paper, script), '')
  assert.match(identityWarning(project, paper, { ...script, email: 'someone@school.example.org' }), /differs/)
  assert.match(identityWarning(project, paper, { ...script, fields: { name: 'Ada Young' } }), /differs/)
  assert.match(
    identityWarning(project, paper, { ...script, studentCode: '', fields: { name: 'Ada Young' } }),
    /another pupil/
  )
  project.retiredCodes = [person.code]
  assert.match(identityWarning(project, paper, script), /used before/)
})
test('an address duplicated outside the filtered selection stops live mail', () => {
  const { project, script } = make()
  project.scripts.push({ ...script, id: 'b', studentCode: '25', email: script.email.toUpperCase() })
  const rows = rankProject(project)
  assert.equal(emailProblems([rows[0]], rows)[0].issue, 'Repeated address')
})
test('incomplete scan batches remain visible when shared and invalidate confirmations', () => {
  const { project, script } = make()
  project.confirmed = true
  project.importWarnings = ['Mixed batch 1.pdf · page 1 · Cannot render page.']
  const restored = unpackProject(packProject(project))
  assert.deepEqual(restored.importWarnings, project.importWarnings)
  assert.equal(restored.confirmed, false)
  project.importWarnings = []
  script.fields.name = ''
  const missing = unpackProject(packProject(project))
  assert.equal(missing.confirmed, false)
  assert.equal(missing.scripts[0].status, 'pending')
})
test('portable ZIPs reject truncated data, damage to a stored scan and non-project entries', () => {
  const { project } = make()
  const raw = packProject(project)
  assert.throws(() => unpackProject(raw.subarray(0, raw.length - 1)), /complete/)
  const broken = raw.slice()
  const stored = Buffer.from(raw).indexOf(Buffer.from([255, 216, 255, 217]))
  assert.ok(stored > 0)
  broken[stored + 1] ^= 1
  assert.throws(() => unpackProject(broken), /damaged/)
  assert.throws(() => unpackProject(zipSync({ ...unzipSync(raw), 'bad.txt': new Uint8Array(1) })), /complete/)
  assert.throws(() => packPreset({ ...project.preset, logo: 'data:image/png;base64,AAAA' }), /logo/)
  const logo = createCanvas(64, 64).toBuffer('image/png')
  assert.ok(
    packPreset({ ...project.preset, logo: 'data:image/png;base64,' + logo.toString('base64') }).length
  )
})
test('long exported names retain their extension on Windows', () => {
  for (const name of ['x'.repeat(160), 'x'.repeat(115) + '💬', 'NUL', 'AUX', '  ..  ']) {
    const f = filename(name + '.pdf')
    if (name.trim() !== '..') assert.ok(f.endsWith('.pdf'))
    assert.ok(f.length <= 120)
    assert.doesNotThrow(() => encodeURIComponent(f))
  }
  assert.equal(filename('con.pdf'), 'AutoMark.pdf')
})
