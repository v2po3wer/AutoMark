'use strict'
const os = require('node:os')
const { workspace, launchPath, space, fail } = require('./storage.cjs')
const { transfers, attach } = require('./transfers.cjs')

/** Initialise before app.ready so the saved software rendering preference
 * applies from the first window. The Windows registration passes
 * AutoMark.exe --open-project "%1". A file still needs user confirmation.
 */
function workstation({ app, dialog, handle, getWindow }) {
  const profile = app.getPath('userData')
  const disk = workspace(profile)
  const io = transfers(disk)
  if (disk.startupSoftware) app.disableHardwareAcceleration()
  let gpuRestarts = 0
  app.on('child-process-gone', (_event, details) => {
    if (details.type === 'GPU' && details.reason !== 'clean-exit') gpuRestarts++
  })
  const report = async () => {
    const { software, remember } = disk.prefs
    return {
      software,
      remember,
      softwareActive: disk.startupSoftware,
      gpuRestarts,
      gpu: app.getGPUFeatureStatus()?.gpu_compositing || 'unknown',
      available: await space(profile),
      version: app.getVersion(),
      engine: 'Electron ' + process.versions.electron + ' · Chromium ' + process.versions.chrome,
      platform: [os.type(), os.release(), process.arch].join(' '),
      memory: os.totalmem(),
      processors: os.availableParallelism(),
    }
  }
  const api = {
    info: report,
    preferences: async (settings) => {
      await disk.preference(settings)
      return report()
    },
    zoom: (percent) => {
      if (!Number.isInteger(percent) || percent < 80 || percent > 140) fail()
      getWindow().webContents.setZoomFactor(percent / 100)
    },
    folder: (id) => disk.folder(id),
    check: (id, token) => disk.check(id, token),
    choose: (id, minutes, keep, check) =>
      disk.choose(id, minutes, keep, check, async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
          title: check
            ? 'Choose a private folder for encrypted backups'
            : 'Choose a private folder for unencrypted backups',
          properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
          buttonLabel: 'Use for automatic backups',
        })
        return canceled ? null : filePaths[0]
      }),
    disconnect: (id, token) => disk.disconnect(id, token),
    save: (name, size) =>
      io.save(name, size, async (defaultPath, ext) => {
        const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
          defaultPath,
          filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
          properties: ['dontAddToRecent', 'showOverwriteConfirmation'],
        })
        return canceled ? null : filePath
      }),
    backup: io.backup,
    append: io.append,
    finish: io.finish,
    cancel: io.cancel,
    pending: io.pending,
    start: io.start,
    read: io.read,
    dismiss: io.dismiss,
  }
  for (const [name, fn] of Object.entries(api)) attach(handle, name, fn)
  const launch = launchPath(process.argv, app.isPackaged)
  io.enqueue(launch)
  return {
    launch,
    next(argv, data) {
      const file = launchPath(argv, app.isPackaged) || data?.launch
      if (io.enqueue(file)) {
        const win = getWindow()
        if (win && !win.isDestroyed()) win.webContents.send('vault-open')
      }
    },
    async stop() {
      await io.dispose()
    },
  }
}
module.exports = { workstation }
