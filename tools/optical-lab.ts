/**
 * Offline optical acceptance trial. Examples (run from the source root)
 *   node --import tsx tools/optical-lab.ts --pages 150 --seed 2027
 *   node --import tsx tools/optical-lab.ts --pages 25000 --seed 802313
 *   node --import tsx tools/optical-lab.ts --start 835 --pages 1 --seed 802313
 *
 * stdout is one JSON report. Only numeric fixture identifiers are retained.
 * Use --legacy for the same MCQ-only design on two compatible readers.
 * Use --strict to return a nonzero status on an unsafe result, failed
 * control, inexact direct print, or a change of optical source during a run.
 * Even on a strict failure the report remains available for inspection.
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { readSheet } from '../src/scan'
import { samples, templates, assignment, printed, simulated, type Trial } from './optical-lab-pages'
import { Report } from './optical-lab-metrics'
const { values } = parseArgs({
  strict: true,
  options: {
    pages: { type: 'string', default: '150' },
    start: { type: 'string', default: '0' },
    seed: { type: 'string', default: '2027' },
    legacy: { type: 'boolean', default: false },
    strict: { type: 'boolean', default: false },
    progress: { type: 'string', default: '500' },
  },
})
function natural(value: string, min: number, max: number) {
  const n = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max)
    throw new RangeError('Expected an integer between ' + min + ' and ' + max)
  return n
}
const pages = natural(values.pages, 1, 100000),
  start = natural(values.start, 0, 1_000_000),
  seed = natural(values.seed, 0, 2147483647),
  progress = natural(values.progress, 0, 100000)
const legacy = values.legacy
// Bind the report to the measured scanner and fixtures. A long trial can
// otherwise silently report an earlier revision during development.
function fingerprints() {
  const scan = new URL('../src/scan/', import.meta.url)
  const files = [
    ...readdirSync(scan)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => '../src/scan/' + f),
    '../src/print/page.ts',
    '../src/core/scoring.ts',
    './optical-lab.ts',
    './optical-lab-pages.ts',
    './optical-lab-metrics.ts',
  ]
  // Version 1.4 lacks the numeric response and custom geometry modules.
  if (files.includes('../src/scan/evidence.ts'))
    files.push('../src/core/response.ts', '../src/sheets/geometry.ts')
  return Object.fromEntries(
    files.sort().map((file) => [
      file.startsWith('./') ? 'tools/' + file.slice(2) : file.slice(3),
      createHash('sha256')
        .update(readFileSync(new URL(file, import.meta.url)))
        .digest('hex'),
    ])
  )
}
const source = fingerprints()
const t0 = performance.now()
const lab = samples(legacy)
const report = new Report()
const bases = await templates(lab)
const baseMs = performance.now() - t0
const prepped = new Map<number, Trial>()
function printedBatch(begin: number) {
  const ids: number[] = []
  for (let i = begin; i < start + pages && ids.length < 8; i++) {
    if (assignment(i, legacy).cohort === 'printed') ids.push(i)
  }
  return ids
}
for (let i = start; i < start + pages; i++) {
  if (assignment(i, legacy).cohort === 'printed' && !prepped.has(i)) {
    const forms = await printed(lab, printedBatch(i), seed)
    for (const form of forms) prepped.set(form.index, form)
  }
  const trial = prepped.get(i) ?? (await simulated(lab, bases, i, seed, legacy))
  prepped.delete(i)
  const readAt = performance.now()
  const result = readSheet(trial.pixels, trial.papers)
  report.accept(trial, result, performance.now() - readAt)
  if (progress && (i + 1 - start) % progress === 0)
    console.error(
      'Measured',
      i + 1 - start,
      'of',
      pages,
      'after',
      Math.round((performance.now() - t0) / 1000),
      'seconds.',
      'Silent pages',
      report.total.silentPages,
      'Unflagged answers',
      report.total.unflaggedErrors,
      'Missed reviews',
      report.total.missedReviewItems,
      'Failed controls',
      report.failedControls
    )
}
const data = report.finish()
if (data.pages !== pages || prepped.size) throw new Error('Page ledger incomplete')
const result = {
  protocol: 'optical-lab-v1',
  seed,
  start,
  legacy,
  node: process.version,
  source,
  sameSourceAtEnd: JSON.stringify(fingerprints()) === JSON.stringify(source),
  elapsedMs: Math.round(performance.now() - t0),
  templateMs: Math.round(baseMs),
  ...data,
  notes: [
    'Synthetic only. No scanner hardware, data from real candidates or handwriting recognition.',
    'Printed copies use actual generated PDFs rasterised with PDF.js. Other cohorts reuse independent blank PDF templates with procedurally drawn responses, imaged separately per page.',
    'The full design includes A4, A3 and Letter stock, exact answer sets, integer digit grids and manual-only boxes. Legacy mode omits the two numeric modes and custom sheets.',
    'Stress combines local displacement, lighting, noise, rotation and perspective, with subsets for compression and blur. Outside legacy mode some stress pages also have simulated creases or show-through.',
    'All reads use standard sensitivity, no forced assignments and no candidate metadata supplied.',
    'Assessments exclude explicit routing controls, which are evaluated separately. Automatic means no issues and no test-page code.',
    'Clear answers count only routed items with known expected values. Blanks are included. A withheld grid is a provisional miss. Subtract withheldGrids from gridErrors for actual wrong numbers.',
    'A silent page is an automatic page with a wrong paper, identity, choice or clear answer, or with an ambiguous mark or manual-only question.',
    'Unflagged item errors include those on pages with a warning elsewhere. Review recall counts the exact flagged question for routed items. Rejected pages are counted separately through route totals.',
    'Ratios are fractions. Zero denominators are null. Group counts overlap. Diagnostic examples are zero-based fixture IDs, not page images.',
    'Conditions count distinct distortion profiles actually used, excluding independent marks, random noise, control pages and the printed batch.',
    'Elapsed time includes simulation and printing. Read time isolates readSheet in headless Node. It is not a scanner import speed prediction.',
  ],
}
console.log(JSON.stringify(result, null, 2))
if (
  values.strict &&
  (data.controls.failures ||
    data.assessments.silentPages ||
    data.assessments.unflaggedErrors ||
    data.assessments.unflaggedChoiceErrors ||
    data.assessments.missedReviewItems ||
    data.assessments.filledReviewOnly ||
    data.assessments.misrouted ||
    data.assessments.codeCorrect !== data.assessments.routed ||
    !result.sameSourceAtEnd ||
    (data.byCohort.printed && data.byCohort.printed.exactPages !== data.byCohort.printed.pages))
)
  process.exitCode = 1
