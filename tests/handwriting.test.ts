import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { inkBounds, cleanSuggestion } from '../src/handwriting/prepare'

test('Blank strips, scanner specks and a ruling alone produce no name crop', () => {
  const width = 400,
    height = 50
  const data = new Uint8ClampedArray(width * height * 4).fill(240)
  const strip = { width, height, data }
  assert.equal(inkBounds(strip), undefined)
  data.fill(15, (width + 2) * 4, (width + 5) * 4)
  assert.equal(inkBounds(strip), undefined)
  data.fill(90, (height - 4) * width * 4, (height - 2) * width * 4)
  assert.equal(inkBounds(strip), undefined)
  data.fill(250)
  for (let y = 10; y <= 35; y++) {
    for (let x = 45; x <= 145; x += 12) data.fill(110, (width * y + x) * 4, (width * y + x + 3) * 4)
  }
  data.fill(0, 42 * 4, 43 * 4)
  assert.deepEqual(inkBounds(strip), { left: 45, top: 10, w: 99, h: 26 })
})
test('Suggest complete names only, leave normal spelling, hyphens and accents intact', () => {
  assert.equal(cleanSuggestion('  Joëlle   O’Neill-Smith '), 'Joëlle O’Neill-Smith')
  assert.equal(cleanSuggestion('Álvaro de la Cruz'), 'Álvaro de la Cruz')
  for (const s of [
    '',
    'word',
    '<unk> Smith',
    '? Smith',
    'x x x x x',
    'Alice 123',
    'Alex\nBerry',
    null,
    'Frank ' + 'x'.repeat(100),
  ])
    assert.equal(cleanSuggestion(s), '')
})
test('Both offline model files match the pinned ONNX release', async () => {
  for (const [name, sha] of Object.entries({
    encoder_model_quantized: '2f29edbd925f8a49c9c7d1349895f960cf09d2efdc76fe23f957048d476e0d03',
    decoder_model_merged_quantized: '51076aa396ab5939c4668db9de901ad51765094b4c05c4c8c1f8ae2012ba1e08',
  })) {
    const bytes = await readFile('public/handwriting/' + name + '.onnx')
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha)
  }
  const vocab = JSON.parse(await readFile('public/handwriting/vocabulary.json', 'utf8'))
  assert.equal(vocab.length, 64002)
  assert.equal(vocab[2], '</s>')
})
test('The offline bundle contains all four real networks and the matching vocabulary', async () => {
  const folder = 'public/handwriting/'
  const files = JSON.parse(await readFile(folder + 'checksums.json', 'utf8'))
  const allowed = [
    'names.onnx',
    'large-names.onnx',
    'decoder_model_merged_quantized.onnx',
    'encoder_model_quantized.onnx',
    'vocabulary.json',
  ]
  assert.deepEqual(Object.keys(files).sort(), allowed.sort())
  for (const file of ['names.onnx', 'large-names.onnx', 'vocabulary.json']) {
    const data = await readFile(folder + file)
    assert.equal(createHash('sha256').update(data).digest('hex'), files[file])
  }
})

test('Local name networks can run on CPU with the input and output layouts used in the worker', async () => {
  const ort = await import('onnxruntime-node')
  for (const [name, input, shape, frames] of [
    ['names', 'ink', [1, 1, 24, 128], 32],
    ['large-names', 'pixel_values', [1, 3, 48, 384], 48],
  ] as const) {
    const session = await ort.InferenceSession.create('public/handwriting/' + name + '.onnx', {
      executionProviders: ['cpu'],
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      logSeverityLevel: 3,
    })
    try {
      assert.deepEqual(session.inputNames, [input])
      assert.equal(session.outputNames.length, 1)
      const pixels = new Float32Array(shape.reduce<number>((n, m) => n * m, 1)).fill(input === 'ink' ? 0 : 1)
      const output = await session.run({ [input]: new ort.Tensor('float32', pixels, shape) })
      const scores = output[session.outputNames[0]]
      assert.deepEqual(scores.dims, [1, frames, 30])
      assert.ok((scores.data as Float32Array).every((n) => Number.isFinite(n)))
    } finally {
      await session.release()
    }
  }
})
