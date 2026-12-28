import type { Prediction, ReaderModel } from '../../desktop/decoder.mjs'
import { makeReader, makeSpecialist } from './inference'
import { readLine } from './pipeline'
import type { NativeReply, Reading, Request } from './reader'
import { frameStrip } from './strip'
import { fieldViews } from './field'
import { baseInput, type Strip } from './nameNet'

const side = 384

function prepare(strip: Strip, second: boolean) {
  const { pixels, width, height } = frameStrip(strip, second)
  const src = new OffscreenCanvas(width, height)
  src.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
  const canvas = new OffscreenCanvas(side, side)
  const output = canvas.getContext('2d')!
  output.imageSmoothingQuality = 'high'
  output.drawImage(src, 0, 0, side, side)
  const d = output.getImageData(0, 0, side, side).data
  const channels = new Float32Array(side * side * 3)
  for (let i = 0; i < side * side; i++)
    channels[i] = channels[i + side * side] = channels[i + 2 * side * side] = d[i * 4] / 127.5 - 1
  return channels
}

// The desktop process can use native CPU instructions. A browser or a PC
// without the native library can run the exact same weights in WebAssembly.
const nativeOff = new Set<ReaderModel>()
const readers = new Map<ReaderModel, ReturnType<typeof makeReader>>()
let specialist: ReturnType<typeof makeSpecialist> | undefined
let pending: { id: string; resolve: (p: Prediction | null) => void } | undefined

async function recognise(req: Request, model: ReaderModel, pixels: Float32Array): Promise<Prediction> {
  if (req.native && !nativeOff.has(model)) {
    const value = await new Promise<Prediction | null>((resolve) => {
      pending = { id: req.id, resolve }
      self.postMessage({ id: req.id, model, pixels })
    })
    if (value) return value
    nativeOff.add(model)
  }
  if (!readers.has(model)) readers.set(model, makeReader(model))
  const read = await readers.get(model)!
  return read(pixels)
}

async function run(req: Request) {
  const { id, image, model, multiple } = req
  const send = (result: Reading) => self.postMessage({ id, result })
  const strips = fieldViews(image, req.classicHeight)
  if (!strips) return send({ readings: [], flag: 'No clear handwriting' })
  send(
    await readLine(
      { model, multiple },
      async (which, second) => {
        const strip = which === 'classic' ? strips.classic : strips.specialist
        if (which === 'fast') {
          const read = await (specialist ??= makeSpecialist())
          return read(strip, second)
        }
        const pixels = which === 'enhanced' ? baseInput(strip, !second) : prepare(strip, second)
        return recognise(req, which, pixels)
      },
      send
    )
  )
}

// NameReader serialises jobs and terminates the worker when cancelled.
self.onmessage = ({ data }: MessageEvent<Request | NativeReply>) => {
  if ('nativeResult' in data) {
    if (pending?.id === data.id) {
      pending.resolve(data.nativeResult)
      pending = undefined
    }
    return
  }
  run(data).catch(() =>
    self.postMessage({ id: data.id, result: { readings: [], error: true, flag: 'Reader unavailable' } })
  )
}
