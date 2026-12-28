/** Exercise the production PDF pipeline in bounded batches. No files or messages
 * are dispatched. Parse the finished output, never a template preview. */
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { renderBundle, type Kind } from '../src/print'
import { readPackets } from '../src/delivery/provenance'
import type { Result, Preset } from '../src/core/types'
import { full } from './scale-lab-reference'

function checkPage(text: string, landscape: boolean, row: Result, kind: Kind) {
  const id = row.script.id
  assert.equal(landscape, kind === 'certificate')
  assert.ok(text.includes(row.student), id + ' name')
  assert.doesNotMatch(text, /@example\.invalid|\{\{|\}\}|\bundefined\b|\bNaN\b/)
  for (const token of text.matchAll(/Example (\d{5})\b/g))
    assert.equal('entry_' + token[1], id, 'Mixed recipients')
  if (kind === 'certificate') {
    assert.ok(text.includes(row.certificate!.label + ' for ' + row.paper.code), id + ' award')
    return
  }
  if (kind === 'invitation') {
    assert.equal(row.invites.length, 1)
    assert.ok(text.includes('Please join us for ' + row.invites[0].label + '.'), id + ' round')
    return
  }
  assert.ok(text.includes(kind === 'report' ? 'SCORE REPORT' : 'MANUAL ENTRY'))
  assert.ok(text.includes(row.score + ' / ' + row.maximum), id + ' score')
  if (kind === 'report') {
    assert.ok(text.includes('Pupil ' + row.script.studentCode))
    assert.ok(text.includes(row.rank + ' of ' + row.size), id + ' rank')
  }
  for (const [i, q] of row.paper.questions.entries()) {
    const answer = row.script.answers[i]
    const key =
      q.mode === 'written' ? 'Max ' + q.right : q.mode === 'one' ? [...q.correct].join('/') : q.correct
    const points = row.marks[i]
    const label =
      q.voided === 'credit'
        ? 'Credit'
        : q.voided === 'drop'
          ? 'Dropped'
          : !answer
            ? 'Blank'
            : full(q, answer)
              ? 'Correct'
              : points > 0 && (q.mode === 'written' || q.partial)
                ? 'Partial'
                : 'Wrong'
    const expected = [
      i + 1,
      answer || '—',
      key,
      (points > 0 ? '+' : '') + String(points).replace('-', '−'),
      label,
    ].join(' ')
    assert.ok(text.includes(expected), id + ' ' + kind + ' missing answer row ' + expected)
  }
}

async function batch(preset: Preset, all: Result[], selection: Result[], kind: Kind) {
  let done = 0
  const start = performance.now()
  const bytes = await renderBundle(preset, selection, all, [kind], (count, n) => {
    assert.equal(count, ++done)
    assert.equal(n, selection.length)
  })
  const generateMs = performance.now() - start
  assert.equal(done, selection.length)
  const size = bytes.length
  const owners = await readPackets(
    bytes,
    selection.map((r) => r.script.id)
  )
  assert.deepEqual(
    owners.starts,
    selection.map((_, i) => i)
  )
  assert.equal(owners.pages, selection.length)
  const doc = await getDocument({ data: bytes, isEvalSupported: false }).promise
  let checked = 0
  try {
    assert.equal(doc.numPages, selection.length, 'Expected one page per person in this fixture')
    for (const [i, row] of selection.entries()) {
      const page = await doc.getPage(i + 1)
      const bounds = page.getViewport({ scale: 1 })
      const fragments: string[] = []
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [x, y] = item.transform.slice(-2)
        assert.ok(
          x >= -0.5 && x + item.width <= bounds.width + 0.5 && y >= 0 && y <= bounds.height,
          row.script.id + ' ' + kind + ' text outside page'
        )
        fragments.push(item.str)
      }
      checkPage(fragments.join(' ').replace(/\s+/g, ' '), bounds.width > bounds.height, row, kind)
      checked++
      page.cleanup()
    }
  } finally {
    await doc.destroy()
  }
  return { size, checked, generateMs, verifyMs: performance.now() - start - generateMs }
}

/** Simultaneous packet requests must retain their separate recipient lists. */
export async function concurrentPackets(preset: Preset, rows: Result[]) {
  const select = rows.filter((r) => r.paper.id === 'mix').slice(0, 4)
  assert.equal(select.length, 4)
  const results = await Promise.all([
    batch(preset, rows, select, 'report'),
    batch(preset, rows, select.toReversed(), 'script'),
  ])
  assert.equal(results[0].checked + results[1].checked, 8)
  return 8
}

export async function checkDocuments(preset: Preset, rows: Result[], large: boolean) {
  const count = large ? 1000 : 6
  const limit = large ? 100 : 12
  // Use disjoint recipients across all four jobs, covering all papers and rank bands.
  const byId = [...rows].sort((a, b) => a.script.id.localeCompare(b.script.id))
  const jobs: [Kind, Result[]][] = [
    ['certificate', byId.slice(0, count)],
    [
      'invitation',
      byId
        .slice(4 * count)
        .filter((r) => r.invites.length === 1)
        .slice(0, count),
    ],
    ['report', byId.slice(count, count * 3)],
    ['script', byId.slice(count * 3, count * 4)],
  ]
  assert.equal(new Set(jobs.flatMap(([, selected]) => selected.map((r) => r.script.id))).size, 5 * count)
  const output = []
  for (const [kind, selected] of jobs) {
    assert.equal(selected.length, kind === 'report' ? 2 * count : count)
    let documents = 0,
      bytes = 0,
      generate = 0,
      verify = 0
    for (let i = 0; i < selected.length; i += limit) {
      const result = await batch(preset, rows, selected.slice(i, i + limit), kind)
      documents += result.checked
      generate += result.generateMs
      verify += result.verifyMs
      bytes += result.size
      if (large && documents % 500 === 0) console.log('Inspected', kind, documents, 'of', selected.length)
    }
    output.push({
      kind,
      documents,
      batches: Math.ceil(documents / limit),
      bytes,
      generateMs: Math.round(generate),
      verifyMs: Math.round(verify),
    })
  }
  assert.equal(
    output.reduce((n, r) => n + r.documents, 0),
    5 * count
  )
  return output
}
