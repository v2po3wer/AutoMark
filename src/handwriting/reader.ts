import type { Paper, Script } from '../core/types'
import { plan } from '../scan/layout'
import { nameRegions } from './field'
import type { Prediction, ReaderModel } from '../../desktop/decoder.mjs'

export type Model = ReaderModel | 'fast'
export type Settings = { model: Model | 'adaptive'; multiple: boolean }
export const defaultReader: Settings = { model: 'adaptive', multiple: true }
export type PartReading = {
  stage?: 'quick' | 'enhanced' | 'extended'
  readings: string[]
  pending?: boolean
  error?: boolean
  fallback?: boolean
  // Some checks failed but at least one ran. Preserve this alongside other flags.
  incomplete?: boolean
  flag?: string
  borderline?: boolean
}
export type Reading = PartReading & { parts?: [PartReading, PartReading] }
export type Area = { image: ImageData; classicHeight: number }
export type Request = { id: string; areas: Area[]; native: boolean } & Settings
export type NativeReply = { id: string; nativeResult: Prediction | null }
export type Reply = { id: string } & ({ pixels: Float32Array; model: ReaderModel } | { result: Reading })
export type ReadingCache = WeakMap<Script, Cached> & {
  recall?: (s: Script, paper: Paper, settings: Settings) => Reading | undefined
  remember?: (s: Script, paper: Paper, settings: Settings, value: Reading) => void
  flush?: () => void
}
type Cached = {
  layout?: Script['nameLayout']
  source: string
  paper: Paper
  settings: Settings
  result: Reading
}

// Extract just the writing, leaving the field label and the printed rule outside
// the image. Only the small RGBA strip goes to the local recognition worker.
async function crop(script: Script, paper: Paper) {
  const box = plan(paper).fields.find((f) => f.field.role === 'name' && f.field.kind === 'text')
  if (
    !box ||
    script.registerName ||
    script.issues.some((i) => i.kind === 'registration' || i.kind === 'paper')
  )
    return
  const image = new Image()
  image.src = script.image
  await image.decode()
  return nameRegions(box, script, image.naturalWidth, image.naturalHeight).map(
    ({ left, top, width, height, classicHeight }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, -left, -top)
      return { image: ctx.getImageData(0, 0, width, height), classicHeight }
    }
  )
}

// One page per request. Both boxes share the decoded scan and the same worker.
// A small in-memory cache covers the interval between project saves.
export class NameReader {
  constructor(private shared?: ReadingCache) {}
  private cache = new Map<string, Cached>()
  private worker?: Worker
  private abort?: () => void

  private stop() {
    if (!this.worker) return
    this.worker.terminate()
    this.worker = undefined
    void window.desktop?.stopReader?.().catch(() => {})
  }
  cancel() {
    this.abort?.()
  }
  flush() {
    this.shared?.flush?.()
  }
  clear() {
    this.flush()
    this.cache.clear()
    if (this.abort) this.cancel()
    else this.stop()
  }

  read(
    script: Script,
    paper: Paper,
    settings: Settings,
    onFirst?: (value: Reading) => void
  ): Promise<Reading | undefined> {
    this.cancel()
    if (
      script.manual ||
      script.status === 'excluded' ||
      script.registerName ||
      script.review?.hold ||
      script.paperId !== paper.id ||
      script.issues.some((i) => i.kind === 'registration' || i.kind === 'paper')
    )
      return Promise.resolve(undefined)
    const hit = this.cache.get(script.id) ?? this.shared?.get(script)
    if (
      hit &&
      hit.source === script.image &&
      hit.layout === script.nameLayout &&
      hit.paper === paper &&
      hit.settings.model === settings.model &&
      hit.settings.multiple === settings.multiple
    ) {
      return Promise.resolve(hit.result)
    }
    const previous = this.shared?.recall?.(script, paper, settings)
    if (previous) return Promise.resolve(previous)
    const id = crypto.randomUUID()
    return new Promise((resolve) => {
      let active = true
      let first: Reading | undefined
      let timer: ReturnType<typeof setTimeout>
      const finish = (result?: Reading) => {
        if (!active) return
        active = false
        clearTimeout(timer)
        this.abort = undefined
        this.worker?.removeEventListener('message', receive)
        this.worker?.removeEventListener('error', fail)
        this.worker?.removeEventListener('messageerror', fail)
        if (!result || result.error) this.stop()
        else {
          const value = { layout: script.nameLayout, source: script.image, paper, settings, result }
          this.cache.set(script.id, value)
          this.shared?.set(script, value)
          this.shared?.remember?.(script, paper, settings, result)
        }
        resolve(result)
      }
      const fail = () =>
        finish({
          readings: first?.readings || [],
          parts: first?.parts,
          fallback: first?.fallback,
          incomplete: first ? true : undefined,
          error: true,
          flag: first ? 'Second read failed' : 'Reader unavailable',
        })
      const resetTimer = () => {
        clearTimeout(timer)
        timer = setTimeout(fail, settings.model === 'fast' ? 60000 : 150000)
      }
      const receive = async ({ data }: MessageEvent<Reply>) => {
        if (!active || data.id !== id) return
        if ('pixels' in data) {
          let nativeResult: Prediction | null = null
          try {
            nativeResult = (await window.desktop?.readLine(data.model, data.pixels)) ?? null
          } catch {
            /* The same worker can retry in WebAssembly. */
          }
          if (active) {
            resetTimer()
            this.worker?.postMessage({ id, nativeResult } satisfies NativeReply)
          }
        } else if (data.result.pending) {
          first = data.result
          resetTimer()
          onFirst?.(first)
        } else finish(data.result)
      }
      this.abort = () => finish()
      resetTimer()
      crop(script, paper)
        .catch(() => undefined)
        .then((areas) => {
          if (!active) return
          if (!areas) return finish({ readings: [], flag: 'Check the scan' })
          this.worker ??= new Worker(new URL('./recognition.worker.ts', import.meta.url), { type: 'module' })
          this.worker.addEventListener('message', receive)
          this.worker.addEventListener('error', fail)
          this.worker.addEventListener('messageerror', fail)
          const request: Request = {
            id,
            areas,
            model: settings.model,
            multiple: settings.multiple,
            native: !!window.desktop?.readLine,
          }
          this.worker.postMessage(
            request,
            areas.map((area) => area.image.data.buffer)
          )
        })
        .catch(fail)
    })
  }
}
