import { readSheet, type Sensitivity } from '../scan/read'
import { scanMatch } from '../imports/matches'
import type { Pixels } from '../scan/registration'
import type { Paper } from './types'
import { toBase64 } from './io'

self.onmessage = async (
  e: MessageEvent<{ pixels: Pixels; papers: Paper[]; sensitivity: Sensitivity; acceptStrokes?: boolean }>
) => {
  const { pixels, papers, sensitivity, acceptStrokes } = e.data
  try {
    const { upright, ...read } = readSheet(pixels, papers, undefined, sensitivity, acceptStrokes)
    const match = scanMatch(
      upright,
      papers.find((p) => p.id === read.paperId)
    )
    const canvas = new OffscreenCanvas(upright.width, upright.height)
    const ctx = canvas.getContext('2d')!
    ctx.putImageData(new ImageData(new Uint8ClampedArray(upright.data), upright.width, upright.height), 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 })
    const data = await blob.arrayBuffer()
    const fp = await crypto.subtle.digest('SHA-256', data)
    const fingerprint = toBase64(new Uint8Array(fp))
    const image = 'data:image/jpeg;base64,' + toBase64(new Uint8Array(data))
    self.postMessage({ read: { ...read, image, fingerprint, scanMatch: match } })
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
