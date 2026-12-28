import type { Preset, Result } from '../core/types'
import type { Kind } from './design'
import { certificate, invitation } from './awards'
import { markPacketPages } from '../delivery/provenance'
import { PrintJob } from './page'
import { report, markedScript } from './results'
import { usePublished } from '../studio/printing'

export type { Kind, Designs } from './design'
export { getPrintWarnings, designsSchema, defaultDesigns } from './design'

/**
 * Generate pages in selection order, grouped by pupil. Eligibility comes solely
 * from the ranked result. The full cohort supplies shared ranks and score charts.
 */
export async function renderBundle(
  preset: Preset,
  results: readonly Result[],
  allResults: Result[],
  kinds: readonly Kind[],
  progress?: (completed: number, total: number) => void
): Promise<Uint8Array> {
  if (!results.length) throw new Error('Choose at least one pupil to print.')
  if (!kinds.length) throw new Error('Choose at least one document to print.')
  const job = await PrintJob.create(preset)
  const distinct = [...new Set(kinds)]
  const rankKey = (r: Result) => r.paper.id + ':' + r.rank
  const counts = new Map<string, number>()
  if (distinct.includes('report'))
    for (const row of allResults) {
      const key = rankKey(row)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  for (let i = 0; i < results.length; i++) {
    const result = results[i]
    const firstPage = job.pdf.getPageCount()
    for (const kind of distinct) {
      switch (kind) {
        case 'report':
          if (preset.designs.studio && (await usePublished(job, 'report', result))) break
          report(job, result, allResults, (counts.get(rankKey(result)) ?? 0) > 1)
          break
        case 'certificate':
          if (
            result.certificate &&
            preset.designs.studio &&
            (await usePublished(job, 'certificate', result, result.certificate))
          )
            break
          await certificate(job, result)
          break
        case 'invitation':
          for (const round of result.invites) {
            if (preset.designs.studio && (await usePublished(job, 'invitation', result, round))) continue
            await invitation(job, result, round)
          }
          break
        case 'script':
          await markedScript(job, result)
          break
      }
    }
    await markPacketPages(job.pdf, firstPage, result.script.id)
    progress?.(i + 1, results.length)
    if (i % 6 === 5 && typeof window !== 'undefined')
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  return job.finish()
}
