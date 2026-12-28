import { processCopy, processOpen, type ArchiveJob } from './archive'

self.onmessage = async ({ data }: MessageEvent<ArchiveJob>) => {
  try {
    if (data.task === 'pack') {
      const bytes = await processCopy(data)
      self.postMessage({ bytes }, { transfer: [bytes.buffer] })
    } else {
      self.postMessage({ project: await processOpen(data) })
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Could not process the project.' })
  }
}
