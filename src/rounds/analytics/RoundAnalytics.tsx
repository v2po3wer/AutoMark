import { useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, Download, FileSpreadsheet, FileText } from 'lucide-react'
import { count } from '../../analysis/metrics'
import { Labeled, Modal, NoticeBox, Tabs, useDesk } from '../../ui/common'
import {
  baselines,
  buildIndex,
  compareGroups,
  eligibility,
  entrants,
  matchedTrack,
  roundSummary,
  type RoundIndex,
  type Stage,
} from './cohort'
import { fraction, meanMark, rate } from './format'
import { roundItems } from './items'
import { staffSummary, summaryCSV, type StaffSummary } from './summary'
import { Candidates } from './Candidates'
import { GroupTable, Track, Trends } from './Trends'
import { QuestionView } from './QuestionView'
import type { Selection, Slice } from './grouping'
import './analytics.css'

type Page = 'movement' | 'items' | 'people'

function Downloads({ report, close }: { report: StaffSummary; close: () => void }) {
  const { project, run, save } = useDesk()
  function exportReport(pdf: boolean) {
    close()
    void run('Preparing round summary', async () => {
      if (!pdf) return save('Follow-on summary.csv', summaryCSV(report))
      const { performancePdf } = await import('./report')
      return save('Follow-on summary.pdf', await performancePdf(project.preset, report))
    })
  }
  return (
    <Modal
      title="Staff summary"
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn" onClick={() => exportReport(false)}>
            <FileSpreadsheet /> Save summary CSV
          </button>
          <button className="btn primary" onClick={() => exportReport(true)}>
            <FileText /> Save staff PDF
          </button>
        </>
      }
    >
      <div className="stack tight">
        <h3>
          {report.title} · {report.state}
        </h3>
        <p>
          The summary covers <b>all {count(report.totals.entered)} entries</b>, regardless of filters. It
          compares this round with {report.baseline}.
        </p>
        <p>
          Files include stage titles, attendance, score statistics and any question analysis. They omit
          candidate details, response values and answer keys.
        </p>
        <NoticeBox type="warn">
          Small groups may reveal individual results. Check stage titles for names and keep these files
          private.
        </NoticeBox>
      </div>
    </Modal>
  )
}
function Glance({ title, value, detail }: { title: string; value: string; detail: ReactNode }) {
  return (
    <div>
      <span>{title}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  )
}

function Focus({ index, target, candidateId }: { index: RoundIndex; target: Stage; candidateId?: string }) {
  const round = target.round!
  const allEarlier = useMemo(() => baselines(index, target), [index, target])
  const [from, chooseFrom] = useState(allEarlier[0].id)
  const [key, chooseKey] = useState(index.groups[0].key)
  const [picked, pick] = useState('')
  const [page, choosePage] = useState<Page>(candidateId ? 'people' : 'movement')
  const [downloads, download] = useState(false)
  const [list, listFilter] = useState<{ scope: Selection; subset?: Slice; firstId?: string }>({
    scope: 'all',
    firstId: candidateId,
  })
  const baseline = allEarlier.find((s) => s.id === from) ?? allEarlier[0]
  const provisional = !target.confirmed || !baseline.confirmed
  const group = index.groups.find((g) => g.key === key) ?? index.groups[0]
  const data = useMemo(() => entrants(index, target, baseline), [index, target, baseline])
  const totals = useMemo(() => roundSummary(data, baseline.scores.size), [data, baseline])
  const groups = useMemo(() => compareGroups(index, data, baseline, group), [index, data, baseline, group])
  const selected = groups.find((g) => g.key === picked)
  const rows = selected?.rows ?? data,
    stats = selected?.stats ?? totals
  const register = useMemo(
    () => eligibility(index, round, rows, selected ? { group, key: selected.key } : undefined),
    [index, round, rows, group, selected]
  )
  function reset() {
    pick('')
    listFilter({ scope: 'all' })
  }
  const views: [Page, string][] = [
    ['movement', 'Progress'],
    ['people', 'Candidates'],
  ]
  if (!round.totalOnly) views.push(['items', 'Questions'])
  function show(scope: Selection, subset?: Slice) {
    listFilter({ scope, subset })
    choosePage('people')
  }
  return (
    <div className="ra2 stack" role="region" aria-label={'Analysis of ' + target.title}>
      <section className="card ra2-pane">
        <div className="ra2-controls ra2-filter">
          <Labeled label="Compare with">
            <select
              className="input"
              value={baseline.id}
              disabled={allEarlier.length === 1}
              onChange={(e) => {
                chooseFrom(e.target.value)
                reset()
              }}
            >
              {allEarlier.map((b) => (
                <option value={b.id} key={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Group by">
            <select
              className="input"
              value={group.key}
              onChange={(e) => {
                chooseKey(e.target.value)
                reset()
              }}
            >
              {index.groups.map((g) => (
                <option value={g.key} key={g.key}>
                  {g.label}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Show group">
            <select
              className="input"
              value={selected?.key ?? ''}
              onChange={(e) => {
                pick(e.target.value)
                listFilter({ scope: 'all' })
              }}
            >
              <option value="">All groups</option>
              {groups.map((g) => (
                <option value={g.key} key={g.key}>
                  {g.label} ({count(g.stats.entered)})
                </option>
              ))}
            </select>
          </Labeled>
          <button className="btn" onClick={() => download(true)}>
            <Download /> Staff summary
          </button>
        </div>
        <div aria-live="polite" className="ra2-glance">
          <Glance
            title="Entries"
            value={count(stats.entered)}
            detail={
              stats.sourceCount
                ? count(stats.sourceMembers) + ' of ' + count(stats.sourceCount) + ' earlier results'
                : 'No earlier results'
            }
          />
          <Glance
            title="Present"
            value={count(stats.present)}
            detail={
              stats.active
                ? fraction(stats.present, stats.active) + ' of active entries'
                : 'No active entries'
            }
          />
          <Glance
            title="Scored"
            value={count(stats.statuses.scored)}
            detail={count(stats.statuses.pending + stats.statuses.unfinished) + ' outstanding'}
          />
          <Glance
            title="Mean mark"
            value={meanMark(stats.marks?.mean)}
            detail={stats.percentages ? rate(stats.percentages.mean) + ' of maximum' : 'No scored entries'}
          />
        </div>
        {round.confirmedAt && !target.confirmed && (
          <small>Comparisons are provisional until the earlier results have been reviewed.</small>
        )}
      </section>
      <div className="split wrap">
        <Tabs
          list={views}
          value={page}
          onChange={(view) => {
            listFilter({ scope: 'all' })
            choosePage(view)
          }}
          label="Performance views"
        />
        {page === 'movement' && (
          <button className="link" onClick={() => show('all')}>
            Candidate histories <ArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
      {page === 'movement' && (
        <>
          <Trends stats={stats} rows={rows} show={show} baseline={baseline} register={register} />
          {allEarlier.length > 1 && rows.length > 0 && (
            <Track earlier={allEarlier} target={target} rows={rows} show={show} />
          )}
          <GroupTable
            key={group.key}
            groups={groups}
            label={group.label}
            picked={selected?.key ?? ''}
            pick={pick}
            baseline={baseline}
          />
        </>
      )}
      {page === 'people' && (
        <Candidates
          key={JSON.stringify([baseline.id, group.key, picked])}
          {...{ index, rows, target, baseline }}
          initialScope={list.scope}
          subset={list.subset}
          firstId={list.firstId}
        />
      )}
      {page === 'items' && !round.totalOnly && (
        <QuestionView rows={rows} items={roundItems(round, rows)} show={show} />
      )}
      {downloads && (
        <Downloads
          report={staffSummary(
            target,
            baseline,
            totals,
            roundItems(round, data),
            provisional,
            allEarlier.length > 1 ? matchedTrack(allEarlier, target, data).stages : [],
            eligibility(index, round, data)
          )}
          close={() => download(false)}
        />
      )}
    </div>
  )
}

export default function RoundAnalytics({ roundId, candidateId }: { roundId?: string; candidateId?: string }) {
  const { project, results } = useDesk()
  const index = useMemo(() => buildIndex(project, results), [project, results])
  const id = roundId || project.progression?.rounds.at(-1)?.id
  const target = id ? index.stages.get(id) : undefined
  if (!target?.round) return <NoticeBox>Create a follow-on round to track scores and attendance.</NoticeBox>
  return (
    <Focus
      key={JSON.stringify([target.id, candidateId])}
      index={index}
      target={target}
      candidateId={candidateId}
    />
  )
}
