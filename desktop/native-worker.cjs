'use strict'
// This Electron utility process owns CPU sessions for this dialog.
// It receives a normalised image only, never a filename or model URL.
const { readFile } = require('node:fs/promises')
const path = require('node:path')
const port = process.parentPort

async function loadReader(model) {
  if (model !== 'classic' && model !== 'enhanced') throw new Error('Unknown handwriting model.')
  const dir = path.join(__dirname, '..', 'dist', 'handwriting')
  const ort = require('onnxruntime-node')
  const { makeDecoder, makeBaseReader } = await import('./decoder.mjs')
  const options = {
    executionProviders: ['cpu'],
    executionMode: 'sequential',
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
    logSeverityLevel: 3,
  }
  // Electron's fs can read inside app.asar. Native ORT cannot open those
  // virtual paths, so load one buffer at a time through the Node API.
  const load = async (name) => ort.InferenceSession.create(await readFile(path.join(dir, name)), options)
  if (model === 'enhanced') return makeBaseReader(ort.Tensor, await load('large-names.onnx'))
  const tokens = JSON.parse(await readFile(path.join(dir, 'vocabulary.json'), 'utf8'))
  const vision = await load('encoder_model_quantized.onnx')
  const text = await load('decoder_model_merged_quantized.onnx')
  return makeDecoder(ort.Tensor, vision, text, tokens)
}

// The desktop handles Classic and the adapted TrOCR Base reader. Keep their
// weights warm between pages, but never retain the scan or its output.
const readers = new Map()
port.on('message', async ({ data: { pixels, model } }) => {
  try {
    if (!readers.has(model)) readers.set(model, await loadReader(model))
    const result = await readers.get(model)(pixels)
    port.postMessage({ text: result.text, mean: result.mean, min: result.min })
  } catch {
    port.postMessage(null)
  }
})
port.postMessage('ready')
