/** Local, paired evaluation of the same three readers used by the desktop app.
 * Receives only labelled image strips produced by tools/training/lines.py.
 * Prints aggregate counts. No transcriptions or image bytes leave the machine.
 * node --import tsx tools/evaluate-handwriting.mjs <lines-directory>
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas'
import * as ort from 'onnxruntime-node'
import { makeDecoder, makeBaseReader, specialistOutput } from '../desktop/decoder.mjs'
import { fieldViews } from '../src/handwriting/field.ts'
import { frameStrip } from '../src/handwriting/strip.ts'
import { baseInput, specialistInput } from '../src/handwriting/nameNet.ts'
import { assess } from '../src/handwriting/confidence.ts'
import { readLine } from '../src/handwriting/pipeline.ts'
import { nameOptions } from '../src/handwriting/capitalise.ts'
import { verifyWeights } from './reader-weights.mjs'

const dir = process.argv[2]
if (!dir) throw Error('Provide the directory of evaluation strips.')
await verifyWeights()
const rows = JSON.parse(await readFile(join(dir, 'labels.json'), 'utf8'))
if (!Array.isArray(rows) || !rows.length || new Set(rows.map((r) => r.file)).size !== rows.length)
  throw Error('Empty or repeated evaluation rows')
const root = 'public/handwriting'
const options = {
  executionProviders: ['cpu'],
  executionMode: 'sequential',
  intraOpNumThreads: 2,
  interOpNumThreads: 1,
}
const load = (name) => ort.InferenceSession.create(join(root, name + '.onnx'), options)
const classic = makeDecoder(
  ort.Tensor,
  await load('encoder_model_quantized'),
  await load('decoder_model_merged_quantized'),
  JSON.parse(await readFile(join(root, 'vocabulary.json'), 'utf8'))
)
const base = makeBaseReader(ort.Tensor, await load('large-names'))
const fast = await load('names')

function square(strip, second) {
  const { pixels, width, height } = frameStrip(strip, second)
  const src = createCanvas(width, height)
  src.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0)
  const ctx = createCanvas(384, 384).getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, 384, 384)
  const d = ctx.getImageData(0, 0, 384, 384).data
  const size = 384 * 384
  const out = new Float32Array(3 * size)
  for (let i = 0; i < size; i++) out[i] = out[i + size] = out[i + 2 * size] = d[i * 4] / 127.5 - 1
  return out
}

async function evidence(strip, engine, second) {
  if (engine === 'classic') return classic(square(strip, second))
  if (engine === 'enhanced') return base(baseInput(strip, !second))
  const { data, width } = specialistInput(strip, second)
  const { logits } = await fast.run({ ink: new ort.Tensor('float32', data, [1, 1, 24, width]) })
  return specialistOutput(logits.data)
}
const totals = {}
const comparisons = {}
const variants = { largeOnly: ['enhanced'], withoutLarge: ['fast', 'classic'] }
const sources = { enhanced: 'base', classic: 'small', fast: 'names' }
for (const [i, { kind, file, expected, classicHeight }] of rows.entries()) {
  if (!/^\d+\.png$/.test(file) || !['multiword', 'joined'].includes(kind))
    throw Error('Invalid evaluation example')
  const image = await loadImage(await readFile(join(dir, file)))
  const ctx = createCanvas(image.width, image.height).getContext('2d')
  ctx.drawImage(image, 0, 0)
  const views = fieldViews(ctx.getImageData(0, 0, image.width, image.height), classicHeight)
  const cache = new Map()
  // A staff session may give a partial suggestion after a reader failure.
  // Disallow that recovery during a controlled model comparison.
  let failedView
  const read = async (engine, second) => {
    const strip = engine === 'classic' ? views.classic : views.specialist
    const key = engine + Number(second)
    if (!cache.has(key)) {
      try {
        const prediction = await evidence(strip, engine, second)
        if (
          !prediction ||
          typeof prediction.text !== 'string' ||
          ![prediction.min, prediction.mean].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
        )
          throw Error('Invalid reader output')
        cache.set(key, prediction)
      } catch (error) {
        failedView = key
        throw error
      }
    }
    return cache.get(key)
  }
  const exact = {}
  for (const model of ['classic', 'fast', 'enhanced', ...Object.keys(variants)]) {
    // Diagnostic comparisons use the same crops, filters and ranking rules.
    let result = { readings: [], flag: 'Blank' }
    if (views) {
      if (variants[model]) {
        const reads = [0, 1].flatMap((pass) =>
          variants[model].map((engine) => {
            const reading = cache.get(engine + pass)
            if (!reading) throw Error('Missing evidence')
            return { ...reading, source: sources[engine] }
          })
        )
        result = assess(reads, { multiple: true })
      } else result = await readLine({ model, multiple: true }, read)
    }
    if (failedView) throw Error('Failed ' + failedView + ' at row ' + i)
    if (result.error || result.fallback || result.incomplete || result.flag === 'Check incomplete')
      throw Error('Missing reader at ' + i)
    const names = nameOptions(result.readings, true).map((s) => s.toUpperCase())
    if (typeof expected !== 'string' || !expected || expected !== expected.toUpperCase())
      throw Error('Missing or invalid label')
    const hit = names[0] === expected
    exact[model] = hit
    const t = (totals[model + '-' + kind] ??= {
      total: 0,
      correct: 0,
      withinTwo: 0,
      missing: 0,
      flagged: 0,
      errorsFlagged: 0,
      errorsUnflagged: 0,
      extraFlags: 0,
      extraErrorsFlagged: 0,
    })
    t.total++
    if (hit) t.correct++
    if (names.includes(expected)) t.withinTwo++
    if (!names.length) t.missing++
    if (result.flag) t.flagged++
    if (!hit && result.flag) t.errorsFlagged++
    if (!hit && !result.flag) t.errorsUnflagged++
    if (result.borderline) {
      t.extraFlags++
      if (!hit) t.extraErrorsFlagged++
    }
  }
  if (views && cache.size !== 6) throw Error('Missing reader views at row ' + i)
  for (const [model, hit] of Object.entries(exact)) {
    if (model === 'enhanced') continue
    const counts = (comparisons['enhanced-vs-' + model + '-' + kind] ??= {
      both: 0,
      onlyEnhanced: 0,
      onlyOther: 0,
      neither: 0,
    })
    counts[exact.enhanced ? (hit ? 'both' : 'onlyEnhanced') : hit ? 'onlyOther' : 'neither']++
  }
  if ((i + 1) % 50 === 0) console.error(i + 1, 'of', rows.length)
}
console.log(JSON.stringify({ totals, comparisons }, null, 2))
