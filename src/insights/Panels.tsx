import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ListFilter,
  RefreshCcw,
  X,
} from 'lucide-react'
import { count, marks, rankRows, scaleFor } from '../analysis/metrics'
import { Scores } from '../analysis/Scores'
import { filename } from '../core/io'
import { Modal, useDesk } from '../ui/common'
import { byDimension, type Dimension, type Slice } from './cohorts'
import { analysisCSV, reportNames, type AnalysisReport } from './export'
import { decimal, part } from './format'
import { flagNames, smallCohort, type Cohort, type PaperStats } from './statistics'
import type { Paper, Result } from '../core/types'
import '../analysis/analysis.css'

export type Pick = (title: string, rows: Result[]) => void
export type Inspection = { title: string; rows: Result[]; updated: string }

export function Pager({
  size,
  index,
  count: n,
  onChange,
  label,
}: {
  size: number
  index: number
  count: number
  onChange: (next: number) => void
  label: string
}) {
  const pages = Math.ceil(n / size)
  if (pages <= 1) return null
  return (
    <div className="ix-pager">
      <small aria-live="polite">
        {count(index * size + 1)}–{count(Math.min(n, (index + 1) * size))} of {count(n)}
      </small>
      <button
        className="icon-btn"
        aria-label={'First ' + label}
        disabled={index === 0}
        onClick={() => onChange(0)}
      >
        1
      </button>
      <button
        className="icon-btn"
        aria-label={'Previous ' + label}
        disabled={index === 0}
        onClick={() => onChange(index - 1)}
      >
        <ChevronLeft />
      </button>
      <button
        className="icon-btn"
        aria-label={'Next ' + label}
        disabled={index >= pages - 1}
        onClick={() => onChange(index + 1)}
      >
        <ChevronRight />
      </button>
      <button
        className="icon-btn"
        aria-label={'Last ' + label}
        disabled={index >= pages - 1}
        onClick={() => onChange(pages - 1)}
      >
        {pages}
      </button>
    </div>
  )
}

export function Inspect({ selection, close }: { selection: Inspection; close: () => void }) {
  const { project, go } = useDesk()
  const [reveal, setReveal] = useState(false)
  const [page, changePage] = useState(0)
  const [search, setSearch] = useState('')
  const list = useMemo(
    () => rankRows(selection.rows, reveal ? search : '', { key: 'rank', desc: false }),
    [selection.rows, reveal, search]
  )
  if (project.updated !== selection.updated)
    return (
      <Modal title="Marks have changed" onClose={close}>
        <p>Open the selection again to see the latest scores.</p>
      </Modal>
    )
  const size = 12
  const i = Math.max(0, Math.min(page, Math.ceil(list.length / size) - 1))
  return (
    <Modal title="Inspect scripts" width={735} onClose={close}>
      <div className="ix-modal">
        <div className="ix-head">
          <div>
            <h3>{selection.title}</h3>
            <small>{count(list.length)} scored · Ranks refer to each full paper</small>
          </div>
          <button
            className="btn small"
            onClick={() => {
              setReveal(!reveal)
              setSearch('')
              changePage(0)
            }}
          >
            {reveal ? <EyeOff /> : <Eye />}
            {reveal ? 'Hide names' : 'Show names'}
          </button>
        </div>
        {reveal && (
          <input
            className="input"
            type="search"
            aria-label="Find a candidate in this selection"
            placeholder="Find a candidate or group"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              changePage(0)
            }}
          />
        )}
        <div className="ix-scroll">
          <table className="ix-table">
            <thead>
              <tr>
                <th>Paper</th>
                <th>{reveal ? 'Candidate' : 'Entry'}</th>
                <th>Score</th>
                <th>Rank</th>
                <th>Blanks</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(i * size, i * size + size).map((r, k) => (
                <tr key={r.script.id}>
                  <td>{r.paper.code}</td>
                  <td>{reveal ? r.student : '#' + count(i * size + k + 1)}</td>
                  <td>
                    {marks(r.score)} / {marks(r.maximum)}
                  </td>
                  <td>{r.rank}</td>
                  <td>{r.blank}</td>
                  <td>
                    <button
                      className="link"
                      onClick={() => {
                        close()
                        if (r.script.manual) go('marking', r.script.id)
                        else go('review', r.script.id)
                      }}
                    >
                      Open <ArrowRight />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!list.length && <p>No matching entries.</p>}
        <Pager size={size} index={i} count={list.length} onChange={changePage} label="scripts" />
        <small>Opening a script shows the candidate’s details, including their name.</small>
      </div>
    </Modal>
  )
}

export function ExportAnalysis({
  makeReport,
  close,
  labelsAvailable,
}: {
  makeReport: (labels: boolean) => AnalysisReport
  close: () => void
  labelsAvailable: boolean
}) {
  const [labels, setLabels] = useState(false)
  const { project, run, save } = useDesk()
  const report = makeReport(labels)
  const data = report.data
  const title = reportNames[data.kind]
  function write(asPDF: boolean) {
    close()
    void run('Preparing ' + title.toLowerCase(), async () => {
      const bytes = asPDF
        ? await (await import('./report')).analysisPDF(project.preset, report)
        : analysisCSV(report)
      const file = filename(title + ' - ' + report.title.slice(0, 72) + (asPDF ? '.pdf' : '.csv'))
      return save(file, bytes)
    })
  }
  return (
    <Modal
      title="Export analysis"
      onClose={close}
      width={580}
      actions={
        <>
          <button className="btn" onClick={() => write(false)}>
            <FileSpreadsheet /> Save CSV
          </button>
          <button className="btn primary" onClick={() => write(true)}>
            <ArrowDownToLine /> Save PDF
          </button>
        </>
      }
    >
      <div className="ix-modal">
        <div>
          <h3>{title}</h3>
          <p>{report.scope}</p>
        </div>
        <p>
          {data.kind === 'questions'
            ? 'Includes every question on the selected paper. The CSV gives the full set of comparison statistics.'
            : data.kind === 'history'
              ? 'Includes each entry in the displayed order, using whole papers.'
              : data.kind === 'overview'
                ? 'Includes scores by band and overall statistics for this selection.'
                : 'Includes all groups in the displayed order. Groups with no scored scripts are omitted.'}
        </p>
        {labelsAvailable && (
          <label className="check">
            <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />
            Include group and filter labels
          </label>
        )}
        {labelsAvailable && !labels && (
          <small>Group names are replaced with numbers. The current filters still apply.</small>
        )}
        <small>
          Private staff report. No pupil columns, responses or answer keys. Competition titles, paper codes,
          group labels and small groups can disclose identities. Check the file before sharing.
        </small>
      </div>
    </Modal>
  )
}

export function Filters({
  dims,
  filters,
  apply,
  rows,
}: {
  dims: Dimension[]
  filters: Slice[]
  apply: (next: Slice[]) => void
  rows: Result[]
}) {
  const [adding, open] = useState(false)
  const [by, setBy] = useState('')
  const options = dims.filter(
    (d) =>
      d.key !== 'paper' &&
      !filters.some((f) => f.key === d.key) &&
      rows.some((r) => d.value(r) !== null && (d.key !== 'year' || r.paper.year.trim() !== ''))
  )
  const selected = options.find((d) => d.key === by) ?? options[0]
  const [needle, search] = useState('')
  const buckets = useMemo(
    () => (selected && adding ? byDimension(rows, selected).buckets : []),
    [rows, selected, adding]
  )
  const subset = buckets.filter((b) =>
    b.label.toLocaleLowerCase('en-GB').includes(needle.toLocaleLowerCase('en-GB').trim())
  )
  function close() {
    open(false)
    search('')
  }
  return (
    <>
      {filters.map((f) => (
        <button
          key={f.key}
          className="ix-chip"
          title="Remove filter"
          onClick={() => apply(filters.filter((g) => g.key !== f.key))}
        >
          <span>
            {dims.find((d) => d.key === f.key)?.label ?? 'Removed field'} · {f.value || 'Unrecorded'}
          </span>
          <X size={13} />
        </button>
      ))}
      {!!options.length && (
        <button className="btn small" onClick={() => open(true)}>
          <ListFilter />
          Add filter
        </button>
      )}
      {!!filters.length && (
        <button className="btn small quiet" onClick={() => apply([])}>
          <RefreshCcw />
          Clear filters
        </button>
      )}
      {adding && selected && (
        <Modal title="Filter scored scripts" onClose={close}>
          <div className="ix-modal">
            <label className="field">
              <span>Group field</span>
              <select
                className="input"
                value={selected.key}
                onChange={(e) => {
                  setBy(e.target.value)
                  search('')
                }}
              >
                {options.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            {buckets.length > 12 && (
              <input
                className="input"
                type="search"
                value={needle}
                onChange={(e) => search(e.target.value)}
                placeholder="Find a group"
                aria-label="Find a group"
              />
            )}
            <div className="ix-filter-options">
              {subset.slice(0, 100).map((b) => (
                <button
                  key={b.key}
                  onClick={() => {
                    apply([...filters, { key: selected.key, value: b.key ? b.label : '' }])
                    close()
                  }}
                >
                  <b>{b.label}</b>
                  <span>
                    {count(b.rows.length)} <ArrowRight size={15} />
                  </span>
                </button>
              ))}
              {!subset.length && <p>No matching groups.</p>}
            </div>
            <small>
              {subset.length > 100 ? 'Showing the first 100 groups. Refine your search. ' : ''}Counts respect
              the current filters. Papers without the chosen field will be omitted.
            </small>
          </div>
        </Modal>
      )}
    </>
  )
}

function Stat({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="ix-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{children}</small>
    </div>
  )
}
export function SummaryStrip({ stats, total }: { stats: Cohort; total: number }) {
  const { scores: s, relative, counts: c } = stats
  const unit = relative ? '%' : ''
  return (
    <section className="ix-strip card" aria-label="Selection statistics" aria-live="polite">
      <Stat label="Scored" value={count(c.scored)}>
        {total > c.scored
          ? 'of ' + count(total) + ' in scope'
          : c.scored < smallCohort
            ? 'Small group'
            : 'scripts included'}
      </Stat>
      <Stat label="Mean score" value={decimal(s.mean) + unit}>
        {relative
          ? 'of available marks'
          : stats.maximum === null
            ? 'mixed maxima'
            : 'out of ' + marks(stats.maximum)}
      </Stat>
      <Stat label="Median score" value={decimal(s.median) + unit}>
        SD {decimal(s.deviation) + unit}
      </Stat>
      <Stat label="Highest score" value={decimal(s.max) + unit}>
        Low {decimal(s.min) + unit}
      </Stat>
      <Stat label="Response rate" value={part(c.attempted, c.opportunities)}>
        {c.opportunities ? count(c.attempted) + ' of ' + count(c.opportunities) : 'No active questions'}
      </Stat>
    </section>
  )
}
export function Progress({
  label,
  value,
  n,
  total,
  open,
}: {
  label: string
  value: string
  n: number
  total: number
  open?: () => void
}) {
  const content = (
    <>
      <span>{label}</span>
      <div className="ix-track">
        <i style={{ width: total ? (100 * n) / total + '%' : '0%' }} />
      </div>
      <b>{value}</b>
    </>
  )
  return open && n ? (
    <button className="ix-progress" onClick={open}>
      {content}
      <ArrowRight size={13} />
    </button>
  ) : (
    <div className="ix-progress">{content}</div>
  )
}
export function Overview({
  stats,
  rows,
  pick,
  context,
  questionData,
  inspectQ,
  allPapers,
  selectPaper,
}: {
  stats: Cohort
  rows: Result[]
  pick: Pick
  context: string
  questionData: PaperStats | null
  inspectQ: (i: number) => void
  allPapers: Paper[]
  selectPaper: (id: string) => void
}) {
  const { counts: c, scores: s, relative } = stats
  const scale = useMemo(() => scaleFor(rows), [rows])
  const checks = questionData?.items.filter((i) => i.prompts.length > 0) ?? []
  const active = questionData?.items.filter((i) => !i.voided) ?? []
  const hardest = active.reduce<(typeof active)[number] | undefined>(
    (a, i) => (!a || i.full < a.full ? i : a),
    undefined
  )
  const mostBlank = active.reduce<(typeof active)[number] | undefined>(
    (a, i) => (!a || i.blank > a.blank ? i : a),
    undefined
  )
  const unit = relative ? '%' : ''
  const cohort = useMemo(
    () => new Map(allPapers.map((p) => [p.id, rows.filter((r) => r.paper.id === p.id)])),
    [allPapers, rows]
  )
  return (
    <>
      <div className="ix-grid">
        <div className="ar-results">
          <Scores rows={rows} stats={s} scale={scale} context={context} pick={pick} />
        </div>
        <section className="card ix-card">
          <h2>Participation</h2>
          <p>
            {c.eligible
              ? count(c.complete) + ' of ' + count(c.eligible) + ' scripts have no blanks.'
              : 'No active questions on these scripts.'}
          </p>
          <div className="ix-progress-list">
            <Progress
              label="Complete"
              value={count(c.complete)}
              n={c.complete}
              total={c.eligible}
              open={() =>
                pick(
                  'Complete scripts',
                  rows.filter((r) => r.correct + r.wrong > 0 && !r.blank)
                )
              }
            />
            <Progress
              label="With blanks"
              value={count(c.eligible - c.complete)}
              n={c.eligible - c.complete}
              total={c.eligible}
              open={() =>
                pick(
                  'At least one blank',
                  rows.filter((r) => r.blank > 0)
                )
              }
            />
            <Progress
              label="Certificate"
              value={count(c.certified)}
              n={c.certified}
              total={c.scored}
              open={() =>
                pick(
                  'Certificate recipients',
                  rows.filter((r) => !!r.certificate)
                )
              }
            />
            <Progress
              label="Invited"
              value={count(c.invited)}
              n={c.invited}
              total={c.scored}
              open={() =>
                pick(
                  'Invited to follow-on rounds',
                  rows.filter((r) => r.invites.length > 0)
                )
              }
            />
          </div>
          <div className="ix-foot">
            <span>Middle 50% of scores</span>
            <b>
              {decimal(s.lower) + unit} to {decimal(s.upper) + unit}
            </b>
          </div>
        </section>
      </div>
      {questionData ? (
        <section className="card ix-card">
          <div className="ix-head">
            <div>
              <h2>Questions to explore</h2>
              <p>Check the key, original scripts and context before making changes.</p>
            </div>
            <span className="ix-label">{count(checks.length)} with prompts</span>
          </div>
          {hardest && (
            <div className="ix-key-pair">
              <button onClick={() => inspectQ(hardest.index)}>
                <small>Lowest full-credit rate</small>
                <b>
                  Q{hardest.index + 1} · {part(hardest.full, hardest.n)}
                  <ArrowRight size={14} />
                </b>
              </button>
              {mostBlank && mostBlank.blank > 0 ? (
                <button onClick={() => inspectQ(mostBlank.index)}>
                  <small>Most blanks</small>
                  <b>
                    Q{mostBlank.index + 1} · {count(mostBlank.blank)}
                    <ArrowRight size={14} />
                  </b>
                </button>
              ) : (
                <span>No unanswered questions.</span>
              )}
            </div>
          )}
          {!!checks.length ? (
            <div className="ix-checks">
              {checks.map((item) => (
                <button key={item.index} onClick={() => inspectQ(item.index)}>
                  <b>Q{item.index + 1}</b>
                  <span>{item.prompts.map((f) => flagNames[f]).join(' · ')}</span>
                  <ArrowRight size={14} />
                </button>
              ))}
            </div>
          ) : (
            <small>
              {!active.length
                ? 'All questions are dropped or credited to everyone.'
                : rows.length < smallCohort
                  ? 'Prompts need at least 20 scored scripts. Explore individual items in Questions.'
                  : 'No review thresholds met. Use Questions to inspect any response pattern.'}
            </small>
          )}
        </section>
      ) : (
        <section className="card ix-card">
          <h2>Explore a paper</h2>
          <p>Question numbers refer to a single paper. Select one to see its item analysis.</p>
          <div className="ix-checks">
            {allPapers
              .filter((p) => cohort.get(p.id)?.length)
              .map((p) => (
                <button key={p.id} onClick={() => selectPaper(p.id)}>
                  <b>{p.code}</b>
                  <span>{p.title}</span>
                  <small>{count(cohort.get(p.id)!.length)} scored</small>
                  <ArrowRight size={14} />
                </button>
              ))}
          </div>
        </section>
      )}
    </>
  )
}
