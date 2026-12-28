/** A release must have real, verified local weights for every reader. */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir, lstat } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = new URL('../public/handwriting/', import.meta.url)
const previews = new Set([
  '67021c87549a94afdafe5dc939b4b902e7dcf1dce34374b0f6ba398226bfd084',
  '1c5340712088ed9415ed0e50e852bdfc70a54e3edec2e397c06728aa9ee6ec61',
])
export async function verifyWeights() {
  const manifest = JSON.parse(await readFile(new URL('checksums.json', root), 'utf8'))
  const files = [
    'encoder_model_quantized.onnx',
    'decoder_model_merged_quantized.onnx',
    'vocabulary.json',
    'names.onnx',
    'large-names.onnx',
  ]
  assert.deepEqual(Object.keys(manifest).sort(), [...files].sort(), 'Unexpected reader manifest')
  assert.deepEqual(
    (await readdir(root)).sort(),
    [...files, 'checksums.json'].sort(),
    'Unexpected reader file'
  )
  for (const file of [...files, 'checksums.json']) {
    assert.ok((await lstat(new URL(file, root))).isFile(), 'Invalid reader file ' + file)
    if (file === 'checksums.json') continue
    assert.ok(!previews.has(manifest[file]), 'Preview weights cannot be distributed')
    const sha = createHash('sha256')
    for await (const bytes of createReadStream(new URL(file, root))) sha.update(bytes)
    assert.equal(sha.digest('hex'), manifest[file], 'Check local reader file ' + file)
  }
  return manifest
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await verifyWeights()
  console.log('Offline handwriting weights verified.')
}
