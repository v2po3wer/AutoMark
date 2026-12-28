import { useMemo, useState } from 'react'
import { Download, Redo2, Search, Undo2 } from 'lucide-react'
import { csv } from '../core/io'
import { dateText, Modal, useDesk } from '../ui/common'
import type { Direction } from './history'
import './activity.css'

export function Activity({ close }: { close: () => void }) {
  const { project, history: session, restore, run, save, go } = useDesk()
  const [query, filter] = useState('')
  const [limit, expand] = useState(75)
  const [confirm, ask] = useState<Direction>()
  const rows = useMemo(() => {
    const q = query.toLowerCase().trim()
    const rows = [...project.log].reverse()
    return !q ? rows : rows.filter((r) => r.message.toLowerCase().includes(q) || r.at.startsWith(q))
  }, [project.log, query])
  const action = confirm && session.peek(confirm)
  const change = confirm === 'undo' ? 'Undo' : 'Redo'
  function exportRows() {
    void run('Preparing activity log', async () =>
      save(
        'Project activity.csv',
        csv([['Time (UTC)', 'Action'], ...rows.map((row) => [row.at, row.message])])
      )
    )
  }
  return (
    <>
      <Modal
        title="Project activity"
        onClose={close}
        width={730}
        actions={
          <div className="split activity-footer">
            <small>Keep this log private. It can contain pupil details.</small>
            <button className="btn" disabled={!rows.length} onClick={exportRows}>
              <Download /> Export CSV ({rows.length})
            </button>
          </div>
        }
      >
        <div className="stack activity-content">
          <div className="history-controls">
            {(['undo', 'redo'] as const).map((direction) => {
              const entry = session.peek(direction)
              return (
                <button key={direction} disabled={!entry} title={entry?.label} onClick={() => ask(direction)}>
                  {direction === 'undo' ? <Undo2 size={17} /> : <Redo2 size={17} />}
                  <span className="grow">
                    <b>{direction === 'undo' ? 'Undo last edit' : 'Redo edit'}</b>
                    <small className="truncate">{entry?.label || 'No edit available'}</small>
                  </span>
                </button>
              )
            })}
          </div>
          <small>
            Undo covers up to 20 recent edits. Closing a project, issuing sheets, changing register codes,
            checking results, follow-on rounds and mail decisions can end that history. Earlier edits stay in
            the log.{' '}
            <button
              className="link"
              onClick={() => {
                close()
                go('recovery')
              }}
            >
              View recovery points
            </button>
          </small>
          <label className="history-find">
            <Search size={16} />
            <input
              type="search"
              aria-label="Filter project activity"
              placeholder="Find an action, file or date (YYYY-MM-DD)…"
              value={query}
              onChange={(e) => {
                filter(e.target.value)
                expand(75)
              }}
            />
          </label>
          <div className="history" key={query}>
            {rows.slice(0, limit).map((entry, i) => (
              <div key={i}>
                <span title={entry.at}>{dateText(entry.at, true)}</span>
                <b>{entry.message}</b>
              </div>
            ))}
            {!rows.length && <p>{query ? 'No matching activity.' : 'Your edits will appear here.'}</p>}
            {rows.length > limit && (
              <button className="link" onClick={() => expand((n) => n + 75)}>
                Show more ({rows.length - limit} remaining)
              </button>
            )}
          </div>
        </div>
      </Modal>
      {confirm && action && (
        <Modal
          title={change + ' this edit?'}
          onClose={() => ask(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => ask(undefined)}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  restore(confirm)
                  ask(undefined)
                  filter('')
                }}
              >
                {change} edit
              </button>
            </>
          }
        >
          <div className="stack tight">
            <b className="activity-label">{action.label}</b>
            <p>
              AutoMark will save this change and record it in the activity log. Check affected results and any
              files you previously exported.
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}
