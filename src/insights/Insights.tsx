import { useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ChartColumn,
  ChartNoAxesCombined,
  ChartSpline,
  ClipboardList,
  Layers,
  Users,
} from 'lucide-react'
import { count, histogram, scaleFor } from '../analysis/metrics'
import { Header, NoticeBox, useDesk } from '../ui/common'
import {
  compareGroups,
  dimensionsFor,
  filterRows,
  profileFor,
  type GroupResult,
  type Profile,
  type Slice,
} from './cohorts'
import { CompareGroups, History, sortedGroups, type GroupOrder } from './Compare'
import { type AnalysisReport } from './export'
import { statusLabel } from './format'
import { Items } from './Items'
import {
  ExportAnalysis,
  Filters,
  Inspect,
  Overview,
  SummaryStrip,
  type Inspection,
  type Pick,
} from './Panels'
import { cohortSummary, paperStatistics, scored, smallCohort } from './statistics'
import './insights.css'

type View = AnalysisReport['data']['kind']
const views = [
  ['overview', 'Overview', ChartColumn],
  ['questions', 'Questions', ClipboardList],
  ['groups', 'Groups', Users],
  ['history', 'History', ChartSpline],
] as const

function ReadingGuide({ view }: { view: View }) {
  return (
    <details className="ix-guide">
      <summary>How to read these figures</summary>
      <div>
        <p>
          <b>Scores.</b> Each ready or reviewed script counts once. Pending and excluded scripts are left out.
          Overall scores use the paper’s final marking rules. SD means population standard deviation.
          Quartiles use linear interpolation.
        </p>
        <p>
          <b>Participation.</b> Active questions exclude dropped questions and questions credited to everyone.
          Answered means a response on an active question, including a written mark of zero. Full credit means
          an accepted answer or full marks. Rates use all active responses, including blanks.
        </p>
        {(view === 'questions' || view === 'overview') && (
          <>
            <p>
              <b>Corrected item–total correlation.</b> Pearson’s r compares the mark on this question with the
              sum of all other active marks. Values near +1 indicate a strong positive relationship. Negative
              values deserve a closer look. A dash means fewer than three scores, no variation or an
              unavailable measure.
            </p>
            <p>
              <b>Upper and lower groups.</b> With at least eight scripts, we use the top and bottom quarters
              by marks on the other active questions. We round group sizes up and keep all ties. If groups
              overlap, no comparison is shown. The gap is the upper full-credit rate minus the lower rate in
              percentage points (pp). These comparisons use marks before total adjustments or best-of rules.
            </p>
            <p>
              <b>Review prompts.</b> For 20 or more scored scripts, we flag r of −0.10 or below and blank
              rates of at least 30%. We also flag a non-key response given by at least five people and 25% of
              the upper group when it outnumbers fully correct responses in that group.
            </p>
            <p>
              <b>Batch checks.</b> We flag a blank rate at least 20 percentage points higher than the other
              scans in this selection, with at least ten scans on each side. Manual entries are left out.
              Prompts never change marks.
            </p>
          </>
        )}
        {(view === 'groups' || view === 'history') && (
          <p>
            <b>Comparisons.</b> Different papers may cover different material. Group and competition
            differences can reflect who entered. For groups, matching fields and values are combined without
            regard to case or extra spaces. A group is defined by its label, independent of house points.
          </p>
        )}
      </div>
    </details>
  )
}

export default function Insights() {
  const { project, results, pending, nav, go } = useDesk()
  const { preset } = project
  const papers = preset.papers
  const initId = papers.length === 1 ? papers[0].id : (papers.find((p) => p.id === nav.id)?.id ?? '')
  const initial = views.find(([k]) => k === nav.tab)?.[0] ?? 'overview'
  const [view, show] = useState<View>(initial)
  const [paperId, setPaper] = useState(
    initId || (initial === 'questions' ? (results[0]?.paper.id ?? papers[0].id) : '')
  )
  const [filters, apply] = useState<Slice[]>([])
  const [index, setIndex] = useState(0)
  const [by, setBy] = useState('')
  const [order, sort] = useState<GroupOrder>('alpha')
  const [past, setPast] = useState<Profile[]>([])
  const [histId, selectHistory] = useState(initId)
  const [inspection, inspect] = useState<Inspection>()
  const [saving, save] = useState(false)
  const bar = useRef<HTMLDivElement>(null)

  const dims = useMemo(() => dimensionsFor(project), [preset, project.houseSettings])
  const paper = papers.find((p) => p.id === paperId)
  const counts = useMemo(() => {
    const n = new Map<string, number>()
    for (const r of results) if (scored(r)) n.set(r.paper.id, 1 + (n.get(r.paper.id) ?? 0))
    return n
  }, [results])
  const total = useMemo(() => [...counts.values()].reduce((a, b) => a + b, 0), [counts])
  const base = useMemo(
    () => (paper ? results.filter((r) => r.paper.id === paper.id) : results),
    [results, paper]
  )
  const rows = useMemo(() => filterRows(base, dims, filters), [base, dims, filters])
  const stats = useMemo(() => cohortSummary(rows), [rows])
  const single =
    paper ?? (rows.length && rows.every((r) => r.paper.id === rows[0].paper.id) ? rows[0].paper : null)
  const needsItems = view === 'overview' || view === 'questions'
  const items = useMemo(
    () => (needsItems && single && rows.length ? paperStatistics(single, rows) : null),
    [single, rows, needsItems]
  )
  const groupOptions = useMemo(
    () =>
      dims.filter(
        (d) =>
          d.key === 'paper' ||
          rows.some((r) => d.value(r) !== null && (d.key !== 'year' || r.paper.year.trim() !== ''))
      ),
    [rows, dims]
  )
  const group =
    groupOptions.find((d) => d.key === by) ??
    groupOptions.find((d) => d.key === 'house') ??
    groupOptions.find((d) => !['paper', 'year'].includes(d.key)) ??
    groupOptions[0]
  const grouped = useMemo(() => (view === 'groups' ? compareGroups(rows, group) : null), [rows, group, view])
  const groups = useMemo(() => sortedGroups(grouped?.groups ?? [], order), [grouped, order])
  const current = useMemo(
    () => (view === 'history' ? profileFor(project, histId, results) : null),
    [project, results, histId, view]
  )

  function scope(labels: boolean) {
    const filtersText = labels
      ? filters.map(
          (f) => (dims.find((d) => d.key === f.key)?.label ?? 'Field') + ' ' + (f.value || 'Unrecorded')
        )
      : filters.length
        ? [filters.length + ' filter' + (filters.length > 1 ? 's' : '') + ' applied']
        : []
    return [paper?.code ?? 'All papers', count(rows.length) + ' scored', ...filtersText].join(' · ')
  }
  function report(labels: boolean): AnalysisReport {
    const common = {
      title: preset.name,
      season: preset.season,
      scope: scope(labels),
      confirmed: project.confirmed,
    }
    if (view === 'history' && current)
      return {
        ...common,
        scope: 'Whole papers · ' + (past.length + 1) + ' entries',
        data: { kind: view, series: [...past, current] },
      }
    if (view === 'questions' && items) return { ...common, data: { kind: view, stats, items: items.items } }
    if (view === 'groups' && grouped)
      return {
        ...common,
        data: {
          kind: view,
          stats,
          by: labels ? group.label : 'group number',
          groups: groups.map((g) => ({ name: labels ? g.label : 'Group ' + g.number, stats: g.stats })),
          omitted: grouped.missing,
        },
      }
    const bins = histogram(rows, scaleFor(rows), 10).bins.map((b) => ({ label: b.label, n: b.rows.length }))
    return { ...common, data: { kind: 'overview', stats, bins } }
  }
  function selectPaper(id: string) {
    setPaper(id)
    setIndex(0)
  }
  function switchTo(next: View) {
    if (next === 'questions' && !paper)
      selectPaper(single?.id ?? rows[0]?.paper.id ?? results[0]?.paper.id ?? papers[0].id)
    if (next === 'history' && !past.length) selectHistory(paper?.id ?? '')
    show(next)
  }
  function returnToBar() {
    requestAnimationFrame(() => {
      bar.current
        ?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
        ?.focus({ preventScroll: true })
      bar.current?.scrollIntoView({ block: 'nearest' })
    })
  }
  function openItem(id: string, i: number) {
    setPaper(id)
    setIndex(i)
    show('questions')
    returnToBar()
  }
  function filterGroup(g: GroupResult) {
    if (group.key === 'paper') selectPaper(g.rows[0].paper.id)
    else
      apply([...filters.filter((f) => f.key !== group.key), { key: group.key, value: g.key ? g.label : '' }])
    show('overview')
    returnToBar()
  }
  const pick: Pick = (title, rows) => {
    if (rows.length) inspect({ title, rows, updated: project.updated })
  }
  const empty = !rows.length
  const canSave =
    view === 'history'
      ? !!current?.counts.scored
      : !empty && (view !== 'groups' || !!groups.length) && (view !== 'questions' || !!items?.items.length)
  const context = [preset.name, preset.season, scope(false), statusLabel(project.confirmed)]
    .filter(Boolean)
    .join(' · ')
  const excluded = project.scripts.length - total - pending

  return (
    <>
      <Header sub="Explore scores, responses and differences between groups.">
        <button className="btn" onClick={() => go('rounds')}>
          <Layers />
          Follow-on rounds
          <ArrowRight />
        </button>
        <button className="btn primary" disabled={!canSave} onClick={() => save(true)}>
          <ArrowDownToLine />
          Export analysis
        </button>
      </Header>
      <div className="ix-page">
        <div className="ix-bar" ref={bar}>
          <div className="ix-views" role="group" aria-label="Analysis views">
            {views.map(([key, title, Icon]) => (
              <button key={key} aria-pressed={view === key} onClick={() => switchTo(key)}>
                <Icon size={16} />
                {title}
              </button>
            ))}
          </div>
          <span className={'ix-label' + (project.confirmed ? '' : ' ix-draft')}>
            {statusLabel(project.confirmed)}
          </span>
        </div>
        {current ? (
          <History
            current={current}
            past={past}
            change={setPast}
            id={histId}
            setId={selectHistory}
            papers={papers}
          />
        ) : (
          <>
            <div className="ix-scope">
              <label>
                Paper
                <select
                  className="input compact"
                  aria-label="Analysis paper"
                  value={paperId}
                  onChange={(e) => selectPaper(e.target.value)}
                >
                  {papers.length > 1 && view !== 'questions' && (
                    <option value="">All papers ({count(total)})</option>
                  )}
                  {papers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.title} ({count(counts.get(p.id) ?? 0)})
                    </option>
                  ))}
                </select>
              </label>
              <Filters dims={dims} filters={filters} apply={apply} rows={rows} />
              {!!(pending || excluded) && (
                <small>
                  {count(pending)} pending · {count(Math.max(0, excluded))} excluded across all papers
                </small>
              )}
            </div>
            {empty ? (
              <section className="card ix-empty">
                <ChartNoAxesCombined size={32} />
                <h2>{total ? 'No scored scripts match this selection' : 'No scored scripts yet'}</h2>
                {total ? (
                  <>
                    <p>Choose a paper with scored scripts or remove a filter.</p>
                    {!!filters.length && (
                      <button className="btn" onClick={() => apply([])}>
                        Show all groups
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      Ready and reviewed scripts will appear here. Pending and excluded scripts stay out of
                      analysis.
                    </p>
                    <div className="ix-inline">
                      {pending > 0 && (
                        <button className="btn primary" onClick={() => go('review')}>
                          Review scripts
                        </button>
                      )}
                      <button className="btn" onClick={() => go('scan')}>
                        Scan inbox
                      </button>
                      <button className="btn" onClick={() => go('marking')}>
                        Enter marks
                      </button>
                    </div>
                  </>
                )}
              </section>
            ) : (
              <>
                <SummaryStrip stats={stats} total={paper ? (counts.get(paper.id) ?? 0) : total} />
                {(stats.maximum === null || stats.relative) && (
                  <NoticeBox type={stats.relative ? 'info' : 'warn'}>
                    {stats.relative
                      ? 'Papers have different maxima. Each score is a percentage of the available marks on its paper.'
                      : 'Papers have different maxima and at least one maximum is zero or less. Scores are shown in raw marks. Choose a single paper to compare like with like.'}
                  </NoticeBox>
                )}
                {rows.length < smallCohort && (
                  <small className="ix-caution">
                    This selection contains fewer than 20 scripts. Treat patterns with care and protect
                    individual results.
                  </small>
                )}
                {view === 'overview' && (
                  <Overview
                    rows={rows}
                    stats={stats}
                    context={context}
                    pick={pick}
                    questionData={items}
                    inspectQ={(i) => single && openItem(single.id, i)}
                    allPapers={papers}
                    selectPaper={(id) => openItem(id, 0)}
                  />
                )}
                {view === 'questions' &&
                  items &&
                  (items.items.length ? (
                    <Items key={paperId} data={items} index={index} choose={setIndex} pick={pick} />
                  ) : (
                    <NoticeBox>This paper has no questions to analyse.</NoticeBox>
                  ))}
                {view === 'groups' && grouped && (
                  <CompareGroups
                    key={JSON.stringify([group.key, paperId, filters])}
                    groups={groups}
                    missing={grouped.missing}
                    group={group}
                    dims={groupOptions}
                    choose={setBy}
                    sort={sort}
                    order={order}
                    pick={pick}
                    apply={filterGroup}
                  />
                )}
              </>
            )}
          </>
        )}
        <ReadingGuide view={view} />
      </div>
      {inspection && <Inspect selection={inspection} close={() => inspect(undefined)} />}
      {saving && (
        <ExportAnalysis
          makeReport={report}
          close={() => save(false)}
          labelsAvailable={view !== 'history' && (!!filters.length || view === 'groups')}
        />
      )}
    </>
  )
}
