import type { Issue, Paper, Question } from '../core/types'
import { PAGE, plan, type Bubble, type FieldRow } from './layout'
import { inside, nameBoxes } from './nameBoxes'
import { divided, paperTag, singleLine, type TestPattern } from './routing'
import { register, type Pixels } from './registration'
import { alignRow, grey, type Circle } from './alignment'
import { inkTick, shapeProbe } from './shape'
import { normaliseResponse } from '../core/response'
import type { OpticalEvidence } from './evidence'

export type ScanRead = {
  paperId: string
  studentCode: string
  nameLayout?: 'single' | 'split'
  scannerTest?: TestPattern | 'conflict'
  answers: string[]
  fields: Record<string, string>
  issues: Issue[]
  ink: number[][]
  optical?: OpticalEvidence
  upright: Pixels
  /** Text fields with visible ink on a personalised sheet. Compare against
   * the local register before deciding whether transcription is needed. */
  writtenFields?: string[]
}

// Only the review band changes. Whether an option was provisionally
// selected, and the checks for conflicts and damaged geometry, never change.
const bands = {
  standard: { low: 0.08, high: 0.505, stroke: 8, trace: 0.066, coverage: 0.69 },
  cautious: { low: 0.05, high: 0.65, stroke: 6, trace: 0.04, coverage: 0.82 },
  relaxed: { low: 0.13, high: 0.36, stroke: 14, trace: 0.11, coverage: 0.52 },
}
export type Sensitivity = keyof typeof bands

const angles = Array.from({ length: 16 }, (_, i) => [
  Math.cos((i * Math.PI) / 8),
  Math.sin((i * Math.PI) / 8),
])
const clamp = (v: number) => Math.max(0, Math.min(1, v))

function measure(pixels: Pixels, c: Circle, black: number, mode: Sensitivity, acceptTick: boolean) {
  const band = bands[mode]
  const { x, y, r } = c
  const whiteSamples: number[] = [],
    borderSamples: number[] = []
  // Estimate the local paper level outside the circle. An upper quartile
  // excludes most neighbouring letters, pencil overshoot and scanner specks.
  // Separately check the printed outline to detect shifted/cropped rows.
  for (const [u, v] of angles) {
    whiteSamples.push(grey(pixels, x + r * u * 1.38, y + r * v * 1.38))
    borderSamples.push(
      Math.min(
        grey(pixels, x + r * u, y + r * v),
        grey(pixels, x + (r - 1.25) * u, y + (r - 1.25) * v),
        grey(pixels, x + (r + 1.25) * u, y + (r + 1.25) * v)
      )
    )
  }
  const white = whiteSamples.sort((a, b) => a - b)[11]
  const contrast = Math.max(32, white - black)
  const border = borderSamples.filter((t) => t < white - contrast * 0.18).length / angles.length
  // Never count the printed ring as pencil. A weighted density catches
  // light but even shading. Coverage catches a dark tick or partial erasure.
  const inside = 0.63 * r
  // Small ticks and dots can miss the main measuring window. Count their
  // darker pixels a little farther out for review only. Leave at least
  // three pixels to the printed ring on large circles at the fixed 150 dpi.
  const check = Math.max(inside, Math.min(r * 0.8, r - 3.1))
  let strokePixels = 0
  let sum = 0,
    count = 0,
    dark = 0
  for (let j = Math.floor(y - check); j <= y + check; j++)
    for (let i = Math.floor(x - check); i <= x + check; i++) {
      const distance2 = (i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2
      if (distance2 > check ** 2) continue
      const value = clamp((white - grey(pixels, i, j)) / contrast)
      if (value > 0.25) strokePixels++
      if (distance2 > inside ** 2) continue
      sum += value
      count++
      if (value > 0.32) dark++
    }
  const ink = Math.round((sum * 1000) / count) / 1000
  const coverage = dark / count
  const marked = ink >= 0.255
  return {
    ink,
    contrast: white - black,
    tick: acceptTick && strokePixels > 0 && !marked && inkTick(pixels, c, white, black),
    marked,
    faint:
      (!marked && strokePixels >= band.stroke) ||
      ((ink >= band.low || coverage >= band.trace) && (ink < band.high || coverage < band.coverage)),
    damaged: border < 0.42 || white - black < 38,
  }
}

/**
 * The same page geometry is used by both readers. Their observations are
 * independent: continuous calibrated density versus connected shapes on a
 * binary lattice. Preserve the provisional density answer, even when it
 * needs review. Exceptions are ambiguous multi-digit numbers (never guess
 * a missing digit) and the explicit opt-in for an agreed clear tick.
 */
function readers(pixels: Pixels, black: number, mode: Sensitivity) {
  const geometric = shapeProbe(pixels, black)
  let score = 0,
    count = 0
  function inspect(bubbles: Bubble[], allowMultiple = false, allowTicks = false) {
    const { centres, suspect, shifted } = alignRow(pixels, bubbles)
    const observations = bubbles.map((b, i) => {
      const centre = centres[i]
      const optical = measure(pixels, centre, black, mode, allowTicks)
      const shape = geometric(centre, allowTicks)
      const tick = optical.tick && shape.tick && !shape.outside
      score += 0.6 * centre.support + 0.4 * clamp((optical.contrast - 30) / 200)
      count++
      return {
        value: b.value,
        ink: optical.ink,
        marked: optical.marked || tick,
        shape: shape.filled || tick,
        tick,
        faint: !tick && (optical.faint || shape.trace),
        outside: shape.outside,
        damaged: optical.damaged,
      }
    })
    const labels = (check: (o: (typeof observations)[number]) => boolean) =>
      observations.filter(check).map((b) => b.value)
    const chosen = labels((b) => b.marked)
    const shape = labels((b) => b.shape)
    const unsure = labels((b) => b.faint)
    const disagree = labels((b) => b.marked !== b.shape)
    const crossed = labels((b) => !!b.outside)
    let concern = ''
    if (suspect || observations.some((b) => b.damaged)) concern = 'Check alignment or a missing circle.'
    else if (crossed.length)
      concern = 'Check a possible crossing-out or extra outline at ' + crossed.join(', ') + '.'
    else if (!allowMultiple && chosen.length > 1) concern = 'More than one circle is shaded.'
    else if (disagree.length)
      concern =
        'Ink and shape readings disagree at ' +
        disagree.join(', ') +
        '. Check for partial shading or erasure.'
    else if (unsure.length) concern = 'Check faint or incomplete shading at ' + unsure.join(', ') + '.'
    else if (chosen.length > 1 && observations.some((b) => b.tick))
      concern = 'Check the tick alongside another selection.'
    return { chosen, shape, concern, shifted, ink: observations.map((b) => b.ink) }
  }
  return { inspect, clarity: () => (count ? score / count : 1) }
}

type ReadRow = ReturnType<ReturnType<typeof readers>['inspect']>

/** Require a full string including leading zeroes and a sign where printed.
 * Only the wholly empty grid is a legitimate blank. One omitted, weak or
 * multiple selection must never turn into a different, shorter integer.
 */
function gridReading(q: Question, grid: Bubble[][], inspect: ReturnType<typeof readers>['inspect']) {
  const lines = grid.map((row) => inspect(row))
  const ink = lines.map((row) => Math.max(0, ...row.ink))
  const shifted = lines.some((r) => r.shifted)
  const store = (kind: 'chosen' | 'shape') => {
    if (lines.some((row) => row[kind].length !== 1)) return ''
    return normaliseResponse(q, lines.map((row) => row[kind][0]).join(''))
  }
  let concern = ''
  if (lines.some((row) => row.chosen.length || row.shape.length || row.concern)) {
    for (const [n, row] of lines.entries()) {
      const label = q.integerSigned && n === 0 ? 'Sign' : 'Digit ' + String(n + (q.integerSigned ? 0 : 1))
      const issue =
        row.concern || (row.chosen.length === 1 ? '' : 'A circle is missing. Check any leading zeroes.')
      if (issue) {
        concern = label + ' · ' + issue
        break
      }
    }
  }
  return { answer: concern ? '' : store('chosen'), other: store('shape'), concern, ink, shifted }
}
function manualIssue(q: Question) {
  if (q.mode === 'written') return 'Enter the mark awarded for the written answer.'
  if (q.mode === 'integer')
    return q.integerGrid
      ? 'Check the digit grid and enter the integer.'
      : 'Transcribe the integer from the scan.'
  return ''
}
function letters(row: ReadRow) {
  return {
    answer: row.chosen.join(''),
    other: row.shape.join(''),
    concern: row.concern,
    ink: row.ink,
    shifted: row.shifted,
  }
}
function hasWriting(pixels: Pixels, row: FieldRow, black: number) {
  const regions = divided(row.field)
    ? nameBoxes(row).map(inside)
    : [{ x: row.x + row.labelWidth, y: row.y + 1, w: row.w - row.labelWidth, h: row.h / 2 + 7.8 }]
  return regions.some((region) => {
    const xx = pixels.width / PAGE.width,
      yy = pixels.height / PAGE.height
    const top = region.y * yy,
      bottom = (region.y + region.h) * yy
    const left = region.x * xx,
      right = (region.x + region.w) * xx
    let count = 0
    for (let x = left; x < right; x += 2) {
      const paper = Math.max(grey(pixels, x, top), grey(pixels, x, bottom - 1))
      const threshold = paper - Math.max(14, 0.38 * (paper - black))
      for (let y = top; y < bottom; y += 2) if (grey(pixels, x, y) < threshold && ++count > 8) return true
    }
    return false
  })
}

/** Read one rasterised page. Registration failure must stay visible: a
 * forced assignment can enable transcription but never invents measurements.
 * The caller resolves a verified candidate code against its local register.
 */
export function readSheet(
  pixels: Pixels,
  papers: Paper[],
  forcedPaperId?: string,
  sensitivity: Sensitivity = 'standard',
  acceptStrokes = false
): ScanRead {
  const scan = register(pixels)
  const forced = forcedPaperId ? papers.find((p) => p.id === forcedPaperId) : undefined
  const result: ScanRead = {
    paperId: '',
    studentCode: '',
    answers: [],
    fields: {},
    issues: [],
    ink: [],
    upright: scan?.upright ?? pixels,
  }
  const issue = (kind: Issue['kind'], message: string) => result.issues.push({ kind, message })
  if (scan?.testConflict) {
    result.scannerTest = 'conflict'
    issue('paper', 'The scanner test codes disagree. Rescan each test sheet separately.')
    return result
  }
  if (scan?.route?.scannerTest) result.scannerTest = scan.route.scannerTest
  if (forcedPaperId && !forced) {
    issue('paper', 'The selected paper is unavailable. Choose a paper from this project.')
    return result
  }
  if (!scan) {
    issue(
      'registration',
      'Could not locate all four corner squares. Rescan the full sheet or enter the responses manually.'
    )
    if (forced) {
      result.paperId = forced.id
      result.answers = forced.questions.map((q, question) => {
        const reason = manualIssue(q)
        if (reason)
          result.issues.push({ kind: 'answer', question, message: 'Q' + (question + 1) + ' · ' + reason })
        return ''
      })
    }
    return result
  }
  const { upright, route, black } = scan
  // The only permitted legacy variation is the single name line. Require the
  // entire legacy layout code to match. Never infer a layout from the ink.
  const matches = route
    ? papers.filter(
        (p) =>
          paperTag(p) === route.paperTag ||
          (p.fields.some(divided) && paperTag(singleLine(p)) === route.paperTag)
      )
    : []
  const paper = forced ?? (matches.length === 1 ? matches[0] : undefined)
  if (scan.conflict) issue('paper', 'The two paper codes disagree. Check this page against the original.')
  else if (!route) issue('paper', 'The paper code is unreadable. Check the paper and candidate.')
  else if (!matches.length)
    issue('paper', 'This code does not match the project. Verify the paper and printed layout.')
  else if (matches.length > 1)
    issue('paper', 'More than one paper matches this code. Choose the correct paper.')
  else if (forced && forced.id !== matches[0].id)
    issue('paper', 'The assigned paper differs from the printed code. Check the layout before marking.')
  else if (scan.damaged) issue('quality', 'Only one code was readable. Check the paper and candidate.')
  if (!paper) return result
  result.paperId = paper.id
  if (matches.length === 1 && matches[0].id === paper.id && route) result.studentCode = route.studentCode
  if (scan.resolution < 65)
    issue('quality', 'This page is low resolution. Check the shading against the original.')
  const printed =
    route && route.paperTag !== paperTag(paper) && matches.includes(paper) ? singleLine(paper) : paper
  if (paper.fields.some(divided)) result.nameLayout = printed === paper ? 'split' : 'single'
  const view = plan(printed)
  const { inspect, clarity } = readers(upright, black, sensitivity)
  const evidence: OpticalEvidence = {
    answers: [],
    caution: [],
    aligned: 0,
    resolution: Math.max(1, Math.round(scan.resolution)),
    quality: 0,
  }
  result.optical = evidence
  for (const row of view.fields) {
    const { field } = row
    let value = '',
      concern = ''
    if (field.kind === 'text') {
      // Text is transcribed from its crop. A matched register can supply
      // printed details without relying on unreliable handwriting guesses.
      const written = hasWriting(upright, row, black)
      if (result.studentCode && written) (result.writtenFields ??= []).push(field.id)
      if (!result.studentCode && (field.required || written)) concern = 'Transcribe the handwritten response.'
    } else {
      const reading = inspect(row.bubbles)
      if (reading.chosen.length === 1) value = reading.chosen[0]
      concern = reading.concern || (field.required && !value ? 'No choice detected.' : '')
    }
    if (concern)
      result.issues.push({ kind: 'field', fieldId: field.id, message: field.label + ' · ' + concern })
    result.fields[field.id] = value
  }

  for (const { index, bubbles, grid } of view.answers) {
    const q = paper.questions[index]
    // Scanner test patterns can intentionally include two full circles.
    // Any other warning, including partial fills, still needs inspection.
    const { answer, other, concern, ink, shifted } = grid
      ? gridReading(q, grid, inspect)
      : q.mode === 'integer' || q.mode === 'written'
        ? { answer: '', other: '', concern: manualIssue(q), ink: [], shifted: false }
        : letters(
            inspect(bubbles, !!result.scannerTest || q.mode === 'all', acceptStrokes && !result.scannerTest)
          )
    result.ink[index] = ink
    result.answers[index] = answer
    evidence.answers[index] = other
    if (shifted) evidence.aligned++
    if (concern) {
      evidence.caution.push(index)
      result.issues.push({ kind: 'answer', question: index, message: 'Q' + (index + 1) + ' · ' + concern })
    }
  }
  // Comparative print/scan quality only; a well-printed sheet can contain
  // ambiguous responses. This index is never used to auto-confirm a script.
  const alignment = evidence.aligned / view.answers.length
  const sampling = clamp(scan.resolution / 145)
  const integrity = scan.conflict || !route || !matches.length ? 0 : scan.damaged ? 0.5 : 1
  evidence.quality = Math.round(55 * clarity() + 20 * sampling + 15 * integrity + 10 * (1 - alignment))
  if (
    !result.answers.some(Boolean) &&
    !result.scannerTest &&
    paper.questions.every((q) => q.mode !== 'written' && (q.mode !== 'integer' || q.integerGrid))
  )
    issue('quality', 'No shaded answers detected. Check that the page is blank.')
  return result
}
