/** After building, run node --import tsx tools/check-fallback.mjs.
 * Use --missing-only to check manual entry before the weights are available. */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createCanvas } from '@napi-rs/canvas'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { packProject, unpackProject } from '../src/core/archive.ts'
import { createProject, customPreset } from '../src/data/presets.ts'
import { PAGE, plan } from '../src/scan/layout.ts'

const name = 'Alex Green'
function example() {
  const project = createProject(customPreset(), 'Offline reader fixture')
  project.sample = true
  const paper = project.preset.papers[0]
  const box = plan(paper).fields[0]
  const canvas = createCanvas(Math.round(PAGE.width * 2), Math.round(PAGE.height * 2))
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, PAGE.width, PAGE.height)
  ctx.fillStyle = '#171717'
  ctx.font = '16px sans-serif'
  ctx.fillText(name.toUpperCase(), box.x + box.labelWidth + 6, box.y + box.h * 0.65)
  project.scripts.push({
    id: 's1',
    paperId: paper.id,
    source: 'Synthetic.pdf',
    page: 1,
    batchId: 'offline',
    image: canvas.toDataURL('image/jpeg'),
    answers: paper.questions.map(() => 'A'),
    fields: {},
    studentCode: '',
    email: '',
    status: 'pending',
    issues: [{ kind: 'field', fieldId: 'name', message: 'Check the missing Name.' }],
  })
  return project
}

// Substitute only the desktop bridge. Observe the production worker's messages
// without intercepting its inputs, supplying predictions or editing any files.
function instrument() {
  const audit = (window.readerAudit = { calls: [], replies: [] })
  window.desktop = {
    version: '2.0.0',
    async readLine(model, pixels) {
      audit.calls.push([model, pixels instanceof Float32Array && pixels.length])
      throw new Error('Simulated unavailable native binding')
    },
    async stopReader() {},
    async save(filename, bytes) {
      if (!filename.endsWith('.amproj')) throw new Error('Unexpected export')
      audit.saved = Array.from(bytes)
      return true
    },
  }
  window.Worker = class extends Worker {
    constructor(url, options) {
      super(url, options)
      if (new URL(url, location.href).pathname.includes('/recognition.worker-'))
        this.addEventListener('message', ({ data }) => {
          if (data.result) audit.replies.push(data.result)
        })
    }
  }
}

const classic = ['vocabulary.json', 'encoder_model_quantized.onnx', 'decoder_model_merged_quantized.onnx']
const runtime = ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']
const assets = {
  enhanced: ['large-names.onnx', 'names.onnx', ...classic, ...runtime],
  classic: [...classic, ...runtime],
  fast: ['names.onnx', ...runtime],
  missing: ['names.onnx', 'large-names.onnx', 'vocabulary.json'],
}

async function check(browser, origin, missing) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const errors = []
  const loaded = new Set()
  try {
    await context.routeWebSocket('**/*', (socket) => {
      errors.push('Unexpected WebSocket')
      return socket.close()
    })
    await context.route('**/*', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if ((url.origin !== origin && url.protocol !== 'data:') || request.method() !== 'GET') {
        errors.push('Blocked unexpected request to ' + url.origin)
        return route.abort()
      }
      if (missing && url.pathname.startsWith('/handwriting/')) return route.fulfill({ status: 404 })
      return route.continue()
    })
    context.on('response', (response) => {
      const path = new URL(response.url()).pathname
      if (!/^\/(handwriting|runtime)\//.test(path)) return
      if (response.status() !== (missing ? 404 : 200)) errors.push(path + ' returned ' + response.status())
      loaded.add(path.split('/').pop())
    })
    await context.addInitScript(instrument)
    const page = await context.newPage()
    page.on('pageerror', (err) => errors.push(err.message))
    const project = example()
    await page.goto(origin)
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open project', exact: true }).click(),
    ])
    await chooser.setFiles({
      name: 'Synthetic.amproj',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(packProject(project)),
    })
    await page.locator('.overview').waitFor()
    await page
      .getByRole('navigation')
      .getByRole('button', { name: /Review/ })
      .click()
    await page.locator('.rapid-name-button').click()
    const dialog = page.locator('dialog[open]')
    const input = dialog.getByPlaceholder('Type the name as written')
    const toggle = dialog.getByLabel('Offline suggestions')
    assert.equal(await toggle.isChecked(), false)
    for (const mode of missing ? ['missing'] : ['enhanced', 'classic', 'fast']) {
      loaded.clear()
      if (mode === 'missing' || mode === 'enhanced') await toggle.check()
      else await dialog.getByLabel('Reader', { exact: true }).selectOption(mode)
      assert.ok(await dialog.getByLabel('Multiple passes').isChecked())
      const status = dialog.locator('.reading-status')
      // A previous mode's completed status can linger until React runs its effect.
      await page.waitForFunction(
        () =>
          window.readerAudit.replies.some((r) => !r.pending) ||
          document.querySelector('.reading-status')?.textContent.includes('Reader unavailable.'),
        undefined,
        { timeout: 315000 }
      )
      await status
        .filter({ hasText: /Check against the scan before saving|Enter the name manually/ })
        .waitFor()
      const { calls, replies } = await page.evaluate(() => ({
        calls: window.readerAudit.calls.splice(0),
        replies: window.readerAudit.replies.splice(0),
      }))
      assert.deepEqual(errors, [])
      assert.deepEqual(loaded, new Set(assets[mode]), mode + ' local resources')
      const expected = []
      if (mode === 'enhanced' || missing) expected.push(['enhanced', 3 * 384 * 48])
      if (mode !== 'fast') expected.push(['classic', 3 * 384 * 384])
      assert.deepEqual(calls, expected, mode + ' native attempts')
      assert.equal(await input.inputValue(), '', 'A prediction must never fill or save a name')
      assert.ok(await dialog.getByRole('button', { name: /^Finish/ }).isDisabled())
      if (missing) {
        assert.equal(replies.length, 1)
        assert.equal(replies[0].error, true)
        assert.deepEqual(replies[0].readings, [])
        assert.match(await status.innerText(), /Reader unavailable\. Enter the name manually\./)
        assert.equal(await status.locator('[data-reading]').count(), 0)
      } else {
        // Confidence filtering may withhold a single reader's output. A failed
        // engine on either pass must fail this test even if another read succeeds.
        assert.deepEqual(
          replies.map((r) => !!r.pending),
          [true, false]
        )
        for (const result of replies) {
          assert.ok(!result.error && !result.incomplete && !result.fallback, mode + ' failed a check')
          assert.ok(Array.isArray(result.readings))
        }
        const offered = (await status.locator('[data-reading]').count()) > 0
        assert.equal(offered, replies[1].readings.length > 0)
        if (mode === 'enhanced') assert.ok(offered, 'Expected a suggestion for clear synthetic lettering')
        console.log(mode, 'completed both WebAssembly passes with local assets')
      }
    }
    await input.fill(name)
    await input.press('Enter')
    await dialog.getByText('1 of 1 names saved').waitFor()
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await page.getByText('Saved locally', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Export project', exact: true }).click()
    await page.waitForFunction(() => window.readerAudit.saved !== undefined)
    const saved = unpackProject(Uint8Array.from(await page.evaluate(() => window.readerAudit.saved)))
    assert.equal(saved.confirmed, false)
    assert.deepEqual(saved.roster, [])
    assert.equal(saved.scripts.length, 1)
    const [script] = saved.scripts
    assert.deepEqual(script.fields, { name })
    assert.equal(script.status, 'reviewed')
    assert.deepEqual(script.answers, project.scripts[0].answers)
    assert.ok(script.image === project.scripts[0].image, 'Scan changed during name entry')
    assert.deepEqual(errors, [])
    console.log(missing ? 'Missing weights' : 'Missing binding', 'manual save and export verified offline')
  } finally {
    await context.close()
  }
}

// Serve the built assets only. Loading the development config would copy files.
const server = await preview({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false,
  envDir: false,
  appType: 'mpa',
  preview: { host: '127.0.0.1', port: 0, cors: false, headers: { 'Cache-Control': 'no-store' } },
})
let browser
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  await check(browser, origin, true)
  if (!process.argv.includes('--missing-only')) await check(browser, origin, false)
} finally {
  await Promise.all([browser?.close(), server.close()])
}
