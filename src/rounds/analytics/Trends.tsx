import { useMemo, useState } from 'react'
import { count, marks } from '../../analysis/metrics'
import { Labeled } from '../../ui/common'
import {
  cautionN,
  changeNames,
  distribution,
  matchedTrack,
  statusNames,
  type Candidate,
  type Eligibility,
  type RoundSummary,
  type Stage,
  type compareGroups,
} from './cohort'
import { MeasureBar, Pager, pageOf } from './Charts'
import { bandLabel, correlation, empty, fraction, metric, pp, rate } from './format'
import { slice, type Selection, type Slice } from './grouping'
import { transitions } from './transitions'

export type OpenList = (scope: Selection, subset?: Slice) => void

function Participation({
  stats: t,
  show,
  register,
}: {
  stats: RoundSummary
  show: OpenList
  register: Eligibility
}) {
  return (
    <section className="card ra2-pane">
      <h3>Participation</h3>
      <p>
        <b>
          {count(t.present)} of {count(t.active)}
        </b>{' '}
        active entries recorded present{t.active ? ' (' + fraction(t.present, t.active) + ')' : ''}. Withdrawn
        entries do not count towards attendance.
      </p>
      <div className="ra2-bars">
        {(['scored', 'unfinished', 'pending', 'absent', 'withdrawn'] as const).map((key) => (
          <MeasureBar
            key={key}
            title={statusNames[key]}
            n={t.statuses[key]}
            total={t.entered}
            action={() => show(key)}
            tone={key === 'scored' ? 'teal' : key === 'pending' || key === 'unfinished' ? 'amber' : 'accent'}
          />
        ))}
      </div>
      <small>Bars show shares of all entries. Pending attendance is still unknown.</small>
      {register && (
        <div className="ra2-register">
          <h4>{register.invited ? 'Invitations' : 'Eligibility'} at the last register review</h4>
          <p>
            <b>
              {count(register.entered)} of {count(register.eligible)}
            </b>{' '}
            {register.invited ? 'invited' : 'eligible'} candidates entered. Of these,{' '}
            {count(register.present)} attended and {count(register.scored)} received scores.
          </p>
          {register.extra > 0 && <small>Other entries outside this list · {count(register.extra)}</small>}
        </div>
      )}
    </section>
  )
}
function Movement({ stats: t, baseline, show }: { stats: RoundSummary; baseline: Stage; show: OpenList }) {
  return (
    <section className="card ra2-pane">
      <h3>Matched scores</h3>
      <p>
        {count(t.pairs)} of {count(t.entered)} entries have scores here and in <b>{baseline.title}</b> with a
        positive maximum in both.
      </p>
      {t.pairs ? (
        <>
          <div className="ra2-trio">
            <div>
              Earlier mean<strong>{rate(t.before?.mean)}</strong>
            </div>
            <div>
              Current mean<strong>{rate(t.after?.mean)}</strong>
            </div>
            <div>
              Mean change<strong>{pp(t.change?.mean)}</strong>
            </div>
          </div>
          <div className="ra2-bars">
            {(['higher', 'equal', 'lower'] as const).map((key) => (
              <MeasureBar
                key={key}
                title={changeNames[key]}
                n={t.changes[key]}
                total={t.pairs}
                action={() => show(key)}
                tone={key === 'higher' ? 'teal' : key === 'equal' ? 'accent' : 'amber'}
              />
            ))}
          </div>
          <small>
            Median change {pp(t.change?.median)}. Changes use percentage points (pp). Paper difficulty and
            entry rules can affect scores.
          </small>
          <small>
            {t.correlation != null
              ? 'Pearson correlation r = ' + correlation(t.correlation) + '.'
              : t.pairs < cautionN
                ? 'Fewer than 10 pairs. Interpret changes cautiously.'
                : 'No correlation because at least one set of percentages is constant.'}
          </small>
        </>
      ) : (
        <small>Complete marks for the same candidates in both rounds to compare percentages.</small>
      )}
      {t.changes.unpaired > 0 && (
        <button className="link" onClick={() => show('unpaired')}>
          Show {count(t.changes.unpaired)} without a comparison
        </button>
      )}
    </section>
  )
}
function BandGrid({ rows, show }: { rows: Candidate[]; show: OpenList }) {
  const { labels, cells, totals } = useMemo(() => transitions(rows), [rows])
  const [shares, toggle] = useState(false)
  const peak = Math.max(...cells.flat().map((c) => c.length))
  const spoken = (label: string) => label.replace('–<', ' to under ').replace('–', ' to ')
  return (
    <>
      <div className="split wrap">
        <p>Read each earlier band across to the current band. Select a value to view candidates.</p>
        <Labeled label="Cell values">
          <select
            className="input compact"
            value={shares ? 'share' : 'count'}
            onChange={(e) => toggle(e.target.value === 'share')}
          >
            <option value="count">Candidate count</option>
            <option value="share">% of earlier band</option>
          </select>
        </Labeled>
      </div>
      <div className="ra2-scroll">
        <table className="table ra2-transitions" aria-label="Earlier and current score bands">
          <thead>
            <tr>
              <th scope="col">Earlier / current</th>
              {labels.map((label) => (
                <th scope="col" key={label} aria-label={'Current ' + spoken(label)}>
                  {label}
                </th>
              ))}
              <th scope="col">Pairs</th>
            </tr>
          </thead>
          <tbody>
            {cells.map((line, i) => (
              <tr key={i}>
                <th scope="row" aria-label={'Earlier ' + spoken(labels[i])}>
                  {labels[i]}
                </th>
                {line.map((subset, j) => {
                  const n = subset.length
                  const label = 'Earlier ' + spoken(labels[i]) + ' · Current ' + spoken(labels[j])
                  const value = shares ? fraction(n, totals[i]) : count(n)
                  const share = n ? n / (shares ? totals[i] : peak) : 0
                  return (
                    <td key={j}>
                      {n ? (
                        <button
                          type="button"
                          className="ra2-cell"
                          aria-label={
                            label +
                            ' · ' +
                            count(n) +
                            (n === 1 ? ' candidate' : ' candidates') +
                            ' · ' +
                            fraction(n, totals[i]) +
                            ' of earlier band'
                          }
                          style={{
                            backgroundColor:
                              'color-mix(in srgb, var(--teal) ' + (7 + share * 24) + '%, var(--paper))',
                          }}
                          onClick={() => show('scored', slice(label, subset))}
                        >
                          {value}
                        </button>
                      ) : (
                        value
                      )}
                    </td>
                  )
                })}
                <td>
                  <strong>{count(totals[i])}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        Only matched scores contribute. Stronger shading indicates larger values. Scores can rise or fall
        within the same band.
      </small>
    </>
  )
}

function Spread({ stats, rows, show }: { stats: RoundSummary; rows: Candidate[]; show: OpenList }) {
  const bins = useMemo(() => distribution(rows), [rows])
  const [paired, toggle] = useState(false)
  const grid = paired && stats.pairs > 0
  if (!stats.marks) return null
  const s = stats.marks
  return (
    <section className="card ra2-pane">
      <div className="split wrap">
        <h3>{grid ? 'Earlier and current score bands' : 'Mark distribution'}</h3>
        {stats.pairs > 0 && (
          <button className="link" onClick={() => toggle(!grid)}>
            {grid ? 'Show mark distribution' : 'Compare score bands'}
          </button>
        )}
      </div>
      {grid ? (
        <BandGrid rows={rows} show={show} />
      ) : (
        <>
          <p>Select a range to see the candidates. Only complete results contribute.</p>
          <div className="ra2-spread">
            <div className="ra2-bars">
              {bins.map((b, i) => (
                <MeasureBar
                  key={i}
                  title={bandLabel(b)}
                  n={b.rows.length}
                  total={stats.statuses.scored}
                  action={() => show('scored', slice(bandLabel(b) + ' marks', b.rows))}
                />
              ))}
            </div>
            <dl className="ra2-dl">
              {[
                ['Lowest mark', marks(s.min)],
                ['Lower quartile', marks(s.lower)],
                ['Median', marks(s.median)],
                ['Upper quartile', marks(s.upper)],
                ['Highest mark', marks(s.max)],
                ['Standard deviation', metric(s.deviation)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
    </section>
  )
}

export function Trends({
  stats: t,
  baseline,
  rows,
  show,
  register,
}: {
  stats: RoundSummary
  baseline: Stage
  rows: Candidate[]
  show: OpenList
  register: Eligibility
}) {
  return (
    <>
      <div className="ra2-split">
        <Participation stats={t} show={show} register={register} />
        <Movement stats={t} baseline={baseline} show={show} />
      </div>
      <Spread stats={t} rows={rows} show={show} />
      <details className="ra2-explainer">
        <summary>How these comparisons work</summary>
        <p>
          Each match uses the original script, even after a name correction. The comparison uses current
          results. A missing or unfinished score stays out of the pair. A completed zero counts.
        </p>
        <p>
          Subtract the earlier percentage from this round’s percentage. A rise from 60% to 65% is +5 pp.
          Different difficulty, scoring rules and entry criteria can change these figures. A gain alone does
          not demonstrate improved ability.
        </p>
        <p>
          Pearson’s r measures the linear association between the two sets of percentages, from −1 to +1. We
          show it for at least ten matched candidates with variation in both. Standard deviation uses the
          whole scored group.
        </p>
      </details>
    </>
  )
}

export function Track({
  earlier,
  target,
  rows,
  show,
}: {
  earlier: Stage[]
  target: Stage
  rows: Candidate[]
  show: OpenList
}) {
  const { matched, stages } = useMemo(() => matchedTrack(earlier, target, rows), [earlier, target, rows])
  return (
    <section className="card ra2-pane">
      <div className="split wrap">
        <h3>Progress across all stages</h3>
        {matched.length > 0 && (
          <button className="link" onClick={() => show('scored', slice('Scored at every stage', matched))}>
            View matched candidates
          </button>
        )}
      </div>
      <p>
        {count(matched.length)} of {count(rows.length)} entries have comparable scores at every stage of this
        track. {matched.length > 0 && 'Each row follows the same candidates from the opening papers onwards.'}
      </p>
      {matched.length > 0 && (
        <>
          <div className="ra2-scroll ra2-items">
            <table className="table" aria-label="Same candidates across all stages">
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col">Mean</th>
                  <th scope="col">Median</th>
                  <th scope="col">Mean change</th>
                </tr>
              </thead>
              <tbody>
                {stages.map(({ title, mean, median, change }, i) => (
                  <tr key={i}>
                    <th scope="row">{title}</th>
                    <td>
                      {rate(mean)}
                      {mean !== null && mean >= 0 && mean <= 100 && (
                        <span className="ra2-track" aria-hidden="true">
                          <i style={{ width: mean + '%' }} />
                        </span>
                      )}
                    </td>
                    <td>{rate(median)}</td>
                    <td>{pp(change)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            Change is measured against the preceding stage.{' '}
            {matched.length < cautionN && 'Fewer than 10 complete histories. Interpret trends cautiously.'}
          </small>
        </>
      )}
    </section>
  )
}

export function GroupTable({
  groups,
  label,
  picked,
  pick,
  baseline,
}: {
  groups: ReturnType<typeof compareGroups>
  label: string
  picked: string
  pick: (key: string) => void
  baseline: Stage
}) {
  const [page, setPage] = useState(0)
  const size = 12,
    p = pageOf(page, size, groups.length)
  if (groups.length <= 1) return null
  return (
    <section className="card ra2-pane">
      <div className="split wrap">
        <h3>Compare by {label.toLocaleLowerCase('en-GB')}</h3>
        {picked && (
          <button className="link" onClick={() => pick('')}>
            Show all entries
          </button>
        )}
      </div>
      <p>
        Groups use the opening records. The entry rate counts how many scored candidates in{' '}
        <b>{baseline.title}</b> entered this round, including withdrawals. Select a group to filter the views
        above.
      </p>
      <div className="ra2-scroll">
        <table className="table" aria-label={'Compare groups by ' + label}>
          <thead>
            <tr>
              <th scope="col">{label}</th>
              <th scope="col">Entry rate</th>
              <th scope="col">Entries</th>
              <th scope="col">Present</th>
              <th scope="col">Scored</th>
              <th scope="col">Mean</th>
              <th scope="col">Pairs</th>
              <th scope="col">Mean change</th>
            </tr>
          </thead>
          <tbody>
            {groups.slice(p * size, (p + 1) * size).map(({ key, label: group, stats: s }) => (
              <tr key={key} data-selected={picked === key}>
                <th scope="row">
                  <button
                    className="link"
                    aria-pressed={picked === key}
                    onClick={() => pick(picked === key ? '' : key)}
                  >
                    {group}
                  </button>
                </th>
                <td>
                  {s.sourceCount
                    ? count(s.sourceMembers) +
                      '/' +
                      count(s.sourceCount) +
                      ' · ' +
                      fraction(s.sourceMembers, s.sourceCount)
                    : empty}
                </td>
                <td>{count(s.entered)}</td>
                <td>{count(s.present)}</td>
                <td>{count(s.statuses.scored)}</td>
                <td>{rate(s.percentages?.mean)}</td>
                <td>{count(s.pairs)}</td>
                <td>{pp(s.change?.mean)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={p} step={size} total={groups.length} setPage={setPage} what="groups" />
      <small>Small groups can vary widely and can reveal individual results. Keep this table private.</small>
    </section>
  )
}
