import { useEffect, useState } from 'react'
import { ListFilter, LoaderCircle, ScanText } from 'lucide-react'
import type { Script, Paper } from '../core/types'
import { compareSpellings } from './compare'
import { nameOptions } from './capitalise'
import { NameReader, defaultReader, type Settings, type Reading, type ReadingCache } from './reader'

/** One reader belongs to the open name-entry dialog. Closing the dialog
 * releases its worker. Imported suggestions live only for this project. Changing casing only changes presentation. */
export function useHandwriting(auto: boolean, resetQueue: () => void, cache?: ReadingCache) {
  const [reader] = useState(() => new NameReader(cache))
  const [settings, setSettings] = useState({ enabled: auto, ...defaultReader })
  const [smart, setSmart] = useState(true)
  useEffect(() => () => reader.clear(), [reader])
  function configure(change: Partial<typeof settings>) {
    reader.clear()
    resetQueue()
    setSettings((old) => ({ ...old, ...change }))
  }
  return { reader, settings, configure, smart, setSmart }
}

export type Handwriting = ReturnType<typeof useHandwriting>

export function NameSuggestion({
  session,
  script,
  paper,
  onChoose,
  preRead,
  batch,
  cached,
  onResult,
}: {
  session: Handwriting
  script: Script
  paper: Paper
  onChoose: (name: string) => void
  preRead?: () => void
  batch: boolean
  cached?: Reading
  onResult: (id: string, result: Reading) => void
}) {
  const { reader, settings, configure, smart, setSmart } = session
  const { enabled, model, multiple } = settings
  const [requested, request] = useState(false)
  const [reading, show] = useState<Reading>()
  const saved = !!script.fields[paper.fields.find((f) => f.role === 'name')?.id || '']?.trim()
  // An interrupted pre-read must stay stopped. For an unread sheet the
  // operator may either type directly or explicitly request a single read.
  const paused = batch && !cached && !requested
  useEffect(() => {
    show(undefined)
    if (!enabled || saved || cached || paused) return
    let stale = false
    let complete = false
    const update = (result: Reading) => {
      if (!stale) show(result)
    }
    const finish = (result?: Reading) => {
      complete = true
      if (stale || !result) return
      show(result)
      onResult(script.id, result)
    }
    reader
      .read(script, paper, { model, multiple }, update)
      .then(finish, () => finish({ readings: [], error: true, flag: 'Reader unavailable' }))
    return () => {
      stale = true
      if (!complete) reader.cancel()
    }
  }, [reader, enabled, model, multiple, script, paper, saved, paused, cached, batch, onResult])
  if (saved) return null
  const result = cached ?? reading
  const suggestions = nameOptions(result?.readings || [], smart)
  const comparison = suggestions.length === 2 ? compareSpellings(suggestions[0], suggestions[1]) : undefined
  return (
    <div className="reading-options stack tight">
      <div className="row gap16 wrap">
        <label className="check">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => configure({ enabled: e.target.checked })}
          />
          Offline suggestions
        </label>
        {enabled ? (
          <>
            <label className="check" title="Untick to see the original spelling from the reader.">
              <input type="checkbox" checked={smart} onChange={(e) => setSmart(e.target.checked)} />
              Smart capitalisation
            </label>
            <label className="check" title="Check two crops of each name. Untick for one faster pass.">
              <input
                type="checkbox"
                checked={multiple}
                onChange={(e) => configure({ multiple: e.target.checked })}
              />
              Multiple passes
            </label>
          </>
        ) : (
          <small>Optional · reads the name on this device only</small>
        )}
      </div>
      {enabled && (
        <>
          <div className="row gap12 wrap">
            <label className="row gap8">
              Reader
              <select
                aria-label="Reader"
                className="input compact"
                value={model}
                onChange={(e) => configure({ model: e.target.value as Settings['model'] })}
              >
                <option value="adaptive">Adaptive</option>
                <option value="enhanced">Enhanced</option>
                <option value="fast">Fast</option>
                <option value="classic">Classic (1.3)</option>
              </select>
            </label>
            <small className="grow">
              {batch
                ? 'Changing reader or passes clears the queue.'
                : model === 'adaptive'
                  ? 'Extra checks for doubtful boxes. Full lines use Enhanced.'
                  : model === 'fast'
                    ? 'Compact reader for block capitals.'
                    : model === 'classic'
                      ? 'Original reader for mixed case and accents.'
                      : 'Compares the name models with Classic.'}
            </small>
            <button
              type="button"
              className="btn small"
              disabled={!preRead}
              onClick={preRead}
              title={
                preRead
                  ? 'Read the remaining names on this device and review uncertain names first.'
                  : 'Save or clear this edit first.'
              }
            >
              <ListFilter /> Find uncertain names
            </button>
          </div>
          <div role="status" className="row gap8 wrap reading-status">
            {paused ? (
              <>
                <button className="link" type="button" onClick={() => request(true)}>
                  <ScanText /> Read this name
                </button>
                <small>Or type the name from the scan.</small>
              </>
            ) : (
              <>
                {result?.flag && <span className="pill pending">{result.flag}</span>}
                {result?.fallback ? (
                  <span className="pill neutral">Enhanced unavailable · Fewer checks</span>
                ) : result?.incomplete && !result.error && result.flag !== 'Check incomplete' ? (
                  <span className="pill neutral">Some checks unavailable</span>
                ) : null}
                {result?.parts && (
                  <small>Compare both boxes with the scan. Use Tab to move between them.</small>
                )}
                {!result?.parts &&
                  suggestions.map((name, i) => (
                    <button
                      key={name}
                      type="button"
                      className="link"
                      data-reading={i + 1}
                      data-suggestion={name}
                      aria-label={(i ? 'Another option' : 'Use') + ' “' + name + '”'}
                      aria-keyshortcuts={i ? 'Alt+2' : 'Enter'}
                      title={
                        i
                          ? 'Alt+2 copies this alternative into the empty name field'
                          : 'Click to copy, or press Enter in the empty name field to accept and advance'
                      }
                      onClick={() => onChoose(name)}
                    >
                      <span>
                        {i ? 'Another option' : 'Use'} “
                        {comparison
                          ? comparison[i].map((part, k) =>
                              part.different ? <mark key={k}>{part.text}</mark> : part.text
                            )
                          : name}
                        ”
                      </span>
                      <kbd aria-hidden="true">{i ? 'Alt 2' : 'Enter'}</kbd>
                    </button>
                  ))}
                {!result || result.pending ? (
                  <small className="row gap8">
                    <LoaderCircle className="spin" size={15} />
                    {result ? 'Checking again…' : 'Reading locally… You can keep typing.'}
                  </small>
                ) : result.parts ? null : suggestions.length ? (
                  <small>
                    {result.error && 'Second pass unavailable. '}
                    {comparison && <span>Differences highlighted. </span>}
                    <span>Check against the scan before saving.</span>
                  </small>
                ) : result.error ? (
                  <small>Reader unavailable. Enter the name manually.</small>
                ) : (
                  <small>No clear suggestion. Enter the name manually.</small>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
