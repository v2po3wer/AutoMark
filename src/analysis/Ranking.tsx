import { Fragment, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  MailOpen,
  Search,
  X,
} from 'lucide-react'
import type { RefObject } from 'react'
import type { Result } from '../core/types'
import { outcome, partialFraction } from '../core/scoring'
import { count, marks, number, rankRows, valueFor, expectedLabel } from './metrics'
import type { Group, Sort, SortKey } from './metrics'

type RankProps = {
  rows: Result[]
  groups: Group[]
  filter: string
  clear: () => void
  back: () => void
  onReview: (id: string) => void
  onExport: (rows: Result[]) => void
  section: RefObject<HTMLElement | null>
}

const delta = (n: number) => (n > 0 ? '+' : '') + marks(n)
function ResponseGrid({ row, review }: { row: Result; review: () => void }) {
  const { paper, script } = row
  return (
    <div className="ar-script">
      <div className="ar-script-heading">
        <div>
          <b>
            {paper.code} · {row.student}
          </b>
          <div>
            Rank {count(row.rank)} of {count(row.size)} · Percentile {number(row.percentile)}
            {script.studentCode && ' · ID ' + script.studentCode}
          </div>
        </div>
        <button className="ar-action" onClick={review}>
          Open script <ExternalLink size={14} />
        </button>
      </div>
      {!!row.tieNotes?.length && (
        <div className="ar-notes">
          <b>Tiebreak</b> {row.tieNotes.join(' · ')}
        </div>
      )}
      {!!row.adjustments?.length && (
        <div className="ar-notes">
          <b>Adjustments</b> {row.adjustments.map((a) => a.label + ' ' + delta(a.points)).join(' · ')}
        </div>
      )}
      {!!row.invites.length && (
        <div className="ar-notes">
          <b>Invitations</b> {row.invites.map((a) => a.label).join(', ')}
        </div>
      )}
      <div className={'ar-grid-answers' + (paper.questions.length === 25 ? ' ar-five' : '')}>
        {paper.questions.map((q, i) => {
          const answer = script.answers[i] || ''
          const raw = outcome(q, answer)
          const partial = raw === 'wrong' && partialFraction(q, answer) > 0
          const state = q.voided ? 'voided' : partial ? 'partial' : raw
          const key = (q.mode === 'written' ? 'Written ' : 'Key ') + expectedLabel(q)
          const treatment = q.voided === 'drop' ? 'Dropped' : q.voided === 'credit' ? 'Full credit' : state
          return (
            <div
              key={i}
              className={'ar-cell ar-' + state}
              title={`Question ${i + 1}, ${treatment}. Answer ${answer || 'blank'}. ${key}. ${marks(row.marks[i])} marks.`}
            >
              <div>
                <small>Q{i + 1}</small>
                <b>{delta(row.marks[i])}</b>
              </div>
              <strong>{answer || 'Blank'}</strong>
              <span>{q.voided ? treatment : key}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Ranking({ rows, groups, filter, clear, back, onReview, onExport, section }: RankProps) {
  const [sort, setSort] = useState<Sort>({ key: 'rank', desc: false })
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState('')
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(15)
  const matched = useMemo(() => rankRows(rows, search, sort), [rows, search, sort])
  const pages = Math.max(1, Math.ceil(matched.length / size)),
    current = Math.min(page, pages - 1)
  const start = current * size,
    end = Math.min(start + size, matched.length)
  const hasWritten = useMemo(
    () => rows.some((row) => row.paper.questions.some((q) => q.mode === 'written')),
    [rows]
  )
  const multi = new Set(rows.map((r) => r.paper.id)).size > 1
  const dimensions = groups.filter((g) => rows.some((r) => g.fields.has(r.paper.id)))
  const colCount = 7 + Number(multi) + dimensions.length
  function go(p: number) {
    setPage(p)
    section.current?.scrollIntoView({ block: 'start' })
  }
  function order(key: SortKey, label: string, group?: Group) {
    const active = key === sort.key && group?.key === sort.group?.key
    const Direction = active ? (sort.desc ? ArrowDown : ArrowUp) : ArrowUpDown
    return (
      <th
        key={group?.key ?? key}
        scope="col"
        aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
      >
        <button
          className={active ? 'ar-sorted' : ''}
          onClick={() => {
            setSort({ key, group, desc: active ? !sort.desc : key === 'score' || key === 'correct' })
            setPage(0)
          }}
        >
          {label}
          <Direction size={12} />
        </button>
      </th>
    )
  }
  return (
    <section className="ar-card ar-ranking" ref={section} tabIndex={-1} aria-label="Rankings">
      <div className="ar-head">
        <div className="ar-title">
          <h3>Rankings</h3>
          <span className="ar-badge" aria-live="polite">
            {count(matched.length)}
          </span>
          <span className="ar-n">Within each paper</span>
        </div>
        <div className="ar-tools">
          <label className="ar-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search rankings"
              placeholder="Find a pupil or group"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(0)
              }}
            />
          </label>
          <button
            className="ar-action"
            disabled={!matched.length}
            title="Export all matching rows in this order"
            onClick={() => onExport(matched)}
          >
            <Download size={15} />
            Export CSV
          </button>
        </div>
      </div>
      {filter && (
        <div className="ar-filter-result">
          <button onClick={back} title="Return to chart">
            <ArrowLeft size={14} /> Back to chart
          </button>
          <button onClick={clear} aria-label={'Clear filter ' + filter}>
            {filter}
            <X size={14} />
          </button>
        </div>
      )}
      {!!matched.length ? (
        <div className="ar-scroll-x ar-table-wrap">
          <table>
            <thead>
              <tr>
                {order('rank', 'Rank')}
                {order('student', 'Pupil')}
                {multi && order('paper', 'Paper')}
                {dimensions.map((group) => order('group', group.label, group))}
                {order('score', 'Score')}
                {order('correct', hasWritten ? 'Full credit' : 'Correct')}
                {order('award', 'Certificate')}
                <th scope="col">Answers</th>
                <th scope="col">
                  <span className="ar-sr">Review</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {matched.slice(start, end).map((row) => {
                const { id } = row.script
                const open = id === expanded
                const review = () => onReview(id)
                const total = row.correct + row.wrong + row.blank
                return (
                  <Fragment key={id}>
                    <tr className={'ar-table-row' + (open ? ' ar-active-row' : '')} onClick={review}>
                      <td>
                        <span className="ar-rank" title={'Rank ' + row.rank + ' of ' + row.size}>
                          {count(row.rank)}
                        </span>
                      </td>
                      <td>
                        <button
                          className="ar-student"
                          title={row.student + ' · Open script'}
                          onClick={(e) => {
                            e.stopPropagation()
                            review()
                          }}
                        >
                          {row.student}
                        </button>
                      </td>
                      {multi && <td>{row.paper.code}</td>}
                      {dimensions.map((group) => (
                        <td key={group.key}>{valueFor(row, group) || '–'}</td>
                      ))}
                      <td>
                        <b>{marks(row.score)}</b>
                        <small> / {marks(row.maximum)}</small>
                      </td>
                      <td>
                        <span
                          className="ar-accuracy"
                          title={`${row.correct} fully correct, ${row.wrong} below full credit, ${row.blank} blank`}
                        >
                          <b>{row.correct}</b>
                          <small> / {total}</small>
                        </span>
                      </td>
                      <td>
                        <span className="ar-award">
                          {row.certificate ? (
                            <>
                              <i style={{ backgroundColor: row.certificate.color }} />
                              {row.certificate.label}
                            </>
                          ) : (
                            '–'
                          )}
                          {!!row.invites.length && (
                            <span className="ar-invite" title={row.invites.map((a) => a.label).join(', ')}>
                              <MailOpen size={13} aria-label="Invited" />
                            </span>
                          )}
                        </span>
                      </td>
                      <td>
                        <button
                          className="ar-expand"
                          aria-expanded={open}
                          aria-label={'Show responses for ' + row.student}
                          onClick={(e) => {
                            e.stopPropagation()
                            setExpanded(open ? '' : id)
                          }}
                        >
                          {open ? 'Hide' : 'View'}{' '}
                          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                      </td>
                      <td>
                        <ChevronRight size={15} className="ar-row-icon" />
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={colCount} className="ar-inline">
                          <ResponseGrid row={row} review={review} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ar-no-matches">
          No matching pupils.
          <button
            onClick={() => {
              setSearch('')
              setPage(0)
            }}
          >
            Clear search
          </button>
        </div>
      )}
      <div className="ar-pagination">
        <span>
          {count(matched.length ? start + 1 : 0)}–{count(end)} of {count(matched.length)}
        </span>
        <label>
          Rows per page
          <select
            className="ar-select ar-compact"
            value={size}
            onChange={(e) => {
              setSize(+e.target.value)
              setPage(0)
            }}
          >
            {[15, 30, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button
          className="ar-icon"
          aria-label="Previous rankings page"
          disabled={current === 0}
          onClick={() => go(current - 1)}
        >
          <ArrowLeft size={15} />
        </button>
        <span>
          {current + 1} / {pages}
        </span>
        <button
          className="ar-icon"
          aria-label="Next rankings page"
          disabled={current + 1 >= pages}
          onClick={() => go(current + 1)}
        >
          <ArrowRight size={15} />
        </button>
      </div>
    </section>
  )
}
