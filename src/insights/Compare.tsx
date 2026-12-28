import { useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Plus, RefreshCcw, Trash2 } from 'lucide-react'
import { count, marks } from '../analysis/metrics'
import { dateText, useDesk } from '../ui/common'
import { listRecent, readScoresOnly, type Recent } from '../core/library'
import {
  compareWarnings,
  profileFor,
  profileMean,
  type Dimension,
  type GroupResult,
  type Profile,
} from './cohorts'
import { decimal, difference, empty, part, rate, statusLabel } from './format'
import { Pager, type Pick } from './Panels'
import type { Paper } from '../core/types'

type Guide = { lo: number; hi: number }
function guideRange(values: number[]): Guide {
  const lo = Math.min(...values, 0)
  const hi = Math.max(...values, 0)
  return { lo, hi: hi === lo ? hi + 1 : hi }
}
function place(value: number, { lo, hi }: Guide) {
  return (100 * (value - lo)) / (hi - lo) + '%'
}
function Spread({ group, range }: { group: GroupResult; range: Guide }) {
  const m = group.stats.scores
  const unit = group.stats.relative ? '%' : ''
  const text = (v: number) => marks(v) + unit
  return (
    <span
      className="ix-spread"
      role="img"
      aria-label={
        'Minimum ' +
        text(m.min) +
        ', lower quartile ' +
        text(m.lower) +
        ', upper quartile ' +
        text(m.upper) +
        ', maximum ' +
        text(m.max)
      }
      title={
        text(m.min) + ' to ' + text(m.max) + ' · Middle 50% from ' + text(m.lower) + ' to ' + text(m.upper)
      }
    >
      <i className="ix-zero" style={{ left: place(0, range) }} />
      <i
        className="ix-whiskers"
        style={{ left: place(m.min, range), width: (100 * (m.max - m.min)) / (range.hi - range.lo) + '%' }}
      />
      <i
        className="ix-range"
        style={{
          left: place(m.lower, range),
          width: (100 * (m.upper - m.lower)) / (range.hi - range.lo) + '%',
        }}
      />
      <i className="ix-middle" style={{ left: place(m.median, range) }} />
      <i className="ix-dot" style={{ left: place(m.mean, range) }} />
    </span>
  )
}
export type GroupOrder = 'alpha' | 'mean' | 'participation' | 'blanks'
export function sortedGroups(groups: GroupResult[], order: GroupOrder) {
  switch (order) {
    case 'alpha':
      return groups
    case 'mean':
      return [...groups].sort((a, b) => b.stats.scores.mean - a.stats.scores.mean)
    case 'participation':
      return [...groups].sort((a, b) => b.stats.counts.scored - a.stats.counts.scored)
    case 'blanks': {
      const frac = ({ stats: { counts: c } }: GroupResult) =>
        c.opportunities ? c.attempted / c.opportunities : Infinity
      return [...groups].sort((a, b) => frac(a) - frac(b))
    }
  }
}
export function CompareGroups({
  dims,
  group,
  choose,
  order,
  sort,
  groups,
  missing,
  pick,
  apply,
}: {
  dims: Dimension[]
  group: Dimension
  choose: (key: string) => void
  order: GroupOrder
  sort: (value: GroupOrder) => void
  groups: GroupResult[]
  missing: number
  pick: Pick
  apply: (g: GroupResult) => void
}) {
  const [page, setPage] = useState(0)
  const [search, find] = useState('')
  const matches = useMemo(
    () =>
      groups.filter((g) =>
        g.label.toLocaleLowerCase('en-GB').includes(search.trim().toLocaleLowerCase('en-GB'))
      ),
    [groups, search]
  )
  const range = useMemo(
    () => guideRange(groups.flatMap((g) => [g.stats.scores.min, g.stats.scores.max])),
    [groups]
  )
  const unit = groups[0]?.stats.relative ? '%' : ''
  const size = 20,
    index = Math.max(0, Math.min(page, Math.ceil(matches.length / size) - 1))
  return (
    <section className="card ix-card">
      <div className="ix-head">
        <h2>Compare groups</h2>
        <div className="ix-inline">
          <label>
            Group by
            <select className="input compact" value={group.key} onChange={(e) => choose(e.target.value)}>
              {dims.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <select
            aria-label="Sort groups"
            className="input compact"
            value={order}
            onChange={(e) => {
              sort(e.target.value as GroupOrder)
              setPage(0)
            }}
          >
            <option value="alpha">Name</option>
            <option value="mean">Highest mean</option>
            <option value="participation">Most scripts</option>
            <option value="blanks">Most blanks by rate</option>
          </select>
        </div>
      </div>
      <div className="ix-head">
        <p>
          Each row shows the range of scores. The shaded box covers the middle 50%. The bar marks the median
          and the dot marks the mean.
        </p>
        {groups.length > 10 && (
          <input
            className="input ix-find"
            type="search"
            value={search}
            aria-label="Search comparison"
            placeholder="Find a group"
            onChange={(e) => {
              find(e.target.value)
              setPage(0)
            }}
          />
        )}
      </div>
      <div className="ix-scroll">
        <table className="ix-table ix-groups">
          <thead>
            <tr>
              <th>{group.label}</th>
              <th>Scored</th>
              <th>Mean</th>
              <th>Median</th>
              <th>SD</th>
              <th>
                <span className="ix-spread-title">
                  <span>{decimal(range.lo) + unit}</span>
                  <span>{decimal(range.hi) + unit}</span>
                </span>
              </th>
              <th>Answered</th>
              <th>Full credit</th>
              <th>View</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(index * size, (index + 1) * size).map((g) => {
              const { counts: c, scores: m } = g.stats
              return (
                <tr key={g.key}>
                  <td>
                    <button className="link" onClick={() => apply(g)} title="Filter by this group">
                      {g.label}
                    </button>
                    <small>Group {g.number}</small>
                  </td>
                  <td>{count(c.scored)}</td>
                  <td>
                    <b>{decimal(m.mean) + unit}</b>
                  </td>
                  <td>{decimal(m.median) + unit}</td>
                  <td>{decimal(m.deviation) + unit}</td>
                  <td>
                    <Spread group={g} range={range} />
                  </td>
                  <td>{part(c.attempted, c.opportunities)}</td>
                  <td>{part(c.full, c.opportunities)}</td>
                  <td>
                    <button
                      className="icon-btn"
                      aria-label={'View scripts for ' + g.label}
                      onClick={() => pick(group.label + ' · ' + g.label, g.rows)}
                    >
                      <ArrowRight />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!matches.length && <p>No matching groups.</p>}
      <Pager index={index} size={size} onChange={setPage} count={matches.length} label="groups" />
      <small>
        Select a group name to filter the overview.{' '}
        {missing ? count(missing) + ' scored scripts without this field are omitted. ' : ''}“Unrecorded” means
        the field was left blank. Small groups can reveal individual results.
      </small>
    </section>
  )
}

type HistoryProps = {
  past: Profile[]
  change: (rows: Profile[]) => void
  current: Profile
  papers: Paper[]
  id: string
  setId: (v: string) => void
}
type Choice = { id: string; papers: Profile[] }
export function History({ past, change, current, papers, id, setId }: HistoryProps) {
  const { project, run, notify } = useDesk()
  const [choices, setChoices] = useState<Recent[]>()
  const [saved, setSaved] = useState('')
  const [source, load] = useState<Choice>()
  const [ref, choose] = useState('')
  const all = [...past, current]
  const warnings = compareWarnings(all)
  const range = guideRange([100, ...all.map((p) => profileMean(p) ?? 0)])
  const selected = source && source.id === saved ? source.papers.find((p) => p.ref === ref) : undefined
  const subLabel = (p: Profile) =>
    p.paper + ' · ' + count(p.counts.scored) + ' scored · ' + statusLabel(p.confirmed)
  function fetchOptions() {
    void run('Reading the local library', async () => {
      const recent = (await listRecent()).filter((p) => p.id !== project.id)
      setChoices(recent)
      setSaved(recent[0]?.id ?? '')
      load(undefined)
      choose('')
    })
  }
  function fetchProfiles() {
    void run('Calculating previous results', async () => {
      const source = await readScoresOnly(saved)
      const ids = source.preset.papers.map((p) => p.id)
      if (ids.length > 1) ids.unshift('')
      const profiles = ids.map((paperId) => profileFor(source, paperId))
      load({ id: saved, papers: profiles })
      const top =
        profiles.find((p) => p.counts.scored && p.paper === current.paper) ??
        profiles.find((p) => p.counts.scored) ??
        profiles[0]
      choose(top.ref)
    })
  }
  function add() {
    if (!selected) return
    const others = past.filter((p) => p.ref !== selected.ref)
    change([...others, selected])
    load(undefined)
    choose('')
    notify(
      others.length === past.length ? 'Competition added to this comparison.' : 'Comparison entry refreshed.'
    )
  }
  function move(index: number, delta: -1 | 1) {
    const copy = past.slice()
    const [removed] = copy.splice(index, 1)
    copy.splice(index + delta, 0, removed)
    change(copy)
  }
  return (
    <>
      <section className="card ix-card">
        <div className="ix-head">
          <div>
            <h2>Compare previous competitions</h2>
            <p>
              Use whole papers from this computer. Other filters are ignored. Comparisons last while Analysis
              is open.
            </p>
          </div>
          <button className="btn small" onClick={fetchOptions}>
            {choices ? (
              <>
                <RefreshCcw />
                Refresh library
              </>
            ) : (
              <>
                <Plus />
                Choose competition
              </>
            )}
          </button>
        </div>
        <div className="ix-history-choice">
          <label className="field">
            <span>Current competition</span>
            <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
              {papers.length > 1 && <option value="">All papers</option>}
              {papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.title}
                </option>
              ))}
            </select>
          </label>
          {choices && choices.length > 0 && (
            <>
              <label className="field">
                <span>Previous competition</span>
                <select
                  className="input"
                  value={saved}
                  onChange={(e) => {
                    setSaved(e.target.value)
                    load(undefined)
                    choose('')
                  }}
                >
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {dateText(c.updated, true)} · {c.count} scripts
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn" onClick={fetchProfiles} disabled={!saved}>
                Read scores
              </button>
            </>
          )}
        </div>
        {choices && !choices.length && (
          <p>No other competitions are saved here. Open a previous project from the library first.</p>
        )}
        {source && (
          <div className="ix-history-choice">
            <label className="field">
              <span>Previous paper</span>
              <select className="input" value={ref} onChange={(e) => choose(e.target.value)}>
                {source.papers.map((p) => (
                  <option key={p.ref} value={p.ref}>
                    {subLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn primary"
              onClick={add}
              disabled={!selected?.counts.scored || (past.length >= 30 && !past.some((p) => p.ref === ref))}
            >
              {past.some((p) => p.ref === ref) ? 'Refresh entry' : 'Add comparison'}
            </button>
          </div>
        )}
        {past.length >= 30 && (
          <small>At most 30 saved entries per comparison. Remove one to add another.</small>
        )}
        {selected && !selected.counts.scored && <small>Choose a paper with scored scripts.</small>}
        <small>
          Saved projects are read without images. Adding an entry again refreshes its snapshot. Compare
          cohorts here and use Follow-on rounds to track the same candidates.
        </small>
      </section>
      <section className="card ix-card">
        <div className="ix-head">
          <h2>Mean score by competition</h2>
          <span className="ix-label">Percentage of maximum</span>
        </div>
        <p>
          Arrange earlier competitions in time order. Each change is from the row above, in percentage points.
        </p>
        <div className="ix-series">
          {all.map((p, i) => {
            const mean = profileMean(p)
            const prev = i ? profileMean(all[i - 1]) : null
            const delta = prev !== null && mean !== null ? mean - prev : null
            const holder = p === current
            return (
              <div key={p.ref} className={'ix-series-row' + (holder ? ' ix-current' : '')}>
                <div>
                  <b>
                    {p.season} · {p.title}
                  </b>
                  <small>
                    {subLabel(p)} · {dateText(p.updated)}
                  </small>
                </div>
                <div className="ix-series-chart">
                  <span className="ix-history-track">
                    {mean !== null && (
                      <i
                        style={{
                          left: place(Math.min(0, mean), range),
                          width: (100 * Math.abs(mean)) / (range.hi - range.lo) + '%',
                        }}
                      />
                    )}
                    <span className="ix-zero" style={{ left: place(0, range) }} />
                  </span>
                  <b>{rate(mean)}</b>
                </div>
                <span className="ix-difference">{difference(delta)}</span>
                {holder ? (
                  <b className="ix-label">Current</b>
                ) : (
                  <div className="row gap4">
                    <button
                      className="icon-btn"
                      onClick={() => move(i, -1)}
                      disabled={!i}
                      aria-label={'Move row ' + (i + 1) + ' up'}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => move(i, 1)}
                      disabled={i + 1 >= past.length}
                      aria-label={'Move row ' + (i + 1) + ' down'}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      className="icon-btn delete"
                      title="Remove from this comparison"
                      aria-label={'Remove comparison row ' + (i + 1)}
                      onClick={() => change(past.filter((v) => v.ref !== p.ref))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <p>
          Question difficulty and selection can vary, even when the maximum is the same. {warnings.join(' ')}
        </p>
      </section>
      <section className="card ix-card">
        <h2>Participation and marks</h2>
        <div className="ix-scroll">
          <table className="ix-table ix-groups">
            <thead>
              <tr>
                <th>Competition</th>
                <th>Scored</th>
                <th>Pending</th>
                <th>Excluded</th>
                <th>Mean</th>
                <th>Median</th>
                <th>High</th>
                <th>Maximum</th>
                <th>Complete</th>
              </tr>
            </thead>
            <tbody>
              {all.map((p) => {
                const unit = p.relative ? '%' : ''
                const score = (n: number) => (p.counts.scored ? decimal(n) + unit : empty)
                return (
                  <tr key={p.ref}>
                    <td>
                      {p.season} · {p.title}
                      <small>
                        {p.paper} · {p.modes} · {p.rules}
                      </small>
                    </td>
                    <td>{count(p.counts.scored)}</td>
                    <td>{count(p.pending)}</td>
                    <td>{count(p.excluded)}</td>
                    <td>{score(p.scores.mean)}</td>
                    <td>{score(p.scores.median)}</td>
                    <td>{score(p.scores.max)}</td>
                    <td>{p.maximum === null ? empty : marks(p.maximum) + unit}</td>
                    <td>{part(p.counts.complete, p.counts.eligible)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <small>
          Each scored script counts once in its entry. Combined papers with different positive maxima use
          percentages of each paper’s own maximum. A complete script has no blanks on active questions.
        </small>
      </section>
    </>
  )
}
