/** Exercise the real scoring preview, staff exports and both packet lists using a fictional competition. */
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'
import { createCanvas } from '@napi-rs/canvas'
import { unzipSync, strFromU8 } from 'fflate'
import Papa from 'papaparse'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { customPreset, createProject, rankRule, newPaper } from '../src/data/presets.ts'
import { packProject, unpackProject } from '../src/core/archive.ts'
import { rankProject } from '../src/core/scoring.ts'

const names = ['Wren Oak', 'Iris Vale', 'Cory Bay', 'Marin Dale', 'Tess River', 'Alex Row']
const preset = customPreset()
preset.name = 'Festival Quiz'
preset.papers.push(newPaper(2))
preset.awards = [rankRule('sample-award', 'Merit', 1, 1, '#117960')]
const project = createProject(preset)
project.sample = true
project.confirmed = true
for (const [i, name] of names.entries()) {
  const canvas = createCanvas(400, 200)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 400, 200)
  ctx.fillStyle = 'black'
  ctx.fillText(name, 20, 45)
  const paper = preset.papers[i % 2]
  project.scripts.push({
    id: 'result' + i,
    paperId: paper.id,
    page: i + 1,
    source: 'Hall.pdf',
    image: canvas.toDataURL('image/jpeg'),
    answers: paper.questions.map((_, j) => (j < Math.floor(i / 2) ? 'C' : 'A')),
    fields: { name },
    studentCode: '',
    email: 'entry' + i + '@school.example.org',
    issues: [],
    status: 'reviewed',
    batchId: 'sample',
  })
}
const original = rankProject(project)
assert.equal(original.length, 6)
const out = resolve('.tmp/results-check')
await mkdir(out, { recursive: true })
const folder = await mkdtemp(join(out, 'run-'))
const source = join(folder, 'original.amproj')
await writeFile(source, packProject(project))
const app = await electron.launch({
  executablePath: process.env.AUTOMARK_RUNTIME || undefined,
  args: [
    ...(process.env.ELECTRON_TEST_CI ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : []),
    '--user-data-dir=' + folder,
    process.env.AUTOMARK_ENTRY || '.',
  ],
  env: { ...process.env, HOME: folder, XDG_CONFIG_HOME: folder, XDG_CACHE_HOME: folder },
  timeout: 90000,
})
let page
try {
  page = await app.firstWindow({ timeout: 90000 })
  page.setDefaultTimeout(50000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('request', (req) => {
    if (/^(https?|wss?):/.test(req.url())) errors.push('External resource requested')
  })
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = (name) => btn(name).click()
  const nav = (name) => page.locator('nav').getByRole('button', { name }).first().click()
  const open = page.locator('dialog[open]')
  const save = async (name, action) => {
    const file = join(folder, name)
    await app.evaluate(({ dialog }, dest) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest })
    }, file)
    await click(action)
    const end = Date.now() + 65000
    do {
      try {
        return await readFile(file)
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
      await page.waitForTimeout(120)
    } while (Date.now() < end)
    throw Error('Timed out waiting for ' + name)
  }
  const csv = (bytes) => {
    const parsed = Papa.parse(bytes.toString('utf8'), { header: true, skipEmptyLines: true })
    assert.deepEqual(parsed.errors, [])
    return parsed.data
  }
  await page.locator('.hero').waitFor()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('Open project')])
  await chooser.setFiles(source)
  await page.locator('.overview').waitFor()
  await nav('Results')
  await click('What-if scoring')
  const paper = page.getByLabel('Paper to compare')
  await paper.selectOption(preset.papers[0].id)
  const start = open.locator('.wi-controls input[type=number]')
  await start.fill('')
  await open.getByRole('alert').waitFor()
  assert.equal(await btn('Preview CSV').count(), 0)
  await start.fill('2.5')
  await open.getByLabel('Tiebreak', { exact: true }).selectOption('highest')
  await open.getByLabel('Change one question').selectOption('0')
  await open.getByLabel('Trial rule for Q1').selectOption('credit')
  const trial = csv(await save('trial.csv', 'Preview CSV'))
  assert.equal(trial.length, 3)
  for (const row of trial) {
    const live = original.find((r) => r.student === row.Pupil)
    assert.equal(row.Paper, 'P1')
    assert.equal(Number(row['Current score']), live.score)
    assert.equal(Number(row['Trial score']), live.score + 2.5 + (live.script.answers[0] === 'C' ? 1 : 0))
    assert.equal(row['Preview only'], 'What-if scoring')
  }
  await click('Award cut-offs')
  await open.getByRole('table', { name: 'Award cut-offs' }).waitFor()
  await paper.selectOption(preset.papers[1].id)
  assert.equal(await start.inputValue(), '0')
  await page.keyboard.press('Escape')
  await open.waitFor({ state: 'hidden' })
  console.log('What-if scores, invalid input, paper change and CSV matched')
  await click('Export results')
  await page.getByLabel('Staff report papers').selectOption('')
  const pdf = await save('summary.pdf', 'Save staff PDF')
  const doc = await getDocument({ data: new Uint8Array(pdf), disableFontFace: true }).promise
  assert.equal(doc.numPages, 2)
  for (let i = 1; i <= doc.numPages; i++) {
    const sheet = await doc.getPage(i)
    const text = (await sheet.getTextContent()).items.map((v) => v.str).join(' ')
    assert.match(text, /Mean score/)
    assert.ok(text.includes('P' + i))
    assert.ok(!text.includes('@') && !names.some((name) => text.includes(name)))
    assert.doesNotMatch(text, /Hall\.pdf|answer key|result\d/i)
  }
  await doc.destroy()
  await open.waitFor({ state: 'hidden' })
  await click('Export results')
  await open.getByRole('checkbox').uncheck()
  const tables = unzipSync(await save('staff.zip', 'Save CSVs in ZIP'))
  assert.ok(tables['01 Papers.csv'])
  assert.ok(tables['Read me.txt'])
  for (const bytes of Object.values(tables)) {
    const text = strFromU8(bytes)
    assert.ok(!text.includes('@school.example.org') && !names.some((name) => text.includes(name)))
  }
  console.log('Two A4 staff summaries and aggregate CSVs excluded pupil details')
  await open.waitFor({ state: 'hidden' })
  await nav('Print & email')
  for (const mode of ['Print', 'Draft']) {
    if (mode === 'Draft') {
      await click('Email')
      const preview = page.locator('.email-proof')
      await preview.getByRole('button', { name: 'View attachment' }).waitFor()
      for (const [width, height] of [
        [1000, 670],
        [1400, 900],
      ]) {
        await app.evaluate(
          ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
          [width, height]
        )
        await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
        await preview.evaluate((card) => card.scrollIntoView({ block: 'center', behavior: 'instant' }))
        const recipients = await page.locator('.delivery-rows').boundingBox()
        const sample = await preview.boundingBox()
        assert.ok(recipients && sample && recipients.x + recipients.width <= sample.x)
        assert.ok(recipients.y >= 0 && recipients.y + recipients.height <= height + 1)
        assert.ok(sample.y >= 0 && sample.y + sample.height <= height + 1)
      }
    }
    await page.getByLabel('Packet order').selectOption('name')
    const rows = csv(await save(mode + '.csv', mode + ' checklist CSV'))
    assert.deepEqual(
      rows.map((row) => row.Pupil),
      [...names].sort()
    )
    assert.ok(!JSON.stringify(rows).includes('@'))
    assert.equal(
      rows.reduce((n, r) => n + Number(r['Total documents']), 0),
      8
    )
    assert.ok(!Object.keys(rows[0]).some((k) => /score|email|address/i.test(k)))
    assert.equal('Already accepted' in rows[0], mode === 'Draft')
    await open.waitFor({ state: 'hidden' })
  }
  const after = unpackProject(new Uint8Array(await save('after.amproj', 'Export project')))
  assert.equal(after.confirmed, true)
  assert.deepEqual(after.preset.papers, project.preset.papers)
  assert.deepEqual(
    after.scripts.map((s) => s.answers),
    project.scripts.map((s) => s.answers)
  )
  assert.deepEqual(after.sent, project.sent)
  assert.deepEqual(
    rankProject(after).map((r) => [r.student, r.rank, r.score]),
    original.map((r) => [r.student, r.rank, r.score])
  )
  // A transient read failure must leave the saved project open, including its
  // scans. A second attempt must show and reopen the same project.
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'recent') {
        IDBObjectStore.prototype.getAll = original
        throw new DOMException('Project list test interruption', 'UnknownError')
      }
      return original.apply(this, args)
    }
  })
  await click('All projects')
  await page.getByRole('alert').filter({ hasText: 'Project list test interruption' }).waitFor()
  assert.equal(await btn('Export project').count(), 1)
  assert.equal(await page.locator('.hero').count(), 0)
  await click('All projects')
  const saved = page.locator('.recent-row > button.grow').filter({
    has: page.getByText(project.name, { exact: true }),
  })
  await saved.getByText('Confirmed', { exact: true }).waitFor()
  await saved.click()
  await page.locator('.overview').waitFor()
  const reopened = unpackProject(new Uint8Array(await save('reopened.amproj', 'Export project')))
  assert.deepEqual(reopened, after)
  console.log('Interrupted project list read, retry, reopen and complete export passed')
  assert.deepEqual(errors, [])
  console.log(
    'Print and draft order, 8 document counts, privacy, confirmation and unchanged live scores passed'
  )
} catch (error) {
  await page?.screenshot({ path: join(folder, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await app
    .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
    .catch(() => {})
  await app.close().catch(() => {})
}
