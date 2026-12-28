import { nameOptions } from '../handwriting/capitalise'
import type { Reading } from '../handwriting/reader'

export type ReadingFilter = 'all' | 'flagged'
export type Readings = ReadonlyMap<string, Reading>
/** Keep the initial assessment intact so a resumed or cancelled batch can
 * switch between ordinary and stricter review without another inference. */
export function reviewResults(results: Readings, extra?: boolean): Readings {
  if (!extra) return results
  const shown = new Map(results)
  for (const [key, reading] of results) {
    if (!reading.flag && reading.borderline) shown.set(key, { ...reading, flag: 'Borderline reading' })
  }
  return shown
}

export type RunResult = 'complete' | 'stopped' | 'failed'

type Page = { script: { id: string }; saved: string }

/** Keep the original page indices. The flagged subset must not move when a
 * name is saved or skipped, so Previous can revisit the same sheet. */
export function readingOrder(pages: Page[], results?: Readings) {
  const all: number[] = []
  const flagged: number[] = []
  for (const [index, page] of pages.entries()) {
    all.push(index)
    if (results?.get(page.script.id)?.flag) flagged.push(index)
  }
  return { all, flagged }
}

export function firstUnchecked(pages: Page[], order: number[]) {
  return order.find((i) => !pages[i].saved)
}

// A failed second pass can still leave a usable, flagged first reading.
// Keep it on resume, even if the next page fails or staff cancel again.
function unavailable(result: Reading) {
  return result.error && !nameOptions(result.readings, false).length
}

/** A cancelled read never counts as a completed page. Stop on a reader
 * failure rather than retrying the same unavailable model for every sheet. */
export async function preRead<T extends Page>(
  pages: T[],
  read: (page: T) => Promise<Reading | undefined>,
  record: (id: string, result: Reading) => void,
  signal: AbortSignal,
  previous?: Readings
): Promise<RunResult> {
  // A resumed check may be cancelled before it reaches a later page that
  // staff read individually. Keep those completed readings from the start.
  const remaining: T[] = []
  for (const page of pages) {
    if (signal.aborted) return 'stopped'
    if (page.saved) continue
    const prior = previous?.get(page.script.id)
    if (prior && !prior.pending && !unavailable(prior)) record(page.script.id, prior)
    else remaining.push(page)
  }
  for (const page of remaining) {
    if (signal.aborted) return 'stopped'
    let result: Reading | undefined
    try {
      result = await read(page)
    } catch {
      result = { readings: [], error: true, flag: 'Reader unavailable' }
    }
    if (signal.aborted || !result || result.pending) return 'stopped'
    record(page.script.id, result)
    if (unavailable(result)) return 'failed'
  }
  return 'complete'
}
