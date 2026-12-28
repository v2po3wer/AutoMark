/**
 * Offline scale rehearsal. Run from the source directory with dependencies
 * installed. Quick sample: node --import tsx tools/scale-lab.ts
 * Full run: node --import tsx tools/scale-lab.ts --full
 * Add --skip-documents or --documents-only to schedule the phases separately.
 * Input is deterministic synthetic data. No project, file or mailbox is opened.
 */
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { packProject, unpackProject } from '../src/core/archive'
import { rankProject } from '../src/core/scoring'
import { checkRules, checkAwards, checkHouses, checkTrials, checkCsv, scenarioFor } from './scale-lab-checks'
import { fixture, checkRanked } from './scale-lab-reference'
import { checkProgression } from './scale-lab-rounds'

const options = new Set(process.argv.slice(2))
for (const option of options)
  if (!['--full', '--skip-documents', '--documents-only'].includes(option))
    throw new Error('Unknown option ' + option)
const documentsOnly = options.has('--documents-only'),
  skip = options.has('--skip-documents')
if (documentsOnly && skip) throw new Error('Choose one document option.')
const full = options.has('--full')
const scale = full ? 10000 : 301
const elapsed: Record<string, number> = {}
const began = performance.now()
function timed<T>(name: string, f: () => T) {
  const start = performance.now()
  const value = f()
  elapsed[name] = Math.round(performance.now() - start)
  return value
}
const report: Record<string, unknown> = {
  runtime: process.version,
  os: process.platform,
  arch: process.arch,
  full,
  documentsOnly,
  skipDocuments: skip,
  candidates: scale,
}
console.log('Synthetic scale rehearsal', JSON.stringify(report))
const p = timed('generate', () => fixture(scale))
if (!documentsOnly) {
  report.scoring = timed('rulesAndReference', () => checkRules(full))
  if (full) {
    const subset = { preset: p.preset, scripts: p.scripts.slice(0, 5000) }
    // Warm marking functions above, then measure three fresh sorts.
    const times = []
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const trial = rankProject(subset)
      times.push(Math.round(performance.now() - start))
      checkRanked(subset.preset, subset.scripts, trial)
    }
    report.recalculate5000Ms = times
  }
}
const results = timed('rank', () => rankProject(p))
timed('reference', () => checkRanked(p.preset, p.scripts, results))
assert.equal(results.length, scale)
console.log('Rank and reference checks passed for', scale, 'candidates')
if (!documentsOnly) {
  report.policy = timed('boundaryChecks', () => checkAwards(p, results))
  report.houseMethods = timed('houseChecks', () => checkHouses(p, results))
  report.export = timed('csvChecks', () => checkCsv(results))
  report.trials = timed('scenarioChecks', () => checkTrials(p, results))
  console.log('Award, house, CSV and scoring trial checks passed')
  const { project, counts } = timed('progressionChecks', () => checkProgression(p, results))
  report.followOns = counts
  project.scenarios = [scenarioFor(p)]
  const packed = timed('saveArchive', () => packProject(project))
  const reopened = timed('reopenArchive', () => unpackProject(packed))
  // Zod strips absent optional fields. Compare the persisted representation.
  assert.ok(
    isDeepStrictEqual(reopened, JSON.parse(JSON.stringify(project))),
    'Project changed after reopening'
  )
  checkRanked(p.preset, p.scripts, rankProject(reopened))
  report.archiveBytes = packed.length
  console.log('Follow-on entry, analytics and full private archive round trip passed')
}
if (!skip) {
  const { concurrentPackets, checkDocuments } = await import('./scale-lab-documents')
  report.concurrentPages = await concurrentPackets(p.preset, results)
  report.documents = await checkDocuments(p.preset, results, full)
}
report.elapsedMs = elapsed
report.totalMs = Math.round(performance.now() - began)
report.maxRssKiB = process.resourceUsage().maxRSS
console.log('PASS scale rehearsal', JSON.stringify(report))
