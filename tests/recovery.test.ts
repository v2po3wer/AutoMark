import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compact, packProject, unpackProject } from '../src/core/archive'
import { paperTag } from '../src/scan/routing'
import { createProject, customPreset } from '../src/data/presets'
import type { Project, Script } from '../src/core/types'
import {
  archivedKey,
  changeRetention,
  chunksOf,
  contentCheck,
  labelPoint,
  manualLimit,
  planSave,
  recoverParts,
  releaseUnused,
  removePoint,
  trim,
  type PhotoIndex,
  type Timeline,
  type Point,
  type Photo,
} from '../src/recovery/timeline'
import { differences } from '../src/recovery/difference'
import { restoredCopy, restorePlan } from '../src/recovery/restore'
import { SessionHistory } from '../src/workspace/history'

function example(n = 2): Project {
  const p = createProject(customPreset(), 'Local recovery test')
  const paper = p.preset.papers[0]
  for (let i = 0; i < n; i++) {
    const code = String(i + 1)
    const name = 'Fictional ' + code
    p.roster.push({ code, paperId: paper.id, name, email: '', fields: {} })
    const script: Script = {
      id: 'example' + code,
      paperId: paper.id,
      source: 'Test.pdf',
      page: i + 1,
      image: 'data:image/jpeg;base64,/9j/2Q==',
      answers: paper.questions.map((q) => q.correct),
      fields: { name },
      studentCode: code,
      email: '',
      registerName: name,
      issues: [],
      status: 'reviewed',
      batchId: 'demo',
    }
    p.scripts.push(script)
  }
  return p
}
function edit(p: Project, patch: Partial<Project>, note = 'Edited') {
  const at = new Date(Date.parse(p.updated) + 1000).toISOString()
  return { ...p, ...patch, updated: at, log: [...p.log, { at, message: note }] }
}
function start(p: Project, now = 1_000_000) {
  const result = planSave(p, compact(p), now, 'initial')
  return { project: p, index: result.index, timeline: result.ledger, parts: result.parts }
}
function serialise(x: unknown) {
  return JSON.parse(JSON.stringify(x)) as unknown
}
type Prior = { project: Project; index: PhotoIndex; timeline: Timeline }

test('Mark changes update only the relevant pages and leave the immutable scans untouched', () => {
  const old = start(example(420))
  const p = edit(old.project, {
    scripts: old.project.scripts.map((s, i) => (i === 140 ? { ...s, answers: s.answers.map(() => 'B') } : s)),
  })
  const result = planSave(p, compact(p), 1_000_010, 'next', old)
  assert.equal(result.put.length, 0)
  assert.equal(result.changed.length, 0)
  assert.equal(result.remove.length, 0)
  const before = old.timeline.head.chunks
  const now = result.ledger.head.chunks
  assert.equal(before.scripts.length, 4)
  assert.deepEqual(
    now.scripts.filter((key, i) => key !== before.scripts[i]),
    [now.scripts[1]]
  )
  assert.deepEqual(before.roster, now.roster)
  assert.deepEqual(before.preset, now.preset)
  assert.deepEqual([...result.parts.keys()].map((k) => k.split('/')[1]).sort(), ['log', 'scripts', 'updated'])
  for (const value of result.parts.values()) assert.ok(!value.includes('data:image'))
  const recovered = recoverParts(result.ledger.head, new Map([...old.parts, ...result.parts]))
  assert.deepEqual(recovered.data, serialise(compact(p)))
  assert.deepEqual(recovered.index, old.index)
  const diff = differences({ record: compact(old.project) }, { record: compact(p) }, 6)
  assert.equal(diff.rows.length, 6)
  assert.equal(diff.modified, 1)
  assert.equal(diff.added + diff.removed, 0)
  assert.equal(diff.answers, p.scripts[140].answers.length)
})

test('A removed scan is saved once and freed only after its last recovery reference expires', () => {
  const p = example(1)
  const old = start(p)
  const replacement = edit(p, { scripts: [{ ...p.scripts[0], image: 'other' }] })
  const saved = planSave(replacement, compact(replacement), 1_000_050, 'second', old)
  assert.equal(saved.changed.length, 1)
  assert.equal(saved.put.length, 1)
  assert.equal(saved.ledger.previous.length, 1)
  assert.equal(archivedKey(saved.ledger.previous[0]), '1/example1')
  assert.equal(saved.changed[0].image, p.scripts[0].image)
  assert.equal(saved.put[0].stamp.since, 2)
  const removed = edit(replacement, { scripts: [] })
  const empty = planSave(removed, compact(removed), 1_000_100, 'newer', {
    project: replacement,
    index: saved.index,
    timeline: saved.ledger,
  })
  assert.deepEqual(empty.remove, ['example1'])
  assert.equal(empty.ledger.previous.length, 2)
  const older = removePoint(empty.ledger, 2)
  const pruned = releaseUnused(empty.ledger, older)
  assert.deepEqual(pruned.expired.map(archivedKey), ['2/example1'])
  assert.deepEqual(pruned.ledger.previous.map(archivedKey), ['1/example1'])
  const all = releaseUnused(pruned.ledger, removePoint(pruned.ledger, 1))
  assert.equal(all.ledger.previous.length, 0)
  assert.deepEqual(all.expired.map(archivedKey), ['1/example1'])
  assert.ok(chunksOf(saved.ledger.head).some((x) => pruned.unreferenced.includes(x)))
  assert.ok(chunksOf(all.ledger.head).every((x) => !all.unreferenced.includes(x)))
})

test('Manual scripts and absences do not allocate photos or silently drop a scan', () => {
  const p = example(2)
  p.scripts = p.scripts.map((s, i) => ({
    ...s,
    manual: true,
    image: '',
    ...(i ? { absent: true, status: 'excluded' as const, answers: s.answers.map(() => '') } : {}),
  }))
  const first = start(p)
  assert.equal(first.index.size, 0)
  const snapshot = recoverParts(first.timeline.head, first.parts)
  assert.equal(snapshot.index.size, 0)
  assert.deepEqual(snapshot.data, serialise(compact(p)))
  const restored = unpackProject(packProject(restoredCopy(p, compact(p))))
  assert.ok(restored.scripts.every((s) => s.manual && s.image === ''))
  assert.equal(restored.scripts[1].absent, true)
  assert.throws(() => start({ ...p, scripts: [{ ...p.scripts[0], image: 'original' }] }), /Manual/)
  assert.throws(() => start({ ...p, scripts: [{ ...p.scripts[0], manual: false }] }), /Missing scan/)
  assert.throws(() => start({ ...p, scripts: [p.scripts[0], p.scripts[0]] }), /same identifier/)
})

test('Corrupt, misdirected and missing recovery pages block the restore', () => {
  const p = start(example())
  const chunks = p.timeline.head.chunks
  for (const key of [chunks.roster[0], chunks.scripts[0], chunks.log[0], chunks.preset[0]]) {
    const copied = new Map(p.parts)
    copied.delete(key)
    assert.throws(() => recoverParts(p.timeline.head, copied), /damaged/)
    copied.set(key, '[]')
    assert.throws(() => recoverParts(p.timeline.head, copied), /damaged/)
  }
  const moved = structuredClone(p.timeline.head)
  moved.chunks.roster[0] = chunks.scripts[0]
  assert.throws(() => recoverParts(moved, p.parts), /damaged/)
  const altered = structuredClone(p.timeline.head)
  altered.count += 1
  assert.throws(() => recoverParts(altered, p.parts), /damaged/)
  const malicious = structuredClone(p.timeline.head)
  malicious.chunks.constructor = Object
  assert.throws(() => recoverParts(malicious, p.parts), /damaged/)
})

test('Labels and milestone retention protect older points through many rapid edits', () => {
  const { timeline } = start(example())
  const labelled = labelPoint(timeline, 1, '  Initial  ', 0)
  assert.equal(labelled.points[0].title, 'Initial')
  const points: Point[] = []
  for (let i = 0; i < 50; i++)
    points.unshift({
      ...timeline.head,
      rev: i + 2,
      kind: i === 3 ? 'important' : i === 4 ? 'interval' : 'edit',
    })
  const limited = trim([...points, ...labelled.points], { automatic: 10, minutes: 1 })
  assert.equal(limited.length, 11)
  for (const rev of [1, 5, 6, 51]) assert.ok(limited.some((p) => p.rev === rev))
  const synthetic = { ...timeline, points }
  assert.equal(changeRetention(synthetic, { automatic: 20, minutes: 10 }).points.length, 20)
  assert.throws(() => changeRetention(synthetic, { automatic: 0, minutes: 10 }))
  assert.throws(() => changeRetention(synthetic, { automatic: 20, minutes: 0 }))
  assert.throws(() => labelPoint(timeline, 1, ' '.repeat(5), 0))
  assert.throws(() => labelPoint(timeline, 1, 'a'.repeat(121), 0))
  assert.throws(() => labelPoint(timeline, 818, 'Unknown', 0))
  let locked = synthetic
  for (let i = 0; i < manualLimit; i++) locked = labelPoint(locked, 2 + i, 'Keep ' + i, 0)
  assert.throws(() => labelPoint(locked, 30, 'Too many', 0), /labelled points/)
  locked = labelPoint(locked, 2, 'New label', 0)
  assert.equal(locked.points.find((p) => p.rev === 2)?.title, 'New label')
  assert.equal(locked.points.filter((p) => p.kind === 'label').length, manualLimit)
})

test('High-impact edits and timed recording capture the prior revision', () => {
  const old = start(example())
  const p = old.project
  for (const change of [
    { preset: { ...p.preset, papers: [...p.preset.papers] } },
    { preset: { ...p.preset, awards: [] } },
    { confirmed: true },
    { issuedSheets: {} },
    { scripts: [] },
    { roster: [] },
  ]) {
    const project = edit(p, change)
    const saved = planSave(project, compact(project), 1_000_500, 'next', old)
    assert.equal(saved.ledger.points[0].rev, 1)
    assert.equal(saved.ledger.points[0].kind, 'important')
  }
  const project = edit(p, { name: 'New event name' })
  const timed = planSave(project, compact(project), 2_000_000, 'next', old)
  assert.equal(timed.ledger.points[0].kind, 'interval')
  const design = { ...p, preset: { ...p.preset, name: 'Updated' } }
  const first = planSave(design, compact(design), 1_000_060, 'first', old)
  const rapid = { ...design, preset: { ...p.preset, name: 'Second edit' } }
  const next = planSave(rapid, compact(rapid), 1_000_100, 'next', {
    project: design,
    index: first.index,
    timeline: first.ledger,
  })
  assert.equal(next.ledger.points.length, 1)
  assert.equal(next.ledger.points[0].rev, 1)
})

test('Recovery preserves delivery records, print locks and register safeguards, and keeps later edits in the source', () => {
  const p = example(2)
  p.sent = { example1: '2025-09-10T00:00:00.000Z' }
  p.confirmed = true
  const paper = p.preset.papers[0]
  const recent = edit(p, {
    sent: { example2: '2025-09-11T00:00:00.000Z' },
    communications: { exclusions: [{ script: 'example1' }], jobs: [] },
    retiredCodes: ['3'],
    issuedSheets: { [paper.id]: paperTag(paper) },
    roster: [{ ...p.roster[0], name: 'Updated' }],
  })
  const old = structuredClone(p),
    latest = structuredClone(recent)
  const recovered = restoredCopy(p, compact(recent))
  assert.notEqual(p.id, recovered.id)
  assert.equal(recovered.confirmed, false)
  assert.deepEqual(recovered.sent, { ...p.sent, ...recent.sent })
  assert.deepEqual(recovered.communications, recent.communications)
  assert.deepEqual(recovered.issuedSheets, recent.issuedSheets)
  assert.deepEqual(recovered.retiredCodes?.sort(), ['1', '2', '3'])
  assert.ok(
    recovered.scripts.every((s) => s.status === 'pending' && s.issues.some((i) => i.kind === 'identity'))
  )
  assert.deepEqual(p, old)
  assert.deepEqual(recent, latest)
  assert.equal(restoredCopy(p).sample, true)
  const packaged = unpackProject(packProject(recovered))
  assert.deepEqual(packaged.sent, recovered.sent)
  const changed = restorePlan(p, { ...recent, issuedSheets: { [paper.id]: paperTag(paper) ^ 1 } })
  assert.equal(changed.changedLayouts, 1)
  assert.deepEqual(changed.issuedSheets, {})
  assert.throws(() => restorePlan(p, { ...recent, id: 'other' }))
})

test('Session undo preserves a whole import job and respects independent state transitions', () => {
  const p = example(0)
  const history = new SessionHistory()
  const imported = example(1)
  const active = { id: 'incoming', state: 'active' } as NonNullable<Project['imports']>[number]
  const start = { imports: [active], importWarnings: ['In progress'] }
  const change = {
    imports: [{ ...active, state: 'complete' as const }],
    importWarnings: [],
    scripts: imported.scripts,
  }
  history.record(p, start, 'Started batch', true, 10)
  history.record({ ...p, ...start }, change, 'Completed import', true, 20)
  const end = { ...p, ...start, ...change }
  const before = history.restore(end, 'undo')!
  assert.deepEqual(before.scripts, [])
  assert.equal(before.imports, undefined)
  assert.equal(before.importWarnings, undefined)
  assert.equal(history.peek('undo'), undefined)
  const redone = history.restore(before, 'redo')!
  assert.deepEqual(redone.scripts, imported.scripts)
  assert.deepEqual(redone.imports, change.imports)
  for (const patch of [
    { issuedSheets: {} },
    { progression: { rounds: [] } },
    { verification: {} },
    { communications: { exclusions: [], jobs: [] } },
  ]) {
    history.record(p, { setup: { papers: {} }, scenarios: [] }, 'Adjusted setup', true, 30)
    assert.ok(history.peek('undo'))
    history.record(p, patch, 'Boundary', false, 40)
    assert.equal(history.peek('undo'), undefined)
  }
})

test('Incremental reconstruction remains exact through replacements, edits, code reuse, pruning and reordering', () => {
  const store = new Map<string, string>(),
    images = new Map<string, Photo>()
  let prior: Prior | undefined
  const originals = new Map<number, Project>()
  const key = (id: string, since: number) => archivedKey({ id, since })
  const base = example(6)
  for (let i = 1; i <= 120; i++) {
    const which = i % base.scripts.length
    const scripts = base.scripts.map((s, n) => (which === n ? { ...s, image: 'photo-' + i } : s))
    if (i % 3 === 0) scripts.reverse()
    if (i % 5 === 0) scripts.splice(1, 1)
    if (i % 7 === 0) scripts.push({ ...base.scripts[1], id: 'temporary' })
    const p = edit(prior?.project ?? base, { scripts }, 'Update ' + i)
    const after = planSave(p, compact(p), 1000 * i, 'save-' + i, prior)
    for (const [k, v] of after.parts) store.set(k, v)
    for (const k of after.unreferenced) store.delete(k)
    for (const item of after.expired) images.delete(archivedKey(item))
    for (const row of after.put) images.set(key(row.id, i), row)
    if (prior) {
      for (const [k, ref] of prior.index) {
        if (ref.since !== after.index.get(k)?.since && !after.changed.some((ch) => ch.id === k))
          images.delete(key(k, ref.since))
      }
    }
    const ledger = i % 17 === 0 ? labelPoint(after.ledger, i, 'Keep ' + i, 1000 * i) : after.ledger
    prior = { project: p, index: after.index, timeline: ledger }
    originals.set(i, p)
    if (i % 10) continue
    const all = [ledger.head, ...ledger.points]
    const wanted = new Set<string>()
    for (const point of all) {
      const data = recoverParts(point, store)
      const source = originals.get(point.rev)!
      assert.deepEqual(data.data, serialise(compact(source)))
      for (const s of source.scripts) {
        const ref = data.index.get(s.id)!
        const ident = key(s.id, ref.since)
        wanted.add(ident)
        assert.equal(images.get(ident)?.image, s.image)
        assert.equal(contentCheck(s.image), ref.check)
      }
    }
    assert.equal(images.size, wanted.size)
    assert.deepEqual(new Set(store.keys()), new Set(all.flatMap(chunksOf)))
  }
})
