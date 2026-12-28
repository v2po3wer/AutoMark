/** Exercise the packaged staff features using the fictional demo, no external services. */
import { _electron as electron, chromium } from 'playwright'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
const out = resolve('.tmp/demo')
await mkdir(out, { recursive: true })
const profile = await mkdtemp(resolve('.tmp/test-features-'))
const windows = process.argv.includes('--windows')
const app = windows
  ? await chromium.connectOverCDP('http://127.0.0.1:55317')
  : await electron.launch({
      executablePath: process.env.AUTOMARK_RUNTIME || undefined,
      args: [
        ...(process.env.ELECTRON_TEST_CI ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : []),
        '--user-data-dir=' + profile,
        process.env.AUTOMARK_ENTRY || '.',
      ],
      env: { ...process.env, HOME: profile, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile },
    })
let p
try {
  p = windows
    ? app
        .contexts()
        .flatMap((c) => c.pages())
        .find((w) => w.url() === 'amark://local/')
    : await app.firstWindow()
  if (windows) await p.locator('.hero').waitFor({ timeout: 120000 })
  if (!windows)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1336, 850))
  p.setDefaultTimeout(60000)
  const errors = []
  const urls = []
  const loaded = new Set()
  p.on('response', (resp) => {
    if (resp.status() >= 400) errors.push('Resource ' + resp.url() + ' status ' + resp.status())
  })
  p.on('request', (req) => {
    if (/^https?:/.test(req.url())) urls.push(req.url())
    if (req.url().includes('/handwriting/')) loaded.add(req.url().split('/').at(-1))
  })
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.type(), m.text().slice(0, 200))
  })
  p.on('pageerror', (err) => errors.push(err.message))
  const shot = async (n) => {
    await p.waitForTimeout(140)
    await p.screenshot({ path: join(out, n + '.png') })
  }
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  const nav = (name) => p.locator('nav').getByRole('button', { name }).first().click()
  const dialog = p.locator('dialog[open]')
  const input = p.getByPlaceholder('Type the name as written')
  assert.equal(await p.evaluate(() => window.desktop.version), '2.0.0')
  console.log(await p.evaluate(() => [window.desktop.version, navigator.userAgent]))
  await p.getByText('AutoMark Community', { exact: true }).first().waitFor()
  await shot('home')
  await p.getByRole('button', { name: /Open demo/ }).click()
  await nav('Scan inbox')
  await click('Read names from sheets')
  await input.waitFor()
  const status = dialog.getByRole('status').first()
  await status.filter({ hasText: /Use “|No clear|unavailable/ }).waitFor({ timeout: 110000 })
  await dialog
    .getByText('Check against the scan before saving.', { exact: true })
    .waitFor({ timeout: 110000 })
  assert.match(await status.innerText(), /Kim Vale/i)
  assert.equal(
    await dialog
      .getByText(/Enhanced unavailable|Reader unavailable|Check incomplete|Some checks unavailable/)
      .count(),
    0
  )
  if (process.env.AUTOMARK_CHECK_FALLBACK) {
    assert.deepEqual([...loaded].sort(), [
      'decoder_model_merged_quantized.onnx',
      'encoder_model_quantized.onnx',
      'large-names.onnx',
      'names.onnx',
      'vocabulary.json',
    ])
    console.log('Local fallback loaded all four ONNX models and vocabulary')
  }
  if (process.env.AUTOMARK_CHECK_NATIVE) {
    // The compact reader always runs in the web worker. Classic and Base
    // should stay in the local native process when its binding is installed.
    assert.deepEqual([...loaded], ['names.onnx'])
    for (const model of ['classic', 'enhanced']) {
      const result = await p.evaluate(async (model) => {
        const input = new Float32Array(3 * (model === 'classic' ? 384 : 48) * 384).fill(1)
        const prediction = await window.desktop.readLine(model, input)
        return !!prediction && Number.isFinite(prediction.mean) && Number.isFinite(prediction.min)
      }, model)
      assert.ok(result, 'Packaged CPU reader unavailable for ' + model)
    }
  }

  assert.equal(await input.inputValue(), '')
  await shot('names')
  await input.fill('My correction')
  await input.press('Alt+ArrowRight')
  await click('Keep editing')
  await p.waitForFunction(
    () => document.activeElement?.getAttribute('placeholder') === 'Type the name as written'
  )
  await p.keyboard.type('s')
  assert.equal(await input.inputValue(), 'My corrections')
  await input.press('Alt+2')
  assert.equal(await input.inputValue(), 'My corrections')
  await input.fill('Kim Vale')
  await input.press('Enter')
  await dialog.getByText('Name 2 of 2').waitFor()
  await dialog.getByLabel('Offline suggestions').uncheck()
  await input.fill('Ivo Ash')
  await input.press('Enter')
  await dialog.getByText('2 of 2 names saved').waitFor()
  await click('Done')
  const dbs = await p.evaluate(async () => await indexedDB.databases())
  assert.ok(dbs.find((x) => x.name === 'automark-community-library-v2'))
  await nav('Awards')
  await click('Assignments')
  await click('Confirm results')
  await dialog.getByRole('button', { name: 'Confirm results', exact: true }).click()
  await p.locator('.note.ok').waitFor()
  await nav('Print & email')
  await click('Email')
  await click('Generate addresses')
  await p.getByLabel('School domain', { exact: true }).fill('example.org')
  await p.getByLabel('Year joined for P1', { exact: true }).fill('2025')
  await click('Preview addresses')
  await shot('preview')
  const expected = ['amoss_a25', 'zlake_b25', 'kvale_a25', 'iash_b25'].map((x) => x + '@example.org')
  assert.equal(await p.getByLabel('Address for Kim Vale').inputValue(), expected[2])
  await p.getByRole('checkbox', { name: /I have checked the addresses/ }).check()
  await click('Use 4 addresses')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await p.locator('input[type=password]').count(), 0)
  assert.match(await p.locator('.delivery-rows').innerText(), /kvale_a25@example.org/)
  if (!windows) {
    const dest = join(profile, 'drafts.zip')
    await app.evaluate(({ dialog }, dest) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest })
    }, dest)
    await click('Save 4 drafts in ZIP')
    await p.waitForTimeout(500)
    await dialog.waitFor({ state: 'hidden' })
    const drafts = Object.values(unzipSync(await readFile(dest))).map((bytes) =>
      new TextDecoder().decode(bytes)
    )
    assert.equal(drafts.length, 4)
    for (const to of expected)
      assert.equal(
        drafts.filter((d) => d.includes('To: ' + to + '\r\n') && d.includes('application/pdf')).length,
        1
      )
  }
  await nav('Overview')
  await nav('Print & email')
  await click('Email')
  assert.doesNotMatch(await p.locator('.delivery-rows').innerText(), /kvale_a25@example.org/)
  await click('Generate addresses')
  assert.equal(await p.getByLabel('Year joined for P1', { exact: true }).inputValue(), '2025')
  await click('Cancel')
  await click('All projects')
  await click('New competition')
  await p.locator('nav').first().waitFor()
  console.log('Demo, reader, manual review, email rule and new project passed')
  assert.deepEqual(errors, [])
  assert.deepEqual(urls, [])
  await p.waitForFunction(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
} catch (e) {
  if (p) {
    await p.screenshot({ path: join(out, 'last.png') }).catch(() => {})
    console.error('Last screen saved in', out, (await p.locator('body').innerText()).slice(-900))
  }
  throw e
} finally {
  if (windows) await p?.close()
  await app.close()
}
