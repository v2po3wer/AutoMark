import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ChartNoAxesColumn, GitCompareArrows, RotateCcw } from 'lucide-react'
import type { Preset, Result } from '../core/types'
import { count, groupsFor, marks, matches, number, percent, scaleFor, summary, valueFor } from './metrics'
import type { Filters, Group } from './metrics'
import { Comparisons, Scores } from './Scores'
import { Questions } from './Questions'
import { Ranking } from './Ranking'
import { WhatIf } from './WhatIf'
import './analysis.css'

export type AnalysisProps = {
  preset: Preset
  results: Result[]
  paperId: string
  onPaperChange: (id: string) => void
  onReview: (scriptId: string) => void
  onExport: (rows: Result[]) => void
}

function GroupFilter({
  group,
  options,
  filters,
  setFilters,
}: {
  group: Group
  options: Result[]
  filters: Filters
  setFilters: (filters: Filters) => void
}) {
  const values = new Map<string, number>()
  for (const row of options) {
    const value = valueFor(row, group)
    if (value !== null) values.set(value, (values.get(value) || 0) + 1)
  }
  const active = filters.get(group.key)
  if (active !== undefined && !values.has(active)) values.set(active, 0)
  const sorted = [...values.entries()].sort(([a], [b]) => {
    if (!a || !b) return a ? -1 : 1
    return a.localeCompare(b, 'en-GB', { numeric: true })
  })
  return (
    <select
      className={'ar-select' + (active !== undefined ? ' ar-applied' : '')}
      aria-label={'Filter by ' + group.label}
      title={active === undefined ? group.label : group.label + ' · ' + (active || 'Unrecorded')}
      value={active === undefined ? '' : '$' + active}
      disabled={!values.size}
      onChange={(event) => {
        const next = new Map(filters)
        if (!event.target.value) next.delete(group.key)
        else next.set(group.key, event.target.value.slice(1))
        setFilters(next)
      }}
    >
      <option value="">{group.label}</option>
      {sorted.map(([v, n]) => (
        <option key={v} value={'$' + v}>
          {group.label} · {v || 'Unrecorded'} ({n})
        </option>
      ))}
    </select>
  )
}

function AnalysisView({ preset, results, paperId, onPaperChange, onReview, onExport }: AnalysisProps) {
  const [comparing, setComparing] = useState(false)
  const [filters, setFilters] = useState<Filters>(new Map())
  const [focus, setFocus] = useState<{ label: string; ids: Set<string> }>()
  const ranking = useRef<HTMLElement>(null)
  const origin = useRef<{ node: Element; position: number } | undefined>(undefined)
  const paper = preset.papers.length === 1 ? preset.papers[0] : preset.papers.find((p) => p.id === paperId)
  const papers = useMemo(() => (paper ? [paper] : preset.papers), [paper, preset.papers])
  const base = useMemo(
    () => (paper ? results.filter((row) => row.paper.id === paper.id) : results),
    [paper, results]
  )
  const groups = useMemo(() => groupsFor(papers), [papers])
  const applied = groups.filter((g) => filters.has(g.key))
  const rows = useMemo(() => base.filter((r) => matches(r, groups, filters)), [base, groups, filters])
  const subject = [
    preset.name,
    preset.season,
    ...applied.map((g) => g.label + ' ' + (filters.get(g.key) || 'Unrecorded')),
  ]
    .filter(Boolean)
    .join(' · ')
  const context = [
    subject,
    paper?.code ?? 'All papers',
    count(rows.length) + ' ' + (rows.length === 1 ? 'pupil' : 'pupils'),
  ].join(' · ')
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of results) map.set(row.paper.id, (map.get(row.paper.id) ?? 0) + 1)
    return map
  }, [results])
  const scale = useMemo(() => scaleFor(rows), [rows])
  const stats = useMemo(() => summary(rows.map(scale.score)), [rows, scale])
  const correct = rows.reduce((n, r) => n + r.correct, 0)
  const total = rows.reduce((n, r) => n + r.correct + r.wrong + r.blank, 0)
  const tableRows = useMemo(
    () => (focus ? rows.filter((r) => focus.ids.has(r.script.id)) : rows),
    [rows, focus]
  )
  function apply(next: Filters) {
    setFilters(next)
    setFocus(undefined)
  }
  const goToTable = () => {
    ranking.current?.focus({ preventScroll: true })
    ranking.current?.scrollIntoView({ block: 'start' })
  }
  function pick(label: string, selected: Result[]) {
    if (!selected.length) return
    const node = ranking.current?.parentElement?.parentElement
    let scroller: Element | null | undefined = node
    while (
      scroller &&
      scroller !== document.documentElement &&
      !(
        scroller.scrollHeight > scroller.clientHeight &&
        ['scroll', 'auto'].includes(getComputedStyle(scroller).overflowY)
      )
    )
      scroller = scroller.parentElement
    if (scroller) origin.current = { node: scroller, position: scroller.scrollTop }
    setFocus({ label, ids: new Set(selected.map((r) => r.script.id)) })
    requestAnimationFrame(goToTable)
  }
  const back = () => {
    if (origin.current) origin.current.node.scrollTop = origin.current.position
    setFocus(undefined)
  }
  const choices = [{ id: '', code: 'All papers' }, ...preset.papers]
  const paperIds = [...new Set(rows.map((r) => r.paper.id))]
  const paperCount = paperIds.length
  return (
    <div className="ar-results">
      <div className="ar-bar">
        {choices.length > 6 ? (
          <select
            aria-label="Results paper"
            className="ar-select"
            value={paperId}
            onChange={(e) => onPaperChange(e.target.value)}
          >
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} ({p.id ? (counts.get(p.id) ?? 0) : results.length})
              </option>
            ))}
          </select>
        ) : (
          <div className="ar-papers" aria-label="Results paper">
            {choices
              .filter((c) => choices.length > 2 || c.id)
              .map((p) => (
                <button
                  key={p.id}
                  aria-pressed={p.id === paperId || choices.length === 2}
                  onClick={() => onPaperChange(p.id)}
                >
                  {p.code} <span>{count(p.id ? (counts.get(p.id) ?? 0) : results.length)}</span>
                </button>
              ))}
          </div>
        )}
        <div className="ar-groups">
          {groups.map((g) => {
            const other = new Map(filters)
            other.delete(g.key)
            return (
              <GroupFilter
                key={g.key}
                group={g}
                options={other.size ? base.filter((r) => matches(r, applied, other)) : base}
                filters={filters}
                setFilters={apply}
              />
            )
          })}
          {!!filters.size && (
            <button
              className="ar-icon"
              aria-label="Reset group filters"
              title="Reset group filters"
              onClick={() => apply(new Map())}
            >
              <RotateCcw size={15} />
            </button>
          )}
          {!!base.length && (
            <button type="button" className="ar-action wi-launch" onClick={() => setComparing(true)}>
              <GitCompareArrows size={16} /> What-if scoring
            </button>
          )}
          {!!rows.length && (
            <button className="ar-jump" onClick={goToTable}>
              Rankings
              <ArrowDown size={14} />
            </button>
          )}
        </div>
      </div>
      {comparing && (
        <WhatIf preset={preset} results={results} paper={paper} close={() => setComparing(false)} />
      )}
      {rows.length ? (
        <>
          <div className="ar-stats">
            <div>
              <span>Pupils</span>
              <strong>{count(stats.count)}</strong>
              <small>
                {filters.size
                  ? 'of ' + count(base.length)
                  : paperCount + ' ' + (paperCount === 1 ? 'paper' : 'papers')}
              </small>
            </div>
            <div>
              <span>Mean score</span>
              <strong>
                {number(stats.mean)}
                {scale.unit}
              </strong>
              <small>
                {scale.maximum === undefined
                  ? scale.relative
                    ? 'of maximum'
                    : 'Mixed totals'
                  : 'out of ' + marks(scale.maximum)}
              </small>
            </div>
            <div>
              <span>Median score</span>
              <strong>
                {number(stats.median)}
                {scale.unit}
              </strong>
              <small title="Middle 50% of scores">
                IQR {number(stats.lower)} to {number(stats.upper)}
                {scale.unit}
              </small>
            </div>
            <div>
              <span>Highest score</span>
              <strong>
                {number(stats.max)}
                {scale.unit}
              </strong>
              <small>
                Low {number(stats.min)}
                {scale.unit}
              </small>
            </div>
            <div>
              <span>
                {papers.some((p) => p.questions.some((q) => q.mode === 'written'))
                  ? 'Full credit'
                  : 'Correct answers'}
              </span>
              <strong>{percent(correct, total)}</strong>
              <small>
                {count(correct)} of {count(total)}
              </small>
            </div>
          </div>
          <div className="ar-overview">
            <Scores rows={rows} stats={stats} scale={scale} pick={pick} context={context} />
            <Comparisons
              key={paperIds.join('|')}
              rows={rows}
              stats={stats}
              scale={scale}
              pick={pick}
              context={context}
              groups={groups}
            />
          </div>
          <Questions key={paperIds.join('|')} papers={papers} rows={rows} context={subject} pick={pick} />
          <Ranking
            key={context + '|' + (focus?.label ?? '')}
            rows={tableRows}
            groups={groups}
            section={ranking}
            filter={focus?.label ?? ''}
            clear={() => setFocus(undefined)}
            back={back}
            onReview={onReview}
            onExport={onExport}
          />
        </>
      ) : (
        <div className="ar-empty">
          <ChartNoAxesColumn size={30} />
          <h3>{filters.size ? 'No matching pupils' : 'No results yet'}</h3>
          {filters.size ? (
            <button className="ar-action" onClick={() => apply(new Map())}>
              Reset group filters
            </button>
          ) : (
            <p>Import scans and resolve any flagged scripts to see results here.</p>
          )}
        </div>
      )}
    </div>
  )
}

export function Analysis(props: AnalysisProps) {
  return <AnalysisView key={props.paperId} {...props} />
}
