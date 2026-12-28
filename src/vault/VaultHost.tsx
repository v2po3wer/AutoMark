import { useEffect, useRef, useState } from 'react'
import type { Project } from '../core/types'
import { NoticeBox, type Notice } from '../ui/common'
import type { Incoming } from './bridge'
import { Passphrase } from './Passphrase'
import { openCopyFile } from './jobs'
import { sessionFor, closeSession } from './session'
import './vault.css'

type OpenRequest = {
  name: string
  file?: File
  launch?: Incoming
  callback?: (project: Project) => void
  check?: boolean
}

const requests = new EventTarget()
const openEvent = 'open-copy'
/** Route a File from a trusted, user-initiated picker to the shared dialog.
 * A caller such as follow-on rounds can consume the validated project itself.
 */
export function requestOpen(file: File, onOpen?: (p: Project) => void, check = false) {
  requests.dispatchEvent(
    new CustomEvent<OpenRequest>(openEvent, { detail: { name: file.name, file, callback: onOpen, check } })
  )
}

export function VaultHost({
  project,
  blocked,
  onOpen,
  notify,
}: {
  project?: Project
  blocked: boolean
  onOpen: (p: Project) => void
  notify: Notice
}) {
  const [request, setRequest] = useState<OpenRequest>()
  const [incoming, setIncoming] = useState<Incoming>()
  const received = useRef<{ token: string; file: File } | null>(null)
  const [signal, tick] = useState(0)
  const ready = useRef(!blocked)
  ready.current = !blocked
  const session = sessionFor(project?.id)
  const notice = useRef(notify)
  notice.current = notify
  useEffect(() => {
    if (!session) return
    void session.start((...args) => notice.current(...args))
    const guard = (ev: BeforeUnloadEvent) => {
      const status = session.snapshot()
      if (status.task && status.task !== 'Checking folder settings') {
        ev.preventDefault()
        ev.returnValue = true
      }
    }
    window.addEventListener('beforeunload', guard)
    return () => {
      window.removeEventListener('beforeunload', guard)
      closeSession(session)
    }
  }, [session])
  useEffect(() => {
    if (project && !blocked) session?.saved(project)
  }, [session, project, blocked])
  useEffect(() => {
    const receive = (e: Event) => {
      const next = (e as CustomEvent<OpenRequest>).detail
      setRequest((current) => current || next)
    }
    const remove = window.vault?.onLaunch(() => tick((n) => n + 1))
    requests.addEventListener(openEvent, receive)
    return () => {
      remove?.()
      requests.removeEventListener(openEvent, receive)
    }
  }, [])
  useEffect(() => {
    if (!window.vault || request) return
    let open = true
    void window.vault
      .pending()
      .then((launch) => {
        if (open) setIncoming(launch || undefined)
      })
      .catch(() => {
        if (open) notice.current('Use Open project to select this file.', 'error')
      })
    return () => {
      open = false
    }
  }, [signal, request])
  useEffect(() => {
    if (!incoming || request || blocked) return
    // A shell launch must wait for any other modal (including a save
    // passphrase) to leave. A shell launch never replaces a picker action.
    const offer = () => {
      if (document.querySelector('dialog[open]')) return
      setRequest((existing) => existing || { name: incoming.name, launch: incoming })
    }
    if (!document.querySelector('dialog[open]')) return offer()
    const observer = new MutationObserver(offer)
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [incoming, request, blocked])

  if (!request) return null
  const { name, callback, check, launch } = request
  const secure = /\.amsecure$/i.test(name)
  const plainOpen = !callback
  async function close() {
    if (launch && window.vault) await window.vault.dismiss(launch.token).catch(() => {})
    received.current = null
    if (launch) setIncoming(undefined)
    setRequest(undefined)
  }
  return (
    <Passphrase
      title={check ? 'Verify backup' : secure ? 'Open encrypted copy' : 'Open project file'}
      submit={check ? 'Verify backup' : plainOpen ? 'Open as new copy' : 'Read project'}
      onClose={() => {
        void close()
      }}
      secure={secure}
      disabled={blocked && plainOpen}
      onSubmit={async (key) => {
        let file = request.file
        if (launch && window.vault) {
          if (received.current?.token !== launch.token) {
            const parts = await window.vault.read(launch.token)
            received.current = { token: launch.token, file: new File(parts, name) }
          }
          file = received.current.file
        }
        if (!file) throw new Error('Use Open project to select the backup.')
        if (secure && !key) throw new Error('Enter the passphrase for this backup.')
        const restored = await openCopyFile(file, key)
        if (plainOpen && !ready.current)
          throw new Error('Finish or save your current work before opening this project.')
        ;(callback || onOpen)(restored)
      }}
    >
      <div className="vault-file">
        <bdi>{name}</bdi>
      </div>
      {check ? (
        <p>This checks the project and its scans without importing it into the library.</p>
      ) : plainOpen ? (
        <p>
          Only open a file from someone you trust. A new copy will be saved in your local library. Your
          existing projects stay separate.
        </p>
      ) : (
        <p>
          This reads the file into the current task. Check the selected project before applying any changes.
        </p>
      )}
      {secure && (
        <small>
          Encryption protects the saved file. Local projects and ordinary exports are unencrypted.
        </small>
      )}
      {blocked && plainOpen && (
        <NoticeBox type="warn">
          Finish the current task or save your changes before opening another project.
        </NoticeBox>
      )}
    </Passphrase>
  )
}
