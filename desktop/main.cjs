'use strict'
const { app, protocol, session, BrowserWindow, dialog, ipcMain, Menu } = require('electron')
const { readFile } = require('node:fs/promises')
const path = require('node:path')
const { workstation } = require('./workstation.cjs')
const { smtp } = require('./mail.cjs')
const { readLine, stopReader } = require('./native-reader.cjs')

const origin = 'amark://local/'
const root = path.join(__dirname, '..', 'dist')
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'application/javascript',
  mjs: 'application/javascript',
  css: 'text/css',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  wasm: 'application/wasm',
  pdf: 'application/pdf',
  csv: 'text/csv',
}
const csp =
  "default-src 'self'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'amark',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])
app.setName('AutoMark Community')
if (!process.argv.some((arg) => arg.startsWith('--user-data-dir'))) {
  app.setPath('userData', path.join(app.getPath('appData'), 'AutoMark Community'))
}
app.setAppUserModelId('org.automark.community')
app.commandLine.appendSwitch('disable-background-networking')
let win
const startup = async () => {
  protocol.handle('amark', async ({ url }) => {
    if (!url.startsWith(origin)) return new Response(null, { status: 403 })
    try {
      const rel = decodeURIComponent(new URL(url).pathname).slice(1) || 'index.html'
      const file = path.resolve(root, rel)
      if (!file.startsWith(root + path.sep) || rel.includes(':') || rel.includes('\\'))
        return new Response(null, { status: 403 })
      const type = mime[path.extname(file).slice(1)] || 'application/octet-stream'
      return new Response(await readFile(file), {
        headers: {
          'Content-Type': type,
          'Content-Security-Policy': csp,
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_w, _p, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: /^(https?|wss?|file|ftp):/i.test(url) })
  )
  ses.on('will-download', (event) => event.preventDefault())
  Menu.setApplicationMenu(null)
  win = new BrowserWindow({
    title: 'AutoMark Community',
    backgroundColor: '#F4F6F7',
    width: 1440,
    height: 950,
    minWidth: 1000,
    minHeight: 670,
    show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('render-process-gone', stopReader)
  win.webContents.once('destroyed', stopReader)
  app.once('before-quit', stopReader)
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || (!key.control && !key.meta)) return
    if (key.key === 'r' || key.key === 'R') {
      event.preventDefault()
      return
    }
    if (key.key === '+' || key.key === '=' || key.key === '-' || key.key === '0') {
      event.preventDefault()
      const current = win.webContents.getZoomFactor()
      win.webContents.setZoomFactor(
        key.key === '0' ? 1 : Math.max(0.7, Math.min(1.6, current + (key.key === '-' ? -0.1 : 0.1)))
      )
    }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.on('will-prevent-unload', (event) => {
    const action = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Keep working', 'Close anyway'],
      defaultId: 0,
      cancelId: 0,
      message: 'AutoMark still has unsaved changes or a task in progress.',
      detail: 'Closing now could lose recent work.',
    })
    if (action === 1) event.preventDefault()
  })
  await win.loadURL(origin)
}
function handle(name, handler) {
  ipcMain.handle('desktop:' + name, async (evt, ...args) => {
    if (
      !win ||
      evt.sender !== win.webContents ||
      evt.senderFrame !== win.webContents.mainFrame ||
      !evt.senderFrame.url.startsWith(origin)
    )
      throw new Error('Invalid request.')
    return handler(...args)
  })
}
const station = workstation({ app, dialog, handle, getWindow: () => win })
handle('verify', (settings) => smtp(settings))
handle('deliver', (settings, item) => smtp(settings, item))
handle('readLine', readLine)
handle('stopReader', stopReader)
if (app.requestSingleInstanceLock({ launch: station.launch })) {
  app.on('second-instance', (_event, argv, _cwd, data) => {
    station.next(argv, data)
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  app
    .whenReady()
    .then(startup)
    .catch((err) => {
      dialog.showErrorBox('Unable to open AutoMark', err.message)
      app.quit()
    })
  app.on('window-all-closed', () => void station.stop().finally(() => app.quit()))
} else app.quit()
