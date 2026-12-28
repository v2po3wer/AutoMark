import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { LoaderCircle, LockKeyhole } from 'lucide-react'
import { Modal, NoticeBox } from '../ui/common'
import { passwordError, sessionKey } from './secure'

export function Passphrase({
  title,
  confirm,
  submit,
  children,
  onClose,
  onSubmit,
  secure = true,
  disabled = false,
}: {
  title: string
  confirm?: boolean
  submit: string
  children: ReactNode
  onClose: () => void
  onSubmit: (key?: CryptoKey) => Promise<boolean | void>
  secure?: boolean
  disabled?: boolean
}) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, toggle] = useState(false)
  useEffect(() => {
    if (!secure) {
      setPassword('')
      setRepeat('')
      toggle(false)
    }
    setError('')
  }, [secure])
  async function apply(e: FormEvent) {
    e.preventDefault()
    if (busy || disabled) return
    setError('')
    if (secure) {
      const problem = passwordError(password)
      if (problem) return setError(problem)
      if (confirm && repeat !== password)
        return setError('The passphrases do not match. Type the same passphrase twice.')
    }
    setBusy(true)
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    try {
      const key = secure ? await sessionKey(password) : undefined
      setPassword('')
      setRepeat('')
      toggle(false)
      if ((await onSubmit(key)) !== false) onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish this operation.')
    } finally {
      setBusy(false)
      window.removeEventListener('beforeunload', guard)
    }
  }
  return (
    <Modal title={title} onClose={busy ? undefined : onClose} width={525}>
      <form className="stack vault-dialog" onSubmit={apply} autoComplete="off">
        <fieldset className="stack tight" disabled={busy}>
          {children}
          {secure && (
            <>
              <label className="field">
                <span>{confirm ? 'New passphrase' : 'Passphrase'}</span>
                <input
                  autoFocus
                  value={password}
                  type={show ? 'text' : 'password'}
                  className="input"
                  autoComplete="new-password"
                  maxLength={512}
                  onChange={(e) => setPassword(e.target.value)}
                  spellCheck={false}
                  autoCapitalize="none"
                />
              </label>
              {confirm && (
                <label className="field">
                  <span>Repeat passphrase</span>
                  <input
                    type={show ? 'text' : 'password'}
                    value={repeat}
                    className="input"
                    autoComplete="new-password"
                    maxLength={512}
                    onChange={(e) => setRepeat(e.target.value)}
                    spellCheck={false}
                    autoCapitalize="none"
                  />
                </label>
              )}
              <label className="check">
                <input type="checkbox" checked={show} onChange={(e) => toggle(e.target.checked)} />
                Show passphrase
              </label>
              {confirm && (
                <small>
                  Use at least 12 characters. Store the passphrase separately. If you lose it, AutoMark cannot
                  recover the contents.
                </small>
              )}
            </>
          )}
        </fieldset>
        {!!error && (
          <div role="alert">
            <NoticeBox type="warn">{error}</NoticeBox>
          </div>
        )}
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy || disabled}>
            {busy ? (
              <>
                <LoaderCircle className="spin" />
                Working…
              </>
            ) : (
              <>
                {secure && <LockKeyhole />}
                {submit}
              </>
            )}
          </button>
          <button className="btn" type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}
