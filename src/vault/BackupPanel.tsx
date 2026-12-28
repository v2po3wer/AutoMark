import { useState, useSyncExternalStore } from 'react'
import {
  Archive,
  CheckCircle2,
  FileCheck2,
  FolderOpen,
  HardDrive,
  LockKeyhole,
  ShieldCheck,
} from 'lucide-react'
import { dateText, inputFile, NoticeBox, useDesk } from '../ui/common'
import { requestOpen } from './VaultHost'
import { intervals, retentions } from './bridge'
import { Passphrase } from './Passphrase'
import { packCopy } from './jobs'
import { sessionFor, type BackupSession } from './session'
import './vault.css'

function encryptedName() {
  return 'AutoMark-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.amsecure'
}

function FolderPanel({ service }: { service: BackupSession }) {
  const status = useSyncExternalStore(service.subscribe, service.snapshot)
  const { project, saveFailed } = useDesk()
  const { folder, locked, task, error, next, checkWarning, checkedAt } = status
  const [minutes, changeMinutes] = useState(10)
  const [keep, changeRetention] = useState(5)
  const [mode, chooseMode] = useState<'encrypted' | 'plain'>('encrypted')
  const [acknowledged, acknowledge] = useState(false)
  const [dialog, show] = useState<'setup' | 'disconnect' | 'unlock'>()
  const secure = mode === 'encrypted'
  const busy = !!task
  const current = folder?.revision === project.updated
  const saving = status.savedRevision !== project.updated
  const label = busy
    ? task
    : !folder
      ? 'Off'
      : locked
        ? 'Locked'
        : error
          ? 'Paused'
          : checkWarning
            ? 'Check file'
            : current
              ? 'Changes backed up'
              : 'Changes waiting'
  function setup() {
    changeMinutes(folder?.minutes || 10)
    changeRetention(folder?.keep || 5)
    chooseMode(folder && !folder.check ? 'plain' : 'encrypted')
    acknowledge(false)
    show('setup')
  }
  return (
    <section className="card vault-card">
      <div className="card-top wrap">
        <h2 className="row gap8">
          <HardDrive size={18} className="accent" />
          Automatic folder backups
        </h2>
        <span
          role="status"
          className={'pill ' + (locked || error || checkWarning ? 'pending' : !folder ? 'neutral' : '')}
        >
          {label}
        </span>
      </div>
      <div className="stack padded">
        {folder ? (
          <>
            <div className="stack tight">
              <div>
                <b className="vault-location">{folder.label}</b>
                <p>
                  {folder.check ? 'Encrypted' : 'Unencrypted'} · {folder.count} of {folder.keep} managed
                  copies ·{' '}
                  {folder.minutes === 1 ? 'Check every minute' : 'Check every ' + folder.minutes + ' minutes'}
                </p>
              </div>
              <p>
                Last verified write{' '}
                {folder.last ? dateText(new Date(folder.last).toISOString(), true) : 'pending'}.
                {next && !error
                  ? ' Next copy due at ' + new Date(next).toLocaleTimeString('en-GB') + '.'
                  : ''}
              </p>
              {checkedAt && (
                <p role="status" className="accent">
                  Latest file matched the saved checksum at {new Date(checkedAt).toLocaleTimeString('en-GB')}.
                </p>
              )}
              {checkWarning && (
                <div role="alert">
                  <NoticeBox type="warn">{checkWarning}</NoticeBox>
                </div>
              )}
              {locked && (
                <NoticeBox type="warn">
                  Unlock this folder with its original passphrase each time you open the project. Automatic
                  copies are paused until you unlock it.
                </NoticeBox>
              )}
              {folder.extra && (
                <NoticeBox type="warn">
                  Some old files were left in the folder. AutoMark removes only unchanged files that it
                  created and can verify.
                </NoticeBox>
              )}
              {!folder.check && (
                <NoticeBox type="warn">
                  These project copies include unencrypted candidate details, answers and any saved scans.
                  Keep the folder private.
                </NoticeBox>
              )}
            </div>
            <div className="actions">
              {locked ? (
                <button className="btn primary" disabled={busy} onClick={() => show('unlock')}>
                  <LockKeyhole />
                  Unlock folder
                </button>
              ) : (
                <button
                  className="btn primary"
                  disabled={busy || saveFailed || saving}
                  onClick={() => void service.now()}
                >
                  <Archive />
                  Back up now
                </button>
              )}
              {folder.check && !locked && (
                <button className="btn" disabled={busy} onClick={() => service.lock()}>
                  Lock folder
                </button>
              )}
              {folder.count > 0 && (
                <button className="btn" disabled={busy} onClick={() => void service.check()}>
                  <FileCheck2 />
                  Check latest file
                </button>
              )}
              <button className="btn" disabled={busy} onClick={setup}>
                Change setup
              </button>
              <button className="btn quiet" disabled={busy} onClick={() => show('disconnect')}>
                Disconnect
              </button>
            </div>
            <small>
              AutoMark backs up saved changes while this project is open. Use Back up now and wait for
              verification before closing or disconnecting the drive. Backups use UTC dates in filenames.
            </small>
          </>
        ) : (
          <>
            <p>
              Keep additional copies of this project in a private folder. Choose a separate drive if you need
              protection against device failure. AutoMark creates a dedicated subfolder.
            </p>
            <div>
              <button className="btn" disabled={busy || saveFailed || saving} onClick={setup}>
                <FolderOpen />
                Set up automatic backups
              </button>
            </div>
          </>
        )}
        {error && (
          <div role="alert">
            <NoticeBox type="warn">
              {error} {folder ? 'Check the drive and choose Back up now to retry.' : ''}
            </NoticeBox>
          </div>
        )}
        {saveFailed && (
          <NoticeBox type="warn">
            Local saving failed. Use a manual export above to protect your current work.
          </NoticeBox>
        )}
        {saving && !saveFailed && !busy && <small>Waiting for local changes to finish saving.</small>}
      </div>
      {dialog === 'setup' && (
        <Passphrase
          title="Set up automatic backups"
          submit="Choose folder"
          onClose={() => show(undefined)}
          secure={secure}
          confirm
          disabled={!secure && !acknowledged}
          onSubmit={async (key) => service.choose(minutes, keep, key)}
        >
          <p>
            After you choose a folder, AutoMark will make the first copy and check for saved changes while
            this project is open.
          </p>
          {!!folder && (
            <NoticeBox type="warn">
              This starts a new backup folder. Existing copies stay where they are. Remember any passphrase
              you used for them.
            </NoticeBox>
          )}
          <div className="two">
            <label className="field">
              <span>Interval</span>
              <select
                className="input"
                value={minutes}
                onChange={(e) => changeMinutes(Number(e.target.value))}
              >
                {intervals.map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'minute' : 'minutes'}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Keep latest</span>
              <select
                className="input"
                value={keep}
                onChange={(e) => changeRetention(Number(e.target.value))}
              >
                {retentions.map((n) => (
                  <option key={n} value={n}>
                    {n} copies
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>
            After verifying a new copy, AutoMark removes its oldest unchanged backup above your limit. Move
            any copies you want to keep to a separate folder.
          </small>
          <label className="field">
            <span>Protection</span>
            <select
              className="input"
              value={mode}
              onChange={(e) => {
                chooseMode(e.target.value === 'plain' ? 'plain' : 'encrypted')
                acknowledge(false)
              }}
            >
              <option value="encrypted">Encrypted with a passphrase</option>
              <option value="plain">Unencrypted project files</option>
            </select>
          </label>
          {secure ? (
            <small>
              Unlock the folder with the same passphrase whenever you reopen this project. AutoMark never
              saves your passphrase.
            </small>
          ) : (
            <label className="check">
              <input type="checkbox" checked={acknowledged} onChange={(e) => acknowledge(e.target.checked)} />
              I understand these files may contain private unencrypted data and will keep them in an approved
              folder.
            </label>
          )}
        </Passphrase>
      )}
      {dialog === 'unlock' && (
        <Passphrase
          title="Unlock automatic backups"
          submit="Unlock"
          onClose={() => show(undefined)}
          onSubmit={async (key) => {
            if (key) await service.unlock(key)
          }}
        >
          <p>
            Enter the passphrase chosen for this folder. It will unlock automatic copies until you close this
            project or lock the folder.
          </p>
        </Passphrase>
      )}
      {dialog === 'disconnect' && (
        <Passphrase
          title="Disconnect backup folder?"
          submit="Disconnect"
          secure={false}
          onClose={() => show(undefined)}
          onSubmit={() => service.disconnect()}
        >
          <p>
            AutoMark will stop saving copies to this folder. Existing files will remain intact. Starting
            automatic backups again creates a new folder.
          </p>
        </Passphrase>
      )}
    </section>
  )
}

export function BackupPanel() {
  const { project, current, save, exportProject } = useDesk()
  const session = sessionFor(project.id)
  const [encrypt, show] = useState(false)
  const [verified, checked] = useState('')
  async function pick(verify: boolean) {
    const [file] = await inputFile('.amsecure,.amproj,.zip')
    if (!file) return
    checked('')
    requestOpen(
      file,
      verify
        ? (p) =>
            checked(
              'Verified ' +
                p.name +
                ' · ' +
                p.scripts.length +
                ' scripts · ' +
                p.scripts.filter((s) => s.image).length +
                ' scans · saved ' +
                dateText(p.updated, true) +
                '. Your library has not changed.'
            )
        : undefined,
      verify
    )
  }
  return (
    <div className="stack vault-section">
      <section className="card vault-card">
        <div className="card-top">
          <h2 className="row gap8">
            <ShieldCheck size={18} className="accent" />
            Portable project copies
          </h2>
        </div>
        <div className="stack padded">
          <p>
            Save a copy of the current project, including your settings, marks, follow-on rounds and scans.
            This keeps the project separate from your local recovery points.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => show(true)}>
              <LockKeyhole />
              Save encrypted copy
            </button>
            <button className="btn" onClick={exportProject}>
              Export unencrypted copy
            </button>
            <button className="btn" onClick={() => void pick(false)}>
              <FolderOpen />
              Open a copy
            </button>
            <button className="btn" onClick={() => void pick(true)}>
              <FileCheck2 />
              Verify backup
            </button>
          </div>
          <small>
            Encrypted .amsecure files require a passphrase. The local library, ordinary .amproj files and any
            extracted reports remain unencrypted. Only open files from trusted sources.
          </small>
          {verified && (
            <div role="status" className="row gap8 accent">
              <CheckCircle2 size={17} />
              {verified}
            </div>
          )}
        </div>
      </section>
      {session ? (
        <FolderPanel service={session} />
      ) : (
        <NoticeBox>
          Automatic folder backups are available in the desktop application. You can save encrypted copies
          here.
        </NoticeBox>
      )}
      {encrypt && (
        <Passphrase
          title="Save encrypted copy"
          submit="Save encrypted copy"
          confirm
          onClose={() => show(false)}
          onSubmit={async (key) => {
            if (!key) throw new Error('Choose a passphrase.')
            return save(encryptedName(), await packCopy(current(), key))
          }}
        >
          <p>
            Protect this copy with a unique passphrase. You will need it to verify or open the file. Remember
            to save a fresh copy after making changes.
          </p>
        </Passphrase>
      )}
    </div>
  )
}
