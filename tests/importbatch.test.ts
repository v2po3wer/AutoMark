import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ScanPool, type ScanBackend, workerCount } from '../src/core/batch'
import { createProject, customPreset } from '../src/data/presets'
import { runImport, type ScanProgress } from '../src/imports/runner'
import { selectFiles, reconnect, configuration } from '../src/imports/sources'
import {
  acknowledge,
  importLedgerSchema,
  warning,
  summary,
  marker,
  withCheckpoint,
} from '../src/imports/ledger'
import { importReport, receipt, unfinishedText } from '../src/imports/history'
import type { Project } from '../src/core/types'
import { packProject, unpackProject } from '../src/core/archive'

// Local deterministic readers exercise cancellation, saves and restarts. Files
// encode a synthetic page count + identifier. No pupil data or real files.
function fresh() {
  const p = createProject(customPreset())
  p.preset.papers[0].fields = []
  return p
}
const policy = { sensitivity: 'cautious', acceptStrokes: true } as const
const file = (count: number, id = 1, name = 'bundle.pdf') => new File([Uint8Array.of(count, id)], name)
const start = (...files: File[]) => ({ selected: selectFiles(files), policy })
const pixels = (n: number, id: number) =>
  ({ width: 1, height: 1, data: Uint8ClampedArray.of(n, id, 0, 255) }) as ImageData

function fixture(project: Project = fresh()) {
  const control = new AbortController()
  const req = { signal: control.signal, stopping: () => false, lowMemory: true }
  const saved: Project[] = []
  const log: ScanProgress[] = []
  const pages: number[] = []
  let activeReaders = 0,
    activeDocuments = 0
  const env = {
    p: project,
    control,
    req,
    saved,
    log,
    pages,
    scan: (_page: number) => ({ test: false, fail: false, unassigned: false }),
    watch: (_progress: ScanProgress) => {},
    onSave: () => {},
    checkClosed: () => {
      assert.equal(activeReaders, 0)
      assert.equal(activeDocuments, 0)
    },
  }
  class Reader {
    onmessage?: (e: { data: unknown }) => void
    constructor() {
      activeReaders++
    }
    postMessage({
      pixels,
      sensitivity,
      acceptStrokes,
    }: {
      pixels: ImageData
      sensitivity: string
      acceptStrokes: boolean
    }) {
      const [page] = pixels.data
      const opts = env.scan(page)
      const paper = project.preset.papers[0]
      const read = {
        paperId: opts.unassigned ? '' : paper.id,
        studentCode: '',
        fields: {},
        ink: [],
        issues: opts.unassigned ? [{ kind: 'registration', message: 'Blank' }] : [],
        scannerTest: opts.test ? 'demo' : undefined,
        answers: opts.unassigned ? [] : paper.questions.map(() => 'A'),
        image: 'data:image/jpeg;base64,/9j/2Q==',
        scanMatch: opts.unassigned ? { blank: true } : undefined,
      }
      pages.push(page)
      queueMicrotask(() => {
        assert.equal(sensitivity, policy.sensitivity)
        assert.equal(acceptStrokes, policy.acceptStrokes)
        this.onmessage?.({ data: opts.fail ? { error: 'Synthetic read failed.' } : { read } })
      })
    }
    terminate() {
      activeReaders--
    }
  }
  const backend: ScanBackend = {
    async openPDF(bytes) {
      const [numPages, id] = bytes
      if (!numPages) throw new Error('Synthetic PDF failed.')
      activeDocuments++
      return {
        numPages,
        id,
        async destroy() {
          activeDocuments--
        },
      } as unknown as Awaited<ReturnType<ScanBackend['openPDF']>>
    },
    async scanPixels(doc, page) {
      return pixels(page, (doc as unknown as { id: number }).id)
    },
    async rasterPixels(bytes) {
      return pixels(1, bytes[1])
    },
    startWorker: () => new Reader() as unknown as Worker,
  }
  const port = {
    current: () => env.p,
    update(patch: Partial<Project>) {
      const next = { ...env.p, ...patch }
      importLedgerSchema.parse(next.imports)
      env.p = next
    },
    async flush() {
      env.onSave()
      saved.push(env.p)
    },
    progress(next: ScanProgress) {
      log.push(next)
      env.watch(next)
    },
  }
  function run(source: Parameters<typeof runImport>[2]) {
    return runImport(port, req, source, new ScanPool(backend, req.lowMemory))
  }
  return Object.assign(env, { run })
}

test('a paused partial PDF round trips through the project archive and resumes only unfinished pages', async () => {
  const f = fixture()
  const first = file(1, 7, 'front.png'),
    second = file(6),
    third = file(2, 3, 'next.pdf')
  const source = start(first, second, third)
  f.watch = ({ file, page }) => {
    if (file === 2 && page === 2) f.control.abort()
  }
  const { row } = await f.run(source)
  f.checkClosed()
  assert.equal(row.state, 'paused')
  assert.deepEqual(summary(row), { through: 3, read: 3, remaining: 2, flagged: 0, failures: 0 })
  assert.equal(f.p.importWarnings?.[0], marker(row))
  assert.equal(unfinishedText(row.files[1]), 'Pages 3–6 not yet read')
  assert.deepEqual(f.pages, [1, 1, 2])
  assert.equal(f.p.scripts[2].scanMatch?.sourceDigest, row.files[1].sha)
  assert.equal(f.saved[1].scripts.length, 1)
  assert.equal(f.saved[1].imports?.[0].files[1].state, 'waiting')
  const g = fixture(unpackProject(packProject(f.p)))
  const resume = g.p.imports![0]
  assert.throws(() => reconnect(resume, selectFiles([third])), /Missing/)
  assert.throws(() => reconnect(resume, selectFiles([second, second, third])), /Multiple/)
  const files = reconnect(resume, selectFiles([third, first, second]))
  assert.equal(files.size, 2)
  const { row: done } = await g.run({ resume, files })
  assert.deepEqual(g.pages, [3, 4, 5, 6, 1, 2])
  assert.equal(done.state, 'complete')
  assert.equal(g.p.imports?.length, 1)
  assert.deepEqual(g.p.importWarnings, [])
  assert.equal(g.p.scripts.length, 9)
  assert.equal(new Set(g.p.scripts.map((s) => s.batchId + '/' + s.page)).size, 9)
  g.checkClosed()
})

test('resume checks content even when the path and size match, and protects settings and saved pages', async () => {
  const f = fixture()
  f.watch = ({ page }) => {
    if (page === 2) f.control.abort()
  }
  const { row } = await f.run(start(file(5)))
  const g = fixture(f.p)
  await assert.rejects(
    g.run({ resume: row, files: reconnect(row, selectFiles([file(5, 9)])) }),
    /contents have changed/
  )
  assert.deepEqual(g.pages, [])
  assert.deepEqual(g.p.scripts, f.p.scripts)
  g.checkClosed()
  const patch = { resume: row, files: reconnect(row, selectFiles([file(5)])) }
  const bad = fixture({ ...f.p, scripts: [f.p.scripts[0]] })
  await assert.rejects(bad.run(patch), /missing or has changed/)
  const corrupt = fixture({
    ...f.p,
    scripts: f.p.scripts.map((s) => ({ ...s, scanMatch: { sourceDigest: 'd'.repeat(64) } })),
  })
  await assert.rejects(corrupt.run(patch), /does not match the import checkpoint/)
  const edited = fixture({ ...f.p, retiredCodes: ['365789'] })
  await assert.rejects(edited.run(patch), /register changed/)
  await assert.rejects(edited.run(start(file(1))), /Resume or stop/)
  assert.throws(() => acknowledge(f.p, 'ignore'), /Resume or stop/)
})

test('manual work and review corrections made while the queue runs survive later checkpoints', async () => {
  const f = fixture()
  f.watch = ({ page }) => {
    if (page !== 2) return
    const [a] = f.p.scripts
    const checked = { ...a, status: 'reviewed' as const, answers: a.answers.map(() => 'B') }
    const manual = {
      ...a,
      id: 'outside',
      source: 'Manual',
      manual: true,
      scanMatch: undefined,
      image: '',
      batchId: 'marks',
    }
    f.p = { ...f.p, scripts: [checked, manual] }
  }
  const { row } = await f.run(start(file(13)))
  assert.equal(row.state, 'complete')
  assert.equal(row.files[0].read, 13)
  assert.equal(f.p.scripts[0].answers[0], 'B')
  assert.equal(f.p.scripts[0].status, 'reviewed')
  assert.equal(f.p.scripts[1].id, 'outside')
  assert.equal(f.p.scripts.length, 14)
  const saved = f.saved.map((p) => p.imports![0].files[0].read)
  assert.deepEqual(saved.slice(0, 2), [0, 1])
  assert.equal(saved.at(-1), 13)
  assert.ok(saved.every((v, i) => !i || (v - saved[i - 1] >= 0 && v - saved[i - 1] <= 5)))
  assert.ok((f.log.at(-1)?.saved || 0) >= 8)
  f.checkClosed()
})

test('stopping a batch keeps the active page, leaves a warning and records unread ranges', async () => {
  const f = fixture()
  f.req.stopping = () => true
  f.watch = ({ page }) => {
    if (page === 1) f.control.abort()
  }
  const { row } = await f.run(start(file(2), file(4, 3, 'later.pdf')))
  assert.equal(row.state, 'stopped')
  assert.equal(f.p.scripts.length, 1)
  assert.match(warning(row)!, /2 unfinished/)
  assert.match(new TextDecoder().decode(importReport(row, f.p.scripts)), /Page 2 not yet read/)
  assert.match(new TextDecoder().decode(importReport(row, f.p.scripts)), /File not yet read/)
  const resolved = acknowledge(f.p, 'Replaced pages')
  assert.equal(warning(resolved.imports![0]), undefined)
  assert.throws(() => withCheckpoint(f.p, row), /already finished/)
  f.checkClosed()
})

test('corrupt files, unsupported items, scanner tests and damaged pages are quarantined independently', async () => {
  const f = fixture()
  f.scan = (n) => ({ test: n === 2, fail: n === 4, unassigned: n === 3 })
  const { row } = await f.run(
    start(file(0, 2, '=bad.pdf'), file(1, 2, 'notes.txt'), file(5), file(1, 3, 'ok.JPEG'))
  )
  assert.equal(row.state, 'complete')
  assert.deepEqual(summary(row), { read: 4, flagged: 1, through: 6, remaining: 0, failures: 4 })
  assert.deepEqual(
    row.files.flatMap((s) => s.errors.map((e) => [e.page, e.kind])),
    [
      [0, 'unreadable'],
      [0, 'unsupported'],
      [2, 'test'],
      [4, 'unreadable'],
    ]
  )
  assert.deepEqual(
    f.p.scripts.map((s) => s.page),
    [1, 3, 5, 1]
  )
  assert.equal(f.p.importWarnings?.length, 1)
  assert.match(warning(row)!, /Plus 3 more/)
  assert.equal(receipt(row, f.p.scripts).get('Likely blank'), 1)
  assert.equal(receipt(row, f.p.scripts.slice(1)).get('Removed'), 1)
  const resolved = acknowledge(f.p, '=unsafe')
  assert.equal(resolved.imports?.[0].files[0].errors.length, 1)
  const rows = new TextDecoder().decode(importReport(resolved.imports![0], f.p.scripts))
  assert.match(rows, /'=bad\.pdf/)
  assert.match(rows, /'=unsafe/)
  assert.match(rows, /Scanner test skipped/)
  assert.match(rows, /Likely blank/)
  f.checkClosed()
})

test('a failed save stops worker activity at the checkpoint and the previously saved copy can resume', async () => {
  const f = fixture()
  const source = start(file(9))
  f.onSave = () => {
    if (f.p.scripts.length > 1) throw new Error('Storage full')
  }
  await assert.rejects(f.run(source), /Storage full/)
  assert.ok(f.pages.length > 1 && f.pages.length <= 6)
  assert.equal(f.saved.at(-1)?.scripts.length, 1)
  f.checkClosed()
  const g = fixture(f.saved.at(-1))
  const resume = g.p.imports![0]
  const { row } = await g.run({ resume, files: reconnect(resume, source.selected) })
  assert.deepEqual(g.pages, [2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(row.state, 'complete')
  g.checkClosed()
})

test('changes to the layout or active workspace interrupt the queue before mixing projects', async () => {
  const f = fixture()
  f.watch = ({ page }) => {
    if (page === 2) f.p = { ...f.p, retiredCodes: ['23456'] }
  }
  await assert.rejects(f.run(start(file(4))), /register changed/)
  assert.equal(f.p.scripts.length, 1)
  f.checkClosed()
  const g = fixture()
  g.watch = ({ page }) => {
    if (page === 2) g.p = fresh()
  }
  await assert.rejects(g.run(start(file(3))), /open project changed/)
  assert.equal(g.p.scripts.length, 0)
  g.checkClosed()
  const first = fresh(),
    changed = structuredClone(first)
  changed.preset.papers[0].questions[0].correct = 'B'
  assert.equal(await configuration(first), await configuration(changed))
  changed.preset.papers[0].questions[0].mode = 'all'
  assert.notEqual(await configuration(first), await configuration(changed))
})

test('checkpoints reject out-of-order pages, fabricated outcomes, repeat identifiers and premature completion', async () => {
  const f = fixture()
  f.watch = ({ page }) => {
    if (page === 2) f.control.abort()
  }
  const { row } = await f.run(start(file(5)))
  const [s] = row.files
  for (const files of [
    [{ ...s, read: 3 }],
    [{ ...s, through: 3 }],
    [{ ...s, errors: [{ page: 1, kind: 'test', message: 'Invalid' }] }],
    [{ ...s, sha: undefined }],
    [s, s],
  ]) {
    assert.equal(importLedgerSchema.safeParse([{ ...row, files }]).success, false)
  }
  assert.equal(importLedgerSchema.safeParse([{ ...row, state: 'complete' }]).success, false)
  assert.equal(
    importLedgerSchema.safeParse([{ ...row, acknowledged: { at: row.started, note: 'Done' } }]).success,
    false
  )
  assert.equal(workerCount(true), 1)
})

test('reopening after final pages were saved can finish without reselecting a file', async () => {
  const f = fixture()
  const { row } = await f.run(start(file(1)))
  assert.equal(row.state, 'complete')
  const g = fixture(f.saved.at(-2))
  const resume = g.p.imports![0]
  assert.equal(resume.state, 'active')
  assert.equal(summary(resume).remaining, 0)
  await g.run({ resume, files: reconnect(resume, []) })
  assert.equal(g.p.imports?.[0].state, 'complete')
  assert.deepEqual(g.pages, [])
  assert.deepEqual(g.p.importWarnings, [])
})

test('one-click marking policy is retained on an interrupted import', async () => {
  const f = fixture()
  f.watch = ({ page }) => {
    if (page === 1) f.control.abort()
  }
  const source = start(file(4))
  const { row } = await f.run({ ...source, policy: { ...policy, draftNames: 'confident' } })
  assert.equal(row.state, 'paused')
  const restored = unpackProject(packProject(f.p))
  assert.equal(restored.imports?.[0].draftNames, 'confident')
})
