import { useState, useEffect } from 'react'
import { ArchiveRestore, ChevronRight, FileInput, ShieldCheck } from 'lucide-react'
import { dateText, Modal, SearchBox, errorText } from '../ui/common'
import { listLegacy, type Recent } from '../core/library'
import { recentMatches } from '../workspace/recent'

export function Legacy({ migrate, chooseFile }: { migrate: (id: string) => void; chooseFile: () => void }) {
  const [items, set] = useState<Recent[]>()
  const [failed, fail] = useState('')
  const [show, open] = useState(false)
  const [query, search] = useState('')
  useEffect(() => {
    let mounted = true
    void listLegacy()
      .then((rows) => {
        if (mounted) set(rows)
      })
      .catch((e) => {
        if (mounted) fail(errorText(e))
      })
    return () => {
      mounted = false
    }
  }, [])
  const rows = recentMatches(items || [], query, 'all', 'date')
  return (
    <>
      <button className="link import-previous" onClick={() => open(true)}>
        <ArchiveRestore size={16} /> Earlier projects {items?.length ? ' (' + items.length + ')' : ''}
      </button>
      {show && (
        <Modal title="Bring earlier projects into AutoMark 2.2" width={640} onClose={() => open(false)}>
          <div className="stack">
            <p>
              Choose an earlier project from this Windows account to make an independent copy in the 2.2
              library. The original stays available in the earlier application.
            </p>
            <div className="row gap8">
              <ShieldCheck size={18} className="accent" />
              <small>Changes made here stay in the new copy. Keep your original backups.</small>
            </div>
            {failed ? (
              <p role="alert">Could not read the earlier library. {failed}</p>
            ) : !items ? (
              <p>Looking for projects…</p>
            ) : !items.length ? (
              <p>
                No projects found in the earlier library for this edition. In the old app, choose{' '}
                <b>Export project</b> and save the file outside the program folder.
              </p>
            ) : (
              <>
                <SearchBox value={query} onChange={search} placeholder="Find an earlier project" />
                <div className="legacy-list">
                  {rows.map((r) => (
                    <button
                      onClick={() => {
                        open(false)
                        migrate(r.id)
                      }}
                      key={r.id}
                    >
                      <span className="grow">
                        <b>{r.name}</b>
                        <small>
                          {r.count} scripts · {dateText(r.updated)}
                        </small>
                      </span>
                      Copy into 2.2 <ChevronRight size={16} />
                    </button>
                  ))}
                  {!rows.length && <p>No matching projects.</p>}
                </div>
              </>
            )}
            <button
              className="btn"
              onClick={() => {
                open(false)
                chooseFile()
              }}
            >
              <FileInput /> Import a project file
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
