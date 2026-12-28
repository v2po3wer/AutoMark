/**
 * Deterministic scanner fixtures. No library, school preset, roster or file
 * supplied by the operator is opened. Every page passes through the public
 * readSheet entry point, which receives only its raster and the available papers.
 */
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas, ImageData as Raster, loadImage } from '@napi-rs/canvas'
import type { Paper, Preset, Question } from '../src/core/types'
import { defaultDesigns } from '../src/print/design'
import { makeSheets, type Pixels, type SheetCopy } from '../src/scan'
import { PAGE, plan, stripY, stripLeft, STRIP, type Bubble } from '../src/scan/layout'
import { encode } from '../src/scan/routing'

export const cohorts = ['printed', 'ordinary', 'stress', 'ambiguous', 'routing', 'manual'] as const
export type Cohort = (typeof cohorts)[number]
const styles = ['partial', 'double', 'tick', 'cross', 'erasure', 'overstrike'] as const
const negatives = ['foreign', 'mixed', 'missing', 'corner', 'single', 'test', 'blank', 'empty'] as const
export type Fault = (typeof negatives)[number]
export type Kind = (typeof styles)[number] | 'manual' | 'gridDouble' | 'gridGap'
export type Expectation = {
  paperId: string
  code: string
  choices: Record<string, string>
  answers: string[]
  // An ambiguous item has no machine-verifiable intended answer. Do not
  // reward the scanner for guessing. It must seek a human decision.
  review: Map<number, Kind>
  fault?: Fault
}
export type Trial = {
  index: number
  cohort: Cohort
  pixels: Pixels
  papers: Paper[]
  truth: Expectation
  profile?: number
  treatment?: string
}

function random(seed: number) {
  // Repeatable numerical test data only.
  let n = seed | 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) | 0
    return (n >>> 0) / 4294967296
  }
}

function lottery(seed: number, index: number, lane: number) {
  const a = (Math.imul(index + 1, 0x6a09e667) + Math.imul(lane, 0x2aa97555)) ^ seed
  return random(a ^ (a >>> 16))
}

const base = { mode: 'one', correct: 'A', blank: 0, right: 2, wrong: -0.5 } as const

function paper(index: number, count: number, options: number): Paper {
  const id = 'trial-' + index
  return {
    id,
    title: 'Sample paper ' + index,
    code: 'P' + index,
    year: '',
    options,
    fields: [
      {
        id: 'team',
        label: 'Team',
        role: 'other',
        kind: 'choice',
        required: true,
        options: ['Ash', 'Oak', 'Elm', 'Yew'],
      },
    ],
    questions: Array.from({ length: count }, (_, q): Question =>
      q % 7 === 4 ? { ...base, mode: 'all', correct: 'AB' } : { ...base }
    ),
    instructions: 'Fill answers completely in pencil.',
  }
}

export function samples(legacy = false) {
  const papers = [
    paper(1, 25, 5),
    paper(2, 16, 4),
    paper(3, 40, 6),
    paper(4, 12, 3),
    paper(5, 55, 5),
    paper(6, 100, 10),
  ]
  const mixed = paper(7, 9, 4)
  const grid: Question = {
    ...base,
    mode: 'integer',
    correct: '0',
    integerDigits: 3,
    integerSigned: true,
    integerGrid: true,
  }
  mixed.questions[0] = grid
  mixed.questions[1] = { ...grid, integerDigits: 2, integerSigned: false }
  mixed.questions[2] = { ...grid, integerGrid: false }
  mixed.questions[3] = { ...base, mode: 'written', correct: '', blank: 0, wrong: 0, right: 8 }
  const digits = paper(8, 8, 4)
  digits.questions[0] = { ...grid }
  digits.questions[1] = { ...grid, integerDigits: 4, integerSigned: false }
  const compact: Paper = {
    ...paper(9, 24, 5),
    sheet: { version: 2, columns: 2, density: 'compact', gutter: 16, offsets: [0, 30], style: 'lines' },
  }
  if (!legacy) papers.push(digits, compact)
  // The synthetic key and the candidate responses are generated independently.
  // Use the neutral print format in both editions.
  const designs: (neutral: boolean) => Preset['designs'] = defaultDesigns
  const preset: Preset = {
    name: 'Sample assessment',
    season: '',
    organisation: '',
    papers: legacy ? papers : [...papers, mixed],
    ties: 'share',
    awards: [],
    rounds: [],
    designs: designs(false),
  }
  return { papers, mixed, preset }
}

export type Lab = ReturnType<typeof samples>
export type Template = { paper: Paper; pixels: Pixels; view: ReturnType<typeof plan> }

export async function rasterise(
  preset: Preset,
  copies: SheetCopy[],
  size: (i: number) => { width: number; rotation: number }
) {
  const pdf = await makeSheets(preset, copies)
  const task = getDocument({ data: pdf, isEvalSupported: false, useSystemFonts: false })
  const doc = await task.promise
  const results: Pixels[] = []
  try {
    if (doc.numPages !== copies.length) throw new Error('One raster per test page expected')
    for (let i = 0; i < copies.length; i++) {
      const { width, rotation } = size(i)
      results.push(await raster(doc, i + 1, width, rotation))
    }
    return results
  } finally {
    await doc.destroy()
  }
}

async function raster(doc: PDFDocumentProxy, n: number, width: number, rotation: number): Promise<Pixels> {
  const p = await doc.getPage(n)
  const viewport = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width, rotation })
  const factory = doc.canvasFactory as {
    create: (w: number, h: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
  }
  const { canvas, context } = factory.create(Math.round(viewport.width), Math.round(viewport.height))
  try {
    await p.render({ canvas, viewport, background: 'white' }).promise
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    return { data: pixels.data, width: canvas.width, height: canvas.height }
  } finally {
    canvas.width = canvas.height = 1
    p.cleanup()
  }
}

export async function templates(lab: Lab): Promise<Template[]> {
  const copies = lab.preset.papers.map((paper) => ({ paper }))
  const pages = await rasterise(lab.preset, copies, () => ({ width: 1240, rotation: 0 }))
  return lab.preset.papers.map((paper, i) => ({ paper, view: plan(paper), pixels: pages[i] }))
}

// Pre-determine the actual response for every question before drawing or
// calling the reader. Single, exact-set, deliberately blank and signed
// integer answers share the same independent ground-truth ledger.
export function answers(paper: Paper, seed: number, index: number): Expectation {
  const rng = lottery(seed, index, 1)
  const code = String(1000 + ((index * 193 + seed) % 997000))
  const choices = { team: paper.fields[0].options[Math.floor(rng() * 4)] }
  const review = new Map<number, Kind>()
  const answers = paper.questions.map((q, n) => {
    if (q.mode === 'written' || (q.mode === 'integer' && !q.integerGrid)) {
      review.set(n, 'manual')
      return ''
    }
    if (q.mode === 'integer') {
      if (index % 11 === 0 && n === 0) return '0'
      const v = Math.floor(rng() * 10 ** (q.integerDigits ?? 3))
      return String(q.integerSigned && Math.floor(index / 11) % 2 === 1 ? -v : v)
    }
    if (n > 1 && rng() < 0.09) return ''
    const a = Math.floor(rng() * paper.options)
    const b = (a + 1 + Math.floor(rng() * (paper.options - 1))) % paper.options
    return String.fromCharCode(
      ...(q.mode === 'all' ? [Math.min(a, b), Math.max(a, b)] : [a]).map((i) => 65 + i)
    )
  })
  return { paperId: paper.id, code, answers, choices, review }
}

// Reuse real PDF backgrounds but add independent simulated pencil marks in
// pixel space. This function never consults an ink or confidence measurement.
function stroke(
  image: Pixels,
  bubble: Bubble,
  rng: () => number,
  style: 'filled' | Kind = 'filled',
  pencil = false
) {
  const { width, height, data } = image
  const x = (bubble.x * width) / PAGE.width,
    y = (bubble.y * height) / PAGE.height,
    r = (bubble.radius * width) / PAGE.width
  const shade = (pencil ? 76 : 32) + Math.floor(rng() * (pencil ? 52 : 58)),
    rx = 0.77 + rng() * 0.15,
    ry = 0.77 + rng() * 0.15
  const ox = (rng() - 0.5) * 0.16,
    oy = (rng() - 0.5) * 0.16
  for (let j = Math.max(0, Math.floor(y - 1.65 * r)); j < Math.min(height, y + 1.65 * r); j++)
    for (let i = Math.max(0, Math.floor(x - 1.65 * r)); i < Math.min(width, x + 1.65 * r); i++) {
      const u = (i + 0.5 - x) / r,
        v = (j + 0.5 - y) / r
      const radius = u * u + v * v
      const fill = ((u - ox) / rx) ** 2 + ((v - oy) / ry) ** 2 < 1
      let tone = 255
      if (style === 'tick') {
        if (u > -0.72 && u < 0.76 && Math.abs(v - (u < -0.25 ? u + 0.57 : 0.32 - (u + 0.25) * 0.94)) < 0.128)
          tone = 125
      } else if (style === 'cross') {
        if (Math.abs(u) < 0.68 && Math.abs(Math.abs(v) - Math.abs(u)) < 0.147) tone = 57
      } else if (style === 'erasure') {
        if (radius < 0.73) tone = 207 + Math.floor(rng() * 34)
      } else if (style === 'partial') {
        if (radius < 0.76 && u > 0.14) tone = 65
      } else {
        if (fill) tone = shade + Math.floor(rng() * 15) - 7
        if (style === 'overstrike' && Math.abs(u) < 1.6 && Math.abs(v - u * 0.17) < 0.12) tone = 24
      }
      const offset = (i + j * width) * 4
      if (tone < data[offset]) data[offset] = data[offset + 1] = data[offset + 2] = tone
    }
}

function strip(image: Pixels, paper: Paper, code: string, bottom: boolean, test?: 'A', erase = false) {
  const { width, height, data } = image
  const bits = encode(paper, code, bottom, test)
  const y = stripY[bottom ? 1 : 0]
  const sy = height / PAGE.height,
    sx = width / PAGE.width
  const l = Math.floor((stripLeft - 1) * sx),
    r = Math.ceil((stripLeft + STRIP.bits * STRIP.step + 1) * sx)
  for (
    let j = Math.floor((y - STRIP.height / 2 - 1) * sy);
    j <= Math.ceil((y + STRIP.height / 2 + 1) * sy);
    j++
  ) {
    for (let i = l; i <= r; i++) {
      const k = Math.floor(((i + 0.5) / sx - stripLeft) / STRIP.step)
      const ink = !erase && Math.abs((j + 0.5) / sy - y) < STRIP.height / 2 && bits[k]
      const o = (j * width + i) * 4
      data[o] = data[o + 1] = data[o + 2] = ink ? 0 : 255
    }
  }
}

// Dot-matrix test values occupy the centre of the handwritten integer and
// examiner-mark boxes. No OCR is attempted: both boxes must stay manual.
function markBox(image: Pixels, t: Template, index: number) {
  const row = t.view.answers[index]
  const numberWidth = t.view.blocks.find((b) => b.rows.includes(row))!.numberWidth
  const written = t.paper.questions[index].mode === 'written'
  const midX = row.x + (row.w + numberWidth - 4) / 2 + (written ? -6 : 7)
  const midY = row.y + row.h / 2
  const symbols = written
    ? ['111101111101111']
    : ['000000111000000', '111101101101111', '101101111001001', '111001111100111']
  const spacing = Math.min(23, (row.w - numberWidth - 18) / 4)
  const dot = Math.min(2.2, (row.h - 8) / 5, spacing / 5)
  for (const [s, symbol] of symbols.entries())
    for (let i = 0; i < 15; i++)
      if (symbol[i] === '1') {
        const x0 = midX + (s - (symbols.length - 1) / 2) * spacing + ((i % 3) - 1.5) * dot
        const y0 = midY + (Math.floor(i / 3) - 2.5) * dot
        for (
          let j = Math.round((y0 * image.height) / PAGE.height);
          j < Math.round(((y0 + dot) * image.height) / PAGE.height);
          j++
        )
          for (
            let k = Math.round((x0 * image.width) / PAGE.width);
            k < Math.round(((x0 + dot) * image.width) / PAGE.width);
            k++
          ) {
            const o = (j * image.width + k) * 4
            image.data[o] = image.data[o + 1] = image.data[o + 2] = 43
          }
      }
}

// Stress only. A faint reversed offset imprint models show-through. A thin
// oblique shadow with a highlight models a crease crossing the answer area.
// Labels remain those of the front sheet. These are idealised simulations.
function damage(sheet: Pixels, id: number) {
  const bleed = id % 5 === 0,
    crease = id % 4 === 0
  const { width, height, data } = sheet
  if (bleed) {
    const alpha = 0.057
    // Traverse from the bottom so the ghost source has not been modified.
    for (let y = height - 1; y >= 19; y--)
      for (let x = 0; x < width; x++) {
        const dest = (y * width + x) * 4,
          back = ((y - 19) * width + width - x - 1) * 4
        data[dest] = data[dest + 1] = data[dest + 2] = data[dest] * (1 - alpha * (1 - data[back] / 255))
      }
  }
  if (crease)
    for (let x = 0; x < width; x++) {
      const line = Math.floor(height * (0.38 + 0.015 * (id % 18) + 0.125 * (x / width - 0.5)))
      for (let d = -8; d <= 8; d++) {
        const at = ((line + d) * width + x) * 4
        data[at] =
          data[at + 1] =
          data[at + 2] =
            data[at] * (1 + (d < 0 ? 0.08 : -0.24) * (1 - Math.abs(d) / 9))
      }
    }
  return bleed ? (crease ? 'crease+show-through' : 'show-through') : crease ? 'crease' : 'distortion only'
}

function mark(t: Template, truth: Expectation, rng: () => number, pencil: boolean, style?: Kind) {
  const image = { ...t.pixels, data: t.pixels.data.slice() }
  const { paper, view } = t
  if (truth.fault === 'blank') {
    image.data.fill(255)
    return image
  }
  if (truth.fault === 'test') truth.code = ''
  for (const bottom of [false, true]) {
    const code = bottom && truth.fault === 'mixed' ? '999999' : truth.code
    const erase = truth.fault === 'missing' || (bottom && truth.fault === 'single')
    strip(image, paper, code, bottom, truth.fault === 'test' ? 'A' : undefined, erase)
  }
  if (truth.fault === 'corner')
    for (let j = 0; j < 108; j++) image.data.fill(255, 4 * j * image.width, 4 * (j * image.width + 104))
  for (const row of view.fields) {
    const value = truth.choices[row.field.id]
    const b = row.bubbles.find((v) => v.value === value)
    if (!b) throw new Error('Unknown choice')
    stroke(image, b, rng, undefined, pencil)
  }
  const candidates = view.answers.filter(
    ({ index: i }) => paper.questions[i].mode === 'one' && truth.answers[i]
  )
  if (style && candidates.length) {
    truth.review.set(candidates[Math.floor(rng() * candidates.length)].index, style)
  }
  for (const row of view.answers) {
    const n = row.index,
      response = truth.answers[n],
      reason = truth.review.get(n)
    if (truth.fault === 'empty') {
      truth.answers[n] = ''
      continue
    }
    if (reason === 'manual') markBox(image, t, n)
    if (!response) continue
    const q = paper.questions[n]
    if (q.mode === 'integer') {
      const grid = row.grid
      if (!grid) throw new Error('Missing printed integer grid')
      const digits =
        (q.integerSigned ? (response.startsWith('-') ? '-' : '+') : '') +
        response.replace('-', '').padStart(q.integerDigits ?? 3, '0')
      if (digits.length !== grid.length) throw new Error('Unexpected digit row count')
      grid.forEach((line, j) => {
        const b = line.find((c) => c.value === digits[j])
        if (!b) throw new Error('Missing digit bubble')
        if (reason === 'gridGap' && j === 1) return
        stroke(image, b, rng, undefined, pencil)
        if (reason === 'gridDouble' && j === grid.length - 1)
          stroke(
            image,
            line.find((c) => c.value !== digits[j])!,
            rng
          )
      })
    } else {
      for (const b of row.bubbles) if (response.includes(b.value)) stroke(image, b, rng, reason, pencil)
      if (reason === 'double')
        stroke(
          image,
          row.bubbles.find((b) => !response.includes(b.value))!,
          rng
        )
    }
  }
  return image
}

export interface Distortion {
  width: number
  turn: number
  mirror: boolean
  degrees: number
  taper: number
  shear: number
  wave: number
  dark: number
  shadow: number
  noise: number
  blur: boolean
  jpeg: number
}

// Each cohort uses a factorial matrix of 512 explicit conditions. Wave is the
// peak local displacement in pixels at the original 1240-pixel page width.
export function profile(id: number, stress = false): Distortion {
  if (!Number.isSafeInteger(id) || id < 0 || id >= 512)
    throw new RangeError('Profile outside the 512-condition matrix')
  const angle = (id >> 2) & 3
  const taper = (id >> 4) & 3
  const grade = (id >> 6) & 3
  return {
    width: (stress ? [645, 852, 1040, 1240] : [944, 1054, 1158, 1240])[(angle + grade + id) % 4],
    turn: id % 4,
    mirror: id % 13 === 12,
    degrees: (stress ? [-3.8, -1.6, 1.2, 3.45] : [-1.5, -0.32, 0.51, 1.32])[angle],
    taper: (stress ? [-0.062, -0.039, 0.035, 0.071] : [-0.014, -0.005, 0.009, 0.017])[taper],
    shear: (id & 256 ? -1 : 1) * (stress ? 0.018 : 0.004),
    wave: stress ? [2, 4, 6, 8][(grade + taper) % 4] : [0, 0.5, 1, 1.5][(grade + taper) % 4],
    dark: (stress ? [15, 38, 53, 25] : [7, 20, 33, 13])[grade],
    shadow: (stress ? [0.18, 0.31, 0.46, 0.6] : [0.02, 0.09, 0.18, 0.255])[grade],
    noise: stress ? 8 : 3,
    blur: !!(id & 256),
    jpeg: id % 16 === 0 ? (stress ? 49 : 72) : 0,
  }
}

function blur(source: Pixels) {
  // Separably weighted 3x3 blur. Only the red plane is sampled during the
  // next step, so use green as a temporary row buffer.
  const { width, data } = source
  const line = width * 4
  for (let i = 4; i < data.length - 4; i += 4)
    data[i + 1] = (data[i - 4] + data[i] * 2 + data[i + 4] + 2) >> 2
  for (let i = line; i < data.length - line; i += 4)
    data[i] = (data[i + 1 - line] + data[i + 1] * 2 + data[i + 1 + line] + 2) >> 2
}

async function compress(image: Pixels, quality: number): Promise<Pixels> {
  const { width, height } = image
  const canvas = createCanvas(width, height)
  try {
    const ctx = canvas.getContext('2d')
    ctx.putImageData(new Raster(new Uint8ClampedArray(image.data), width, height), 0, 0)
    const bytes = canvas.toBuffer('image/jpeg', quality)
    const jpg = await loadImage(bytes)
    ctx.drawImage(jpg, 0, 0)
    const { data } = ctx.getImageData(0, 0, width, height)
    return { width, height, data }
  } finally {
    canvas.width = canvas.height = 1
  }
}

async function resample(source: Pixels, p: Distortion, seed: number): Promise<Pixels> {
  const { width: w, height: h, data: src } = source
  if (p.blur) blur(source)
  const outW = p.width,
    outH = Math.round((outW * h) / w)
  const width = p.turn % 2 ? outH : outW,
    height = p.turn % 2 ? outW : outH
  const data = new Uint8ClampedArray(width * height * 4)
  const row = w * 4
  const angle = (p.degrees * Math.PI) / 180
  const s = Math.sin(angle),
    c = Math.cos(angle)
  const zoom = 1.012 + Math.abs(s) * 1.45 + Math.abs(p.taper) * 1.65
  const xx = zoom * c,
    xy = (zoom * s * h) / w + p.shear
  const yy = zoom * c,
    yx = (-zoom * s * w) / h
  const xstep = (p.mirror ? -1 : 1) * [1, width, -1, -width][p.turn]
  const origin = [0, outH - 1, outH * outW - 1, (outW - 1) * outH][p.turn]
  const ystep = [width, -1, -width, 1][p.turn]
  const start = origin - (p.mirror ? outW - 1 : 0) * xstep
  const yWarp = Float32Array.from(
    { length: outW },
    (_, i) => p.wave * 0.72 * Math.sin((2 * Math.PI * (i + 0.5)) / outW)
  )
  const xLight = Float32Array.from({ length: outW }, (_, i) => (p.shadow * (i + 0.5)) / outW)
  for (let j = 0; j < outH; j++) {
    const v = (2 * (j + 0.5)) / outH - 1
    const dx = p.wave * Math.sin(Math.PI * v)
    const wave = 1 - v * v
    const light = 1 - p.dark / 255 - p.shadow * 0.12 * v
    let dest = (start + j * ystep) * 4
    for (let i = 0; i < outW; i++, dest += 4 * xstep) {
      const u = (2 * (i + 0.5)) / outW - 1
      const inv = 1 / (1 + p.taper * (u - 0.54 * v))
      const a = ((xx * u + xy * v) * inv + 1) * w * 0.5 - 0.5 + dx * (1 - u * u)
      const b = ((yx * u + yy * v) * inv + 1) * h * 0.5 - 0.5 + yWarp[i] * wave
      const x = Math.floor(a),
        y = Math.floor(b)
      let grey = 255
      if (x >= 0 && y >= 0 && x < w - 1 && y < h - 1) {
        const o = (x + y * w) * 4,
          fx = a - x,
          fy = b - y
        const l0 = src[o] + (src[o + 4] - src[o]) * fx
        const l1 = src[o + row] + (src[o + row + 4] - src[o + row]) * fx
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        grey = p.dark + (l0 + (l1 - l0) * fy) * (light - xLight[i]) + (((seed >>> 24) - 127) * p.noise) / 128
      }
      data[dest] = data[dest + 1] = data[dest + 2] = grey
      data[dest + 3] = 255
    }
  }
  const out = { data, width, height }
  return p.jpeg ? compress(out, p.jpeg) : out
}

export function assignment(index: number, legacy: boolean): { cohort: Cohort; serial: number } {
  // Interleave the series to allow short tests and deterministic replay by ID.
  const cycle = Math.floor(index / 50)
  const slot = (index * 17) % 50
  if (slot < 2) return { cohort: 'printed', serial: cycle * 2 + slot }
  if (slot < 30) return { cohort: 'ordinary', serial: cycle * 28 + slot - 2 }
  if (slot < 40) return { cohort: 'stress', serial: cycle * 10 + slot - 30 }
  if (slot < 46) return { cohort: 'ambiguous', serial: cycle * 6 + slot - 40 }
  if (slot < 49) return { cohort: 'routing', serial: cycle * 3 + slot - 46 }
  return legacy ? { cohort: 'printed', serial: cycle * 2 + 1_000_000 } : { cohort: 'manual', serial: cycle }
}

export function condition(serial: number, seed: number) {
  return (serial * 191 + seed) % 512
}

export async function simulated(
  lab: Lab,
  bases: Template[],
  index: number,
  seed: number,
  legacy: boolean
): Promise<Trial> {
  const { cohort, serial } = assignment(index, legacy)
  if (cohort === 'printed') throw new Error('Use printed() for a PDF trial')
  const manual = cohort === 'manual'
  const fault = cohort === 'routing' ? negatives[serial % negatives.length] : undefined
  // Use a small conventional paper for broken-code controls and deliberate
  // marks, and vary otherwise. The scanner never receives a paper hint.
  const paper = manual
    ? lab.mixed
    : fault || cohort === 'ambiguous'
      ? lab.papers[0]
      : lab.papers[Math.floor(lottery(seed, index, 5)() * lab.papers.length)]
  const template = bases.find((x) => x.paper === paper)!
  const truth = answers(paper, seed, index)
  if (fault) truth.fault = fault
  if (manual && serial % 3 !== 0) truth.review.set(0, serial % 3 === 1 ? 'gridDouble' : 'gridGap')
  const style = cohort === 'ambiguous' ? styles[serial % styles.length] : undefined
  const pencil = cohort === 'stress' || (cohort === 'ordinary' && serial % 5 === 0)
  const sheet = mark(template, truth, lottery(seed, index, 2), pencil, style)
  const treatment = cohort === 'stress' && !legacy ? damage(sheet, serial) : undefined
  const profileId = condition(serial, seed)
  const distort = profile(profileId, cohort === 'stress')
  const pixels = fault ? sheet : await resample(sheet, distort, seed + index)
  const papers = fault === 'foreign' ? lab.preset.papers.filter((p) => p.id !== paper.id) : lab.preset.papers
  return { index, cohort, pixels, papers, truth, treatment, profile: fault ? undefined : profileId }
}

// Real vector-printed copies with signed integer grid, field choice, marks
// and personalised route information. No hand-painting or template reuse
// after rasterisation. Batch size is bounded by the runner.
export async function printed(lab: Lab, indices: number[], seed: number): Promise<Trial[]> {
  const trials = indices.map((index) => {
    const serial = assignment(index, lab.papers.length === 6).serial
    const ordinary = lab.papers[serial % lab.papers.length]
    const size = (['a4', 'a3', 'letter'] as const)[Math.floor(serial / lab.papers.length) % 3]
    const paper: Paper = ordinary.sheet ? { ...ordinary, sheet: { ...ordinary.sheet, size } } : ordinary
    const truth = answers(paper, seed, index)
    const copy: SheetCopy = {
      paper,
      student: {
        code: truth.code,
        paperId: paper.id,
        name: 'Sample',
        fields: { ...truth.choices },
        email: '',
      },
      marks: [...truth.answers],
    }
    return { index, truth, copy, serial }
  })
  const pixels = await rasterise(
    lab.preset,
    trials.map((t) => t.copy),
    (i) => {
      const { serial } = trials[i]
      return {
        width: [1240, 980, 1488][serial % 3],
        rotation: ((serial + Math.floor(serial / lab.papers.length)) % 4) * 90,
      }
    }
  )
  return trials.map(({ index, truth, copy }, i) => ({
    index,
    cohort: 'printed',
    pixels: pixels[i],
    papers: lab.preset.papers.map((p) => (p.id === copy.paper.id ? copy.paper : p)),
    treatment: copy.paper.sheet?.size ?? 'a4',
    truth,
  }))
}
