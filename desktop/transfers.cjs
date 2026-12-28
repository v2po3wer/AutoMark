'use strict'
/**
 * Split large archives into bounded IPC messages. A transfer token authorises
 * exactly one read or write. No renderer call supplies a native path.
 */
const path = require('node:path')
const { open, lstat, realpath, rename, unlink } = require('node:fs/promises')
const { randomUUID, createHash } = require('node:crypto')
const {
  validSave,
  wrapped,
  local,
  launchPath,
  shaFile,
  safeError,
  fail,
  chunkSize,
  limit,
  headerSize,
} = require('./storage.cjs')

async function exists(name) {
  try {
    await lstat(name)
    return true
  } catch (e) {
    if (e?.code === 'ENOENT') return false
    throw e
  }
}
function transfers(disk) {
  const writes = new Map()
  const inbox = []
  let source
  let saveActive = false
  const done = async (w) => {
    if (!writes.delete(w.id)) return
    clearTimeout(w.timer)
    try {
      await w.stream.close().catch(() => {})
      if (!w.saved) await unlink(w.temp).catch(() => {})
    } finally {
      w.sink.release()
    }
  }
  const timeout = (w) => {
    clearTimeout(w.timer)
    w.timer = setTimeout(() => {
      void done(w)
    }, 120000)
    w.timer.unref()
  }
  const stage = async (sink, size) => {
    const temp = path.join(path.dirname(sink.file), '.automark-' + randomUUID() + '.tmp')
    try {
      const w = {
        id: randomUUID(),
        sink,
        temp,
        size,
        written: 0,
        prefix: Buffer.alloc(48),
        hash: createHash('sha256'),
        stream: await open(temp, 'wx', 0o600),
      }
      writes.set(w.id, w)
      timeout(w)
      return w.id
    } catch (e) {
      sink.release()
      throw e
    }
  }
  const use = async (token, fn) => {
    const w = writes.get(token)
    if (!w || w.busy) fail()
    w.busy = true
    clearTimeout(w.timer)
    try {
      return await fn(w)
    } catch (e) {
      await done(w)
      throw e
    } finally {
      w.busy = false
      if (writes.has(token)) timeout(w)
    }
  }
  const clearSource = async () => {
    const before = source
    source = undefined
    if (before) {
      clearTimeout(before.timer)
      await before.stream.close().catch(() => {})
    }
  }
  const current = (token) => {
    if (!inbox.length || inbox[0].token !== token) fail('Select this file with Open project and try again.')
    return inbox[0]
  }
  return {
    async save(name, size, select) {
      const ext = validSave(name)
      if (saveActive || !Number.isSafeInteger(size) || size < 0 || size > 2 ** 31 - 1) fail()
      saveActive = true
      const release = () => {
        saveActive = false
      }
      try {
        const file = await select(disk.defaultName(name), ext)
        if (!file) {
          release()
          return null
        }
        if (!local(file)) fail('Choose a local destination or a removable drive.')
        if (path.extname(file).toLowerCase() !== '.' + ext)
          fail('Save the file with the .' + ext + ' extension.')
        validSave(path.basename(file))
        const sink = {
          file,
          release,
          async commit() {
            await disk.remember(file).catch(() => {})
            return true
          },
        }
        return await stage(sink, size)
      } catch (e) {
        release()
        throw e
      }
    },
    async backup(id, binding, revision, size) {
      if (writes.size >= 2) fail('Wait for the previous backup to finish.')
      return stage(await disk.automatic(id, binding, revision, size), size)
    },
    append(token, bytes) {
      return use(token, async (w) => {
        if (
          !(bytes instanceof Uint8Array) ||
          !bytes.length ||
          bytes.length > chunkSize ||
          w.written + bytes.length > w.size
        )
          fail()
        if (w.written < 48) w.prefix.set(bytes.subarray(0, 48 - w.written), w.written)
        await w.stream.writeFile(bytes)
        w.hash.update(bytes)
        w.written += bytes.length
      })
    },
    finish(token) {
      return use(token, async (w) => {
        if (w.written !== w.size) fail('The file transfer was incomplete. Retry the export.')
        await w.stream.sync()
        await w.stream.close()
        const digest = w.hash.digest('hex')
        if (w.sink.validate) {
          await w.sink.validate(w.prefix)
          if ((await exists(w.sink.file)) || (await shaFile(w.temp)) !== digest)
            fail('Could not verify the new backup. Earlier copies were kept.')
        } else if (path.extname(w.sink.file).toLowerCase() === '.amsecure') {
          if (!wrapped(w.prefix, 1, w.size) || (await shaFile(w.temp)) !== digest)
            fail('Could not verify the encrypted copy. The existing file was kept.')
        }
        await rename(w.temp, w.sink.file)
        w.saved = true
        const result = await w.sink.commit(digest)
        await done(w)
        return result
      })
    },
    async cancel(token) {
      const w = writes.get(token)
      if (w && !w.busy) await done(w)
    },
    enqueue(file) {
      if (
        !file ||
        !launchPath(['AutoMark', '--open-project', file]) ||
        inbox.length >= 8 ||
        inbox.some((msg) => msg.file === file)
      )
        return false
      inbox.push({ token: randomUUID(), file })
      return true
    },
    pending() {
      const first = inbox[0]
      return first ? { token: first.token, name: path.basename(first.file) } : null
    },
    async start(token) {
      const { file } = current(token)
      if (source) fail()
      try {
        const info = await lstat(file)
        if (!info.isFile() || info.isSymbolicLink() || path.relative(await realpath(file), file) !== '')
          fail()
        const size = info.size
        const max = /\.amsecure$/i.test(file) ? limit + headerSize : limit
        if (size < 1 || size > max) fail('The file is empty or exceeds the project size limit.')
        const stream = await open(file, 'r')
        if (source || token !== inbox[0]?.token) {
          await stream.close()
          fail()
        }
        source = {
          stream,
          token,
          size,
          offset: 0,
          timer: setTimeout(() => {
            void clearSource()
          }, 120000),
        }
        source.timer.unref()
        return size
      } catch (e) {
        fail(e.userMessage || 'The project is unavailable. Choose the original file with Open project.')
      }
    },
    async read(token) {
      current(token)
      const r = source
      if (!r || r.token !== token || r.busy) fail()
      r.busy = true
      try {
        const bytes = new Uint8Array(Math.min(r.size - r.offset, chunkSize))
        const { bytesRead } = await r.stream.read(bytes)
        if (!bytesRead) fail('The file changed while reading. Try Open project again.')
        r.offset += bytesRead
        if (r.offset === r.size) await clearSource()
        else r.timer.refresh()
        return bytes.subarray(0, bytesRead)
      } catch (e) {
        await clearSource()
        throw e
      } finally {
        r.busy = false
      }
    },
    async dismiss(token) {
      current(token)
      inbox.shift()
      await clearSource()
    },
    async dispose() {
      await clearSource()
      await Promise.all(Array.from(writes.values(), (w) => done(w)))
    },
  }
}

// Keep operating-system and user identifiers out of Electron error logs.
function attach(handle, name, operation) {
  handle('vault-' + name, async (...params) => {
    try {
      return { ok: true, value: await operation(...params) }
    } catch (e) {
      return { ok: false, error: safeError(e) }
    }
  })
}
module.exports = { transfers, attach }
