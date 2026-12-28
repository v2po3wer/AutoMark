/** node --import tsx tools/check-library.mjs
 * Exercise real IndexedDB transactions with synthetic scans and an isolated
 * browser context. The loopback origin is fulfilled in memory by Playwright.
 */
import assert from 'node:assert/strict'
import { build } from 'vite'
import { chromium } from 'playwright'
import { createCanvas } from '@napi-rs/canvas'
import { createProject, customPreset } from '../src/data/presets.ts'
import { packProject, unpackProject } from '../src/core/archive.ts'

function example() {
  const p = createProject(customPreset(), 'Practice')
  const paper = p.preset.papers[0]
  p.sample = true
  const canvas = createCanvas(48, 32)
  const ctx = canvas.getContext('2d')
  for (const [index, name] of ['Test First', 'Test Second'].entries()) {
    ctx.fillStyle = index ? '#008844' : '#442288'
    ctx.fillRect(0, 0, 48, 32)
    const page = index + 1
    const code = String(1000 + page)
    p.roster.push({ name, code, email: '', fields: {}, paperId: paper.id })
    p.scripts.push({
      id: 'page' + page,
      paperId: paper.id,
      source: 'Practice.pdf',
      page,
      image: canvas.toDataURL('image/jpeg'),
      answers: paper.questions.map((q) => q.correct),
      fields: { name },
      studentCode: code,
      email: '',
      registerName: name,
      issues: [],
      status: 'reviewed',
      batchId: 'test',
      writtenFields: ['name'],
    })
  }
  p.retiredCodes = ['9000']
  p.sent = { page1: '2026-01-03T00:00:00.000Z' }
  return unpackProject(packProject(p))
}

const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: { write: false, lib: { entry: 'src/core/library.ts', formats: ['iife'], name: 'AutoMarkLibrary' } },
})
const chunk = [result]
  .flat()
  .flatMap((r) => r.output)
  .find((entry) => entry.type === 'chunk' && entry.isEntry)
assert.ok(chunk)
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ['--disable-background-networking'],
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const origin = 'http://127.0.0.1:9876/'
  await page.route('**/*', (route) => {
    if (route.request().url() === origin)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Local test</title>' })
    errors.push('Unexpected request')
    return route.abort()
  })
  await page.goto(origin)
  await page.addScriptTag({ content: chunk.code })
  const current = example()
  const changed = {
    ...current,
    scripts: current.scripts.slice(1),
    expectedScripts: { [current.preset.papers[0].id]: 0 },
  }
  const snapshots = await page.evaluate(
    async ({ current, changed }) => {
      const api = window.AutoMarkLibrary
      const queue = new api.SaveQueue()
      const { id } = current
      const read = () => api.readProject(id)
      async function fail(op) {
        try {
          await op()
        } catch {
          return
        }
        throw new Error('Expected the interrupted operation to fail.')
      }
      const originalOpen = IDBFactory.prototype.open
      let db
      IDBFactory.prototype.open = () => {
        throw new DOMException('Transient open error', 'UnknownError')
      }
      await fail(() => api.listRecent())
      IDBFactory.prototype.open = function (...args) {
        const req = originalOpen.apply(this, args)
        req.addEventListener('success', () => {
          db = req.result
        })
        return req
      }
      await queue.put(current)
      const setup = await api.readSetup(id)
      const reopened = await read()

      // Delete a scan and induce a real synchronous DataCloneError while
      // enqueuing the project. Its prior image must still be readable.
      await fail(() => queue.put({ ...changed, invalid: () => {} }))
      const afterThrow = await read()

      const stores = IDBObjectStore.prototype
      const put = stores.put
      stores.put = function (...args) {
        const req = put.apply(this, args)
        if (this.name === 'recent') req.onsuccess = () => this.transaction.abort()
        return req
      }
      await fail(() => queue.put(changed))
      stores.put = put
      const afterAbort = await read()

      const remove = stores.delete
      stores.delete = function (key) {
        if (this.name === 'recent') throw new DOMException('Interrupted removal', 'UnknownError')
        return remove.call(this, key)
      }
      await fail(() => api.forgetProject(id))
      stores.delete = remove
      const afterRemoval = await read()

      await queue.put(changed)
      const retry = await read()
      await Promise.all([queue.put(current), queue.put(changed), queue.put(current)])
      const latest = await read()

      // Reproduce a forced database close and loss of the backing store while
      // the editor still holds a complete copy. Saving must rewrite all scans.
      const closed = db
      closed.close()
      closed.dispatchEvent(new Event('close'))
      await new Promise((resolve, reject) => {
        // The last getAll can finish before its transaction. A blocked event
        // while close drains that transaction is temporary. Require the actual
        // deletion to succeed before saving, and fail if it stays blocked.
        const req = indexedDB.deleteDatabase(closed.name)
        const timer = setTimeout(() => reject(new Error('Database deletion stayed blocked.')), 5000)
        req.onsuccess = () => {
          clearTimeout(timer)
          resolve()
        }
        req.onerror = () => {
          clearTimeout(timer)
          reject(req.error)
        }
      })
      await queue.put(current)
      if (db === closed) throw new Error('The previous connection was reused after closing.')
      IDBFactory.prototype.open = originalOpen
      const restored = await read()
      const recent = await api.listRecent()
      await api.forgetProject(id)
      await fail(read)
      return {
        setup,
        reopened,
        afterThrow,
        afterAbort,
        afterRemoval,
        retry,
        latest,
        restored,
        recent,
        remaining: await api.listRecent(),
      }
    },
    { current, changed }
  )
  const { setup, retry, recent, remaining, ...originals } = snapshots
  for (const [label, p] of Object.entries(originals)) assert.deepEqual(p, current, label)
  assert.deepEqual(setup, current.preset)
  assert.deepEqual(retry, changed)
  assert.deepEqual(unpackProject(packProject(retry)), changed)
  assert.equal(recent.length, 1)
  assert.equal(recent[0].count, 2)
  assert.deepEqual(remaining, [])
  assert.deepEqual(errors, [])
  console.log(
    'Library passed opening, rollback, retry, queued saves, scan recovery, portable export and removal'
  )
} finally {
  await browser.close()
}
