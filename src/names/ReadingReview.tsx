import type { BatchMode } from './batch'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleAlert, LoaderCircle } from 'lucide-react'
import type { Script, Paper } from '../core/types'
import { nameOptions } from '../handwriting/capitalise'
import type { Handwriting } from '../handwriting/NameSuggestion'
import type { Reading } from '../handwriting/reader'
import { Modal } from '../ui/common'
import { ReadingTime } from './readTime'
import { firstUnchecked, preRead, type ReadingFilter, type Readings, type RunResult } from './readingQueue'

type Page = { script: Script; paper: Paper; saved: string }
export type ReviewQueue = { results: Readings; filter: ReadingFilter; extra?: boolean }

export function PreReadDialog({
  session,
  pages,
  previous,
  strict = false,
  startMode,
  accept,
  review,
  close,
}: {
  session: Handwriting
  pages: Page[]
  previous?: Readings
  strict?: boolean
  startMode?: BatchMode | 'review'
  accept: (readings: Readings, mode: BatchMode) => void
  review: (queue: ReviewQueue) => void
  close: () => void
}) {
  const {
    reader,
    settings: { model, multiple },
  } = session
  const stop = useRef<AbortController | null>(null)
  const results = useRef(new Map<string, Reading>())
  const [status, finish] = useState<RunResult>()
  const [extra, toggle] = useState(strict)
  const [{ done, flagged: regular, borderline, fallback, incomplete, estimate }, report] = useState({
    estimate: '',
    done: 0,
    flagged: 0,
    borderline: 0,
    fallback: false,
    incomplete: false,
  })
  const flagged = regular + (extra ? borderline : 0)
  const total = pages.filter((page) => !page.saved).length
  useEffect(() => {
    const controller = new AbortController()
    stop.current = controller
    const reads = new Map<string, Reading>()
    results.current = reads
    const clock = new ReadingTime()
    let flagged = 0,
      borderline = 0,
      fallback = false,
      incomplete = false
    preRead(
      pages,
      async ({ script, paper }) => {
        const start = performance.now()
        const result = await reader.read(script, paper, { model, multiple })
        if (result && !result.error) clock.add(performance.now() - start)
        return result
      },
      (id, result) => {
        reads.set(id, result)
        if (result.flag) flagged++
        else if (result.borderline) borderline++
        if (result.fallback) fallback = true
        else if (result.incomplete) incomplete = true
        report({
          done: reads.size,
          flagged,
          borderline,
          fallback,
          incomplete,
          estimate: clock.estimate(total - reads.size),
        })
      },
      controller.signal,
      previous
    ).then((status) => {
      reader.flush()
      if (!controller.signal.aborted) finish(status)
    })
    return () => {
      controller.abort()
      reader.cancel()
    }
  }, [reader, model, multiple, pages, previous, total])

  const dispatched = useRef(false)
  useEffect(() => {
    if (!startMode || dispatched.current || status !== 'complete') return
    dispatched.current = true
    if (startMode === 'review') review({ results: results.current, filter: 'all', extra })
    else accept(results.current, startMode)
  }, [status, startMode, extra, review, accept])

  function cancel() {
    stop.current?.abort()
    reader.cancel()
    reader.flush()
    finish('stopped')
  }

  return (
    <Modal
      title={
        startMode === 'all'
          ? 'Read and accept all'
          : startMode === 'confident'
            ? 'Accept confident readings'
            : startMode === 'review'
              ? 'Review all'
              : 'Find uncertain names'
      }
      width={620}
      onClose={status ? close : cancel}
      actions={
        status ? (
          <>
            <button
              type="button"
              className={'btn' + (!flagged ? ' primary' : '')}
              onClick={() => review({ results: results.current, extra, filter: 'all' })}
            >
              Review all ({pages.length})
            </button>
            {!!flagged && (
              <button
                type="button"
                className="btn primary"
                onClick={() => review({ results: results.current, extra, filter: 'flagged' })}
              >
                Review flagged ({flagged})
              </button>
            )}
          </>
        ) : (
          <button type="button" className="btn" onClick={cancel}>
            Cancel pre-read
          </button>
        )
      }
    >
      <div className="stack">
        <div className="stack tight">
          <h3 className="row gap8" aria-live="polite">
            {!status && <LoaderCircle className="spin accent" size={18} />}
            {!status
              ? 'Reading on this device…'
              : status === 'failed'
                ? 'Reader unavailable'
                : status === 'stopped'
                  ? 'Pre-read cancelled'
                  : 'Pre-read complete'}
          </h3>
          <div
            className="rapid-progress"
            role="progressbar"
            aria-label="Names checked by the reader"
            aria-valuenow={done}
            aria-valuemax={total}
            aria-valuemin={0}
          >
            <div style={{ width: (100 * done) / total + '%' }} />
          </div>
          <div className="split">
            <b>
              {done} of {total} checked
            </b>
            {!status && estimate && <small>{estimate}</small>}
            <span className={'pill ' + (flagged ? 'pending' : 'neutral')}>{flagged} flagged</span>
          </div>
        </div>
        {status === 'complete' && !startMode && (
          <div className="actions wrap">
            <button className="btn" onClick={() => accept(results.current, 'confident')}>
              Accept confident readings
            </button>
            <button className="btn" onClick={() => accept(results.current, 'all')}>
              Accept all
            </button>
          </div>
        )}
        {status && !!borderline && (
          <label className="check">
            <input type="checkbox" checked={extra} onChange={(e) => toggle(e.target.checked)} />
            Include {borderline} borderline {borderline === 1 ? 'reading' : 'readings'} in the flagged list
          </label>
        )}
        {(fallback || incomplete) && (
          <p>
            {fallback && 'The larger reader was unavailable for some names. '}
            {incomplete && 'Some checks could not finish. '}
            Check those scans carefully.
          </p>
        )}
        {status === 'failed' && <p>The check stopped. You can still type names from the scans.</p>}
        {status && done < total && (
          <p>
            Use Review all to include the {total - done} unchecked {total - done === 1 ? 'name' : 'names'}.
          </p>
        )}
        <p>
          {!status && startMode && startMode !== 'review'
            ? (startMode === 'all'
                ? 'Every usable first suggestion will be saved, including uncertain spellings. '
                : 'Doubtful readings will stay in the review queue. ') +
              'Cancel before the batch finishes to leave names unchanged.'
            : status === 'complete'
              ? 'Accept all includes uncertain spellings. Confident readings exclude flagged, borderline or repeated names. Review all lets you check each scan yourself.'
              : 'Names stay unchanged. Completed suggestions are saved in this project.'}
        </p>
      </div>
    </Modal>
  )
}

export function ReadingSidebar({
  pages,
  order,
  queue,
  current,
  saveFailed,
  smart,
  go,
}: {
  pages: Page[]
  order: Record<ReadingFilter, number[]>
  queue: ReviewQueue
  current: number
  saveFailed: boolean
  smart: boolean
  go: (to: number, filter: ReadingFilter) => void
}) {
  const active = useRef<HTMLButtonElement>(null)
  const { results, filter } = queue
  const suggestions = useMemo(
    () => new Map(Array.from(results, ([id, result]) => [id, nameOptions(result.readings, smart)[0]])),
    [results, smart]
  )
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [current, filter])
  return (
    <aside className="reading-sidebar" aria-label="Name review queue">
      <div className="tabs" role="group" aria-label="Show names">
        {(['flagged', 'all'] as const).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === filter}
            disabled={!order[key].length}
            onClick={() => {
              if (filter !== key) go(firstUnchecked(pages, order[key]) ?? order[key][0], key)
            }}
          >
            {key === 'flagged' ? 'Flagged' : 'All'} ({order[key].length})
          </button>
        ))}
      </div>
      <div className="reading-list">
        {order[filter].map((i) => {
          const { script, paper, saved } = pages[i]
          const result = results.get(script.id)
          const name = saved || suggestions.get(script.id)
          const label = paper.code + ' · ' + script.source + ' · p. ' + script.page
          return (
            <button
              type="button"
              key={script.id}
              title={label}
              aria-current={current === i ? 'true' : undefined}
              ref={current === i ? active : undefined}
              tabIndex={current === i ? 0 : -1}
              onKeyDown={(e) => {
                const b = e.currentTarget
                const next =
                  e.key === 'ArrowDown'
                    ? b.nextElementSibling
                    : e.key === 'ArrowUp'
                      ? b.previousElementSibling
                      : e.key === 'Home'
                        ? b.parentElement?.firstElementChild
                        : e.key === 'End'
                          ? b.parentElement?.lastElementChild
                          : undefined
                if (next instanceof HTMLButtonElement) {
                  e.preventDefault()
                  next.focus()
                }
              }}
              onClick={() => go(i, filter)}
            >
              <span className="split">
                <small className="truncate">
                  {paper.code} · p. {script.page}
                </small>
                {saved &&
                  (saveFailed ? (
                    <small>Entered</small>
                  ) : (
                    <small className="row gap4 accent">
                      <Check size={13} /> Saved
                    </small>
                  ))}
              </span>
              <b className="truncate">{name || (result ? 'Type from scan' : 'Not yet read')}</b>
              <small className="truncate">{script.source}</small>
              {result?.flag && (
                <small className="row gap4 gold">
                  <CircleAlert size={13} />
                  {result.flag}
                </small>
              )}
            </button>
          )
        })}
      </div>
    </aside>
  )
}
