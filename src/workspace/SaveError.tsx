import { NoticeBox, useDesk } from '../ui/common'

export function SaveError() {
  const { saveFailed, retrySave } = useDesk()
  if (!saveFailed) return null
  return (
    <div role="alert">
      <NoticeBox
        type="warn"
        action={
          <button className="btn small" onClick={retrySave}>
            Retry save
          </button>
        }
      >
        Recent changes are only in memory. Retry saving or export a project backup before closing.
      </NoticeBox>
    </div>
  )
}
