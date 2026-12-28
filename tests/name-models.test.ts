import { compareSpellings } from '../src/handwriting/compare'
import test from 'node:test'
import assert from 'node:assert/strict'
import { alphabet, specialistOutput, makeDecoder, type Prediction } from '../desktop/decoder.mjs'
import { baseInput, specialistInput, type Strip } from '../src/handwriting/nameNet'
import { assess, type Evidence } from '../src/handwriting/confidence'
import { readLine } from '../src/handwriting/pipeline'
import { nameOptions } from '../src/handwriting/capitalise'
import { makeClassic } from '../src/handwriting/inference'
import type { Reading } from '../src/handwriting/reader'
import type { InferenceSession } from 'onnxruntime-web/wasm'

const confident = (text: string): Prediction => ({ text, mean: 0.999, min: 0.99 })
const name = (text: string, source: Evidence['source'] = 'names'): Evidence => ({
  ...confident(text),
  source,
})
const weak = (text: string, source: Evidence['source'] = 'names'): Evidence => ({
  text,
  source,
  mean: 0.48,
  min: 0.13,
})
const status = { multiple: true }

test('A repeated letter survives a CTC blank. Repeated frames collapse into a single letter.', () => {
  const text = '_AAAANNN_NNA__ LLE_E__'
  const logits = new Float32Array(text.length * alphabet.length).fill(-10)
  for (const [i, c] of [...text].entries()) logits[alphabet.length * i + alphabet.indexOf(c)] = 10
  const p = specialistOutput(logits)
  assert.equal(p.text, 'ANNA LEE')
  assert.ok(p.mean > 0.99 && p.min > 0.99 && p.mean <= 1)
  assert.deepEqual(specialistOutput(new Float32Array(alphabet.length)), { text: '', mean: 0, min: 0 })
  assert.equal(specialistOutput(new Float32Array([NaN])).text, '')
  logits[0] = NaN
  assert.equal(specialistOutput(logits).text, '')
})

test('Independent image views use the exact trained shape and value range, without changing the source', () => {
  for (const [w, h] of [
    [152, 19],
    [3800, 11],
    [27, 64],
  ]) {
    const strip: Strip = { w, h, gaps: [], slope: 0, tones: new Uint8ClampedArray(w * h).fill(0) }
    const before = strip.tones.slice()
    // Both minimum and maximum widths can clamp the two crops to one size.
    assert.notDeepEqual(specialistInput(strip, false).data, specialistInput(strip, true).data)
    assert.notDeepEqual(baseInput(strip, false), baseInput(strip, true))
    for (const mode of [true, false]) {
      const compact = specialistInput(strip, mode)
      assert.equal(compact.data.length, 24 * compact.width)
      assert.equal(compact.width % 4, 0)
      assert.ok(compact.width >= 72 && compact.width <= 512)
      assert.ok(compact.data.every((n) => n >= 0 && n <= 1))
      const adapted = baseInput(strip, mode)
      const plane = 48 * 384
      assert.equal(adapted.length, plane * 3)
      assert.ok(adapted.every((n) => n >= -1 && n <= 1))
      assert.equal(adapted[0], 1)
      assert.ok(adapted.includes(-1))
      assert.deepEqual(adapted.slice(0, plane), adapted.slice(plane, 2 * plane))
      assert.deepEqual(adapted.slice(0, plane), adapted.slice(2 * plane))
    }
    assert.deepEqual(strip.tones, before)
  }
})

test('Confidence flags are review priorities. Blank or doubtful text is never accepted as an identity.', () => {
  assert.equal(assess([], status).flag, 'No clear reading')
  assert.equal(assess([name('X'), name('*** Smith'), name('AB12 C')], status).readings.length, 0)
  assert.ok(assess([weak('Sarah Lee'), weak('Sarah Lee')], status).flag)
  assert.ok(assess([name('Sarah Lee')], status).flag)
  assert.equal(assess([name('SARA LEE'), name('Sara Lee', 'small')], status).flag, undefined)
  const bad = { ...name('Bad Number'), min: NaN }
  assert.deepEqual(assess([bad], status).readings, [])
})

test('Apostrophe style and casing can agree. Preserve the observed capitalisation, accents and punctuation.', () => {
  const result = assess([name('MIA O’NEIL'), name("Mia O'Neil", 'small')], status)
  assert.deepEqual(result.readings, ["Mia O'Neil"])
  assert.equal(result.flag, undefined)
  assert.ok(assess([name('Mia Doe'), name('Mía Doe')], status).flag)
  assert.ok(assess([name('Mia-Jo Doe'), name('Mia Jo Doe')], status).flag)
})

test('Two models agreeing outrank a confidently wrong alternative. Never splice guesses together.', () => {
  const r = assess([name('Wrong Name', 'small'), name('TAYE BOOTH'), name('TAYE BOOTH', 'base')], status)
  assert.equal(r.flag, 'Readings disagree')
  assert.deepEqual(nameOptions(r.readings, true), ['Taye Booth', 'Wrong Name'])
})

test('Fast uses only the compact network, Classic preserves original order and Enhanced compares the readers', async () => {
  for (const mode of ['enhanced', 'classic', 'fast'] as const) {
    const calls: string[] = []
    const provisional: string[] = []
    const out = await readLine(
      { model: mode, multiple: true },
      async (engine, second) => {
        calls.push(engine + Number(second))
        if (engine === 'classic') return second ? confident('Jo Gray') : weak('jo Grey')
        return confident('JO GRAY')
      },
      (draft) => {
        assert.equal(draft.pending, true)
        assert.equal(draft.incomplete, undefined)
        provisional.push(...draft.readings)
      }
    )
    assert.equal(out.pending, undefined)
    assert.equal(out.incomplete, undefined)
    assert.ok(provisional.length)
    assert.deepEqual(
      calls,
      mode === 'enhanced'
        ? ['fast0', 'enhanced0', 'classic0', 'fast1', 'enhanced1', 'classic1']
        : [mode + '0', mode + '1']
    )
    if (mode === 'classic') assert.deepEqual(out.readings, ['jo Grey', 'Jo Gray'])
    else assert.equal(nameOptions(out.readings, true)[0], 'Jo Gray')
  }
})

test('An unavailable larger model leaves the other readings visible and requests review', async () => {
  const out = await readLine({ model: 'enhanced', multiple: true }, async (engine) => {
    if (engine === 'enhanced') throw Error('missing weights')
    return confident('Alex Kumar')
  })
  assert.ok(out.fallback && out.flag)
  assert.ok(!out.error)
  assert.deepEqual(out.readings, ['Alex Kumar'])
})

test('A missing reader remains visible alongside disagreement on both passes', async () => {
  for (const missing of ['fast', 'enhanced', 'classic']) {
    const drafts: Reading[] = []
    const result = await readLine(
      { model: 'enhanced', multiple: true },
      async (engine) => {
        if (engine === missing) throw Error('missing reader')
        return confident({ fast: 'Anne Liu', enhanced: 'Anna Liu', classic: 'Ana Liu' }[engine])
      },
      (draft) => drafts.push(draft)
    )
    assert.equal(drafts.length, 1)
    assert.ok(drafts[0].pending)
    assert.equal(result.flag, 'Readings disagree')
    for (const reading of [drafts[0], result]) {
      assert.equal(reading.incomplete, true)
      assert.equal(!!reading.fallback, missing === 'enhanced')
      assert.equal(reading.readings.length, 2)
      assert.ok(!reading.error)
    }
  }
})

test('An unclear line still reports an incomplete check when one reader failed', async () => {
  const result = await readLine({ model: 'enhanced', multiple: false }, async (engine) => {
    if (engine === 'classic') throw Error('missing reader')
    return weak('Anne Liu')
  })
  assert.equal(result.flag, 'No clear reading')
  assert.equal(result.incomplete, true)
  assert.deepEqual(result.readings, [])
  assert.ok(!result.fallback && !result.error)
})

test('One pass skips follow-up callbacks. A failed second pass preserves any usable first read.', async () => {
  const out = await readLine(
    { model: 'enhanced', multiple: false },
    async (_engine, second) => {
      assert.equal(second, false)
      return confident('Alba Tan')
    },
    () => assert.fail('unexpected progress')
  )
  assert.deepEqual(out.readings, ['Alba Tan'])
  const partial = await readLine({ model: 'classic', multiple: true }, async (_engine, second) => {
    if (second) throw Error()
    return confident('Robyn Lee')
  })
  assert.equal(partial.flag, 'Check incomplete')
  assert.equal(partial.incomplete, true)
  assert.deepEqual(partial.readings, ['Robyn Lee'])
  const bad = await readLine({ model: 'enhanced', multiple: true }, async () => {
    throw Error()
  })
  assert.ok(bad.error && bad.flag)
  assert.equal(bad.readings.length, 0)
})

test('The Classic decoder checks its vocabulary before accepting any scan', () => {
  const args = [null, null, null, []] as unknown as Parameters<typeof makeDecoder>
  assert.throws(() => makeDecoder(...args), /vocabulary/)
})

test('Classic rejects the wrong vocabulary before allocating WASM sessions', async () => {
  await assert.rejects(
    makeClassic([], async () => assert.fail('Unexpected session allocation')),
    /vocabulary/
  )
})

test('Failed Classic setup releases all allocated sessions without masking the original failure', async () => {
  const vocabulary = Array<string>(64002).fill('')
  vocabulary[2] = '</s>'
  const encoder = 'encoder_model_quantized.onnx'
  const decoder = 'decoder_model_merged_quantized.onnx'
  const released: string[] = []
  const mock = (path: string) =>
    ({
      get inputNames() {
        throw Error('Unreadable inputs')
      },
      async release() {
        released.push(path)
        throw Error('Cleanup failure')
      },
    }) as unknown as InferenceSession
  await assert.rejects(
    makeClassic(vocabulary, async (path) => {
      if (path === decoder) throw Error('Missing decoder')
      return mock(path)
    }),
    /Missing decoder/
  )
  assert.deepEqual(released, [encoder])
  released.length = 0
  await assert.rejects(
    makeClassic(vocabulary, async (path) => mock(path)),
    /Unreadable inputs/
  )
  assert.deepEqual(released, [encoder, decoder])
})

test('A repeated guess from one reader is still flagged when no second reader can corroborate it', () => {
  const choice = assess(
    [name('TAYE BOOTH'), name('TAYE BOOTH'), weak('Tim Booth', 'base'), weak('Tex Both', 'small')],
    status
  )
  assert.equal(choice.flag, 'Only one reader')
  assert.deepEqual(choice.readings, ['TAYE BOOTH'])
  const uncertain = assess([name('TAYE BOOTH'), { ...name('TAYE BOOTH', 'base'), min: 0.47 }], status)
  assert.equal(uncertain.flag, 'Weak letter evidence')
  const upper = assess([name('TAYE BOOTH'), { ...name('TAYE BOOTH', 'base'), min: 0.78 }], status)
  assert.ok(upper.borderline && !upper.flag)
  const noInvalid = assess([{ ...name('Ana Vera', 'small'), min: Infinity }], { ...status, classic: true })
  assert.deepEqual(noInvalid.readings, [])
})
test('alternate spellings highlight only differences without replacing or splitting a grapheme', () => {
  const changes = (a: string, b: string) => {
    const comparison = compareSpellings(a, b)
    assert.deepEqual(
      comparison.map((parts) => parts.map((p) => p.text).join('')),
      [a, b]
    )
    return comparison.map((parts) =>
      parts
        .filter((p) => p.different)
        .map((p) => p.text)
        .join('')
    )
  }
  assert.deepEqual(changes('Ana O’Neil', 'Anna O’Neil'), ['', 'n'])
  assert.deepEqual(changes('Sara M Lee', 'Sara N Lee'), ['M', 'N'])
  assert.deepEqual(changes('Jo-An Li', 'Jo An Li'), ['-', ' '])
  assert.deepEqual(changes('Andre\u0301 Ali', 'Andre Ali'), ['e\u0301', 'e'])
  assert.deepEqual(changes('Mia Jones', 'Mia Jones'), ['', ''])
  assert.deepEqual(changes('Jo King', 'Jo King Jr'), ['', ' Jr'])
})

test('Enhanced flags limited corroboration without changing the offered spelling', () => {
  const full = [
    name('AYLA REED'),
    name('AYLA REED', 'base'),
    weak('', 'small'),
    weak(''),
    weak('', 'base'),
    weak('', 'small'),
  ]
  const limited = assess(full, status)
  assert.equal(limited.flag, 'Limited agreement')
  assert.deepEqual(limited.readings, ['AYLA REED'])
  const firstView = assess(full.slice(0, 3), { multiple: false })
  assert.equal(firstView.flag, undefined)
  assert.deepEqual(firstView.readings, limited.readings)
  full[3] = name('AYLA REED')
  const three = assess(full, status)
  assert.ok(!three.flag && three.borderline)
  full[4] = name('AYLA REED', 'base')
  const four = assess(full, status)
  assert.ok(!four.flag && !four.borderline)
  assert.deepEqual(four.readings, limited.readings)
})

test('Two passes from all three readers require stronger secondary support', () => {
  const evidence = (score: number, source: Evidence['source']): Evidence => ({
    ...name('KAI VOSS', source),
    mean: score,
    min: score,
  })
  const input = [
    name('KAI VOSS'),
    evidence(0.92, 'base'),
    evidence(0.9, 'small'),
    weak(''),
    weak('', 'base'),
    weak('', 'small'),
  ]
  assert.equal(assess(input, status).flag, 'Weak letter evidence')
  const fast = [name('KAI VOSS'), evidence(0.92, 'names')]
  assert.equal(assess(fast, status).flag, undefined)
  input[1] = evidence(0.94, 'base')
  assert.ok(assess(input, status).borderline)
  assert.equal(assess(input, { ...status, incomplete: true }).flag, 'Check incomplete')
  assert.equal(assess(input, { ...status, pending: true }).flag, undefined)
})
