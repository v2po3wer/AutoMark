import type { Project } from '../core/types'
import { fileMax } from '../core/portableZip'
import type { ArchiveJob } from './archive'

type Response = { bytes: Uint8Array } | { project: Project } | { error: string }

/** Work on a point-in-time copy without blocking interactive marking. */
function perform(job: ArchiveJob) {
  const worker = new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Response>((resolve, reject) => {
    const failed = () =>
      reject(new Error('The project could not be processed. Check available memory and try again.'))
    worker.onerror = failed
    worker.onmessageerror = failed
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    worker.postMessage(job)
  }).finally(() => worker.terminate())
}

export async function packCopy(project: Project, key?: CryptoKey) {
  // Bound the known minimum size before cloning scans into a worker.
  // The portable packer checks the exact size including all metadata.
  let size = 0
  for (const { image } of project.scripts) {
    if (!image) continue
    size += Math.max(0, Math.floor((image.length - image.indexOf(',') - 1) * 0.75) - 2)
    if (size > fileMax) throw new Error('This portable project exceeds the 768 MB limit.')
  }
  const result = await perform({ task: 'pack', project, key })
  if ('bytes' in result) return result.bytes
  throw new Error('Unable to prepare this project.')
}
export async function openCopyFile(file: File, key?: CryptoKey) {
  const result = await perform({ task: 'open', file, key })
  if ('project' in result) return result.project
  throw new Error('Unable to open this project.')
}
