// The same greedy decoder runs in the isolated native process and in the
// local WebAssembly worker. Keep attention caches local to one reading.
const empty = () => ({ text: '', mean: 0, min: 0 })

export const alphabet = "_ABCDEFGHIJKLMNOPQRSTUVWXYZ '-"
/** CTC repeats collapse unless separated by a blank. The same letter twice
 * in a name is legitimate. Keep the peak support for each decoded character. */
export function specialistOutput(logits) {
  const empty = { text: '', mean: 0, min: 0 }
  if (!logits.length || logits.length % alphabet.length) return empty
  let text = '',
    previous = 0
  const peaks = []
  for (let t = 0; t < logits.length; t += alphabet.length) {
    const row = logits.subarray(t, t + alphabet.length)
    let k = 0
    for (let i = 1; i < row.length; i++) if (row[i] > row[k]) k = i
    if (!Number.isFinite(row[k])) return empty
    if (k) {
      let sum = 0
      for (const val of row) sum += Math.exp(val - row[k])
      if (!Number.isFinite(sum)) return empty
      if (k !== previous) {
        text += alphabet[k]
        peaks.push(1 / sum)
      } else peaks[peaks.length - 1] = Math.max(peaks.at(-1), 1 / sum)
    }
    previous = k
  }
  text = text.trim()
  if (!text || text.length > 100) return empty
  return {
    text,
    mean: Math.exp(peaks.reduce((s, p) => s + Math.log(p), 0) / peaks.length),
    min: Math.min(...peaks),
  }
}

export function makeBaseReader(Tensor, session) {
  return async (pixels) => {
    const out = await session.run({ pixel_values: new Tensor('float32', pixels, [1, 3, 48, 384]) })
    return specialistOutput(out[session.outputNames[0]].data)
  }
}

export function makeDecoder(Tensor, vision, text, tokens) {
  if (tokens.length !== 64002 || tokens[2] !== '</s>') throw Error('Wrong vocabulary')
  const cacheKeys = text.inputNames.filter((n) => n.startsWith('past_key_values.'))
  const dims = [1, 8, 0, 32]
  return async (pixels) => {
    const { last_hidden_state } = await vision.run({
      pixel_values: new Tensor('float32', pixels, [1, 3, 384, 384]),
    })
    const feed = { encoder_hidden_states: last_hidden_state }
    for (const key of cacheKeys) feed[key] = new Tensor('float32', new Float32Array(0), dims)
    let previous = 2
    const pieces = []
    let min = 1,
      total = 0
    for (let i = 0; i < 42; i++) {
      feed.input_ids = new Tensor('int64', BigInt64Array.of(BigInt(previous)), [1, 1])
      feed.use_cache_branch = new Tensor('bool', Uint8Array.of(i === 0 ? 0 : 1), [1])
      const out = await text.run(feed)
      const logits = out.logits.data
      let best = 0
      for (let j = 1; j < logits.length; j++) if (logits[j] > logits[best]) best = j
      if (!Number.isFinite(logits[best])) return empty()
      if (best === 2) {
        const name = pieces.join('').replaceAll('▁', ' ').trim()
        return name ? { text: name, mean: Math.exp(total / pieces.length), min } : empty()
      }
      if (!tokens[best] || best < 4 || tokens[best].includes('<')) return empty()
      // Token support is a review signal only. Never display it as the
      // probability that the complete name is correct.
      let sum = 0
      for (const val of logits) sum += Math.exp(val - logits[best])
      if (!Number.isFinite(sum)) return empty()
      total -= Math.log(sum)
      min = Math.min(min, 1 / sum)
      pieces.push(tokens[best])
      previous = best
      for (const key of cacheKeys) {
        if (i > 0 && key.includes('.encoder.')) continue
        feed[key] = out[key.replace('past_key_values.', 'present.')]
      }
    }
    return empty()
  }
}
