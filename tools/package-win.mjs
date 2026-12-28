/** Assemble the Windows x64 Electron folder on Windows, Linux or macOS.
 * Electron runtime downloads are checked against the pinned npm manifest.
 * No cloud service, installer, admin rights or private signing key is needed.
 */
import './notices.mjs'
import { verifyWeights } from './reader-weights.mjs'
import { readFile, writeFile, mkdir, mkdtemp, cp, readdir, copyFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { downloadArtifact } from '@electron/get'
import { createPackageWithOptions, extractFile, listPackage } from '@electron/asar'
import * as ResEdit from 'resedit'
import extract from 'extract-zip'
import assert from 'node:assert/strict'
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const meta = await json('package.json')
const verified = await verifyWeights()
const version = meta.devDependencies.electron
const filename = 'electron-v' + version + '-win32-x64.zip'
const archive =
  process.env.ELECTRON_ZIP ||
  (await downloadArtifact({ version, platform: 'win32', arch: 'x64', artifactName: 'electron' }))
const sha = createHash('sha256')
  .update(await readFile(archive))
  .digest('hex')
assert.equal(sha, (await json('node_modules/electron/checksums.json'))[filename])
console.log('Electron ' + version + ' x64 checksum OK')
await mkdir('.tmp', { recursive: true })
const work = await mkdtemp(resolve(process.env.AUTOMARK_STAGE || '.tmp', 'win-'))
const stage = join(work, 'app')
const base = resolve(process.argv[2] || 'release/Windows/AutoMark')
const target = join(base, 'resources', 'app.asar')
await mkdir(stage)
await mkdir(base, { recursive: true })
await cp('dist', join(stage, 'dist'), { recursive: true })
await cp('desktop', join(stage, 'desktop'), { recursive: true })
await cp('node_modules/nodemailer', join(stage, 'node_modules/nodemailer'), { recursive: true })
// ORT's installer and GPU downloads are unnecessary. Ship just the CommonJS
// runtime and x64 CPU binding, keeping its adjacent DLL outside the archive.
const ortVersion = meta.devDependencies['onnxruntime-node']
for (const [pkg, folder] of [
  ['onnxruntime-common', 'dist/cjs'],
  ['onnxruntime-node', 'dist'],
]) {
  const dir = join('node_modules', pkg)
  const manifest = join(dir, 'package.json')
  assert.equal((await json(manifest)).version, ortVersion)
  await mkdir(join(stage, dir, folder), { recursive: true })
  await copyFile(manifest, join(stage, manifest))
  for (const name of await readdir(join(dir, folder))) {
    if (!name.endsWith('.js') && name !== 'package.json') continue
    await copyFile(join(dir, folder, name), join(stage, dir, folder, name))
  }
}
const nativeDir = join('node_modules', 'onnxruntime-node', 'bin', 'napi-v6', 'win32', 'x64')
const nativeFiles = ['onnxruntime.dll', 'onnxruntime_binding.node']
await mkdir(join(stage, nativeDir), { recursive: true })
for (const name of nativeFiles) {
  const bytes = await readFile(join(nativeDir, name))
  assert.equal(bytes.readUInt16LE(bytes.readUInt32LE(60) + 4), 0x8664)
  await writeFile(join(stage, nativeDir, name), bytes)
}
await writeFile(
  join(stage, 'package.json'),
  JSON.stringify(
    {
      name: meta.name,
      productName: meta.productName,
      version: meta.version,
      description: meta.description,
      main: meta.main,
      private: true,
      dependencies: { nodemailer: meta.dependencies.nodemailer, 'onnxruntime-node': ortVersion },
    },
    null,
    2
  )
)
await createPackageWithOptions(stage, join(work, 'app.asar'), { unpackDir: nativeDir })
const entries = listPackage(join(work, 'app.asar'))
const asset = (file) => extractFile(join(work, 'app.asar'), 'dist/handwriting/' + file)
assert.deepEqual(JSON.parse(asset('checksums.json').toString('utf8')), verified, 'Stale build manifest')
for (const [file, digest] of Object.entries(verified)) {
  assert.equal(createHash('sha256').update(asset(file)).digest('hex'), digest, 'Stale packaged model ' + file)
}
assert.deepEqual(
  entries
    .map((s) => s.replaceAll('\\', '/'))
    .filter((s) => s.includes('/dist/handwriting/'))
    .map((s) => s.split('/').at(-1))
    .sort(),
  [...Object.keys(verified), 'checksums.json'].sort()
)
assert.ok(
  !entries.some((s) => /[/\\]practice[/\\]|\.amproj$|\.ampreset$/i.test(s)),
  'Unexpected project file in desktop payload'
)
for (const file of [
  'handwriting/encoder_model_quantized.onnx',
  'handwriting/decoder_model_merged_quantized.onnx',
  'handwriting/vocabulary.json',
  'handwriting/large-names.onnx',
  'handwriting/names.onnx',
  'runtime/ort-wasm-simd-threaded.wasm',
  'runtime/ort-wasm-simd-threaded.mjs',
]) {
  assert.ok(
    entries.some((path) => path.replaceAll('\\', '/').endsWith('dist/' + file)),
    'Missing offline reader resource ' + file
  )
}
for (const name of [
  'main.cjs',
  'preload.cjs',
  'storage.cjs',
  'transfers.cjs',
  'workstation.cjs',
  'native-reader.cjs',
  'native-worker.cjs',
  'decoder.mjs',
]) {
  assert.deepEqual(extractFile(join(work, 'app.asar'), 'desktop/' + name), await readFile('desktop/' + name))
}
const unpack = join(work, 'runtime')
await extract(archive, { dir: unpack })
for (const item of await readdir(unpack)) {
  if (item === 'electron.exe' || item === 'resources') continue
  if (item === 'locales') {
    await mkdir(join(base, item), { recursive: true })
    for (const locale of ['en-US.pak', 'en-GB.pak'])
      await copyFile(join(unpack, item, locale), join(base, item, locale))
    continue
  }
  await cp(join(unpack, item), join(base, item), { recursive: true })
}
await mkdir(join(base, 'resources'), { recursive: true })
await copyFile(join(work, 'app.asar'), target)
await copyFile('LICENSE', join(base, 'LICENSE-AutoMark.txt'))
const unpacked = join(work, 'app.asar.unpacked', nativeDir)
assert.deepEqual((await readdir(unpacked)).sort(), nativeFiles)
await cp(unpacked, join(target + '.unpacked', nativeDir), { recursive: true })
await copyFile('THIRD-PARTY-NOTICES.txt', join(base, 'THIRD-PARTY-NOTICES.txt'))
const exe = ResEdit.NtExecutable.from(await readFile(join(unpack, 'electron.exe')), { ignoreCert: true })
const res = ResEdit.NtExecutableResource.from(exe)
const icons = ResEdit.Data.IconFile.from(await readFile('desktop/icon.ico'))
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)
for (const group of groups)
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    icons.icons.map((f) => f.data)
  )
for (const entry of ResEdit.Resource.VersionInfo.fromEntries(res.entries)) {
  const [major, minor, revision] = meta.version.split('.').map(Number)
  entry.setFileVersion(major, minor, revision, 0, 1033)
  entry.setProductVersion(major, minor, revision, 0, 1033)
  entry.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      FileDescription: meta.productName,
      InternalName: 'AutoMark',
      OriginalFilename: 'AutoMark.exe',
      ProductName: meta.productName,
      CompanyName: 'AutoMark',
      LegalCopyright: 'AutoMark contributors. Includes Electron and Chromium.',
    }
  )
  entry.outputToResourceEntries(res.entries)
}
res.outputResource(exe)
const launcher = join(base, 'AutoMark.exe')
await writeFile(launcher, Buffer.from(exe.generate()), { mode: 0o755 })
const image = await readFile(launcher)
assert.equal(image.readUInt16LE(image.readUInt32LE(60) + 4), 0x8664)
const versionInfo = ResEdit.Resource.VersionInfo.fromEntries(
  ResEdit.NtExecutableResource.from(ResEdit.NtExecutable.from(image)).entries
)[0]
assert.equal(versionInfo.getStringValues({ lang: 1033, codepage: 1200 }).ProductName, meta.productName)
console.log(
  'Portable folder:',
  base,
  '·',
  entries.length,
  'files in app archive ·',
  Math.ceil((await stat(target)).size / 1048576),
  'MiB app data'
)
console.log('Application archive for platform smoke testing:', stage)
