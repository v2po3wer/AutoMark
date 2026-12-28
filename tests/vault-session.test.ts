import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { Folder, Vault } from '../src/vault/bridge'
import { BackupSession } from '../src/vault/session'
import { makeUnlockCheck, sessionKey } from '../src/vault/secure'
import type { Project } from '../src/core/types'
const id = 'example'
const p = (revision: number = 0, key = id) =>
  ({ id: key, updated: new Date(revision).toISOString() }) as Project
const link: Folder = { binding: 'A', label: 'Test', minutes: 5, keep: 3, check: null, count: 0 }
const record = new Uint8Array([3, 4, 5])
const clock = () => 900000
const halt = () => new Promise<void>((resolve) => setImmediate(resolve))

async function harness(
  t: TestContext,
  options: {
    folder?: Folder | null
    pack?: (project: Project, key?: CryptoKey) => Promise<Uint8Array>
    overrides?: Partial<Vault>
  } = {}
) {
  const alerts: string[] = []
  const revisions: string[] = []
  const handled: Project[] = []
  const state = options.folder === undefined ? link : options.folder
  const app = {
    async folder(project: string) {
      assert.equal(project, id)
      return state
    },
    async copy(project: string, binding: string, revision: string, data: Uint8Array) {
      assert.equal(project, id)
      assert.equal(binding, link.binding)
      assert.deepEqual(data, record)
      revisions.push(revision)
      return { ...(state || link), revision, last: clock(), count: 1 }
    },
    ...options.overrides,
  } as Vault
  const service = new BackupSession(
    id,
    app,
    options.pack ||
      (async (project) => {
        handled.push(project)
        return record
      }),
    clock
  )
  await service.start((message) => alerts.push(message))
  t.after(() => service.end())
  return { service, alerts, revisions, handled }
}

test('Automatic saves target only committed revisions in the authorised project', async (t) => {
  const { service, handled, revisions } = await harness(t)
  service.saved(p(0, 'other'))
  await service.now()
  assert.equal(handled.length, 0)
  const initial = p()
  service.saved(initial)
  assert.equal(service.snapshot().savedRevision, initial.updated)
  assert.equal(service.snapshot().next, clock())
  await service.now()
  assert.deepEqual(handled, [initial])
  assert.deepEqual(revisions, [initial.updated])
  assert.equal(service.snapshot().next, undefined)
  service.saved(initial)
  assert.equal(service.snapshot().next, undefined)
  service.saved(p(100))
  assert.equal(service.snapshot().next, clock() + 300000)
  service.saved(p(101))
  await service.now()
  assert.deepEqual(revisions, [initial.updated, p(101).updated])
})
test('A checksum check never starts a backup and preserves the next scheduled revision', async (t) => {
  let attempts = 0
  const { service, revisions } = await harness(t, {
    folder: { ...link, count: 1, last: clock(), revision: p().updated },
    overrides: {
      async check(projectId, token) {
        assert.equal(projectId, id)
        assert.equal(token, link.binding)
        if (++attempts === 1) throw new Error('Missing')
      },
    },
  })
  service.saved(p(1))
  const next = service.snapshot().next
  await service.check()
  assert.equal(service.snapshot().checkWarning, 'Missing')
  assert.equal(service.snapshot().checkedAt, undefined)
  assert.equal(service.snapshot().next, next)
  await service.check()
  assert.equal(service.snapshot().checkWarning, undefined)
  assert.equal(service.snapshot().checkedAt, clock())
  assert.equal(service.snapshot().next, next)
  assert.deepEqual(revisions, [])
  await service.now()
  assert.equal(service.snapshot().checkedAt, undefined)
  assert.deepEqual(revisions, [p(1).updated])
})
test('No folder means no pending timer and no exports', async (t) => {
  const { service, revisions } = await harness(t, { folder: null })
  service.saved(p())
  await service.now()
  assert.deepEqual(revisions, [])
  assert.equal(service.snapshot().next, undefined)
})
test('Initial setup schedules a copy and disconnection forgets the old location', async (t) => {
  let old = ''
  const { service } = await harness(t, {
    folder: null,
    overrides: {
      async choose(key, minutes, keep, check) {
        assert.equal(key, id)
        assert.equal(minutes, 5)
        assert.equal(keep, 3)
        assert.equal(check, null)
        return link
      },
      async disconnect(key, token) {
        assert.equal(key, id)
        old = token
      },
    },
  })
  service.saved(p())
  assert.equal(await service.choose(5, 3), true)
  assert.equal(service.snapshot().next, clock())
  await service.now()
  await service.disconnect()
  assert.equal(old, link.binding)
  assert.equal(service.snapshot().folder, null)
  assert.equal(service.snapshot().next, undefined)
})
test('Cancelled destination pick leaves existing configuration and pending revisions alone', async (t) => {
  const { service } = await harness(t, {
    overrides: {
      async choose() {
        return null
      },
    },
  })
  service.saved(p())
  assert.equal(await service.choose(5, 3), false)
  assert.equal(service.snapshot().folder, link)
  assert.equal(service.snapshot().next, clock())
})
test('Coalesce updates while backup is in progress, without racing the latest revision', async (t) => {
  let finish!: () => void
  const gate = new Promise<void>((resolve) => {
    finish = resolve
  })
  const { service, revisions } = await harness(t, {
    pack: async () => {
      await gate
      return record
    },
  })
  service.saved(p())
  const first = service.now()
  service.saved(p(101))
  await service.now()
  service.saved(p(102))
  finish()
  await first
  assert.deepEqual(revisions, [p().updated])
  assert.equal(service.snapshot().next, clock() + 300000)
  await service.now()
  assert.deepEqual(revisions, [p().updated, p(102).updated])
})
test('Closing the project while preparing a backup frees the key and prevents starting a write', async (t) => {
  const { service, revisions } = await harness(t, {
    pack: async () => {
      await halt()
      return record
    },
  })
  service.saved(p())
  const task = service.now()
  service.end()
  await task
  assert.deepEqual(revisions, [])
})
test('A failed write leaves the last successful revision, pauses background work and can be retried', async (t) => {
  let fail = true
  const { service, alerts } = await harness(t, {
    overrides: {
      async copy(_id, _token, revision) {
        if (fail) throw new Error('Drive not ready')
        return { ...link, last: clock(), revision, count: 1 }
      },
    },
  })
  service.saved(p())
  await service.now()
  assert.equal(service.snapshot().error, 'Drive not ready')
  assert.equal(alerts.length, 1)
  service.saved(p(5))
  assert.equal(service.snapshot().next, undefined)
  assert.equal(service.snapshot().folder?.last, undefined)
  fail = false
  await service.now()
  assert.equal(service.snapshot().folder?.revision, p(5).updated)
  assert.equal(service.snapshot().error, undefined)
})
test('Automatic encrypted backups need the passphrase after reopening and stop on lock', async (t) => {
  const secret = await sessionKey('amber cobalt violet brown')
  const folder = { ...link, check: await makeUnlockCheck(secret) }
  const { service, revisions } = await harness(t, {
    folder,
    pack: async (_project, k) => {
      assert.equal(k, secret)
      return record
    },
  })
  service.saved(p())
  await service.now()
  assert.equal(service.snapshot().locked, true)
  assert.equal(revisions.length, 0)
  await assert.rejects(service.unlock(await sessionKey('different characters here')))
  assert.equal(service.snapshot().locked, true)
  await service.unlock(secret)
  assert.equal(service.snapshot().next, clock())
  await service.now()
  assert.deepEqual(revisions, [p().updated])
  service.lock()
  service.saved(p(99))
  await service.now()
  assert.equal(service.snapshot().locked, true)
  assert.equal(revisions.length, 1)
})
