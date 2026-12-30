import type { Prediction } from '../../desktop/decoder.mjs'
import { assess, type Evidence, type Source } from './confidence'
import type { Model, Reading, Settings } from './reader'

const sources: Record<Model, Source> = { fast: 'names', enhanced: 'base', classic: 'small' }

/** One dialog owns all inferences. A failed view or model must never cause
 * the other readings to be saved, overwritten or silently presented as verified. */
export async function readLine(
  { model, multiple }: Settings,
  read: (model: Model, second: boolean) => Promise<Prediction>,
  onFirst?: (value: Reading) => void,
  component = false
): Promise<Reading> {
  const evidence: Evidence[] = []
  const engines: Model[] =
    model === 'enhanced' || model === 'adaptive' ? ['fast', 'enhanced', 'classic'] : [model]
  let incomplete = false,
    fallback = false
  const classic = model === 'classic'
  for (const second of multiple ? [false, true] : [false]) {
    for (const engine of engines) {
      try {
        evidence.push({ ...(await read(engine, second)), source: sources[engine] })
      } catch {
        incomplete = true
        if (engine === 'enhanced') fallback = true
      }
    }
    if (!evidence.length) return { readings: [], error: true, flag: 'Reader unavailable' }
    if (!second && multiple)
      onFirst?.(assess(evidence, { component, multiple, classic, fallback, incomplete, pending: true }))
  }
  return assess(evidence, { component, multiple, classic, fallback, incomplete })
}
