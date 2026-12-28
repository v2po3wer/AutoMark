import test from 'node:test'
import assert from 'node:assert/strict'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { staffPaper, staffReportPdf } from '../src/analysis/reportPdf'
import { createProject, customPreset, newPaper, newQuestion, rankRule } from '../src/data/presets'
import type { Paper, Script } from '../src/core/types'
import { rankProject, standardScoring } from '../src/core/scoring'

function fixture() {
  const preset = customPreset()
  preset.name = 'Science challenge'
  preset.season = '2027'
  preset.logo = 'PRIVATE-LOGO'
  preset.organisation = 'PRIVATE-ORG'
  const project = createProject(preset, 'PRIVATE-TITLE')
  const first = preset.papers[0],
    second = newPaper(2),
    empty = newPaper(3)
  preset.papers = [first, second, empty]
  first.title = 'Junior'
  first.questions = Array.from({ length: 25 }, newQuestion)
  first.questions[0] = { ...newQuestion(), right: 2, wrong: -1 }
  first.questions[1] = {
    ...newQuestion(),
    mode: 'all',
    correct: 'AC',
    right: 4,
    wrong: -1,
    partial: 'balanced',
  }
  first.questions[2].voided = 'drop'
  first.questions[3].voided = 'credit'
  first.questions[5] = { ...newQuestion(), mode: 'all', correct: 'ABCD' }
  second.title = 'Senior'
  second.questions = Array.from({ length: 100 }, newQuestion)
  second.scoring = { ...standardScoring, start: 15 }
  function script(paper: Paper, id: string, answer: string[], status: Script['status'] = 'ready'): Script {
    return {
      id: 'PRIVATE-ID' + id,
      status,
      paperId: paper.id,
      page: 1,
      source: 'PRIVATE-FILE.pdf',
      image: 'PRIVATE-IMAGE',
      batchId: '1',
      fields: { name: 'PRIVATE-NAME', form: 'PRIVATE-FORM' },
      email: 'PRIVATE@example.invalid',
      studentCode: '89203' + id,
      registerName: 'PRIVATE-REGISTER',
      issues: [],
      answers: paper.questions.map((_, i) => answer[i] ?? ''),
    }
  }
  project.scripts = [
    script(second, '8', ['A']),
    script(first, '1', ['A', 'A']),
    script(first, '2', ['A', 'A'], 'reviewed'),
    script(first, '3', ['B', 'AC']),
    script(first, '4', ['B', 'B']),
    script(first, '5', ['A', 'AC'], 'excluded'),
    script(first, '6', ['A', 'AC'], 'pending'),
    { ...script(first, '7', [], 'pending'), paperId: '' },
    { ...script(first, '9', [], 'excluded'), paperId: '' },
  ]
  const gold = { ...rankRule('a', 'Gold', 1, 1, '#335577'), paperIds: [first.id], details: 'PRIVATE-RULE' }
  const silver = { ...rankRule('b', 'Silver', 1, 3, '#334455'), paperIds: [first.id] }
  preset.awards = [gold, silver]
  preset.rounds = [
    { ...gold, id: 'c', label: 'Final' },
    { ...silver, id: 'd', label: 'Workshop' },
  ]
  return { project, first, second, empty, results: rankProject(project) }
}

test('Staff summaries use full papers, scored responses and actual awards after ties and priorities', () => {
  const { project, first, second, empty, results } = fixture()
  const p = staffPaper(project, results, first)
  assert.deepEqual([p.pending, p.excluded, p.certified, p.invited], [1, 1, 3, 3])
  assert.deepEqual([p.stats?.min, p.stats?.median, p.stats?.max, p.maximum], [-1, 4.5, 5, 28])
  assert.deepEqual([p.stats?.lower, p.stats?.upper, p.stats?.mean], [2.75, 5, 3.25])
  assert.equal(
    p.bins.reduce((n, b) => n + b.n, 0),
    4
  )
  assert.equal(p.bins[0].lo, -1)
  assert.deepEqual(p.items[1], { index: 1, n: 4, correct: 1, blank: 0, mean: 1.75, voided: undefined })
  assert.equal(p.items[5].blank, 4)
  assert.deepEqual(
    p.awards.map((a) => [a.awarded, a.lowest]),
    [
      [2, 5],
      [1, 4],
      [2, 5],
      [3, 4],
    ]
  )
  assert.doesNotMatch(JSON.stringify(p), /PRIVATE|89203|ABCD|@/)
  const single = staffPaper(project, results, second)
  assert.equal(single.stats?.mean, 16)
  assert.equal(single.maximum, 115)
  assert.equal(single.awards.length, 0)
  assert.equal(staffPaper(project, results, empty).stats, null)
})

async function pages(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes, isEvalSupported: false }).promise
  try {
    assert.doesNotMatch(JSON.stringify((await doc.getMetadata()).info), /PRIVATE|@/)
    const output: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const { width, height } = page.getViewport({ scale: 1 })
      assert.deepEqual([Math.round(width), Math.round(height)], [595, 842])
      const { fnArray } = await page.getOperatorList()
      assert.ok(!fnArray.includes(OPS.paintImageXObject) && !fnArray.includes(OPS.paintInlineImageXObject))
      const { items } = await page.getTextContent()
      const text: string[] = []
      for (const item of items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [, , , , x, y] = item.transform
        assert.ok(
          x >= 20 && x + item.width <= width - 20 && y >= 23 && y <= height - 23,
          'Outside print area: ' + item.str
        )
        text.push(item.str)
      }
      const content = text.join(' ').replace(/\s+/gu, ' ')
      assert.doesNotMatch(content, /PRIVATE|ABCD|89203|@|NaN|Infinity|undefined/)
      assert.match(content, /Small groups may reveal individual results/)
      assert.ok(content.includes('Page ' + i + ' of ' + doc.numPages))
      output.push(content)
    }
    return output
  } finally {
    await doc.destroy()
  }
}

test('A4 report keeps paper order, omits personal data, prints 25 questions on one page and 100 on two', async () => {
  const { project, results } = fixture()
  const snapshot = structuredClone(project)
  const out = await pages(await staffReportPdf(project, results))
  assert.deepEqual(project, snapshot)
  assert.equal(out.length, 4)
  assert.ok(out.every((p) => p.includes('PROVISIONAL')))
  assert.match(out[0], /Junior .*Q1 to Q25/)
  assert.match(out[0], /1 awaiting review · 1 excluded · 1 unassigned in project/)
  assert.match(out[0], /Dropped/)
  assert.match(out[0], /Full credit for all/)
  assert.match(out[1], /Senior .*One scored script/)
  assert.match(out[1], /Q1 to Q26/)
  assert.match(out[2], /Senior .*Q27 to Q100/)
  assert.match(out[3], /No scored scripts for this paper/)
})

test('A confirmed single-paper report handles long labels, cancelled items and more than seven award rules', async () => {
  const { project, first } = fixture()
  const { preset } = project
  preset.name = 'Competition '.repeat(10)
  first.title = 'Paper group '.repeat(10)
  for (const q of first.questions) q.voided = 'drop'
  preset.awards = Array.from({ length: 9 }, (_, i) =>
    rankRule('c' + i, 'Award '.repeat(19) + i, 1, 1, '#445566')
  )
  preset.rounds = []
  project.scripts = project.scripts.filter((s) => s.status !== 'pending')
  project.confirmed = true
  const rows = rankProject(project)
  const out = await pages(await staffReportPdf(project, rows, first.id))
  assert.equal(out.length, 1)
  assert.match(out[0], /CONFIRMED/)
  assert.doesNotMatch(out[0], /Senior|PROVISIONAL|unassigned in project/)
  assert.match(out[0], /First 7 of 9/)
  assert.match(out[0], /All questions were dropped or credited/)
  await assert.rejects(staffReportPdf(project, rows, 'missing'), /Choose a paper/)
})

test('Fractional marks remain visible in staff report means even below a tenth of a mark', async () => {
  const { project, second } = fixture()
  second.scoring = { ...standardScoring }
  second.questions = [{ ...newQuestion(), right: 0.0001 }]
  for (const script of project.scripts) if (script.paperId === second.id) script.answers = ['A']
  const out = await pages(await staffReportPdf(project, rankProject(project), second.id))
  assert.match(out[0], /Mean score 0\.0001/)
  assert.match(out[0], /1 \(100%\) 0 \(0%\) 0\.0001/)
})
