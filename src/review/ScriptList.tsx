import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Clock3, FileScan, PenLine, ScanLine, X } from 'lucide-react'
import type { Project, Script } from '../core/types'
import { nameOf, SearchBox } from '../ui/common'

export function ScriptList({
  project,
  list,
  index,
  onChoose,
  onClose,
}: {
  project: Project
  list: Script[]
  index: number
  onChoose: (id: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const [offset, page] = useState<number>()
  const term = query.trim().toLowerCase()
  const matches = useMemo(
    () =>
      term
        ? list.filter((s) =>
            [s.source, s.studentCode, String(s.page), nameOf(project, s)].some((value) =>
              value.toLowerCase().includes(term)
            )
          )
        : list,
    [term, list, project]
  )
  const active = list[index]?.id
  const limit = 40
  const start = Math.max(
    0,
    Math.min(Math.max(0, matches.length - 1), offset ?? (term ? 0 : Math.floor(index / limit) * limit))
  )
  const rows = matches.slice(start, start + limit)
  useEffect(() => {
    page(undefined)
  }, [active])
  useEffect(() => {
    if (!ref.current) return
    const el = ref.current.querySelector('button[aria-current=true]')
    if (el) el.scrollIntoView({ block: 'nearest' })
    else ref.current.scrollTop = 0
  }, [active, start, term])
  return (
    <aside className="card rv-script-list" aria-label="Scripts in this view">
      <div className="row gap6">
        <strong className="grow">
          {matches.length} {matches.length === 1 ? 'script' : 'scripts'}
        </strong>
        <button className="icon-btn" onClick={onClose} aria-label="Hide script list">
          <X />
        </button>
      </div>
      <SearchBox
        value={query}
        onChange={(q) => {
          setQuery(q)
          page(undefined)
        }}
        placeholder="Name, code or page"
      />
      <div className="rv-list-body" ref={ref}>
        {rows.map((s) => {
          const Mark = s.manual
            ? PenLine
            : s.review?.hold === 'rescan'
              ? ScanLine
              : s.review?.hold === 'later'
                ? Clock3
                : s.status === 'reviewed'
                  ? CheckCircle2
                  : FileScan
          const word = s.manual
            ? 'Manual'
            : s.review?.hold === 'rescan'
              ? 'Rescan'
              : s.review?.hold === 'later'
                ? 'Later'
                : s.status === 'pending'
                  ? 'Pending'
                  : s.status === 'ready'
                    ? 'Read'
                    : s.status === 'reviewed'
                      ? 'Reviewed'
                      : 'Excluded'
          return (
            <button
              key={s.id}
              aria-current={active === s.id ? 'true' : undefined}
              title={nameOf(project, s) + ' · ' + s.source + ' p. ' + s.page}
              onClick={() => onChoose(s.id)}
            >
              <Mark size={15} />
              <span className="grow">
                <b className="truncate">{nameOf(project, s)}</b>
                <small className="truncate">
                  {project.preset.papers.find((p) => p.id === s.paperId)?.code || 'Unknown'} · {word}
                  {s.manual ? '' : ' · p. ' + s.page}
                </small>
              </span>
            </button>
          )
        })}
        {!rows.length && <small>No matches in this view.</small>}
      </div>
      {matches.length > limit && (
        <div className="split">
          <button className="link" disabled={start === 0} onClick={() => page(Math.max(0, start - limit))}>
            Prev
          </button>
          <small>
            {start + 1}–{start + rows.length}
          </small>
          <button
            className="link"
            disabled={start + limit >= matches.length}
            onClick={() => page(start + limit)}
          >
            Next
          </button>
        </div>
      )}
    </aside>
  )
}
