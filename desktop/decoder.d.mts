import type { Tensor, InferenceSession } from 'onnxruntime-web/wasm'

export type Prediction = { text: string; mean: number; min: number }
export type ReaderModel = 'classic' | 'enhanced'
export const alphabet: string
export function specialistOutput(logits: Float32Array): Prediction
export function makeBaseReader(
  tensor: typeof Tensor,
  session: InferenceSession
): (pixels: Float32Array) => Promise<Prediction>
export function makeDecoder(
  tensor: typeof Tensor,
  vision: InferenceSession,
  text: InferenceSession,
  tokens: string[]
): (pixels: Float32Array) => Promise<Prediction>
