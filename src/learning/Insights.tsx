import { useState, useMemo } from 'react'

import { annual, development, type Publication } from './publications'
import { renderPDF, word } from './publicationFiles'
import { programme } from './programme'
import { type Person, fmt, norm, pct, mean, timeline } from './data'
import { type Learning } from './schema'
import { useDesk, NoticeBox } from '../ui/common'
import { csv, filename } from '../core/io'
import { evaluate, collect, trajectory, series, trends, conversion, paperGroups, stagesOf } from './evidence'
import { detail, associate, linked } from './matching'
import { zipSync } from 'fflate'
import { fixedRound } from '../data/follow'
import type { ReactNode } from 'react'
type Edit = { study: Learning; store: (patch: Partial<Learning>) => boolean }
function Grid({ head, body }: { head: string[]; body: ReactNode[][] }) {
  return (
    <div className="lrtable">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, i) => (
            <tr key={i}>
              {row.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!body.length && <p>No results in this selection.</p>}
    </div>
  )
}
function Plot({ rows, trend }: { rows: { label: string; value: number }[]; trend?: boolean }) {
  if (trend && rows.length > 1) {
    const x = (i: number) => 46 + (i * 510) / (rows.length - 1),
      y = (v: number) => 151 - v * 1.26
    return (
      <svg className="insplot" role="img" aria-label="Opening percentile by season" viewBox="0 0 600 190">
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            <text x="9" y={y(t) + 4}>
              {t}
            </text>
            <line x1="37" x2="576" y1={y(t)} y2={y(t)} stroke="var(--border)" />
          </g>
        ))}
        <polyline
          points={rows.map((r, i) => [x(i), y(r.value)].join(',')).join(' ')}
          fill="none"
          stroke="var(--teal)"
          strokeWidth="3"
        />
        {rows.map((r, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(r.value)} r={5} fill="var(--teal)">
              <title>{r.label + ' · ' + fmt(r.value)}</title>
            </circle>
            {i % Math.ceil(rows.length / 8) === 0 && (
              <>
                <text x={x(i)} textAnchor="middle" y={y(r.value) - 10}>
                  {fmt(r.value)}
                </text>
                <text x={x(i)} textAnchor="middle" y="178">
                  {r.label.slice(0, 10)}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
    )
  }
  return (
    <div>
      {rows.map((r, i) => (
        <div className="insbar" key={i}>
          <span>{r.label}</span>
          <meter min={0} max={100} value={Number.isFinite(r.value) ? r.value : 0} />
          <b>{pct(r.value)}</b>
        </div>
      ))}
    </div>
  )
}
function Stats({ values }: { values: [string, ReactNode][] }) {
  return (
    <div className="lrgrid">
      {values.map(([l, v]) => (
        <div key={l} className="insmetric">
          <small>{l}</small>
          <b>{v}</b>
        </div>
      ))}
    </div>
  )
}
function Files({ doc, name, editable = false }: { doc: Publication; name: string; editable?: boolean }) {
  const { save, run, project } = useDesk()
  return (
    <div className="lrbar">
      <button
        className="btn primary"
        disabled={!project.confirmed}
        onClick={() =>
          void run('Preparing document', async () =>
            save(filename(name) + '.pdf', await renderPDF(project, doc))
          )
        }
      >
        Save {doc.title} PDF
      </button>
      {editable && (
        <button
          className="btn"
          disabled={!project.confirmed}
          onClick={() =>
            void run('Preparing Word document', async () => save(filename(name) + '.docx', word(doc)))
          }
        >
          Save editable Word document
        </button>
      )}
    </div>
  )
}
export function Annual({ rows, all }: { rows: Person[]; all: Person[] }) {
  const { project } = useDesk()
  const [pub, change] = useState(true)
  const doc = useMemo(
    () =>
      project.confirmed && rows.length && (!pub || rows.length >= 10)
        ? annual(project, rows, all, pub)
        : null,
    [project, rows, all, pub]
  )
  return (
    <>
      <div className="lrbox">
        <h2>Annual competition report</h2>
        <div className="lrbar">
          {['Anonymised', 'Staff only'].map((n, i) => (
            <button key={n} className={'btn ' + (pub === !i ? 'primary' : '')} onClick={() => change(!i)}>
              {n}
            </button>
          ))}
        </div>
        <p>
          {pub
            ? 'Names, identifiers, custom labels and the school crest are removed. Review the aggregates for local identification risks before sharing.'
            : 'Private. This edition includes group names and named pupils for staff review.'}
        </p>
        {doc ? (
          <Files doc={doc} name={'Annual report - ' + (pub ? 'anonymised' : 'private staff')} editable />
        ) : (
          <NoticeBox>Confirm results first. Anonymised reports require at least ten competitors.</NoticeBox>
        )}
      </div>
      {doc && (
        <article className="lrbox insdoc">
          <small>{doc.subtitle}</small>
          <h2>{doc.title}</h2>
          {doc.blocks.map((v, i) =>
            v.kind === 'chart' ? (
              <Plot key={i} {...v} />
            ) : v.kind === 'table' ? (
              <Grid key={i} head={v.headers} body={v.rows} />
            ) : v.kind === 'text' ? (
              <p key={i}>{v.text}</p>
            ) : (
              <h3 key={i}>{v.text}</h3>
            )
          )}
        </article>
      )}
    </>
  )
}
const two = (r: number) => (Number.isFinite(r) ? r.toFixed(2) : '—')
export function Quality({ study, store, rows, all }: Edit & { rows: Person[]; all: Person[] }) {
  const [paper, choose] = useState(''),
    [stage, change] = useState(''),
    [number, inspect] = useState(0),
    [query, filter] = useState('')
  const { save, run } = useDesk()
  const list = useMemo(() => paperGroups(rows), [rows])
  const group = list.find(([k]) => k === paper) ?? list[0]
  const stages = useMemo(() => (group ? stagesOf(group[1]) : []), [group])
  const picked = stages.find(([k]) => k === stage) ?? stages[0]
  const pid = group?.[1][0].result.paper.id
  const key = (picked?.[1][0].round ? 'r_' + picked[0] : 'p_' + pid) + '_' + pid
  const prev = study.estimates?.[key]
  const data = useMemo(() => evaluate(picked?.[1] ?? [], prev), [picked, prev])
  const trend = useMemo(() => trends(all), [all])
  if (!group || !picked) return <p>Mark a paper to see its question analysis.</p>
  const item = data.items.find((t) => t.i === number) ?? data.items[0]
  const head = [
    'Q',
    'Topic',
    'Credit',
    'Full',
    'Blank',
    'Expected %',
    'Upper − lower',
    'Item-rest r',
    'Review',
  ]
  const body = data.items.map((t) => [
    t.i + 1,
    t.q.tag.topic,
    pct(t.facility),
    t.full,
    t.blank,
    fmt(t.target),
    two(t.discrimination),
    two(t.relation.r),
    t.alerts.join(' · '),
  ])
  const shown = trend.filter((v) => norm(v.topic).includes(norm(query)))
  return (
    <>
      <div className="lrbox">
        <h2>Question analysis</h2>
        <div className="lrbar">
          <label>
            Paper
            <select
              value={group[0]}
              onChange={(e) => {
                choose(e.target.value)
                change('')
                inspect(0)
              }}
            >
              {list.map(([k, v]) => (
                <option key={k} value={k}>
                  {v[0].result.paper.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Stage
            <select
              value={picked[0]}
              onChange={(e) => {
                change(e.target.value)
                inspect(0)
              }}
            >
              {stages.map(([k, v]) => (
                <option key={k} value={k}>
                  {v[0].title}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn"
            onClick={() =>
              void run('Saving question analysis', () => save('Question analysis.csv', csv([head, ...body])))
            }
          >
            Export analysis
          </button>
        </div>
        <Stats
          values={[
            ['Scripts', data.n],
            ['Scored items', data.k],
            ['Cronbach’s alpha', two(data.alpha)],
            ['Review', data.items.filter((t) => t.alerts.length).length],
          ]}
        />
        <p>
          Credit averages the percentage of each item earned, counting negative marks as zero. Separation
          compares the upper and lower 27% by remaining score, including ties. Item-rest r uses raw marks.
          Alpha measures internal consistency. Voids are excluded. Dashes indicate limited data or variation.
        </p>
        {data.n < 20 && (
          <NoticeBox>
            Small sample. Interpret differences cautiously. Automatic flags require eight scripts.
          </NoticeBox>
        )}
        <Grid
          head={head}
          body={body.map((r, i) => [
            <button className="link" onClick={() => inspect(data.items[i].i)}>
              Q{r[0]}
            </button>,
            ...r.slice(1),
          ])}
        />
        <b>Suggested order for the next paper</b>
        <p>{data.order.map((n) => 'Q' + n).join(' → ')}</p>
        <small>
          Ordered by observed credit, easiest first. Check topic balance and scoring bands before adopting
          this sequence.
        </small>
      </div>
      {item && (
        <div className="lrbox">
          <h2>Response patterns</h2>
          <div className="lrbar">
            <label>
              Inspect
              <select value={item.i} onChange={(e) => inspect(+e.target.value)}>
                {data.items.map((t) => (
                  <option key={t.i} value={t.i}>
                    Q{t.i + 1} · {t.q.tag.sub || t.q.tag.topic}
                  </option>
                ))}
              </select>
            </label>
            <form
              key={key + ':' + item.i + ':' + item.target}
              className="lrbar"
              onSubmit={(e) => {
                e.preventDefault()
                const value = String(new FormData(e.currentTarget).get('target') ?? '').trim()
                const entry = picked[1][0].items.map((t) =>
                  t.i === item.i ? (value ? Number(value) : null) : (prev?.[t.i] ?? null)
                )
                store({ estimates: { ...study.estimates, [key]: entry } })
              }}
            >
              <label>
                Expected credit %
                <input
                  name="target"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  defaultValue={prev?.[item.i] ?? ''}
                  placeholder={fmt(item.target)}
                />
              </label>
              <button className="btn">Save expectation</button>
            </form>
          </div>
          <p>
            Defaults use 80% for Foundation, 55% for Intermediate and 30% for Challenge. Clear the field to
            restore the default. A gap of 20 percentage points triggers review.
          </p>
          <Stats
            values={[
              ['Observed', pct(item.facility)],
              ['Gap in points', fmt(item.diff)],
              ['Upper group', item.high],
              ['Lower group', item.low],
            ]}
          />
          <Grid
            head={['Response', 'Count', 'Share', 'Lower', 'Upper', 'Mean rest', 'Credit']}
            body={item.choices.map((c) => [
              c.label,
              c.n,
              pct((100 * c.n) / data.n),
              c.low,
              c.high,
              fmt(c.mean),
              c.full ? 'Full' : c.high > c.low && c.high >= 3 ? 'Review distractor' : '',
            ])}
          />
          <p>
            Responses are grouped by exact choice, integer or written mark. A popular wrong answer in the
            upper group is worth checking against the key.
          </p>
        </div>
      )}
      <div className="lrbox">
        <h2>Topics across competitions</h2>
        <div className="lrbar">
          <label>
            Topic
            <input value={query} onChange={(e) => filter(e.target.value)} />
          </label>
          <button
            className="btn"
            onClick={() =>
              void run('Saving topics', () =>
                save(
                  'Topic history.csv',
                  csv([
                    ['Season', 'Event', 'Paper', 'Stage', 'Topic', 'Pupils', 'Questions', 'Net %', 'Full %'],
                    ...shown.map((t) => [
                      t.season,
                      t.event,
                      t.paper,
                      t.stage,
                      t.topic,
                      t.n,
                      t.items,
                      t.value,
                      t.full,
                    ]),
                  ])
                )
              )
            }
          >
            Export topics
          </button>
        </div>
        <Grid
          head={['Season', 'Event', 'Paper', 'Stage', 'Topic', 'Pupils', 'Questions', 'Net', 'Full marks']}
          body={shown.map((t) => [
            t.season,
            t.event,
            t.paper,
            t.stage,
            t.topic,
            t.n,
            t.items,
            pct(t.value),
            pct(t.full),
          ])}
        />
      </div>
    </>
  )
}
type Personal = Edit & { x: Person; history: Person[] }
export function Targets({ x, study, store }: Personal) {
  const plan = programme(x),
    sid = x.result.script.id
  return (
    <div className="lrbox">
      <h2>{x.name} · Feedback and targets</h2>
      <p>
        These targets appear on the pupil’s development report and the full score report. Edit them to reflect
        what you saw in the pupil’s work.
      </p>
      {plan.gaps.length ? (
        <Grid
          head={['Question', 'Topic', 'Skill', 'Evidence or feedback']}
          body={plan.gaps.map((g) => [g.where, g.topic, g.skill, g.reason])}
        />
      ) : (
        <p>All assessed questions earned full credit. </p>
      )}
      <form
        key={JSON.stringify(plan.goals)}
        className="lrbox"
        onSubmit={(e) => {
          e.preventDefault()
          const goals = new FormData(e.currentTarget).getAll('goal').map((t) => String(t).trim())
          if (goals.every(Boolean)) store({ targets: { ...study.targets, [sid]: goals } })
        }}
      >
        <h3>Three targets</h3>
        {plan.goals.map((g, i) => (
          <label key={i}>
            Target {i + 1}
            <input name="goal" maxLength={120} defaultValue={g} required />
          </label>
        ))}
        <div className="lrbar">
          <button className="btn">Save targets</button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const targets = { ...study.targets }
              delete targets[sid]
              store({ targets })
            }}
          >
            Use suggestions
          </button>
        </div>
      </form>
    </div>
  )
}
export function Directory({
  study,
  store,
  rows,
  prior,
  all,
  pick,
}: Edit & { rows: Person[]; prior: Person[]; all: Person[]; pick: (x: Person) => void }) {
  const { run, save, project } = useDesk()
  const [query, search] = useState(''),
    [id, choose] = useState(''),
    [q, find] = useState(''),
    [filter, setFilter] = useState('Everyone')
  const index = useMemo(() => timeline(all), [all])
  const entries = useMemo(
    () =>
      rows.map((x) => {
        const seq = index.get(x.id) ?? [x]
        return { x, seq, t: trajectory(seq) }
      }),
    [rows, index]
  )
  const group = entries.filter(
    ({ x, t, seq }) =>
      norm([x.id, x.name, x.result.paper.title].join(' ')).includes(norm(query)) &&
      (filter === 'Everyone' ||
        (filter === 'Returning'
          ? seq.length > 1
          : filter === 'Rapid progress'
            ? t.rising
            : filter === 'Consistent top decile'
              ? t.strong
              : t.latent.length + t.proofs.length > 0))
  )
  const active = group.find((v) => v.x.result.script.id === id) ?? group[0]
  const { x, seq } = active ?? {}
  const mapped = useMemo(() => linked(prior, rows, study).history, [prior, rows, study])
  function assign(i: number, join: boolean) {
    if (
      !x ||
      !window.confirm(
        (join ? 'Link ' : 'Separate ') +
          detail(prior[i]) +
          ' ' +
          (join ? 'to ' : 'from ') +
          detail(x) +
          '? This changes history in the current project only.'
      )
    )
      return
    void run('Updating pupil history', async () => {
      store(associate(study, rows, prior, x, i, join))
    })
  }
  const evidence = paperGroups(all).map(([, g]) => {
    const c = conversion(g)
    return [g[0].season, g[0].result.paper.title, g.length, c.invited, c.sat, pct(c.rate), pct(c.score)]
  })
  const allPeople = collect(
    all.filter((a) => a.id),
    (a) => a.id
  )
  return (
    <>
      <div className="lrbox">
        <h2>Pupil directory</h2>
        <LibraryIndex rows={rows} linkedRows={all} />
        <Stats
          values={[
            ['Permanent IDs', allPeople.length],
            ['Returning', entries.filter((v) => v.seq.length > 1).length],
            ['Top decile', entries.filter((v) => v.t.strong).length],
            ['Rapid progress', entries.filter((v) => v.t.rising).length],
          ]}
        />
        <p>
          Compare percentile standing within each paper. Two distinct seasons with ten or more competitors per
          paper are required for progress flags. A rise of 15 points or a top-decile finish every year is
          highlighted. A strong topic or follow-on result can prompt a closer look at a lower overall score.
        </p>
        <div className="lrbar">
          <label>
            Find pupil
            <input value={query} onChange={(e) => search(e.target.value)} placeholder="Name, ID or paper" />
          </label>
          <select aria-label="Development filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {['Everyone', 'Returning', 'Consistent top decile', 'Rapid progress', 'Other strengths'].map(
              (t) => (
                <option key={t}>{t}</option>
              )
            )}
          </select>
          <button
            className="btn"
            onClick={() =>
              void run('Saving directory', () =>
                save(
                  'Pupil directory.csv',
                  csv([
                    [
                      'ID',
                      'Season',
                      'Name',
                      'Event',
                      'Paper',
                      'Percentile',
                      'Invited',
                      'Confirmed later results',
                    ],
                    ...all.map((v) => [
                      v.id,
                      v.season,
                      v.name,
                      v.event,
                      v.result.paper.title,
                      v.result.percentile,
                      v.invited ? 'Yes' : 'No',
                      v.stages.length - 1,
                    ]),
                  ])
                )
              )
            }
          >
            Export full directory
          </button>
          <button
            className="btn"
            disabled={!project.confirmed || !group.length}
            onClick={() =>
              void run('Creating development reports', async (progress) => {
                if (
                  !window.confirm(
                    'Export private development reports for ' +
                      group.length +
                      ' selected pupils? Check identity links first.'
                  )
                )
                  return
                const files: Record<string, Uint8Array> = {}
                for (const [i, v] of group.entries()) {
                  progress(i + 1 + ' / ' + group.length)
                  files[i + 1 + ' - ' + filename(v.x.name) + '.pdf'] = await renderPDF(
                    project,
                    development(v.x, v.seq)
                  )
                }
                await save('Development reports.zip', zipSync(files, { level: 0 }))
              })
            }
          >
            Development reports ZIP · {group.length}
          </button>
        </div>
        <Grid
          head={['Current pupils', 'Permanent ID', 'Events', 'Latest percentile', 'Change', 'Staff review']}
          body={group.map(({ x, seq, t }) => [
            <button className="link" onClick={() => choose(x.result.script.id)}>
              {x.name}
            </button>,
            x.id,
            seq.length,
            fmt(x.result.percentile),
            seq.length > 1 ? fmt(t.gain) : '—',
            t.flags.join(' · '),
          ])}
        />
        <details>
          <summary>Earlier pupils without a current entry</summary>
          <Grid
            head={['Pupil', 'ID', 'Season', 'Event']}
            body={mapped
              .filter((v) => !v.id || !rows.some((r) => r.id === v.id))
              .map((v) => [v.name, v.id, v.season, v.event])}
          />
        </details>
      </div>
      {x && seq && (
        <div className="lrbox">
          <div className="lrbar">
            <h2>{x.name}</h2>
            <button className="btn" onClick={() => pick(x)}>
              View profile
            </button>
          </div>
          {seq.length > 1 && <Plot rows={series(seq)} trend />}
          <Grid
            head={['Season', 'Paper or round', 'Marks', 'Rank', 'Award']}
            body={seq.flatMap((a) =>
              a.stages.map((s) => [
                a.season,
                s.title,
                fmt(s.mark) + ' / ' + fmt(s.max),
                s.rank + ' / ' + s.size,
                s.award,
              ])
            )}
          />
          <Grid
            head={['Topic', ...seq.map((a) => a.season)]}
            body={[
              ...new Set(seq.flatMap((a) => a.stages[0].items.map((i) => i.tag.topic).filter(Boolean))),
            ].map((topic) => [
              topic,
              ...seq.map((a) => {
                const items = a.stages[0].items.filter((i) => !i.q.voided && i.tag.topic === topic)
                return items.length
                  ? pct(100 * mean(items.map((i) => Number(i.m === i.q.right)))) + ' · ' + items.length + ' Q'
                  : '—'
              }),
            ])}
          />
          <Files doc={development(x, seq)} name={x.name + ' development ' + x.season} />
          <details>
            <summary>Merge or separate earlier records</summary>
            <p>
              Changes apply only to this project. Check names, years and houses before joining records. Select
              earlier events in School IDs & history first.
            </p>
            <label>
              Find an earlier entry
              <input value={q} onChange={(e) => find(e.target.value)} />
            </label>
            <Grid
              head={['Earlier entry', 'Original ID', 'Action']}
              body={prior.flatMap((v, i) => {
                const matched = x.id && mapped[i].id === x.id
                if (!matched && !(q.trim() && norm(detail(v) + ' ' + v.id).includes(norm(q)))) return []
                return [
                  [
                    detail(v),
                    v.id,
                    <button
                      className="btn"
                      disabled={!project.confirmed || !x.id}
                      onClick={() => assign(i, !matched)}
                    >
                      {matched ? 'Separate' : 'Merge'}
                    </button>,
                  ],
                ]
              })}
            />
          </details>
        </div>
      )}
      <div className="lrbox">
        <h2>Qualification to {fixedRound?.title ?? 'follow-on result'}</h2>
        <p>
          Conversion counts invitees with a confirmed later result. The final column averages their available
          later scores as a percentage of the maximum.
        </p>
        <Grid
          head={['Season', 'Paper', 'Entrants', 'Invited', 'With result', 'Conversion', 'Later mean']}
          body={evidence}
        />
      </div>
    </>
  )
}

function LibraryIndex({ rows, linkedRows }: { rows: Person[]; linkedRows: Person[] }) {
  const { project, run } = useDesk()
  const [list, update] = useState<Person[]>(),
    [name, find] = useState(''),
    [skipped, skip] = useState(0)
  const directory = useMemo(
    () =>
      collect(
        (list ?? []).filter((x) => x.id),
        (x) => x.id
      ).map(([id, group]) => {
        const sorted = group.sort((x, y) => x.season.localeCompare(y.season, 'en', { numeric: true }))
        return { id, sorted, last: sorted.at(-1)!, events: new Set(sorted.map((a) => a.project)).size }
      }),
    [list]
  )
  const filtered = directory.filter((t) =>
    norm([t.id, ...t.sorted.flatMap((x) => [x.name, x.event])].join(' ')).includes(norm(name))
  )
  return (
    <details>
      <summary>All confirmed competitions in this library</summary>
      <p>
        This private index reads permanent IDs from this edition on this computer. It includes earlier pupils
        even when you have not selected their events. Unmatched IDs remain separate. Select an event in School
        IDs &amp; history before correcting a link. Practice and live projects are kept apart.
      </p>
      <div className="lrbar">
        <button
          className="btn"
          onClick={() =>
            void run('Reading directory', async (progress) => {
              const { readScoresOnly, listRecent } = await import('../core/library')
              const { eventRows } = await import('./data')
              const result = linkedRows.filter((a) => project.confirmed || a.project !== project.id)
              const loaded = new Set([project.id, ...result.map((a) => a.project)])
              let missing = 0
              for (const r of await listRecent()) {
                if (loaded.has(r.id) || !r.confirmed || !!r.sample !== !!project.sample) continue
                progress(r.name)
                try {
                  const old = await readScoresOnly(r.id)
                  if (old.confirmed && !!old.sample === !!project.sample && old.id === r.id)
                    result.push(...eventRows(old))
                  else missing++
                } catch {
                  missing++
                }
              }
              update(result)
              skip(missing)
            })
          }
        >
          Read library directory
        </button>
        {list && (
          <label>
            Search all events
            <input value={name} onChange={(e) => find(e.target.value)} />
          </label>
        )}
      </div>
      {list && (
        <>
          <p>
            {filtered.length} IDs · {list.filter((a) => !a.id).length} entries without a usable ID · {skipped}{' '}
            unavailable events. First 300 matches shown.
          </p>
          <Grid
            head={['Last recorded name', 'ID', 'Events', 'Latest season', 'Status']}
            body={filtered
              .slice(0, 300)
              .map((t) => [
                t.last.name,
                t.id,
                t.events,
                t.last.season,
                t.events !== t.sorted.length
                  ? 'Duplicate in one event'
                  : rows.some((a) => a.id === t.id)
                    ? 'Current'
                    : 'Earlier',
              ])}
          />
        </>
      )}
    </details>
  )
}
