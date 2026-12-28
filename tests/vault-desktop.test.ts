/** Exercise the actual desktop storage and transfer modules in a disposable
 * profile. These tests never access the installed application's library.
 */
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdir,
  mkdtemp,
  realpath,
  readdir,
  readFile,
  writeFile,
  rename,
  unlink,
  rm,
  stat,
} from 'node:fs/promises'
import { strToU8, zipSync } from 'fflate'
import { makeUnlockCheck, sessionKey, encryptProject } from '../src/vault/secure'
import type { Folder, Diagnostics } from '../src/vault/bridge'

const native = createRequire(import.meta.url)
const storage = native('../desktop/storage.cjs')
const { transfers, attach } = native('../desktop/transfers.cjs')
const { workstation } = native('../desktop/workstation.cjs')
const { workspace, validSave, launchPath, chunkSize } = storage
const id = 'example-project'
const revision = '2026-02-02T12:00:00.000Z'
const bytes = zipSync({ 'manifest.json': strToU8('{"project":"synthetic"}') })

async function fixture(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'automark-vault-test-')))
  const profile = join(base, 'Private profile')
  const output = join(base, 'Approved backups')
  await mkdir(profile)
  await mkdir(output)
  const disk = workspace(profile),
    io = transfers(disk)
  t.after(async () => {
    await io.dispose()
    await rm(base, { recursive: true, force: true })
  })
  const select = async () => output
  const save = async (folder: Folder, data: Uint8Array = bytes) => {
    const token = await io.backup(id, folder.binding, revision, data.length)
    await io.append(token, data.subarray(0, 4))
    await io.append(token, data.subarray(4))
    return (await io.finish(token)) as Folder
  }
  return { base, profile, output, disk, io, select, save }
}

for (const ext of [
  'amsecure',
  'amproj',
  'pdf',
  'csv',
  'eml',
  'zip',
  'xlsx',
  'ampreset',
  'amdesign',
  'amsheet',
  'svg',
  'png',
  'txt',
  'json',
]) {
  test('Native file picker accepts .' + ext, () =>
    assert.equal(validSave('Report 1.' + ext.toUpperCase()), ext)
  )
}
for (const [label, name] of Object.entries({
  directory: 'folder/report.pdf',
  otherDirectory: 'folder\\report.pdf',
  unsupported: 'report.exe',
  reserved: 'NUL.pdf',
  invalid: '?.txt',
  rootPath: '/example.amproj',
  dotFile: '.hidden.zip',
  badExtension: 'results.txt.exe',
  whitespace: ' project.zip',
  control: 'project\n.txt',
  empty: '',
})) {
  test('Native file picker rejects ' + label, () => assert.throws(() => validSave(name)))
}

test('Export destination is selected by the native picker and the last folder is opt-in', async (t) => {
  const { io, disk, profile, output } = await fixture(t)
  const target = join(output, 'Requested destination.pdf')
  assert.equal(disk.defaultName('sample.pdf'), 'sample.pdf')
  assert.equal(await io.save('sample.pdf', bytes.length, async () => null), null)
  await assert.rejects(
    io.save('sample.pdf', bytes.length, async () => '//host/folder/example.pdf'),
    /local/
  )
  await assert.rejects(io.save('sample.pdf', bytes.length, async () => join(output, 'different.zip')))
  await disk.preference({ remember: true, software: true })
  const token = await io.save('sample.pdf', bytes.length, async (name: string, extension: string) => {
    assert.equal(name, 'sample.pdf')
    assert.equal(extension, 'pdf')
    return target
  })
  await io.append(token, bytes)
  assert.equal(await io.finish(token), true)
  assert.deepEqual(new Uint8Array(await readFile(target)), bytes)
  await assert.rejects(io.finish(token))
  assert.equal(disk.defaultName('second.pdf'), join(output, 'second.pdf'))
  const reopened = workspace(profile)
  assert.equal(reopened.startupSoftware, true)
  assert.equal(disk.startupSoftware, false)
  assert.equal(reopened.defaultName('second.pdf'), join(output, 'second.pdf'))
  await reopened.preference({ remember: false, software: false })
  assert.equal(workspace(profile).defaultName('second.pdf'), 'second.pdf')
  assert.equal((await readFile(join(profile, 'workstation.json'), 'utf8')).includes(output), false)
})

test('Diagnostics keep project details and paths private, expose drive capacity and support graphics settings', async (t) => {
  const { profile, disk, output } = await fixture(t)
  await disk.preference({ remember: true, software: true })
  await disk.remember(join(output, 'Test file.pdf'))
  let zoom = 1
  let disabled = false
  const app = Object.assign(new EventEmitter(), {
    getPath(key: string) {
      assert.equal(key, 'userData')
      return profile
    },
    getVersion: () => '2.0.0-test',
    getGPUFeatureStatus: () => ({ gpu_compositing: 'software' }),
    disableHardwareAcceleration: () => {
      disabled = true
    },
  })
  type Result = { ok: boolean; value: unknown }
  type Handler = (...args: unknown[]) => Promise<Result>
  const handlers = new Map<string, Handler>()
  const station = workstation({
    app,
    dialog: {},
    handle: (name: string, fn: Handler) => handlers.set(name, fn),
    getWindow: () => ({
      webContents: {
        setZoomFactor: (n: number) => {
          zoom = n
        },
      },
    }),
  })
  t.after(() => station.stop())
  const call = (key: string, ...args: unknown[]) => handlers.get('vault-' + key)!(...args)
  assert.equal(disabled, true)
  app.emit('child-process-gone', null, { type: 'GPU', reason: 'clean-exit' })
  app.emit('child-process-gone', null, { type: 'GPU', reason: 'crashed' })
  const result = await call('info')
  assert.ok(result.ok)
  assert.ok(!JSON.stringify(result).includes('Private profile'))
  assert.ok(!JSON.stringify(result).includes('Approved backups'))
  const info = result.value as Diagnostics
  assert.equal(info.gpuRestarts, 1)
  assert.equal(info.softwareActive, true)
  assert.equal(info.remember, true)
  assert.ok(info.available === null || info.available >= 0)
  assert.equal((await call('preferences', { remember: 'yes', software: false })).ok, false)
  assert.equal((await call('preferences', { remember: false, software: false })).ok, true)
  assert.equal(workspace(profile).startupSoftware, false)
  const changed = (await call('info')).value as Diagnostics
  assert.equal(changed.softwareActive, true)
  assert.equal(changed.software, false)
  for (const percent of [80, 100, 140]) {
    assert.equal((await call('zoom', percent)).ok, true)
    assert.equal(zoom, percent / 100)
  }
  for (const percent of [79, 141, 91.5, '100', NaN]) {
    assert.equal((await call('zoom', percent)).ok, false)
    assert.equal(zoom, 1.4)
  }
})

for (const interruption of ['short', 'long', 'cancel', 'stop', 'chunk']) {
  test(
    'Interrupted export retains previous contents and removes staging file · ' + interruption,
    async (t) => {
      const { io, output } = await fixture(t)
      const target = join(output, 'Results.pdf')
      await writeFile(target, 'Earlier file')
      const token = await io.save(
        'Results.pdf',
        interruption === 'chunk' ? chunkSize + 1 : bytes.length,
        async () => target
      )
      if (interruption === 'chunk') await assert.rejects(io.append(token, new Uint8Array(chunkSize + 1)))
      else if (interruption === 'long')
        await assert.rejects(io.append(token, new Uint8Array(bytes.length + 1)))
      else {
        await io.append(token, bytes.subarray(0, 4))
        if (interruption === 'short') await assert.rejects(io.finish(token))
        else if (interruption === 'cancel') await io.cancel(token)
        else await io.dispose()
      }
      assert.deepEqual(await readdir(output), [basename(target)])
      assert.equal(await readFile(target, 'utf8'), 'Earlier file')
    }
  )
}

test('Encrypted exports check the record type and retain an earlier file if the export is invalid', async (t) => {
  const { io, output } = await fixture(t)
  const target = join(output, 'Existing.amsecure')
  await writeFile(target, 'Existing')
  for (const payload of [bytes, await makeUnlockCheck(await sessionKey('Synthetic test key'))]) {
    const request = await io.save('Existing.amsecure', payload.length, async () => target)
    await io.append(request, payload)
    await assert.rejects(io.finish(request), /verify/)
    assert.equal(await readFile(target, 'utf8'), 'Existing')
    assert.deepEqual(await readdir(output), ['Existing.amsecure'])
  }
})

test('Only the current launch token can read a user-opened file and pages are bounded', async (t) => {
  const { io, output } = await fixture(t)
  const target = join(output, 'Space test.amsecure')
  const large = await encryptProject(
    new Uint8Array(chunkSize + 320).fill(7),
    await sessionKey('Synthetic test key')
  )
  const save = await io.save('Space test.amsecure', large.length, async () => target)
  await io.append(save, large.subarray(0, chunkSize))
  await io.append(save, large.subarray(chunkSize))
  await io.finish(save)
  assert.equal((await stat(target)).size, large.length)
  assert.equal(launchPath(['launcher', '--open-project', target]), target)
  assert.equal(launchPath(['launcher', target], true), target)
  assert.equal(launchPath(['launcher', target], false), null)
  for (const invalid of [
    'bad.amproj',
    '//host/drive/Remote.amproj',
    target + '.zip',
    target + '/../test.amproj',
    'file://' + target,
    '',
  ]) {
    assert.equal(launchPath(['launcher', '--open-project', invalid]), null)
    assert.equal(io.enqueue(invalid), false)
  }
  assert.equal(io.enqueue(target), true)
  assert.equal(io.enqueue(target), false)
  const pending = io.pending()
  assert.deepEqual(Object.keys(pending).sort(), ['name', 'token'])
  assert.equal(pending.name, basename(target))
  await assert.rejects(io.start('other'))
  await assert.rejects(io.read(pending.token))
  assert.equal(await io.start(pending.token), large.length)
  await assert.rejects(io.read('other'))
  const parts = []
  for (let n = 0; n < large.length;) {
    const part = await io.read(pending.token)
    assert.ok(part.length <= chunkSize)
    parts.push(part)
    n += part.length
  }
  assert.deepEqual(new Uint8Array(Buffer.concat(parts)), large)
  await assert.rejects(io.read(pending.token))
  await io.dismiss(pending.token)
  assert.equal(io.pending(), null)
  await assert.rejects(io.start(pending.token))
})

test('Folder setup requires a native selection, bounded interval and retention', async (t) => {
  const { disk, select } = await fixture(t)
  assert.equal(await disk.folder(id), null)
  assert.equal(await disk.choose(id, 5, 10, null, async () => null), null)
  await assert.rejects(disk.choose(id, 0, 10, null, select))
  await assert.rejects(disk.choose(id, 1, 0, null, select))
  await assert.rejects(disk.choose(id, 15, 5, new Uint8Array(50), select))
  await assert.rejects(disk.choose('../other', 15, 5, null, select))
  await assert.rejects(disk.choose(id, 5, 10, null, async () => 'relative/directory'))
  assert.equal(await disk.folder(id), null)
})

test('Automatic copies require a verified folder, matching project and active binding', async (t) => {
  const { disk, profile, output, select, save, io } = await fixture(t)
  const folder = await disk.choose(id, 5, 3, null, select)
  assert.deepEqual(await workspace(profile).folder(id), folder)
  assert.equal(await disk.folder('different-project'), null)
  assert.equal(Object.hasOwn(folder, 'folder'), false)
  await assert.rejects(io.backup('different-project', folder.binding, revision, bytes.length))
  await assert.rejects(io.backup(id, folder.binding, revision, 1))
  await assert.rejects(io.backup(id, folder.binding, 'not a time', bytes.length))
  const begin = await io.backup(id, folder.binding, revision, bytes.length)
  await assert.rejects(io.backup(id, folder.binding, revision, bytes.length))
  await assert.rejects(disk.disconnect(id, folder.binding))
  await io.cancel(begin)
  const created = await save(folder)
  assert.equal(created.count, 1)
  assert.equal(created.revision, revision)
  const location = join(output, 'AutoMark-' + folder.binding)
  const entries = await readdir(location)
  const first = entries.find((f) => f.endsWith('.amproj'))!
  assert.ok(first)
  assert.deepEqual(new Uint8Array(await readFile(join(location, first))), bytes)
  const replacement = await disk.choose(id, 5, 3, null, select)
  assert.notEqual(folder.binding, replacement.binding)
  await assert.rejects(save(folder))
  await disk.disconnect(id, replacement.binding)
  assert.equal(await disk.folder(id), null)
  assert.deepEqual(await readdir(location), entries)
})

test('Retention removes only unchanged app-written copies after a new verified write', async (t) => {
  const { disk, select, output, save } = await fixture(t)
  const folder = await disk.choose(id, 1, 3, null, select)
  const location = join(output, 'AutoMark-' + folder.binding)
  const names = async () => (await readdir(location)).filter((f) => f.endsWith('.amproj')).sort()
  await save(folder)
  const first = (await names())[0]
  const modified = new Uint8Array(bytes)
  modified[modified.length - 1] ^= 1
  await writeFile(join(location, first), modified)
  await writeFile(join(location, 'My archive.amproj'), 'Unrelated')
  await save(folder)
  const second = (await names()).find((f) => f.startsWith('AutoMark-') && f !== first)!
  await save(folder)
  assert.equal((await names()).length, 4)
  await assert.rejects(save(folder, modified.slice().fill(1)), /format/)
  assert.equal((await names()).length, 4)
  const fourth = await save(folder)
  assert.equal(fourth.extra, true)
  assert.equal((await names()).length, 5)
  assert.equal(fourth.count, 3)
  const fifth = await save(folder)
  assert.equal(fifth.count, 3)
  assert.equal((await names()).length, 5)
  assert.equal((await names()).includes(second), false)
  assert.deepEqual(new Uint8Array(await readFile(join(location, first))), modified)
  assert.equal(await readFile(join(location, 'My archive.amproj'), 'utf8'), 'Unrelated')
})

test('Checking a saved file reads the bound copy, detects a changed file and permits a new copy', async (t) => {
  const { disk, select, output, save } = await fixture(t)
  const folder = await disk.choose(id, 5, 5, null, select)
  const location = join(output, 'AutoMark-' + folder.binding)
  const check = () => disk.check(id, folder.binding)
  await assert.rejects(check(), /verify/)
  await save(folder)
  await check()
  await assert.rejects(disk.check(id, 'other'), /selected/)
  const name = (await readdir(location)).find((f) => f.endsWith('.amproj'))!
  const changed = new Uint8Array(bytes)
  changed[changed.length - 1] ^= 1
  await writeFile(join(location, name), changed)
  await assert.rejects(check(), /verify/)
  await save(folder)
  await check()
  assert.deepEqual(new Uint8Array(await readFile(join(location, name))), changed)
})

for (const change of ['file moved', 'marker removed', 'marker changed', 'backup modified']) {
  test('Incomplete drive operations leave earlier copies in place · ' + change, async (t) => {
    const { disk, io, output, save, select } = await fixture(t)
    const folder = await disk.choose(id, 1, 3, null, select)
    const location = join(output, 'AutoMark-' + folder.binding)
    for (let i = 0; i < 3; i++) await save(folder)
    const rows = (await readdir(location)).filter((f) => f.endsWith('.amproj'))
    assert.equal(rows.length, 3)
    const marker = join(location, '.automark-folder')
    if (change === 'file moved') {
      await rename(location, location + '-moved')
      await mkdir(location)
    }
    if (change === 'marker removed') await unlink(marker)
    if (change === 'marker changed') await writeFile(marker, 'wrong')
    if (change === 'backup modified') {
      const token = await io.backup(id, folder.binding, revision, bytes.length)
      await io.append(token, bytes)
      const stage = (await readdir(location)).find((f) => f.endsWith('.tmp'))!
      assert.ok(stage)
      await writeFile(join(location, stage), 'Corrupt test')
      await assert.rejects(io.finish(token), /verify/)
    } else await assert.rejects(save(folder), /folder/)
    assert.deepEqual(
      (await readdir(change === 'file moved' ? location + '-moved' : location))
        .filter((f) => f.endsWith('.amproj'))
        .sort(),
      rows.sort()
    )
  })
}

test('Encrypted automatic folders reject plaintext and persist neither secret nor project name', async (t) => {
  const { disk, select, output, profile, save } = await fixture(t)
  const phrase = 'alpha poppy summer pale'
  const key = await sessionKey(phrase)
  const check = await makeUnlockCheck(key)
  const folder = await disk.choose(id, 1, 3, check, select)
  assert.deepEqual(folder.check, check)
  await assert.rejects(save(folder, bytes), /format/)
  const record = await save(folder, await encryptProject(bytes.slice(), key))
  assert.equal(record.count, 1)
  await workspace(profile).check(id, folder.binding)
  const location = join(output, 'AutoMark-' + folder.binding)
  assert.ok((await readdir(location)).some((name) => name.endsWith('.amsecure')))
  for (const entry of await readdir(profile)) {
    const saved = await readFile(join(profile, entry), 'utf8')
    assert.ok(!saved.includes(phrase))
    assert.ok(!saved.includes('synthetic'))
  }
})

test('Native bridge returns sanitised file-operation errors without revealing paths', async () => {
  let operation: () => Promise<{ error: string; ok: boolean }> = async () => assert.fail()
  attach(
    (name: string, op: typeof operation) => {
      assert.equal(name, 'vault-check')
      operation = op
    },
    'check',
    async () => {
      throw new Error('/path/on/machine')
    }
  )
  const result = await operation()
  assert.equal(result.ok, false)
  assert.ok(!result.error.includes('/path/on/machine'))
})
