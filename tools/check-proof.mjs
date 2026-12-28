/** Run after building the app. Uses only synthetic scans in a fresh local profile. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'
import { createCanvas } from '@napi-rs/canvas'
import { customPreset, createProject, rankRule } from '../src/data/presets.ts'
import { packProject, unpackProject } from '../src/core/archive.ts'
import { PAGE, plan } from '../src/scan/layout.ts'

function example(linked) {
  const preset = customPreset()
  preset.name = 'Spring Quiz'
  preset.awards = [rankRule('award', 'Merit', 1, 3, '#117960')]
  const paper = preset.papers[0]
  paper.fields[0].required = false
  const p = createProject(preset)
  p.sample = true
  const area = plan(paper).fields[0]
  const names = [
    'Amira Park',
    'Ben Fox',
    'Cleo Ray',
    'Emil Cole',
    'Finn Scott',
    'Indy Long',
    'Kit Todd',
    'Max Young',
    'Noor Wu',
    'Tom Liu',
    'Zoe Lake',
    'Zoë Lake',
    '',
  ]
  names.forEach((name, i) => {
    const canvas = createCanvas(Math.round(PAGE.width * 2), Math.round(PAGE.height * 2))
    const ctx = canvas.getContext('2d')
    ctx.scale(2, 2)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, PAGE.width, PAGE.height)
    ctx.fillStyle = '#24282f'
    ctx.font = 'bold 10px sans-serif'
    ctx.fillText('Name', area.x + 2, area.y + area.h * 0.65)
    ctx.font = 'italic 16px serif'
    ctx.fillText(name, area.x + area.labelWidth + 6, area.y + area.h * 0.65)
    ctx.fillRect(area.x + area.labelWidth, area.y + area.h * 0.78, area.w - area.labelWidth, 0.65)
    const code = linked && name ? String(100 + i) : ''
    if (code) p.roster.push({ code, name, paperId: paper.id, email: '', fields: {} })
    p.scripts.push({
      id: 's' + i,
      paperId: paper.id,
      source: 'Hall A.pdf',
      page: i + 1,
      image: canvas.toDataURL('image/jpeg'),
      answers: paper.questions.map((_, j) => (j >= i ? 'A' : 'C')),
      fields: { name: i === 11 ? 'Zoe Lake' : name },
      studentCode: code,
      email: '',
      issues: name ? [] : [{ kind: 'registration', message: 'Missing corner' }],
      registerName: code ? name : undefined,
      status: 'reviewed',
      batchId: 'spring',
    })
  })
  p.confirmed = true
  return p
}
const output = resolve(process.env.PROOF_DIR || '.tmp/proof')
await mkdir(output, { recursive: true })
const profile = await mkdtemp(join(output, 'profile-'))
const app = await electron.launch({
  executablePath: process.env.AUTOMARK_RUNTIME || undefined,
  args: [
    ...(process.env.ELECTRON_TEST_CI ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : []),
    '--user-data-dir=' + profile,
    process.env.AUTOMARK_ENTRY || '.',
  ],
  cwd: process.cwd(),
  timeout: 90000,
  env: { ...process.env, HOME: profile, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile },
})
let page
try {
  page = await app.firstWindow({ timeout: 90000 })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) errors.push('External request during proofreading')
  })
  page.setDefaultTimeout(30000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true }).first()
  const click = (name, root) => button(name, root).click()
  const filter = page.getByLabel('Choose names to check')
  const order = page.getByLabel('Sort names')
  const rows = page.locator('.proof-row')
  const focus = page.locator('.proof-focus')
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page
      .locator('body, .canvas, .name-proof, .proof-row, .proof-tools, .tabs')
      .evaluateAll((nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className))
    assert.deepEqual(overflow, [])
    await page.screenshot({ path: join(output, name + '.png') })
  }
  for (const linked of [true, false]) {
    const mode = linked ? 'register' : 'manual'
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      linked ? [1366, 823] : [984, 672]
    )
    const p = example(linked)
    const file = join(profile, mode + '.amproj')
    await writeFile(file, packProject(p))
    const [dialog] = await Promise.all([page.waitForEvent('filechooser'), click('Open project')])
    await dialog.setFiles(file)
    await page.locator('.overview').waitFor()
    await page
      .getByRole('navigation')
      .getByRole('button', { name: /Awards/ })
      .click()
    await click('Proofread names')
    await rows.first().waitFor()
    assert.equal(await rows.count(), 8)
    await click('Next names')
    assert.equal(await rows.count(), 5)
    await click('Previous names')
    await filter.selectOption('missing')
    assert.equal(await rows.count(), 1)
    await rows.first().getByText('No name', { exact: true }).waitFor()
    await rows.first().getByText('View full sheet').click()
    await page.locator('.inspector-frame img').waitFor()
    assert.equal(await button('Centre on name').count(), 0)
    await page.keyboard.press('Escape')
    await filter.selectOption('repeat')
    assert.equal(await rows.count(), 2)
    await order.selectOption('source')
    const labels = await rows
      .locator('button')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
    assert.equal(new Set(labels).size, 4)
    await shot(mode + '-repeats')
    await rows.last().locator('.proof-original').click()
    await page.locator('.inspector-frame img').waitFor()
    await click('Zoom in')
    await click('High contrast')
    await page.keyboard.press('Escape')
    if (linked) {
      await filter.selectOption('different')
      assert.equal(await rows.count(), 1)
      await rows.first().getByText('Register shows Zoë Lake').waitFor()
    } else {
      await filter.selectOption('typed')
      assert.equal(await rows.count(), 8)
      await click('Next names')
    }
    const row = rows.filter({ hasText: 'Page 12 ·' })
    const edit = async () => {
      await row.getByRole('button', { name: /Review script/ }).click()
      await button('Back to names').waitFor()
      return page.locator('.rv-field input[maxlength="100"]').first()
    }
    const initial = await edit()
    await page.waitForFunction(() => document.activeElement?.matches('.rv-field input[maxlength="100"]'))
    assert.equal(await initial.inputValue(), 'Zoe Lake')
    await click('Back to names')
    await focus.waitFor()
    assert.equal(await filter.inputValue(), linked ? 'different' : 'typed')
    assert.equal(await order.inputValue(), 'source')
    const field = await edit()
    if (linked) assert.equal(await button('Save review').isDisabled(), true)
    await field.fill('Zoë Lake')
    await click('Save review')
    await focus.getByText('Zoë Lake', { exact: true }).waitFor()
    assert.equal(await order.inputValue(), 'source')
    assert.equal(await filter.inputValue(), linked ? 'all' : 'typed')
    assert.match(await focus.innerText(), /Page 12/)
    await shot(mode + '-corrected')
    await page.getByText('Saved locally', { exact: true }).waitFor()
    const saved = join(profile, mode + '-corrected.amproj')
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    }, saved)
    await click('Export project')
    await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 60000 })
    const after = unpackProject(new Uint8Array(await readFile(saved)))
    assert.equal(after.confirmed, false)
    assert.deepEqual(after.roster, p.roster)
    assert.equal(after.scripts[11].fields.name, 'Zoë Lake')
    assert.equal(after.scripts[10].fields.name, 'Zoe Lake')
    assert.deepEqual(
      after.scripts.map((s) => s.answers),
      p.scripts.map((s) => s.answers)
    )
    assert.deepEqual(
      after.scripts.map((s) => s.image),
      p.scripts.map((s) => s.image)
    )
    console.log(
      mode,
      'verified repeat, blank, zoom, correction, return position, register and saved scan integrity'
    )
    await click('All projects')
    await page.locator('.hero').waitFor()
    await page.waitForFunction(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  }
  assert.deepEqual(errors, [])
} catch (err) {
  await page?.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw err
} finally {
  // A failed assertion may leave the test in the middle of an edit.
  // Tear down the isolated profile without a blocking native prompt.
  await app
    .evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
    })
    .catch(() => {})
  await app.close().catch(() => {})
}
