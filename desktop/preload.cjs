'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  version: '2.2.2',
  save: (name, bytes) => transfer('save', [name], bytes),
  verify: (settings) => ipcRenderer.invoke('desktop:verify', settings),
  deliver: (settings, item) => ipcRenderer.invoke('desktop:deliver', settings, item),
  readLine: async (model, pixels) => {
    // Bound the IPC payload before passing it on to the main process.
    if (
      (model !== 'classic' && model !== 'enhanced') ||
      !(pixels instanceof Float32Array) ||
      pixels.length !== 3 * (model === 'classic' ? 384 : 48) * 384 ||
      pixels.buffer.byteLength !== pixels.byteLength
    )
      throw new Error('Invalid handwriting input.')
    return ipcRenderer.invoke('desktop:readLine', model, pixels)
  },
  stopReader: () => ipcRenderer.invoke('desktop:stopReader'),
})

async function call(operation, ...args) {
  const result = await ipcRenderer.invoke('desktop:vault-' + operation, ...args)
  if (!result?.ok) throw new Error(result?.error || 'Could not complete the file operation.')
  return result.value
}
// Avoid the size limit for individual Chromium IPC messages. Don't pass
// subarray views that carry the full backing buffer across the bridge.
const block = 4 * 1024 * 1024
async function transfer(type, args, bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error('Unsupported file contents.')
  const token = await call(type, ...args, bytes.length)
  if (!token) return false
  try {
    for (let i = 0; i < bytes.length; i += block) await call('append', token, bytes.slice(i, i + block))
    return await call('finish', token)
  } catch (e) {
    await call('cancel', token).catch(() => {})
    throw e
  }
}

contextBridge.exposeInMainWorld('vault', {
  info: () => call('info'),
  preferences: (settings) => call('preferences', settings),
  setZoom: (percent) => call('zoom', percent),
  folder: (id) => call('folder', id),
  check: (id, binding) => call('check', id, binding),
  choose: (id, minutes, keep, check) => call('choose', id, minutes, keep, check),
  disconnect: (id, binding) => call('disconnect', id, binding),
  copy: (id, binding, revision, bytes) => transfer('backup', [id, binding, revision], bytes),
  pending: () => call('pending'),
  dismiss: (token) => call('dismiss', token),
  read: async (token) => {
    let left = await call('start', token)
    const parts = []
    while (left > 0) {
      const part = await call('read', token)
      if (!part?.length || part.length > left) throw new Error('The incoming file changed. Please try again.')
      parts.push(part)
      left -= part.length
    }
    return parts
  },
  onLaunch: (handler) => {
    if (typeof handler !== 'function') throw new Error('A launch handler is required.')
    const listen = () => handler()
    ipcRenderer.on('vault-open', listen)
    return () => ipcRenderer.removeListener('vault-open', listen)
  },
})
