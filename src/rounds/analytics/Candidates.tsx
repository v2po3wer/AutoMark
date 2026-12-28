import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, ListRestart, UserRound } from 'lucide-react'
import { count, marks } from '../../analysis/metrics'
import { Labeled, Modal, SearchBox, useDesk } from '../../ui/common'
import { roundFormat } from '../model'
import {
  changeNames,
  history,
  statusNames,
  type Candidate,
  type RoundIndex,
  type Score,
  type Stage,
} from './cohort'
import { visibleRows, type Order, type Selection, type Slice } from './grouping'
import { empty, pp, rate } from './format'
import { pageOf, Pager } from './Charts'
import { comparisonCSV, historyCSV } from './summary'

function rank(score: Score | undefined) {
  return score ? count(score.rank) + ' of ' + count(score.size) : empty
}

function HistoryDialog({
  row,
  index,
  target,
  close,
}: {
  row: Candidate
  index: RoundIndex
  target: Stage
  close: () => void
}) {
  const { run, save } = useDesk()
  const [consent, allow] = useState(false)
  const path = history(index, row.id)
  const [selected, select] = useState(target.id)
  const item = path.find((x) => x.stage.id === selected)
  const questions = item?.stage.round?.questions ?? row.opening?.paper.questions
  const answers = item?.entry?.answers ?? row.opening?.script.answers
  return (
    <Modal
      title="Candidate history"
      width={860}
      onClose={close}
      actions={
        <>
          <button
            className="btn"
            disabled={!consent}
            onClick={() => {
              allow(false)
              void run('Saving private history', () => save('Candidate history.csv', historyCSV(index, row)))
            }}
          >
            <Download /> Save private history
          </button>
          <button className="btn primary" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="ra2 stack">
        <div>
          <h3>{row.name}</h3>
          <p>
            {row.opening
              ? 'Opening paper ' +
                row.opening.paper.code +
                (row.opening.script.studentCode ? ' · Code ' + row.opening.script.studentCode : '')
              : 'Opening score unavailable. The name is from this round’s register.'}
          </p>
        </div>
        <div className="ra2-scroll">
          <table className="table ra2-history" aria-label="Candidate progress across all entered rounds">
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">Status</th>
                <th scope="col">Score</th>
                <th scope="col">Rank</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {path.map(({ stage, status, score, pct, prior, delta }) => (
                <tr key={stage.id} data-selected={selected === stage.id}>
                  <th scope="row">
                    {score ? (
                      <button
                        className="link"
                        onClick={() => select(stage.id)}
                        aria-pressed={selected === stage.id}
                      >
                        {stage.title}
                      </button>
                    ) : (
                      stage.title
                    )}
                    {stage.round && (
                      <small>
                        {roundFormat(stage.round)}
                        {stage.round.date ? ' · ' + stage.round.date : ''}
                      </small>
                    )}
                  </th>
                  <td>
                    {status}
                    {!stage.confirmed && <small>Provisional</small>}
                  </td>
                  <td>
                    {score ? (
                      <>
                        {marks(score.score)} / {marks(score.maximum)}
                        <small>{rate(pct)}</small>
                        {pct !== null && pct >= 0 && pct <= 100 && (
                          <span className="ra2-track" aria-hidden="true">
                            <i style={{ width: pct + '%' }} />
                          </span>
                        )}
                      </>
                    ) : (
                      empty
                    )}
                  </td>
                  <td>{rank(score)}</td>
                  <td>
                    {pp(delta)}
                    {stage.round && prior && <small>vs {prior.title}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          Each change uses the previous stage in that track. Ranks use the full scored cohort for each paper
          or round. Different papers may have different difficulty levels.
        </small>
        {item?.score && questions && !item.stage.round?.totalOnly && (
          <div className="ra2-answer-list">
            <h4>Marks · {item.stage.title}</h4>
            <div>
              {item.score.marks.map((v, i) => (
                <span key={i}>
                  <b>Q{i + 1}</b>{' '}
                  {questions[i].voided === 'drop'
                    ? 'Dropped'
                    : (questions[i].voided === 'credit'
                        ? 'Credited · '
                        : answers?.[i] === ''
                          ? 'Blank · '
                          : '') +
                      marks(v) +
                      ' / ' +
                      marks(questions[i].right)}
                </span>
              ))}
            </div>
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} /> Include this
          person’s name, codes and all linked round results in a private CSV
        </label>
      </div>
    </Modal>
  )
}

export function Candidates({
  index,
  target,
  baseline,
  rows,
  initialScope,
  subset,
  firstId,
}: {
  index: RoundIndex
  target: Stage
  baseline: Stage
  rows: Candidate[]
  initialScope: Selection
  subset?: Slice
  firstId?: string
}) {
  const { run, save } = useDesk()
  const [query, search] = useState('')
  const [scope, setScope] = useState<Selection>(initialScope)
  const [subsetActive, scopeSubset] = useState(!!subset)
  const [order, sort] = useState<Order>('rank')
  const [confirm, download] = useState(false)
  const [personId, person] = useState(firstId)
  const [page, setPage] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // A drill-down replaces the clicked chart, possibly far down the page.
    // Move the reader and viewport to the resulting list, never out of a dialog.
    if (firstId || (!subset && initialScope === 'all')) return
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'nearest' })
  }, [firstId, subset, initialScope])
  const selection = subsetActive ? subset : undefined
  const filtered = useMemo(
    () => visibleRows(rows, scope, query, order, selection),
    [rows, scope, query, order, selection]
  )
  const size = 32,
    p = pageOf(page, size, filtered.length)
  const selected = personId ? rows.find((r) => r.id === personId) : undefined
  function clear() {
    scopeSubset(false)
    setScope('all')
    search('')
    setPage(0)
  }
  return (
    <section className="card ra2-pane">
      <div className="split wrap">
        <h3 aria-live="polite" tabIndex={-1} ref={heading}>
          {count(filtered.length)} of {count(rows.length)} candidates
        </h3>
        <button className="btn small" onClick={() => download(true)} disabled={!filtered.length}>
          <Download /> Candidate CSV…
        </button>
      </div>
      <div className="ra2-controls">
        <div className="field">
          <span>Search</span>
          <SearchBox
            value={query}
            onChange={(s) => {
              search(s)
              setPage(0)
            }}
            placeholder="Name, paper or code"
          />
        </div>
        <Labeled label="Candidates">
          <select
            className="input"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value as Selection)
              setPage(0)
            }}
          >
            <option value="all">All entries</option>
            <optgroup label="Attendance">
              <option value="present">All present</option>
              {Object.entries(statusNames).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </optgroup>
            <optgroup label="Change">
              {Object.entries(changeNames).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </optgroup>
          </select>
        </Labeled>
        <Labeled label="Sort by">
          <select
            className="input"
            value={order}
            onChange={(e) => {
              sort(e.target.value as Order)
              setPage(0)
            }}
          >
            <option value="rank">Current rank</option>
            <option value="name">Name</option>
            <option value="code">Round code</option>
            <option value="earlier">Earlier percentage</option>
            <option value="gain">Largest gain</option>
            <option value="loss">Largest drop</option>
            <option value="status">Status</option>
          </select>
        </Labeled>
      </div>
      {(selection || query || scope !== 'all') && (
        <div className="split wrap">
          <b>{selection?.label}</b>
          <button className="link" onClick={clear}>
            <ListRestart /> Clear list filters
          </button>
        </div>
      )}
      <p>
        Choose a name to see all linked rounds. Earlier scores come from <b>{baseline.title}</b>. Ranks stay
        within the full paper or round.
      </p>
      {filtered.length ? (
        <div className="ra2-scroll">
          <table className="table" aria-label="Candidates in this round">
            <thead>
              <tr>
                <th scope="col">Candidate</th>
                <th scope="col">Earlier</th>
                <th scope="col">This round</th>
                <th scope="col">Rank</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(p * size, (p + 1) * size).map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <button className="link" onClick={() => person(r.id)}>
                      <UserRound aria-hidden="true" /> {r.name}
                    </button>
                    <small>
                      Code {r.entry.code}
                      {r.opening ? ' · ' + r.opening.paper.code : ''}
                    </small>
                  </th>
                  <td>
                    {rate(r.before)}
                    {r.earlier && <small>Rank {rank(r.earlier)}</small>}
                  </td>
                  <td>
                    {r.later ? (
                      <>
                        {marks(r.later.score)} / {marks(r.later.maximum)}
                        <small>{rate(r.after)}</small>
                      </>
                    ) : (
                      statusNames[r.status]
                    )}
                  </td>
                  <td>{rank(r.later)}</td>
                  <td>{pp(r.delta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status">No candidates in this selection.</p>
      )}
      <Pager page={p} step={size} total={filtered.length} setPage={setPage} what="candidates" />
      <small>Changes are in percentage points (pp). A dash means no comparable score is available.</small>
      {selected && (
        <HistoryDialog row={selected} index={index} target={target} close={() => person(undefined)} />
      )}
      {confirm && (
        <Modal
          title="Include names and scores?"
          onClose={() => download(false)}
          actions={
            <>
              <button className="btn" onClick={() => download(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  download(false)
                  void run('Preparing candidate results', () =>
                    save(
                      'Candidate comparison.csv',
                      comparisonCSV(filtered, target, baseline, !target.confirmed || !baseline.confirmed)
                    )
                  )
                }}
              >
                Save private CSV
              </button>
            </>
          }
        >
          <p>
            This unencrypted file includes names, round codes, marks and ranks for the{' '}
            {count(filtered.length)} candidates matching your filters, including those on other pages. Save it
            in a private location.
          </p>
        </Modal>
      )}
    </section>
  )
}
