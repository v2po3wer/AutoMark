import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ingest } from '../src/core/batch'
import { createProject, customPreset } from '../src/data/presets'

type Scans = NonNullable<Parameters<typeof ingest>[5]>
const file = (name: string) => new File([], name + '.pdf')

// Exercise the real batch loop with synthetic pixels and asynchronous worker
// events. Browser PDF rendering is covered separately by the optical tests.
function fixture(failures: boolean) {
  const started: Reader[] = []
  const rendered: number[] = []
  let closed = 0
  class Reader {
    onmessage?: (e: { data: unknown }) => void
    onerror?: (e: { message: string; preventDefault(): void }) => void
    onmessageerror?: () => void
    terminated = 0
    failed = false
    constructor() {
      started.push(this)
      if (failures && started.length === 1) {
        queueMicrotask(() => this.onerror?.({ message: 'Startup failed', preventDefault() {} }))
      }
    }
    postMessage({ pixels }: { pixels: ImageData }) {
      if (this.failed) throw new Error('Reused a failed worker')
      const page = pixels.data[0]
      if (failures && [1, 3, 4, 6].includes(page)) {
        this.failed = true
        if (page === 1) return
        if (page === 3) return setImmediate(() => this.onmessageerror?.())
        if (page === 4) return queueMicrotask(() => this.onmessage?.({ data: { error: 'Bad image' } }))
        throw new Error('Transfer failed')
      }
      const scannerTest = failures && page === 2 ? 'conflict' : undefined
      const read = {
        paperId: '',
        studentCode: '',
        scannerTest,
        answers: [],
        fields: {},
        issues: [],
        ink: [],
        image: '',
      }
      queueMicrotask(() => this.onmessage?.({ data: { read } }))
    }
    terminate() {
      this.terminated++
    }
  }
  const scans: Scans = {
    async openPDF() {
      return {
        numPages: 8,
        async destroy() {
          closed++
        },
      } as Awaited<ReturnType<Scans['openPDF']>>
    },
    async scanPixels(_, page) {
      rendered.push(page)
      return { width: 1, height: 1, data: Uint8ClampedArray.of(page, 0, 0, 255) } as ImageData
    },
    startWorker: () => new Reader() as unknown as Worker,
  }
  function checkClosed() {
    assert.equal(closed, 1)
    assert.ok(started.length)
    for (const worker of started) {
      assert.equal(worker.terminated, 1)
      assert.equal(worker.onmessage, null)
      assert.equal(worker.onerror, null)
      assert.equal(worker.onmessageerror, null)
    }
  }
  return { scans, rendered, started, checkClosed }
}

test('batch readers recover from startup, transfer and read failures in page order', async () => {
  const { scans, checkClosed } = fixture(true)
  const progress: number[] = []
  const result = await ingest(
    [file('Mixed')],
    createProject(customPreset()),
    'standard',
    (p) => progress.push(p.page),
    new AbortController().signal,
    scans
  )
  assert.deepEqual(progress, [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(
    result.added.map((s) => s.page),
    [5, 7, 8]
  )
  assert.deepEqual(result.errors, [
    'Mixed.pdf · page 1 · Startup failed',
    'Mixed.pdf · page 2 · Scanner test skipped. Use Test scanner to check it.',
    'Mixed.pdf · page 3 · The scan reader returned an unreadable page.',
    'Mixed.pdf · page 4 · Bad image',
    'Mixed.pdf · page 6 · Transfer failed',
  ])
  checkClosed()
})

test('stopping retains the active group, reports remaining files and releases workers', async () => {
  const { scans, rendered, checkClosed } = fixture(false)
  const controller = new AbortController()
  const result = await ingest(
    [file('First'), file('Second')],
    createProject(customPreset()),
    'standard',
    ({ page }) => {
      if (page === 1) controller.abort()
    },
    controller.signal,
    scans
  )
  assert.equal(result.stopped, true)
  assert.ok(rendered.length >= 1 && rendered.length <= 3)
  assert.deepEqual(
    result.added.map((s) => s.page),
    rendered
  )
  assert.deepEqual(result.errors, [
    'First.pdf · Stopped before pages ' + (rendered.length + 1) + '–8.',
    'Second.pdf · Stopped before this file was imported.',
  ])
  checkClosed()
})

test('a cancelled batch never allocates a worker', async () => {
  const { scans, rendered, started } = fixture(false)
  const result = await ingest(
    [file('Skip')],
    createProject(customPreset()),
    'standard',
    () => {},
    AbortSignal.abort(),
    scans
  )
  assert.equal(result.stopped, true)
  assert.equal(started.length, 0)
  assert.deepEqual(rendered, [])
  assert.deepEqual(result.errors, ['Skip.pdf · Stopped before this file was imported.'])
})

test('constructor and rendering failures are local to their pages', async () => {
  const { scans, checkClosed } = fixture(false)
  const { startWorker, scanPixels } = scans
  scans.startWorker = () => {
    scans.startWorker = startWorker
    throw new Error('Cannot start worker')
  }
  scans.scanPixels = async (pdf, page) => {
    if (page === 4) throw new Error('Cannot render page')
    return scanPixels(pdf, page)
  }
  const result = await ingest(
    [file('Scan')],
    createProject(customPreset()),
    'standard',
    () => {},
    new AbortController().signal,
    scans
  )
  assert.deepEqual(
    result.added.map((s) => s.page),
    [2, 3, 5, 6, 7, 8]
  )
  assert.deepEqual(result.errors, [
    'Scan.pdf · page 1 · Cannot start worker',
    'Scan.pdf · page 4 · Cannot render page',
  ])
  checkClosed()
})
