import { InferenceSession, Tensor, env } from 'onnxruntime-web/wasm'
import { makeDecoder, makeBaseReader, specialistOutput, type ReaderModel } from '../../desktop/decoder.mjs'
import { specialistInput, type Strip } from './nameNet'

let origin: URL | undefined
function localRoot() {
  if (origin) return origin
  origin = new URL(import.meta.env.BASE_URL, self.location.origin + '/')
  env.wasm.numThreads = 1
  env.wasm.proxy = false
  env.wasm.wasmPaths = {
    wasm: new URL('runtime/ort-wasm-simd-threaded.wasm', origin).href,
    mjs: new URL('runtime/ort-wasm-simd-threaded.mjs', origin).href,
  }
  return origin
}

async function resource(name: string) {
  const response = await fetch(new URL('handwriting/' + name, localRoot()))
  if (!response.ok) throw new Error('Missing local model')
  return response
}

async function session(path: string) {
  const file = new Uint8Array(await (await resource(path)).arrayBuffer())
  return InferenceSession.create(file, { executionProviders: ['wasm'] })
}

export async function makeReader(model: ReaderModel) {
  if (model === 'enhanced') return makeBaseReader(Tensor, await session('large-names.onnx'))
  return makeClassic(await (await resource('vocabulary.json')).json())
}

export async function makeClassic(tokens: unknown, load = session) {
  // Reject the wrong vocabulary before allocating either large WASM session.
  if (!Array.isArray(tokens) || tokens.length !== 64002 || tokens[2] !== '</s>')
    throw new Error('Wrong vocabulary')
  const vision = await load('encoder_model_quantized.onnx')
  let text: InferenceSession | undefined
  try {
    text = await load('decoder_model_merged_quantized.onnx')
    return makeDecoder(Tensor, vision, text, tokens)
  } catch (error) {
    // Enhanced can continue using other readers in the same worker. ORT keeps
    // sessions alive until released, even when setup never returned a reader.
    await Promise.allSettled([vision, text].map(async (net) => net?.release()))
    throw error
  }
}

export async function makeSpecialist() {
  const net = await session('names.onnx')
  return async (strip: Strip, second: boolean, component = false, wider = false) => {
    const { data, width } = specialistInput(strip, second, component, wider)
    const result = await net.run({ ink: new Tensor('float32', data, [1, 1, 24, width]) })
    return specialistOutput(result.logits.data as Float32Array)
  }
}
