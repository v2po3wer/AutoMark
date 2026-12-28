import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import Papa from 'papaparse'
import { customPreset, createProject, newQuestion } from '../src/data/presets'
import { rankProject } from '../src/core/scoring'
import type { Question } from '../src/core/types'
import { histogram, scaleFor } from '../src/analysis/metrics'
import { cohortSummary, paperStatistics } from '../src/insights/statistics'
import { profileFor } from '../src/insights/cohorts'
import { analysisCSV, analysisTable, reportStatus, type AnalysisReport } from '../src/insights/export'
import { analysisPDF } from '../src/insights/report'

function fixture() {
  const preset = customPreset()
  preset.name = 'Winter problem solving'
  preset.season = '2028'
  preset.organisation = 'PRIVATE-ORG'
  preset.logo = 'PRIVATE-ART'
  const paper = preset.papers[0]
  const written: Question = { mode: 'written', right: 5, wrong: 0, blank: 0, correct: '' }
  const integer: Question = {
    ...newQuestion(),
    mode: 'integer',
    correct: '-949321',
    integerDigits: 6,
    integerSigned: true,
  }
  paper.questions = Array.from({ length: 100 }, (_, i) => {
    if (i === 3) return { ...newQuestion(), voided: 'drop' }
    if (i === 4) return { ...newQuestion(), voided: 'credit' }
    if (i % 4 === 0) return integer
    if (i % 4 === 1) return written
    if (i % 4 === 2) return { ...newQuestion(), mode: 'all', correct: 'ABCD', partial: 'subset', right: 4 }
    return { ...newQuestion(), correct: 'B' }
  })
  const project = createProject(preset, 'PRIVATE-WORKSPACE')
  project.scripts = Array.from({ length: 28 }, (_, i) => ({
    id: 'PRIVATE-' + i,
    paperId: paper.id,
    batchId: 'PRIVATE-BATCH',
    source: 'PRIVATE-CAMERA',
    page: i + 1,
    image: 'PRIVATE-IMAGE',
    email: 'PRIVATE@invalid.example',
    studentCode: 'PRIVATE-CODE',
    fields: { [paper.fields[0].id]: 'PRIVATE-CANDIDATE' },
    status: 'reviewed',
    issues: [],
    answers: paper.questions.map((q) =>
      q.mode === 'integer'
        ? i % 2
          ? '-949321'
          : '717117'
        : q.mode === 'written'
          ? ['', '0', '2.5', '5'][i % 4]
          : q.mode === 'all'
            ? i % 2
              ? 'ABCD'
              : 'AC'
            : i % 2
              ? 'A'
              : 'B'
    ),
  }))
  const rows = rankProject(project)
  const stats = cohortSummary(rows)
  const items = paperStatistics(paper, rows).items
  const profile = profileFor(project, paper.id)
  const base = { title: preset.name, season: preset.season, scope: 'P1 · 28 scored', confirmed: true }
  const reports: AnalysisReport[] = [
    {
      ...base,
      data: {
        kind: 'overview',
        stats,
        bins: histogram(rows, scaleFor(rows), 10).bins.map((b) => ({ label: b.label, n: b.rows.length })),
      },
    },
    { ...base, data: { kind: 'questions', stats, items } },
    {
      ...base,
      data: {
        kind: 'groups',
        stats,
        groups: rows.map((r, i) => ({ name: 'Group ' + (i + 1), stats: cohortSummary([r]) })),
        by: 'group number',
        omitted: 0,
      },
    },
    {
      ...base,
      scope: 'Whole papers · 8 entries',
      data: {
        kind: 'history',
        series: Array.from({ length: 8 }, (_, i) => ({
          ...profile,
          season: String(2021 + i),
          confirmed: i !== 0,
        })),
      },
    },
  ]
  return { preset, reports }
}
const privateData = /PRIVATE|ABCD|949321|717117|@|NaN|Infinity|undefined/u

test('Analysis CSV exports rectangular aggregate data, scales, omissions and partial marks without responses or pupil identifiers', () => {
  const { reports } = fixture()
  for (const report of reports) {
    const raw = new TextDecoder().decode(analysisCSV(report))
    assert.doesNotMatch(raw, privateData)
    const decoded = Papa.parse<string[]>(raw)
    assert.deepEqual(decoded.errors, [])
    assert.ok(decoded.data.every((r) => r.length === decoded.data[0].length))
    assert.match(raw, /Winter problem solving/)
  }
  const [head, int, written, , drop, credit] = analysisTable(reports[1])
  assert.equal(int[head.indexOf('Full credit')], 14)
  assert.equal(written[head.indexOf('Full credit')], 7)
  assert.equal(written[head.indexOf('Partial credit')], 7)
  assert.equal(written[head.indexOf('Other attempted')], 7)
  assert.equal(written[head.indexOf('Blank')], 7)
  assert.equal(drop[head.indexOf('Status')], 'Dropped')
  assert.equal(drop[head.indexOf('Full credit')], '')
  assert.equal(credit[head.indexOf('Status')], 'Credit for all')
  const [cols, , later] = analysisTable(reports[3])
  assert.equal(later[cols.indexOf('Change from previous (percentage points)')], 0)
  assert.equal(reportStatus(reports[3]), 'Provisional')
})

test('Imported labels with spreadsheet formula prefixes stay inert in exported cells', () => {
  const { reports } = fixture()
  const doc = reports[2]
  if (doc.data.kind !== 'groups') assert.fail()
  doc.title = '=2+2'
  doc.data.by = '@School'
  doc.data.groups[0].name = ' +1*2'
  doc.scope = '-1+2'
  const raw = new TextDecoder().decode(analysisCSV(doc))
  const { data } = Papa.parse<string[]>(raw)
  assert.equal(data[1][0], "'=2+2")
  assert.equal(data[1][2], "'-1+2")
  assert.equal(data[1][4], "'@School")
  assert.equal(data[1][5], "' +1*2")
})

test('All four aggregate reports paginate on A4 and omit identities, keys, artwork and project metadata', async () => {
  const { preset, reports } = fixture()
  for (const [i, r] of reports.entries()) {
    const snapshot = structuredClone(r)
    const pdf = await getDocument({ data: await analysisPDF(preset, r), isEvalSupported: false }).promise
    try {
      assert.deepEqual(r, snapshot)
      assert.equal(pdf.numPages, [1, 5, 2, 2][i])
      assert.doesNotMatch(JSON.stringify((await pdf.getMetadata()).info), privateData)
      for (let pageIndex = 1; pageIndex <= pdf.numPages; pageIndex++) {
        const page = await pdf.getPage(pageIndex)
        const viewport = page.getViewport({ scale: 1 })
        assert.deepEqual([Math.round(viewport.width), Math.round(viewport.height)], [595, 842])
        const { fnArray } = await page.getOperatorList()
        assert.ok(!fnArray.includes(OPS.paintImageXObject) && !fnArray.includes(OPS.paintInlineImageXObject))
        const values: string[] = []
        for (const item of (await page.getTextContent()).items) {
          if (!('str' in item) || !item.str.trim()) continue
          const [, , , , x, y] = item.transform
          assert.ok(
            x >= 20 && x + item.width < viewport.width - 20 && y >= 23 && y <= viewport.height - 23,
            'Text outside print area ' + item.str
          )
          values.push(item.str)
        }
        const content = values.join(' ').replace(/\s+/gu, ' ')
        assert.doesNotMatch(content, privateData)
        assert.match(content, /Staff use only/)
        assert.ok(content.includes('Page ' + pageIndex + ' of ' + pdf.numPages))
        assert.match(content, i === 3 ? /PROVISIONAL/ : /CONFIRMED/)
        if (i === 1 && pageIndex === 1) {
          assert.match(content, /Integer/)
          assert.match(content, /Written/)
          assert.match(content, /Dropped from score/)
        }
        if (i === 1 && pageIndex === 5) assert.match(content, /Q100/)
        if (i === 2 && pageIndex === 2) assert.match(content, /Group 28/)
      }
    } finally {
      await pdf.destroy()
    }
  }
})
