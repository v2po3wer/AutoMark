import { recentMatches } from '../src/workspace/recent'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, customPreset, newPaper } from '../src/data/presets'
import type { Project, Script } from '../src/core/types'
import { packProject, unpackProject } from '../src/core/archive'
import {
  reconcile,
  countSummary,
  activeCounts,
  countsCsv,
  difference,
  parseCounts,
} from '../src/workspace/counts'
import { buildIndex, search } from '../src/workspace/find'
import { SessionHistory } from '../src/workspace/history'
import { titles } from '../src/ui/common'

function fixture() {
  const p = createProject(customPreset())
  p.preset.papers.push(newPaper(2))
  const [a, b] = p.preset.papers
  const page = (i: number, paper: typeof a | undefined, status: Script['status'], name: string): Script => ({
    id: 'scan' + i,
    paperId: paper?.id || '',
    batchId: 'test',
    page: i,
    source: 'Hall 2.pdf',
    answers: [],
    status,
    fields: paper ? { [paper.fields[0].id]: name } : {},
    issues: [],
    image: 'data:fake/PRIVATE',
    email: 'secret@example.test',
    studentCode: '000' + i,
  })
  p.scripts = [
    page(1, a, 'pending', 'Aïsha O’Neill'),
    page(2, b, 'ready', 'Sian Wu'),
    page(3, b, 'reviewed', 'Sam Wu'),
    page(4, a, 'excluded', 'Absent'),
    page(5, undefined, 'pending', ''),
    page(6, undefined, 'excluded', ''),
  ]
  p.scripts[0].issues = [
    { kind: 'duplicate', message: 'Check' },
    { kind: 'duplicate', message: 'Check' },
    { kind: 'registration', message: 'Check' },
  ]
  return { p, a, b }
}

test('Opposing differences stay visible across papers. Unknowns, excluded scans and repeated flags are counted once.', () => {
  const { p, a, b } = fixture()
  p.expectedScripts = { [a.id]: 2, [b.id]: 1 }
  const before = structuredClone(p)
  const result = reconcile(p)
  assert.equal(result.unknown, 1)
  assert.equal(result.duplicates, 1)
  assert.equal(result.uncertain, 1)
  assert.equal(result.excluded, 2)
  assert.equal(result.tracked, 2)
  assert.deepEqual(result.papers.map(difference), ['1 short', '1 extra'])
  assert.equal(result.papers[0].pending, 1)
  assert.equal(result.papers[1].scored, 2)
  assert.deepEqual(result.totals, { received: 3, expected: 3 })
  assert.equal(countSummary(result), '1 short · 1 extra · 1 unassigned')
  assert.deepEqual(p, before)
})

test('Unspecified counts stay optional, zero is explicit and exports omit pupil details', () => {
  const { p, a, b } = fixture()
  assert.equal(reconcile(p).tracked, 0)
  b.title = '=wrong'
  const result = reconcile(p, { [a.id]: 0 })
  assert.equal(result.tracked, 1)
  assert.deepEqual(result.papers.map(difference), ['1 extra', 'No target'])
  const text = new TextDecoder().decode(countsCsv(result))
  assert.ok(text.includes("'=wrong"))
  assert.doesNotMatch(text, /PRIVATE|@example|Sian|Hall 2/)
  assert.match(text, /Unassigned,,1,1,0,1/)
  assert.deepEqual(activeCounts({ ...p.preset, papers: [a] }, { [a.id]: 0, [b.id]: 123 }), { [a.id]: 0 })
  assert.equal(activeCounts(p.preset, { removed: 1 }), undefined)
})
test('Excluded unassigned pages remain in the audit without requesting a paper check', () => {
  const { p, a } = fixture()
  p.scripts = p.scripts.filter((s) => s.status !== 'pending')
  const result = reconcile(p, { [a.id]: 0 })
  assert.equal(result.unknown, 0)
  assert.equal(result.excluded, 2)
  assert.match(new TextDecoder().decode(countsCsv(result)), /Unassigned,,0,0,0,1,Excluded/)
})
test('Count entry rejects fractions, excessive totals and exponents, keeps blanks separate from zero', () => {
  assert.deepEqual(parseCounts({ a: '', b: '0', c: ' 25 ' }), { counts: { b: 0, c: 25 } })
  for (const count of ['1.5', '2e1', '20001', '-4', 'bad']) assert.ok(parseCounts({ a: count }).error)
  assert.ok(parseCounts({ a: '16000', b: '4001' }).error)
  assert.equal(parseCounts({ a: '20000' }).error, undefined)
})

test('Count plans round-trip in projects. Existing projects still load, malformed counts fail.', () => {
  const p = createProject(customPreset())
  const id = p.preset.papers[0].id
  const copy = (a: Project) => unpackProject(packProject(a))
  assert.equal(copy(p).expectedScripts, undefined)
  p.expectedScripts = { [id]: 0 }
  assert.deepEqual(copy(p).expectedScripts, p.expectedScripts)
  assert.throws(() => copy({ ...p, expectedScripts: { gone: 2 } }))
  assert.throws(() => copy({ ...p, expectedScripts: { [id]: -1 } }))
})

test('Search folds accents, supports printed codes, file plus page and punctuation, without storing images or emails.', () => {
  const { p } = fixture()
  const index = buildIndex(p, titles)
  const pick = (q: string) => search(index, q).hits[0]?.destination
  assert.deepEqual(pick('aisha oneill'), { kind: 'script', id: 'scan1' })
  assert.deepEqual(pick("O'Neill"), { kind: 'script', id: 'scan1' })
  assert.deepEqual(pick('#0003'), { kind: 'script', id: 'scan3' })
  assert.deepEqual(pick('Hall 2.pdf page 5'), { kind: 'script', id: 'scan5' })
  assert.deepEqual(pick('scoring rules'), { kind: 'page', page: 'papers' })
  assert.deepEqual(pick('handwriting'), { kind: 'page', page: 'scan' })
  assert.equal(search(index, 'wu').count, 2)
  assert.equal(search(index, 'wu', 1).hits.length, 1)
  assert.equal(search(index, 'secret').count, 0)
  assert.doesNotMatch(JSON.stringify(index), /data:fake|@example/)
  assert.ok(search(index, '').hits.every((h) => h.destination.kind === 'page'))
  assert.equal(search(index, '!!!').count, 0)
})
test('Explicit pages and codes are not confused with digits in a PDF title, name or other code', () => {
  const { p } = fixture()
  p.scripts[0].page = 12
  p.scripts[0].studentCode = '200'
  p.scripts[1].studentCode = '2'
  p.scripts[2].source = 'Page 2.pdf'
  const index = buildIndex(p, titles)
  const scans = (q: string) => search(index, q).hits.map((item) => item.destination)
  const match = [{ kind: 'script', id: 'scan2' }]
  for (const q of ['Hall 2.pdf page 2', 'p. 2', 'PAGE 02', '#2', 'wu #2 page 2', 'page 2 #2']) {
    assert.deepEqual(scans(q), match, q)
  }
  assert.deepEqual(scans('Hall 2.pdf page 20'), [])
  assert.deepEqual(scans('page 12 #2'), [])
  assert.deepEqual(scans('#20'), [])
  assert.deepEqual(scans('Page 2.pdf')[0], { kind: 'script', id: 'scan3' })
  assert.doesNotMatch(JSON.stringify(index), /data:fake|@example/)
})

test('Search can find the new tools by their visible names', () => {
  const index = buildIndex(fixture().p, titles)
  for (const [query, page] of [
    ['Proofread names', 'awards'],
    ['Test scanner', 'scan'],
    ['Check key', 'papers'],
    ['Staff summary', 'results'],
    ['Undo', 'overview'],
    ['Rapid name entry', 'scan'],
  ])
    assert.deepEqual(search(index, query).hits[0]?.destination, { kind: 'page', page }, query)
})

test('Undo restores whole scan batches and logged corrections. It never restores confirmation or deletes the activity trail.', () => {
  const { p } = fixture()
  const history = new SessionHistory()
  const changes = { scripts: p.scripts.slice(0, 1) }
  const original = structuredClone(p)
  p.confirmed = true
  history.record(p, changes, 'Removed a batch.', true, 100)
  const edited = { ...p, ...changes, confirmed: false }
  const restored = history.restore(edited, 'undo')!
  assert.equal(restored.confirmed, false)
  assert.deepEqual(restored.scripts, original.scripts)
  assert.deepEqual(restored.sent, p.sent)
  assert.ok(restored.log.at(-1)?.message.includes('Removed a batch.'))
  assert.equal(history.peek('undo'), undefined)
  assert.equal(history.peek('redo')?.label, 'Removed a batch.')
  const repeated = history.restore(restored, 'redo')!
  assert.equal(repeated.scripts.length, 1)
  assert.equal(repeated.log.length, p.log.length + 2)
  history.restore(repeated, 'undo')
  history.record(restored, { name: 'Renamed' }, 'Renamed project.', false, 200)
  assert.equal(history.peek('redo'), undefined)
})

test('Undo does not cross projects, register changes, confirmation boundaries or a mail event', () => {
  const { p } = fixture()
  const history = new SessionHistory()
  for (const barrier of [
    { roster: [] },
    { sent: {} },
    { confirmed: true },
    { confirmed: false },
    { retiredCodes: [] },
    { sample: true },
  ]) {
    history.record(p, { name: 'Another' }, 'New name', false, 500)
    assert.ok(history.peek('undo'))
    assert.equal(history.restore({ ...p, id: 'other' }, 'undo'), undefined)
    const edited = { ...p, name: 'Another' }
    history.record(edited, { name: 'Latest' }, 'Second edit', false, 510)
    const restored = history.restore({ ...edited, name: 'Latest' }, 'undo')!
    assert.ok(history.peek('undo'))
    assert.ok(history.peek('redo'))
    history.record(restored, barrier, 'Important change', false, 600)
    assert.equal(history.peek('undo'), undefined)
    assert.equal(history.peek('redo'), undefined)
  }
})

test('Bounded recovery coalesces continuous layout edits, restores unset counts and preserves unchanged grades.', () => {
  const { p } = fixture()
  const history = new SessionHistory()
  let current = { ...p, confirmed: true }
  for (let i = 0; i < 24; i++) {
    const change = { name: 'Name ' + i }
    history.record(current, change, 'Renamed ' + i, false, 1000 + i)
    current = { ...current, ...change }
  }
  for (let i = 0; i < 20; i++) current = history.restore(current, 'undo')!
  assert.equal(current.name, 'Name 3')
  assert.ok(current.confirmed)
  assert.equal(history.peek('undo'), undefined)
  history.clear()
  const edit = { preset: { ...p.preset, organisation: 'New' } }
  history.record(current, edit, undefined, false, 1200)
  history.record(
    { ...current, ...edit },
    { preset: { ...edit.preset, organisation: 'Latest' } },
    undefined,
    false,
    1900
  )
  const original = history.restore({ ...current, ...edit }, 'undo')!
  assert.equal(history.peek('undo'), undefined)
  assert.deepEqual(original.preset, p.preset)
  history.record(original, { expectedScripts: { p1: 56 } }, 'Updated counts.', false, 2000)
  assert.equal(
    history.restore({ ...original, expectedScripts: { p1: 56 } }, 'undo')?.expectedScripts,
    undefined
  )
})

test('A quick design change after Undo starts a fresh edit and clears Redo', () => {
  const { p } = fixture()
  const history = new SessionHistory()
  const first = { ...p.preset, organisation: 'First' }
  history.record(p, { preset: first }, undefined, false, 100)
  const changed = { ...p, preset: first }
  history.record(changed, { name: 'Temporary' }, 'Rename', false, 200)
  const restored = history.restore({ ...changed, name: 'Temporary' }, 'undo')!
  const second = { ...first, organisation: 'Second' }
  history.record(restored, { preset: second }, undefined, false, 300)
  assert.equal(history.peek('redo'), undefined)
  const undo = history.restore({ ...restored, preset: second }, 'undo')!
  assert.deepEqual(undo.preset, first)
  assert.deepEqual(history.restore(undo, 'undo')?.preset, p.preset)
})

test('A coalesced design edit restores all fields and allows a matching redo', () => {
  const { p, a } = fixture()
  const history = new SessionHistory()
  p.expectedScripts = { [a.id]: 10 }
  const first = { ...p.preset, organisation: 'Initial' }
  const final = { ...first, organisation: 'Final' }
  history.record(p, { preset: first }, undefined, false, 100)
  history.record(
    { ...p, preset: first },
    { preset: final, expectedScripts: undefined },
    undefined,
    false,
    200
  )
  const restored = history.restore({ ...p, preset: final, expectedScripts: undefined }, 'undo')!
  assert.deepEqual(restored.preset, p.preset)
  assert.deepEqual(restored.expectedScripts, p.expectedScripts)
  assert.equal(history.peek('undo'), undefined)
  const redo = history.restore(restored, 'redo')!
  assert.deepEqual(redo.preset, final)
  assert.equal(redo.expectedScripts, undefined)
})
test('Recent projects filter by name and status with no changes to the saved order', () => {
  const item = {
    id: 'a',
    name: 'Páper 2',
    pending: 1,
    count: 3,
    updated: '2027-01-03',
    papers: 1,
    confirmed: false,
    sample: false,
  }
  const other = {
    ...item,
    id: 'b',
    name: 'Paper 11',
    pending: 0,
    confirmed: true,
    sample: true,
    updated: '2027-01-04',
  }
  const empty = { ...item, id: 'c', name: 'Science', pending: 0, count: 0, updated: '2027-01-01' }
  const rows = [item, other, empty]
  assert.deepEqual(recentMatches(rows, 'paper', 'all', 'date'), [other, item])
  assert.deepEqual(recentMatches(rows, 'paper', 'all', 'name'), [item, other])
  assert.deepEqual(recentMatches(rows, '  11   pÁP  ', 'all', 'date'), [other])
  assert.deepEqual(recentMatches(rows, '', 'pending', 'date'), [item])
  assert.deepEqual(recentMatches(rows, '', 'new', 'date'), [empty])
  assert.deepEqual(recentMatches(rows, 'paper', 'sample', 'date'), [other])
  assert.deepEqual(recentMatches(rows, '', 'confirmed', 'date'), [other])
  assert.deepEqual(rows, [item, other, empty])
})
