import { packProject, unpackProject } from '../core/archive'
import type { Project } from '../core/types'
import { fileMax } from '../core/portableZip'
import { decryptProject, encryptedMax, encryptProject } from './secure'

export type ArchiveJob =
  { task: 'pack'; project: Project; key?: CryptoKey } | { task: 'open'; file: File; key?: CryptoKey }

export async function processCopy({ project, key }: Extract<ArchiveJob, { task: 'pack' }>) {
  const packed = packProject(project)
  if (!key) return packed
  try {
    return await encryptProject(
      packed.buffer instanceof ArrayBuffer ? (packed as Uint8Array<ArrayBuffer>) : packed.slice(),
      key
    )
  } finally {
    packed.fill(0)
  }
}
export async function processOpen({ file, key }: Extract<ArchiveJob, { task: 'open' }>) {
  if (file.size < 1 || file.size > (key ? encryptedMax : fileMax))
    throw new Error('This copy is empty or exceeds the portable project size limit.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const payload = key ? await decryptProject(bytes, key) : bytes
  try {
    return unpackProject(payload)
  } finally {
    payload.fill(0)
  }
}
