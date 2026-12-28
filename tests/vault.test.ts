import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sessionKey,
  passwordError,
  encryptProject,
  decryptProject,
  makeUnlockCheck,
  unlockFolder,
  encryptedMax,
} from '../src/vault/secure'
import { fileMax } from '../src/core/portableZip'
import { processOpen, processCopy } from '../src/vault/archive'
import { createProject, customPreset } from '../src/data/presets'

const phrase = 'Orchard lamp, snow – river 𐄂'
const content = new TextEncoder().encode('Fictional project archive for automated testing only.')
test('Portable archive keys are non-exportable and support full Unicode passphrases', async () => {
  const key = await sessionKey(phrase)
  assert.equal(key.extractable, false)
  assert.deepEqual(key.usages, ['deriveKey'])
  assert.equal(key.algorithm.name, 'PBKDF2')
  assert.equal(passwordError('🔒'.repeat(12)), '')
  assert.ok(passwordError('🔒'.repeat(11)))
  assert.ok(passwordError(' '.repeat(36)))
  assert.ok(passwordError('x'.repeat(513)))
  assert.ok(passwordError('x'.repeat(24) + '\uD800'))
  await assert.rejects(sessionKey('short'), /12 characters/)
})
test('Fresh encrypted backups use independent salts and IVs, reopen with matching passphrase', async () => {
  const key = await sessionKey(phrase)
  const a = await encryptProject(content, key)
  const b = await encryptProject(content, key)
  assert.notDeepEqual(a.subarray(20, 36), b.subarray(20, 36))
  assert.notDeepEqual(a.subarray(36, 48), b.subarray(36, 48))
  assert.equal(a.length, content.length + 64)
  assert.equal(encryptedMax, fileMax + 64)
  assert.equal(new DataView(a.buffer).getUint32(12), 600000)
  assert.deepEqual(await decryptProject(a, await sessionKey(phrase)), content)
  const envelope = new Uint8Array(a.length + 6)
  envelope.set(a, 3)
  assert.deepEqual(await decryptProject(envelope.subarray(3, -3), key), content)
  await assert.rejects(encryptProject(new Uint8Array(), key), /empty/)
})
test('Wrong passphrase and corrupt envelopes never return a project', async () => {
  const key = await sessionKey(phrase)
  const file = await encryptProject(content, key)
  await assert.rejects(decryptProject(file, await sessionKey(phrase + ' ')), /passphrase/)
  for (const span of [0, 7, 10, 48, file.length - 1])
    await assert.rejects(decryptProject(file.slice(0, span), key))
  for (const field of [0, 8, 9, 10, 15, 17, 20, 36, 48, file.length - 1]) {
    const changed = file.slice()
    changed[field] ^= 1
    await assert.rejects(decryptProject(changed, key), /format|integrity/)
  }
})
test('An encrypted backup folder unlocks with its original passphrase and requires a distinct envelope kind', async () => {
  const key = await sessionKey(phrase)
  const check = await makeUnlockCheck(key)
  await unlockFolder(check, await sessionKey(phrase))
  await assert.rejects(unlockFolder(check, await sessionKey('Another passphrase for testing')), /passphrase/)
  await assert.rejects(decryptProject(check, key), /format/)
  await assert.rejects(unlockFolder(await encryptProject(new Uint8Array(16), key), key), /format/)
})
test('Encrypted projects preserve mixed numeric answers, manual records and scanned images', async () => {
  const project = createProject(customPreset())
  const p = project.preset.papers[0]
  p.questions = [
    { mode: 'one', correct: 'A', right: 1, wrong: 0, blank: 0 },
    { mode: 'written', correct: '', right: 10, wrong: 0, blank: 0 },
    { mode: 'integer', correct: '-2', integerSigned: true, integerDigits: 2, right: 2, wrong: 0, blank: 0 },
  ]
  const jpeg = 'data:image/jpeg;base64,/9j/2Q=='
  project.scripts = [
    {
      id: 'sample1',
      paperId: p.id,
      answers: ['A', '0', '-2'],
      status: 'reviewed',
      image: jpeg,
      source: 'Example',
      batchId: 'one',
      page: 1,
      fields: { name: 'Test A' },
      email: '',
      studentCode: '',
      issues: [],
    },
    {
      id: 'sample2',
      paperId: p.id,
      answers: ['B', '7.5', '0'],
      status: 'reviewed',
      manual: true,
      image: '',
      source: 'Entry',
      batchId: 'two',
      page: 2,
      fields: { name: 'Test B' },
      email: '',
      studentCode: '',
      issues: [],
    },
  ]
  for (const key of [await sessionKey(phrase), undefined]) {
    const data = await processCopy({ task: 'pack', project, key })
    const file = new File([data.slice()], key ? 'sample.amsecure' : 'sample.amproj')
    const opened = await processOpen({ task: 'open', file, key })
    assert.deepEqual(
      opened.scripts.map((s) => s.answers),
      project.scripts.map((s) => s.answers)
    )
    assert.equal(opened.scripts[0].image, jpeg)
    assert.ok(opened.scripts[1].manual)
    assert.equal(opened.scripts[1].image, '')
    assert.equal(opened.log.length, project.log.length)
    assert.equal(opened.id, project.id)
  }
})
test('Portable reader validates archives after decryption and before import', async () => {
  const key = await sessionKey(phrase)
  const file = new File([await encryptProject(content, key)], 'incorrect.amsecure')
  await assert.rejects(processOpen({ task: 'open', file, key }))
  for (const size of [0, encryptedMax + 1]) {
    const file = { size, arrayBuffer: () => assert.fail('Should not read invalid size') } as unknown as File
    await assert.rejects(processOpen({ task: 'open', file, key }), /size/)
  }
})
