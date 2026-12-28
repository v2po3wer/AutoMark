'use strict'
const { utilityProcess } = require('electron')
const path = require('node:path')

const unavailable = 'Native handwriting reader unavailable.'
let session
let pending
let idle
let closed = Promise.resolve()

function probability(n) {
  return Number.isFinite(n) && n >= 0 && n <= 1
}

function retire(message) {
  clearTimeout(idle)
  if (pending) {
    clearTimeout(pending.timer)
    if (message) pending.reject(new Error(message))
    else pending.resolve(null)
    pending = undefined
  }
  if (session) {
    const { child, exited } = session
    session = undefined
    // A native call cannot be interrupted safely inside the main process. Await
    // the old process's exit before opening another reader.
    closed = exited
    if (child.pid) child.kill()
  }
  return closed
}

function start() {
  const child = utilityProcess.fork(path.join(__dirname, 'native-worker.cjs'), [], {
    serviceName: 'AutoMark handwriting',
    stdio: 'ignore',
  })
  const worker = { child }
  session = worker
  worker.exited = new Promise((resolve) => {
    child.once('exit', () => {
      if (session === worker) {
        session = undefined
        retire(unavailable)
      }
      resolve()
    })
  })
  child.once('spawn', () => {
    // Stop can be requested while the process is still starting.
    if (session !== worker) child.kill()
  })
  child.on('error', () => {
    if (session === worker) retire(unavailable)
  })
  child.on('message', (result) => {
    if (session !== worker) return
    if (!pending) return retire(unavailable)
    if (result === 'ready' && !worker.ready) {
      worker.ready = true
      return send(worker)
    }
    const { text, mean, min } = result || {}
    if (
      !worker.ready ||
      typeof text !== 'string' ||
      text.length > 256 ||
      !probability(mean) ||
      !probability(min)
    )
      return retire(unavailable)
    clearTimeout(pending.timer)
    pending.resolve({ text, mean, min })
    pending = undefined
    idle = setTimeout(stopReader, 120_000)
  })
}

function send(worker) {
  try {
    worker.child.postMessage({ model: pending.model, pixels: pending.pixels })
    pending.pixels = undefined
  } catch {
    retire(unavailable)
  }
}

async function readLine(model, pixels) {
  if (pending) throw new Error('The handwriting reader is busy.')
  if (
    (model !== 'classic' && model !== 'enhanced') ||
    !(pixels instanceof Float32Array) ||
    pixels.length !== 3 * (model === 'classic' ? 384 : 48) * 384 ||
    !(pixels.buffer instanceof ArrayBuffer) ||
    pixels.buffer.byteLength !== pixels.length * 4 ||
    pixels.buffer.resizable
  )
    throw new Error('Invalid handwriting input.')
  for (let i = 0; i < pixels.length; i++) {
    if (!(pixels[i] >= -1 && pixels[i] <= 1)) throw new Error('Invalid handwriting input.')
  }
  clearTimeout(idle)
  return new Promise((resolve, reject) => {
    // Leave time for the renderer to retry with its local WebAssembly reader.
    const timer = setTimeout(
      () => retire('Native handwriting reader timed out.'),
      model === 'classic' ? 30_000 : 60_000
    )
    const request = { resolve, reject, timer, pixels, model }
    pending = request
    closed.then(() => {
      if (pending !== request) return
      try {
        if (session) send(session)
        else start()
      } catch {
        retire(unavailable)
      }
    })
  })
}

function stopReader() {
  // User cancellation is routine and should not produce an IPC exception.
  return retire()
}

module.exports = { readLine, stopReader }
