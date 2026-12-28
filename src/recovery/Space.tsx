import { useEffect, useState } from 'react'
import { NoticeBox, useDesk } from '../ui/common'

export const readableBytes = (amount: number) => {
  const mib = amount / 1048576
  return mib >= 1024
    ? (mib / 1024).toFixed(1) + ' GiB'
    : mib < 1
      ? Math.ceil(mib * 1024) + ' KiB'
      : Math.round(mib).toLocaleString('en-GB') + ' MiB'
}
export type FreeSpace = { drive?: number; storage?: number; low: boolean }
export async function checkSpace(): Promise<FreeSpace> {
  const [system, estimate] = await Promise.all([
    window.vault?.info().catch(() => null),
    navigator.storage?.estimate?.().catch(() => undefined),
  ])
  const drive = system?.available ?? undefined
  const storage =
    estimate?.quota && estimate?.usage != null ? Math.max(0, estimate.quota - estimate.usage) : undefined
  return {
    drive,
    storage,
    low: (drive != null && drive < 512 * 1048576) || (storage != null && storage < 128 * 1048576),
  }
}
export function useSpace() {
  const [space, update] = useState<FreeSpace>()
  useEffect(() => {
    let alive = true,
      checking = false
    function inspect() {
      if (checking || !alive) return
      checking = true
      void checkSpace()
        .then((v) => {
          if (alive) update(v)
        })
        .catch(() => {})
        .finally(() => {
          checking = false
        })
    }
    inspect()
    const timer = window.setInterval(inspect, 60_000)
    window.addEventListener('focus', inspect)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('focus', inspect)
    }
  }, [])
  return space
}
export function LibrarySpaceWarning() {
  const { go, nav } = useDesk()
  const space = useSpace()
  if (!space?.low) return null
  const onDrive = space.drive != null && space.drive < 512 * 1048576
  return (
    <div role="alert">
      <NoticeBox
        type="warn"
        action={
          nav.page === 'recovery' ? undefined : (
            <button className="link" onClick={() => go('recovery', undefined, 'portable')}>
              Back up privately
            </button>
          )
        }
      >
        Low storage.{' '}
        {onDrive
          ? readableBytes(space.drive!) + ' free on the library drive.'
          : 'About ' + readableBytes(space.storage!) + ' of estimated app storage left.'}{' '}
        Save a portable copy to another drive before importing more scans.
      </NoticeBox>
    </div>
  )
}
