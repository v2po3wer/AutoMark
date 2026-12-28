import { useMemo, useRef, useState } from 'react'
import { Columns2, ScanSearch, ZoomIn, ZoomOut } from 'lucide-react'
import { Modal, SearchBox, Status, nameOf, useDesk } from '../ui/common'
import type { Script } from '../core/types'
import { agreement, compareQuality, evidence, excludeCopy } from './matches'

const source = (s: Script) => s.source + ' · ' + (s.manual ? 'entry ' : 'page ') + s.page
const reason = {
  copy: 'Identical scan image',
  source: 'Same original file and page',
  code: 'Same candidate code and paper',
  similar: 'Similar scans',
}
function difference(a: Script, b: Script) {
  if (!a.paperId || a.paperId !== b.paperId) return 'The papers differ or a page has no assigned paper.'
  const changed = a.answers.flatMap((v, i) => (v === b.answers[i] ? [] : ['Q' + (i + 1)]))
  if (!changed.length) return 'All current responses agree.'
  return (
    'Current responses differ at ' +
    changed.slice(0, 12).join(', ') +
    (changed.length > 12 ? ' and ' + (changed.length - 12) + ' more.' : '.')
  )
}

export default function Compare({ id, close }: { id: string; close: () => void }) {
  const { project, update, notify, current, go } = useDesk()
  const [query, search] = useState('')
  const [selected, pick] = useState('')
  const [zoom, magnify] = useState(1)
  const [locking, synchronise] = useState(true)
  const [dismiss, confirm] = useState('')
  const panels = useRef<(HTMLDivElement | null)[]>([])
  const a = project.scripts.find((s) => s.id === id)
  const options = useMemo(() => {
    if (!a) return []
    const other = project.scripts.filter((s) => s.id !== a.id && s.status !== 'excluded')
    const reserved = other.find((s) => s.id === a.scanMatch?.pair?.id)
    const likely = reserved || other.find((s) => evidence(a, s))
    const searchFor = query.toLowerCase().trim()
    const choices = other
      .filter(
        (s) =>
          !searchFor ||
          [source(s), s.studentCode, nameOf(project, s)].join(' ').toLowerCase().includes(searchFor)
      )
      .slice(0, 100)
    if (likely && !query) return [likely, ...choices.filter((s) => s !== likely)]
    return choices
  }, [a, project, query])
  if (!a) return null
  const suggested =
    options[0] && (evidence(a, options[0]) || a.scanMatch?.pair?.id === options[0].id)
      ? options[0]
      : undefined
  const b = options.find((s) => s.id === selected) || (!selected ? suggested : undefined)
  const pair = b && evidence(a, b)
  const { same, compared } = b ? agreement(a, b) : { same: 0, compared: 0 }
  function exclude(s: Script, keep: Script) {
    if (dismiss !== s.id) {
      confirm(s.id)
      return
    }
    const latest = current()
    if (
      latest.id !== project.id ||
      latest.scripts.find((x) => x.id === s.id) !== s ||
      latest.scripts.find((x) => x.id === keep.id) !== keep
    ) {
      confirm('')
      notify('The selection changed. Compare the pages again.', 'info')
      return
    }
    try {
      const scripts = excludeCopy(latest.scripts, s.id, keep.id)
      update(
        { scripts },
        'Excluded ' + source(s) + ' after comparison with ' + source(keep) + '. Both records retained.'
      )
      close()
      notify('Page excluded. Any unresolved checks on the other entry still need review.')
    } catch {
      notify('The comparison changed. Open both entries again.', 'error')
    }
  }
  return (
    <Modal
      title="Compare scans"
      width={1090}
      onClose={close}
      actions={
        <>
          <label className="check">
            <input type="checkbox" checked={locking} onChange={(e) => synchronise(e.target.checked)} />
            Link scrolling
          </label>
          <button
            className="btn small"
            aria-label="Zoom out both scans"
            disabled={zoom <= 1}
            onClick={() => magnify(zoom - 0.5)}
          >
            <ZoomOut />
          </button>
          <span className="muted">{zoom * 100}%</span>
          <button
            className="btn small"
            aria-label="Zoom in both scans"
            disabled={zoom >= 4}
            onClick={() => magnify(zoom + 0.5)}
          >
            <ZoomIn />
          </button>
          <button className="btn" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="stack tight">
        <div className="row gap8 wrap imp-match-tools">
          <SearchBox
            value={query}
            onChange={(v) => {
              search(v)
              pick('')
              confirm('')
            }}
            placeholder="Find a second scan or entry"
          />
          <select
            className="input"
            aria-label="Page B"
            disabled={!options.length}
            value={b?.id || ''}
            onChange={(e) => {
              pick(e.target.value)
              confirm('')
            }}
          >
            {!b && <option value="">Select page B</option>}
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                B · {source(s)} · {nameOf(project, s)}
                {s.studentCode ? ' · #' + s.studentCode : ''}
              </option>
            ))}
          </select>
        </div>
        {!b ? (
          <div className="empty">
            <Columns2 />
            <h3>{options.length ? 'Select page B to compare' : 'No second page available'}</h3>
            <p>
              {options.length
                ? 'Search by candidate name, code or source. The list shows up to 100 results.'
                : 'Import the replacement scan or change your search.'}
            </p>
          </div>
        ) : (
          <>
            <div className="imp-evidence">
              <p>
                <b>{pair ? reason[pair.reason] : 'Manual comparison'}</b>
                {same > 0 ? ' · ' + same + ' of ' + compared + ' non-empty readings agree.' : ''}{' '}
                {difference(a, b)}
              </p>
              <p>
                {compareQuality(a, b)} Matching answers alone do not prove that two scripts are duplicates.
              </p>
            </div>
            <div className="imp-duo">
              {[a, b].map((s, i) => (
                <section key={s.id} className="imp-compare">
                  <div>
                    <div className="split gap8">
                      <b className="truncate" title={source(s)}>
                        {i ? 'B' : 'A'} · {source(s)}
                      </b>
                      <Status s={s} />
                    </div>
                    <p className="truncate">
                      {nameOf(project, s)}
                      {s.studentCode ? ' · #' + s.studentCode : ''} ·{' '}
                      {project.preset.papers.find((p) => p.id === s.paperId)?.code || 'Unassigned'}
                    </p>
                    <small>
                      {s.optical
                        ? 'Scan quality ' + s.optical.quality + '/100 · ' + s.optical.resolution + ' dpi'
                        : s.manual
                          ? 'Manual mark entry'
                          : 'No quality measurement'}
                      {s.review?.hold === 'rescan' ? ' · Rescan requested' : ''}
                    </small>
                  </div>
                  <div
                    className="imp-magnifier"
                    tabIndex={0}
                    aria-label={'Scan ' + (i ? 'B' : 'A')}
                    ref={(el) => {
                      panels.current[i] = el
                    }}
                    onScroll={(e) => {
                      const other = panels.current[i ? 0 : 1]
                      const panel = e.currentTarget
                      if (!locking || !other || !s.image || !a.image || !b.image) return
                      const x = panel.scrollLeft / Math.max(1, panel.scrollWidth - panel.clientWidth)
                      const y = panel.scrollTop / Math.max(1, panel.scrollHeight - panel.clientHeight)
                      const left = x * (other.scrollWidth - other.clientWidth),
                        top = y * (other.scrollHeight - other.clientHeight)
                      if (Math.abs(other.scrollLeft - left) > 1) other.scrollLeft = left
                      if (Math.abs(other.scrollTop - top) > 1) other.scrollTop = top
                    }}
                  >
                    {s.image ? (
                      <img style={{ width: zoom * 100 + '%' }} src={s.image} alt={'Scan from ' + source(s)} />
                    ) : (
                      <div className="imp-manual">
                        {s.answers.map((v, j) => (
                          <div key={j}>
                            Q{j + 1} · {s.unmarked?.includes(j) ? 'Not marked' : v || 'Blank'}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="split gap8 wrap">
                    <button
                      className="link"
                      onClick={() => go(s.manual ? 'marking' : 'review', s.id, s.manual ? undefined : 'scan')}
                    >
                      <ScanSearch size={16} />
                      {s.manual ? 'Open entry' : 'Review page ' + (i ? 'B' : 'A')}
                    </button>
                    {!s.manual && s.status !== 'excluded' && a.status !== 'excluded' && (
                      <button className="btn small" onClick={() => confirm(s.id)}>
                        Exclude {i ? 'B' : 'A'}
                      </button>
                    )}
                  </div>
                </section>
              ))}
            </div>
            {dismiss && [a, b].some((s) => s.id === dismiss) && (
              <div className="imp-decision">
                <p>
                  Exclude <b>{dismiss === a.id ? 'A' : 'B'}</b> from scoring? The scan and any corrections
                  stay in this project. {project.sent[dismiss] ? 'This cannot recall mail already sent.' : ''}{' '}
                  {project.confirmed ? 'Results will reopen.' : ''}
                </p>
                <div className="actions">
                  <button className="btn small" onClick={() => confirm('')}>
                    Cancel
                  </button>
                  <button
                    className="btn small danger"
                    onClick={() => (dismiss === a.id ? exclude(a, b) : exclude(b, a))}
                  >
                    Confirm exclusion
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
