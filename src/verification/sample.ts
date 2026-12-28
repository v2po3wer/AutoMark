import type { Paper, Project, Script } from '../core/types'
import { validResponse } from '../core/response'
import { paperTag } from '../scan/routing'
import {
  revision,
  type Draw,
  type Receipt,
  type Sample,
  type SampleReport,
  type VerificationState,
} from './model'

type Source = Pick<Project, 'preset' | 'scripts' | 'verification'>
const scannable = (p: Paper) =>
  p.questions.flatMap((q, i) =>
    q.voided || q.mode === 'written' || (q.mode === 'integer' && !q.integerGrid) ? [] : [i]
  )

/** Keep the complete draw stable across reloads. Check actual scan identity,
 * shape, routing and responses. Changing only scoring need not discard an
 * independent transcription. No pupil names, marks or answer keys are stored. */
function indexProject(p: Source) {
  const papers = new Map(
    p.preset.papers.map((paper) => [
      paper.id,
      {
        paper,
        questions: scannable(paper),
        stamp: revision(
          paperTag(paper),
          paper.questions.map((q) => [q.mode, !!q.voided, q.integerGrid, q.integerDigits, q.integerSigned])
        ),
      },
    ])
  )
  const byId = new Map(p.scripts.map((s) => [s.id, s]))
  const seen = new Set<string>()
  const repeated = new Set<string>()
  function add(s: string) {
    if (seen.has(s)) repeated.add(s)
    seen.add(s)
  }
  const code = (s: Script) => s.paperId + '|' + s.studentCode
  for (const s of p.scripts) {
    if (s.status === 'excluded') continue
    if (s.studentCode) add('p:' + code(s))
    if (s.fingerprint) add('f:' + s.fingerprint)
  }
  function version(s: Script) {
    // Earlier scans may lack fingerprints. Check those images during blind entry.
    // A reviewed decision must also validate against the portable manifest, where
    // image data is kept in a separate file. Bind it to the scan's original page.
    const photo =
      s.fingerprint || (s.status === 'ready' ? revision(s.image) : revision(s.source, s.batchId, s.page))
    return revision(s.id, s.paperId, papers.get(s.paperId)?.stamp, photo, s.studentCode, s.answers, s.status)
  }
  function auto(s: Script) {
    if (s.status !== 'ready' || s.manual || !s.image || s.issues.length > 0) return false
    if (repeated.has('p:' + code(s)) || repeated.has('f:' + s.fingerprint)) return false
    const item = papers.get(s.paperId)
    if (!item?.questions.length || s.answers.length !== item.paper.questions.length) return false
    const { paper } = item
    if (
      s.rawAnswers &&
      (s.answers.length !== s.rawAnswers.length || s.answers.some((a, i) => s.rawAnswers![i] !== a))
    )
      return false
    return item.questions.every((i) => validResponse(paper.questions[i], s.answers[i], paper.options))
  }
  return { papers, byId, auto, version }
}

export function autoPool(p: Source, paperId?: string) {
  const index = indexProject(p)
  const scripts = p.scripts.filter((s) => (!paperId || s.paperId === paperId) && index.auto(s))
  const pool = revision(scripts.map((s) => s.id).sort())
  return { ...index, scripts, pool }
}

export function drawSample(
  p: Source,
  percent: number,
  paperId: string | undefined,
  at: string,
  random = Math.random
): VerificationState {
  if (p.verification?.active) throw new Error('Close the current sample first.')
  if (!Number.isInteger(percent) || percent < 1 || percent > 100)
    throw new Error('Choose a whole percentage from 1 to 100.')
  const { scripts, papers, version, pool } = autoPool(p, paperId)
  if (!scripts.length) throw new Error('No automatically marked scans are available for this sample.')
  const size = Math.ceil((percent * scripts.length) / 100)
  const draws: Draw[] = []
  // Partial Fisher–Yates. Never redraw in response to a result or a new batch.
  for (let n = 0; n < size; n++) {
    const k = n + Math.floor(random() * (scripts.length - n))
    const s = scripts[k]
    scripts[k] = scripts[n]
    scripts[n] = s
    draws.push({ scriptId: s.id, stamp: version(s) })
  }
  const active: Sample = {
    id: crypto.randomUUID(),
    started: at,
    percent,
    eligible: scripts.length,
    draws,
    paperId: paperId || undefined,
    paperCode: paperId ? papers.get(paperId)?.paper.code : undefined,
    pool,
  }
  return { ...p.verification, active }
}

export type SampleStatus = 'waiting' | 'agreed' | 'outdated' | 'refer' | 'confirm' | 'resolved' | 'removed'
export function sampleProgress(p: Source) {
  const sample = p.verification?.active
  if (!sample) return
  const { scripts, byId, papers, auto, version } = autoPool(p, sample.paperId)
  const rows = sample.draws.map((draw, n) => {
    const script = byId.get(draw.scriptId)
    const item = script && papers.get(script.paperId)
    const stamp = script ? version(script) : ''
    const ready = !!script && auto(script) && stamp === draw.stamp
    const discrepancy = !!draw.receipt?.differences.length
    const status: SampleStatus =
      !script || script.status === 'excluded'
        ? 'removed'
        : discrepancy
          ? script.status === 'reviewed'
            ? draw.resolved?.stamp === stamp
              ? 'resolved'
              : 'confirm'
            : 'refer'
          : !ready
            ? 'outdated'
            : draw.receipt
              ? 'agreed'
              : 'waiting'
    return { draw, n, script, item, status, stamp }
  })
  const receipts = rows.flatMap((r) => (r.draw.receipt ? [r.draw.receipt] : []))
  const differences = receipts.flatMap((receipt) => receipt.differences)
  const responses = receipts.reduce((n, r) => n + r.count, 0)
  const checked = receipts.length
  const discrepancyScripts = receipts.filter((r) => r.differences.length > 0).length
  const mismatchCount = differences.filter((d) => d.blind !== null).length
  const unclearCount = differences.length - mismatchCount
  const open = rows.filter((r) => r.status === 'refer' || r.status === 'confirm')
  const waiting = rows.filter((r) => r.status === 'waiting')
  const retired = rows.filter((r) => r.status === 'outdated' || r.status === 'removed').length
  // Reviewing a sampled script removes it from 'ready'. Account for those
  // legitimate reviews so resolving a discrepancy does not itself raise a
  // misleading warning about a changed population.
  const ids = scripts.map((s) => s.id)
  for (const row of rows)
    if (row.status === 'resolved' || row.status === 'confirm') ids.push(row.draw.scriptId)
  return {
    sample,
    rows,
    open,
    waiting,
    checked,
    responses,
    mismatchCount,
    unclearCount,
    discrepancyScripts,
    retired,
    changed: revision(ids.sort()) !== sample.pool,
  }
}
export type Progress = NonNullable<ReturnType<typeof sampleProgress>>
export type SampleRow = Progress['rows'][number]

function replace(p: Source, sample: Sample, n: number, draw: Draw): VerificationState {
  const draws = sample.draws.slice()
  draws[n] = draw
  return { ...p.verification, active: { ...sample, draws } }
}

/** 'null' means illegible and '' means the user explicitly entered blank.
 * A missing entry is never interpreted as a transcription. */
export function submitBlind(
  p: Source,
  sampleId: string,
  scriptId: string,
  values: (string | null | undefined)[],
  at: string
): VerificationState {
  const progress = sampleProgress(p)
  const row = progress?.waiting.find((r) => r.draw.scriptId === scriptId)
  if (!progress || progress.sample.id !== sampleId || !row?.script || !row.item)
    throw new Error('The script changed while you were checking it. Close and review the current sample.')
  const { script, item, draw, n } = row
  const { paper, questions } = item
  const differences: Receipt['differences'] = []
  for (const i of questions) {
    const answer = values[i]
    if (
      answer === undefined ||
      (answer !== null && !validResponse(paper.questions[i], answer, paper.options))
    )
      throw new Error('Enter a valid response or choose Blank or Unclear for question ' + (i + 1) + '.')
    if (answer !== script.answers[i]) differences.push({ index: i, read: script.answers[i], blind: answer })
  }
  return replace(p, progress.sample, n, { ...draw, receipt: { at, count: questions.length, differences } })
}

export function resolveBlind(
  p: Source,
  sampleId: string,
  scriptId: string,
  stamp: string,
  at: string
): VerificationState {
  const progress = sampleProgress(p)
  const row = progress?.open.find((r) => r.draw.scriptId === scriptId)
  if (!progress || progress.sample.id !== sampleId || row?.status !== 'confirm' || row.stamp !== stamp)
    throw new Error('Save the decision in Review before recording the outcome.')
  return replace(p, progress.sample, row.n, { ...row.draw, resolved: { at, stamp } })
}
export function closeSample(p: Source, sampleId: string, closed: string): VerificationState {
  const progress = sampleProgress(p)
  if (!progress || progress.sample.id !== sampleId) throw new Error('This sample is no longer available.')
  if (progress.open.length) throw new Error('Review the differences before closing this sample.')
  const { sample, changed, checked, discrepancyScripts, mismatchCount, unclearCount, responses, retired } =
    progress
  const { id, started, paperId, paperCode, percent, eligible } = sample
  const report: SampleReport = {
    id,
    started,
    paperId,
    paperCode,
    percent,
    eligible,
    closed,
    changed,
    checked,
    differences: discrepancyScripts,
    mismatchCount,
    unclearCount,
    responses,
    retired,
  }
  return {
    ...p.verification,
    active: undefined,
    history: [report, ...(p.verification?.history || [])].slice(0, 100),
  }
}
