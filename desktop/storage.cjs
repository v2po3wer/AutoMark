'use strict'
/**
 * Native file operations use destinations obtained from the OS picker or
 * the launch arguments. Nothing in a project determines a filesystem path.
 * Folder bindings and file ownership records stay in this edition's profile.
 */
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { readFileSync, lstatSync } = require('node:fs')
const {
  readFile,
  writeFile,
  rename,
  unlink,
  mkdir,
  lstat,
  realpath,
  open,
  statfs,
} = require('node:fs/promises')

const mib = 1024 * 1024
const limit = 768 * mib
const headerSize = 64
const chunkSize = 4 * mib
const guid = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}'
const uuid = new RegExp('^' + guid + '$')
const ext = /\.(?:amsecure|amproj)$/i
const recordName = new RegExp('^AutoMark-[0-9]{8}-[0-9]{6}-' + guid + '\\.(?:amsecure|amproj)$')
const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/
const fail = (message = 'The file request could not be completed.') => {
  const e = new Error(message)
  e.userMessage = message
  throw e
}
const safeError = (e) => {
  if (e && typeof e.userMessage === 'string') return e.userMessage
  if (e?.code === 'ENOSPC') return 'The destination is full. Free some space or choose another folder.'
  return 'Check that the folder is connected, private and writable and the file is closed.'
}
const plainId = (id) => {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,90}$/.test(id)) fail()
  return createHash('sha256').update(id).digest('hex')
}
function settings(profile) {
  try {
    const file = path.join(profile, 'workstation.json')
    const st = lstatSync(file)
    if (!st.isFile() || st.size > 16384) fail()
    const prefs = JSON.parse(readFileSync(file, 'utf8'))
    return {
      software: prefs.software === true,
      remember: prefs.remember === true,
      last: prefs.remember === true && local(prefs.last) ? prefs.last : null,
    }
  } catch {
    return { software: false, remember: false, last: null }
  }
}
function local(name) {
  if (
    typeof name !== 'string' ||
    !name ||
    name.length > 4096 ||
    !path.isAbsolute(name) ||
    /[\x00-\x1f]/.test(name) ||
    name.includes('\\\\') ||
    name.startsWith('//') ||
    name.split(/[\\/]/).some((part) => part === '.' || part === '..')
  )
    return false
  if (
    process.platform === 'win32' &&
    (!/^[a-z]:[\\/]/i.test(name) ||
      name.slice(2).includes(':') ||
      name
        .slice(3)
        .split(/[\\/]/)
        .some((part) => /[ .]$/.test(part) || /^(?:prn|con|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)))
  )
    return false
  return true
}
function launchPath(argv, packaged = false) {
  if (!Array.isArray(argv)) return null
  const marker = argv.indexOf('--open-project')
  const arg = marker >= 1 ? argv[marker + 1] : packaged ? argv[1] : null
  return local(arg) && ext.test(arg) ? path.normalize(arg) : null
}
function validSave(name) {
  if (
    typeof name !== 'string' ||
    !name ||
    name.length > 180 ||
    path.basename(name) !== name ||
    /[\\/:?*"<>|\x00-\x1f]/.test(name) ||
    /^[ .]/.test(name) ||
    /^(?:prn|con|aux|nul|com\d|lpt\d)\s*(?:\.|$)/i.test(name)
  )
    fail('Use a simple filename without folders.')
  const suffix = path.extname(name).slice(1).toLowerCase()
  if (
    ![
      'pdf',
      'csv',
      'zip',
      'ampreset',
      'amdesign',
      'amsheet',
      'amproj',
      'amsecure',
      'png',
      'eml',
      'xlsx',
      'docx',
      'txt',
      'json',
      'svg',
    ].includes(suffix)
  )
    fail('Unsupported file format.')
  return suffix
}
async function space(folder) {
  try {
    const fs = await statfs(folder)
    return fs.bavail * fs.bsize
  } catch {
    return null
  }
}
async function writeSettings(dest, obj) {
  const temporary = path.join(path.dirname(dest), '.automark-' + randomUUID() + '.tmp')
  try {
    await writeFile(temporary, JSON.stringify(obj), { mode: 0o600, flag: 'wx', flush: true })
    await rename(temporary, dest)
  } catch (e) {
    if (e.code !== 'EEXIST') await unlink(temporary).catch(() => {})
    throw e
  }
}
function validControls(minutes, keep) {
  return [1, 5, 10, 15, 30, 60].includes(minutes) && [3, 5, 10, 20, 50].includes(keep)
}
function wrapped(bytes, kind, size) {
  return (
    Number.isSafeInteger(size) &&
    size > headerSize &&
    size <= limit + headerSize &&
    bytes instanceof Uint8Array &&
    bytes.length >= 48 &&
    Buffer.from(bytes.subarray(0, 8)).toString('hex') === '414d534543555245' &&
    bytes[8] === 1 &&
    bytes[9] === kind &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(10) === 48 &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12) === 600000 &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(16) === size - headerSize
  )
}
function validCheck(check) {
  return check === null || (check instanceof Uint8Array && check.length === 80 && wrapped(check, 2, 80))
}
const samePath = (a, b) => path.relative(a, b) === ''
const isPlainFile = async (file) => {
  const info = await lstat(file)
  return info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && samePath(await realpath(file), file)
}

async function shaFile(name) {
  const hash = createHash('sha256')
  const f = await open(name, 'r')
  try {
    for await (const part of f.createReadStream({ autoClose: false, highWaterMark: mib })) hash.update(part)
    return hash.digest('hex')
  } finally {
    await f.close()
  }
}
function plainRecord(record, encrypted) {
  return (
    record &&
    typeof record.name === 'string' &&
    recordName.test(record.name) &&
    record.name.endsWith(encrypted ? '.amsecure' : '.amproj') &&
    Number.isSafeInteger(record.size) &&
    record.size > 0 &&
    record.size <= limit + headerSize &&
    Number.isSafeInteger(record.time) &&
    record.time > 0 &&
    typeof record.revision === 'string' &&
    iso.test(record.revision) &&
    typeof record.sum === 'string' &&
    /^[a-f0-9]{64}$/.test(record.sum)
  )
}
function publicLink(link) {
  if (!link) return null
  const first = link.entries[0]
  return {
    binding: link.binding,
    label: path.basename(path.dirname(link.folder)) + path.sep + path.basename(link.folder),
    minutes: link.minutes,
    keep: link.keep,
    check: link.check ? new Uint8Array(Buffer.from(link.check, 'base64')) : null,
    last: first?.time,
    revision: first?.revision,
    count: link.entries.length,
    extra: link.extra === true,
  }
}
function markerName(folder) {
  return path.join(folder, '.automark-folder')
}
async function verifyFolder(link) {
  const folder = link.folder
  try {
    if (!local(folder) || !(await lstat(folder)).isDirectory() || !samePath(await realpath(folder), folder))
      fail()
    const marker = markerName(folder)
    if (
      !(await isPlainFile(marker)) ||
      (await lstat(marker)).size !== 36 ||
      (await readFile(marker, 'utf8')) !== link.marker
    )
      fail()
  } catch {
    fail('The selected backup folder is missing or has changed. Reconnect it or choose a new folder.')
  }
}
// A detached or edited file remains the user's property. Check its identity
// before and after hashing, including the case of a drive being remounted.
async function matches(link, entry) {
  const file = path.join(link.folder, entry.name)
  await verifyFolder(link)
  const before = await lstat(file)
  if (before.size !== entry.size || !(await isPlainFile(file)) || (await shaFile(file)) !== entry.sum)
    return false
  await verifyFolder(link)
  const after = await lstat(file)
  return (
    after.isFile() &&
    ['dev', 'ino', 'nlink', 'size', 'ctimeMs', 'mtimeMs'].every((key) => before[key] === after[key]) &&
    after.nlink === 1
  )
}
async function retire(link, older) {
  let extra = false
  for (const entry of older) {
    const file = path.join(link.folder, entry.name)
    try {
      if (!(await matches(link, entry))) {
        extra = true
        continue
      }
      await unlink(file)
    } catch (e) {
      if (e.code !== 'ENOENT') extra = true
    }
  }
  return extra
}
function revisionStamp(time) {
  return new Date(time).toISOString().slice(0, 19).replaceAll('-', '').replaceAll(':', '').replace('T', '-')
}
const required = (name) => (name.endsWith('.amsecure') ? limit + headerSize : limit)

function workspace(profile) {
  const menu = path.join(profile, 'workstation.json')
  const prefs = settings(profile)
  const startupSoftware = prefs.software
  const location = (id) => path.join(profile, 'copies-' + plainId(id) + '.json')
  const state = async (id) => {
    const filepath = location(id)
    let link
    try {
      const st = await lstat(filepath)
      if (!st.isFile() || st.size > 65536) fail()
      link = JSON.parse(await readFile(filepath, 'utf8'))
    } catch (e) {
      if (e.code === 'ENOENT') return null
      fail('The folder link is unreadable. Choose a new folder in Portable copies.')
    }
    if (
      !link ||
      link.version !== 1 ||
      typeof link.binding !== 'string' ||
      !uuid.test(link.binding) ||
      typeof link.marker !== 'string' ||
      !uuid.test(link.marker) ||
      !local(link.folder) ||
      path.basename(link.folder) !== 'AutoMark-' + link.binding ||
      !validControls(link.minutes, link.keep) ||
      !(
        link.check === null ||
        (typeof link.check === 'string' && validCheck(Buffer.from(link.check, 'base64')))
      ) ||
      !Array.isArray(link.entries) ||
      link.entries.length > link.keep ||
      !link.entries.every((record) => plainRecord(record, link.check !== null))
    )
      fail('The folder link has changed. Choose a new folder in Portable copies.')
    return link
  }
  const binding = async (id, token) => {
    const link = await state(id)
    if (!link || link.binding !== token) fail('That folder is no longer selected.')
    return link
  }
  const busy = new Set()
  function reserve(id) {
    const key = plainId(id)
    if (busy.has(key)) fail('Wait for the current backup to finish.')
    busy.add(key)
    return () => busy.delete(key)
  }
  return {
    prefs,
    startupSoftware,
    async preference(update) {
      if (!update || typeof update.software !== 'boolean' || typeof update.remember !== 'boolean') fail()
      const next = {
        software: update.software,
        remember: update.remember,
        last: update.remember ? prefs.last : null,
      }
      await writeSettings(menu, next)
      Object.assign(prefs, next)
    },
    defaultName(name) {
      validSave(name)
      return prefs.remember && prefs.last ? path.join(prefs.last, name) : name
    },
    async remember(file) {
      if (!prefs.remember || !local(file)) return
      prefs.last = path.dirname(file)
      await writeSettings(menu, prefs)
    },
    async folder(id) {
      return publicLink(await state(id))
    },
    async check(id, token) {
      const release = reserve(id)
      try {
        const link = await binding(id, token)
        try {
          const latest = link.entries[0]
          if (!latest || !(await matches(link, latest))) fail()
        } catch {
          fail('Could not verify the latest file. Check the drive and make a fresh backup.')
        }
      } finally {
        release()
      }
    },
    async choose(id, minutes, keep, check, select) {
      if (!validControls(minutes, keep) || !validCheck(check)) fail()
      const release = reserve(id)
      try {
        const parent = await select()
        if (!parent) return null
        if (!local(parent) || !(await lstat(parent)).isDirectory())
          fail('Choose a local folder or removable drive.')
        const root = await realpath(parent)
        if (!local(root) || !samePath(root, parent)) fail('Select the backup folder directly.')
        const binding = randomUUID()
        const folder = path.join(root, 'AutoMark-' + binding)
        if (process.platform === 'win32' && folder.length > 175) fail('Choose a shorter backup location.')
        const link = {
          version: 1,
          binding,
          folder,
          marker: randomUUID(),
          minutes,
          keep,
          entries: [],
          check: check && Buffer.from(check).toString('base64'),
        }
        await mkdir(folder, { mode: 0o700 })
        await writeFile(markerName(folder), link.marker, { flag: 'wx', mode: 0o600, flush: true })
        await verifyFolder(link)
        await writeSettings(location(id), link)
        return publicLink(link)
      } finally {
        release()
      }
    },
    async disconnect(id, token) {
      const release = reserve(id)
      try {
        await binding(id, token)
        await unlink(location(id))
      } finally {
        release()
      }
    },
    async automatic(id, token, revision, size) {
      const release = reserve(id)
      try {
        const link = await binding(id, token)
        if (typeof revision !== 'string' || !iso.test(revision) || !Number.isFinite(Date.parse(revision)))
          fail()
        const suffix = link.check ? '.amsecure' : '.amproj'
        if (!Number.isSafeInteger(size) || size < (link.check ? 65 : 22) || size > required(suffix)) fail()
        await verifyFolder(link)
        const free = await space(link.folder)
        if (free !== null && free < size + mib)
          fail('The backup drive has too little free space. Existing copies were kept.')
        const name = 'AutoMark-' + revisionStamp(Date.now()) + '-' + randomUUID() + suffix
        const file = path.join(link.folder, name)
        return {
          file,
          release,
          async validate(prefix) {
            if (
              link.check ? !wrapped(prefix, 1, size) : ![80, 75, 3, 4].every((byte, i) => byte === prefix[i])
            )
              fail('The backup format does not match the folder settings.')
            await verifyFolder(link)
          },
          async commit(sum) {
            const entries = [{ name, time: Date.now(), revision, size, sum }, ...link.entries]
            link.entries = entries.slice(0, link.keep)
            // Always publish and read back the new backup before pruning older
            // records. Never enumerate the user's files to decide what to remove.
            await verifyFolder(link)
            await writeSettings(location(id), link)
            if (await retire(link, entries.slice(link.keep))) {
              link.extra = true
              await writeSettings(location(id), link)
            }
            return publicLink(link)
          },
        }
      } catch (e) {
        release()
        throw e
      }
    },
  }
}

module.exports = {
  validSave,
  wrapped,
  launchPath,
  workspace,
  space,
  shaFile,
  local,
  safeError,
  fail,
  chunkSize,
  limit,
  headerSize,
}
