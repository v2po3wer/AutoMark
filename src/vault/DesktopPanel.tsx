import { useEffect, useState } from 'react'
import { FileDown, MonitorCog, RefreshCw } from 'lucide-react'
import { NoticeBox, useDesk } from '../ui/common'
import type { Diagnostics, Preferences } from './bridge'
import './vault.css'

function storageLabel(bytes: number | null) {
  if (bytes === null) return 'Unavailable'
  const mib = bytes / (1024 * 1024)
  return mib < 1024 ? Math.round(mib) + ' MiB' : (mib / 1024).toFixed(1) + ' GiB'
}

export function diagnostics(info: Diagnostics) {
  return [
    ['Application', 'AutoMark ' + info.version],
    ['System', info.platform],
    ['Runtime', info.engine],
    ['Processors', String(info.processors)],
    ['Memory', storageLabel(info.memory)],
    ['Free on library drive', storageLabel(info.available)],
    ['Graphics preference', info.softwareActive ? 'Software' : 'Automatic'],
    ['Compositing', info.gpu.replaceAll('_', ' ')],
    ['Graphics interruptions', String(info.gpuRestarts)],
  ]
}

export function DesktopPanel() {
  const { save, notify } = useDesk()
  const [info, setInfo] = useState<Diagnostics>()
  const [error, failed] = useState(false)
  const [busy, pending] = useState(false)
  async function load(settings?: Preferences) {
    const api = window.vault
    if (!api) return
    failed(false)
    pending(true)
    try {
      setInfo(await (settings ? api.preferences(settings) : api.info()))
    } catch {
      failed(true)
    } finally {
      pending(false)
    }
  }
  async function exportReport(info: Diagnostics) {
    pending(true)
    try {
      const lines = diagnostics(info)
        .map((row) => row.join('  '))
        .join('\r\n')
      await save('AutoMark-diagnostics.txt', new TextEncoder().encode(lines))
    } catch {
      notify('Could not save the diagnostics. Check the destination and try again.', 'error')
    } finally {
      pending(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  if (!window.vault)
    return (
      <NoticeBox>Graphics, save location and system diagnostics are available in the desktop app.</NoticeBox>
    )
  return (
    <section className="card vault-card">
      <div className="card-top wrap">
        <h2 className="row gap8">
          <MonitorCog size={18} className="accent" />
          This computer
        </h2>
        <div className="actions">
          <button className="btn small" onClick={() => void load()} disabled={busy}>
            <RefreshCw />
            Refresh
          </button>
          <button
            className="btn small"
            disabled={!info || busy}
            onClick={() => {
              if (info) void exportReport(info)
            }}
          >
            <FileDown />
            Save diagnostics
          </button>
        </div>
      </div>
      <div className="stack padded">
        {error && (
          <div role="alert">
            <NoticeBox type="warn">
              Unable to read or save these settings. Check this account can write to its profile and refresh.
            </NoticeBox>
          </div>
        )}
        {info && (
          <>
            <div className="stack tight">
              <label className="check">
                <input
                  type="checkbox"
                  checked={info.remember}
                  disabled={busy}
                  onChange={(e) => void load({ software: info.software, remember: e.target.checked })}
                />
                Remember the last export folder on this computer
              </label>
              <small>
                Use the last local save location as the starting point for the next export. Turning this off
                clears the saved location.
              </small>
              <label className="check">
                <input
                  type="checkbox"
                  checked={info.software}
                  disabled={busy}
                  onChange={(e) => void load({ remember: info.remember, software: e.target.checked })}
                />
                Use software rendering instead of automatic graphics acceleration
              </label>
              <small>
                Try this if the window flickers, turns black or freezes. Name recognition still uses the CPU.
              </small>
            </div>
            {info.softwareActive !== info.software && (
              <NoticeBox>
                Save your work, quit AutoMark and reopen it to apply the graphics preference.
              </NoticeBox>
            )}
            {info.available !== null && info.available < 512 * 1024 * 1024 && (
              <NoticeBox type="warn">
                Space is low on the library drive. Export to a separate drive and free up space before
                importing more scans.
              </NoticeBox>
            )}
            <dl className="vault-diagnostics">
              {diagnostics(info).map(([title, value]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <small>
              The text file contains only the details above. It excludes project data, device identifiers,
              folder names and credentials.
            </small>
          </>
        )}
      </div>
    </section>
  )
}
