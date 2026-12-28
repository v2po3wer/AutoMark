import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Papa from 'papaparse'
import { Targets, Quality, Annual, Directory } from './Insights'
import { suggest, linked, provision, historical, type Suggestion } from './matching'
import { MatchReview } from './MatchReview'
import { zipSync } from 'fflate'
import { useDesk, Header, inputFile, errorText, NoticeBox } from '../ui/common'
import { listRecent, readScoresOnly, type Recent } from '../core/library'
import { csv, filename } from '../core/io'
import type { Project } from '../core/types'
import { fixedRound } from '../data/follow'
import { learningSchema, type Learning, type Tag } from './schema'
import {
  eventRows,
  fresh,
  getTags,
  tagKey,
  norm,
  names,
  topics,
  timeline,
  progress,
  fmt,
  pct,
  advice,
  feedback,
  type Person,
  type Stage,
} from './data'
import { groups, simulate, matrix, type Settings } from './models'
import { defaults, pupilPDF, staffPDF } from './reports'
import { pdfPreview } from '../core/render'
import './learning.css'
const tabs = [
  'Profiles',
  'School IDs & history',
  'Question topics',
  'Heatmaps',
  'Modelling',
  'Reports',
  'Targets',
  'Question analysis',
  'Directory',
  'Annual report',
]
function Table({ columns, rows }: { columns: string[]; rows: ReactNode[][] }) {
  return (
    <div className="lrtable">
      <table>
        <thead>
          <tr>
            {columns.map((v, i) => (
              <th key={i}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>No matching results.</p>}
    </div>
  )
}
function Export({ file, rows }: { file: string; rows: (string | number)[][] }) {
  const { save, run } = useDesk()
  return (
    <button
      className="btn"
      onClick={() => void run('Saving CSV', () => save(filename(file) + '.csv', csv(rows)))}
    >
      Save {file} CSV
    </button>
  )
}
function grade(t: number) {
  return (
    <span
      className="lrheat"
      style={{
        background:
          'color-mix(in srgb,' +
          (t >= 60 ? 'var(--teal)' : '#dc9731') +
          ' ' +
          Math.min(44, Math.abs(t - 60) * 0.6 + 8) +
          '%,var(--paper))',
      }}
    >
      {pct(t)}
    </span>
  )
}
export default function Growth() {
  const { project, results, update, notify, nav, go, dirty } = useDesk()
  const [tab, show] = useState(nav.tab || tabs[0]),
    [older, load] = useState<Project[]>([]),
    [errors, warn] = useState(''),
    [busy, setBusy] = useState(false)
  const [filter, choose] = useState(nav.id ?? ''),
    [selected, select] = useState(''),
    [query, search] = useState('')
  const [edited, change] = useState(false)
  useEffect(() => {
    const token = Symbol()
    dirty(edited, token)
    return () => dirty(false, token)
  }, [edited, dirty])
  const study = project.learning ?? fresh()
  const link = study.peers.join(',')
  useEffect(() => {
    let open = true
    setBusy(true)
    load([])
    warn('')
    void (async () => {
      const list: Project[] = []
      let skipped = 0
      for (const id of study.peers) {
        if (id === project.id || list.some((p) => p.id === id)) continue
        try {
          const p = await readScoresOnly(id)
          if (p.confirmed && p.id === id && !!p.sample === !!project.sample) list.push(p)
          else skipped++
        } catch {
          skipped++
        }
        if (!open) return
      }
      if (open) {
        load(list)
        warn(skipped ? skipped + ' selected events missing or unconfirmed. Their results are excluded.' : '')
        setBusy(false)
      }
    })()
    return () => {
      open = false
    }
  }, [link, project.id])
  const rows = useMemo(() => eventRows(project, results), [project, results])
  const prior = useMemo(() => older.flatMap((p) => eventRows(p)), [older])
  const { history: linkedRows, stale } = useMemo(() => linked(prior, rows, study), [prior, rows, study])
  const all = useMemo(() => [...linkedRows, ...rows], [linkedRows, rows])
  const index = useMemo(() => timeline(all), [all])
  const subset = rows.filter(
    (x) =>
      (!filter || filter === x.result.paper.id) &&
      norm([x.name, x.id, x.result.script.studentCode].join(' ')).includes(norm(query))
  )
  const x = subset.find((x) => x.result.script.id === selected) ?? subset[0]
  const history = x ? (index.get(x.id) ?? [x]) : []
  function store(patch: Partial<Learning>) {
    const s = learningSchema.safeParse({ ...study, ...patch })
    if (!s.success) {
      notify('Check field lengths and the selected events.', 'error')
      return false
    }
    update({ learning: s.data }, 'Updated progress, topic or identity settings', false)
    change(false)
    notify('Saved to this project.')
    return true
  }
  const pick = (x: Person) => {
    search('')
    choose('')
    select(x.result.script.id)
    show('Profiles')
  }
  return (
    <>
      <Header sub="Pupil development, competition design and printable score reports.">
        <button className="btn" onClick={() => go('booklets')}>
          Booklet marking
        </button>
      </Header>
      <div className="learn">
        <div className="lrbar">
          {tabs.map((t) => (
            <button
              key={t}
              className={'btn ' + (tab === t ? 'primary' : '')}
              disabled={edited && t !== tab}
              onClick={() => show(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {edited && (
          <NoticeBox>
            Save your edits before changing tabs.{' '}
            <button
              className="link"
              onClick={() => {
                change(false)
                show('Profiles')
              }}
            >
              Discard edits
            </button>
          </NoticeBox>
        )}
        {!project.confirmed && (
          <NoticeBox>Opening marks are provisional. Confirm them before exporting pupil reports.</NoticeBox>
        )}
        {!!stale.length && (
          <NoticeBox>
            {stale.length} earlier entries have changed. Their matches are suspended. Review School IDs &amp;
            history before sharing reports.
          </NoticeBox>
        )}
        {errors && <NoticeBox>{errors}</NoticeBox>}
        {busy && <p>Reading earlier scores…</p>}
        {['Profiles', 'Reports', 'Targets'].includes(tab) && (
          <div className="lrbar">
            <label>
              Paper
              <select value={filter} onChange={(e) => choose(e.target.value)}>
                <option value="">All papers</option>
                {project.preset.papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Find pupil
              <input
                placeholder="Name, ID or script code"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <label>
              {subset.length} matches
              <select value={x?.result.script.id ?? ''} onChange={(e) => select(e.target.value)}>
                {subset.map((y) => (
                  <option value={y.result.script.id} key={y.result.script.id}>
                    {y.name} · {y.result.paper.title} ·{' '}
                    {y.result.script.studentCode || y.result.script.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {tab === 'School IDs & history' && <Identities {...{ study, rows, store, all, change }} />}
        {tab === 'Targets' &&
          !busy &&
          (x ? (
            <Targets key={x.result.script.id} {...{ x, study, history, store }} />
          ) : (
            <p>Select a pupil with a marked script.</p>
          ))}
        {tab === 'Question analysis' && !busy && <Quality {...{ study, store, rows, all }} />}
        {tab === 'Directory' && !busy && <Directory {...{ study, store, rows, all, pick, prior }} />}
        {tab === 'Annual report' && !busy && <Annual {...{ rows, all }} />}
        {tab === 'Question topics' && <Tags {...{ study, store, change }} />}
        {tab === 'Heatmaps' && <Heat all={all} />}
        {tab === 'Modelling' && <Models all={all} pick={pick} />}
        {tab === 'Profiles' &&
          (x ? (
            <Profiles {...{ x, history, all, index, pick, subset }} reports={() => show('Reports')} />
          ) : (
            <p>Mark a paper or clear the search to see pupil profiles.</p>
          ))}
        {tab === 'Reports' && !busy && <Reports {...{ x, index, subset, all, rows }} />}
      </div>
    </>
  )
}
type Editor = { change: (b: boolean) => void; study: Learning; store: (patch: Partial<Learning>) => boolean }
function Identities({ study, rows, store, all, change }: Editor & { rows: Person[]; all: Person[] }) {
  const { project, run, notify } = useDesk()
  const [plan, review] = useState<Suggestion[]>()
  const [events, list] = useState<Recent[]>([]),
    [draft, editDraft] = useState(study),
    [query, search] = useState(''),
    [offset, move] = useState(0)
  useEffect(() => {
    void listRecent()
      .then((es) =>
        list(es.filter((e) => e.id !== project.id && e.confirmed && !!e.sample === !!project.sample))
      )
      .catch((e) => notify(errorText(e), 'error'))
  }, [project.id, notify])
  function set(v: Learning) {
    change(true)
    editDraft(v)
  }
  async function match() {
    if (!project.confirmed) return notify('Confirm opening results first.', 'error')
    await run('Matching pupils', async (progress) => {
      const list: Project[] = []
      for (const id of draft.peers) {
        if (id === project.id) throw Error('Choose a different earlier event.')
        const other = await readScoresOnly(id)
        if (!other.confirmed) throw Error('Earlier results have reopened. Check the selected events.')
        if (!!other.sample !== !!project.sample) throw Error('Keep practice and live events separate.')
        progress(other.name)
        list.push(other)
      }
      const ids = provision({ ...project, learning: draft }).learning!
      if (!list.length) {
        const saved = { ...ids, links: {} }
        if (store(saved)) editDraft(saved)
        return
      }
      const matches = suggest(rows, historical(list), ids)
      set(ids)
      review(matches)
    })
  }
  if (plan)
    return (
      <MatchReview
        draft={draft}
        plan={plan}
        cancel={() => review(undefined)}
        apply={(next) => {
          if (store(next)) {
            editDraft(next)
            review(undefined)
          }
        }}
      />
    )
  const fields = [
    ...new Set(rows.flatMap((x) => x.result.paper.fields.filter((f) => f.role === 'other').map((f) => f.id))),
  ]
  const visible = rows.filter((x) => norm(x.name + ' ' + x.result.script.studentCode).includes(norm(query)))
  const seen = new Set<string>(),
    duplicates = new Set<string>(),
    changed = new Set<string>()
  const past = new Map(all.filter((x) => x.project !== project.id && x.id).map((x) => [x.id, names(x.name)]))
  for (const x of rows) {
    const v = norm(draft.ids[x.result.script.id] ?? '')
    if (!v) continue
    if (seen.has(v)) duplicates.add(v)
    seen.add(v)
    if (past.has(v) && past.get(v) !== names(x.name)) changed.add(v)
  }
  const data = [
    ['Script ID', 'Paper', 'Name', 'Code', 'School ID'],
    ...rows.map((x) => [
      x.result.script.id,
      x.result.paper.title,
      x.name,
      x.result.script.studentCode,
      draft.ids[x.result.script.id] ?? '',
    ]),
  ]
  const replace = (ids: Record<string, string>) =>
    set({ ...draft, ids: Object.fromEntries(Object.entries(ids).filter(([, s]) => s.trim())) })
  async function upload() {
    const [file] = await inputFile('.csv,.tsv,.txt')
    if (!file) return
    await run('Checking identifiers', async () => {
      const parsed = Papa.parse<string[]>(await file.text(), { skipEmptyLines: 'greedy' })
      if (parsed.errors.length || parsed.data[0]?.join('|') !== data[0].join('|'))
        throw Error('Use the exported columns and one row per pupil.')
      const ids = { ...draft.ids },
        known = new Set(rows.map((x) => x.result.script.id))
      for (const [sid, , , , id] of parsed.data.slice(1)) {
        if (!known.delete(sid) || id === undefined || id.length > 80)
          throw Error('Unexpected or repeated script ID, or invalid school ID.')
        ids[sid] = id.trim()
      }
      replace(ids)
    })
  }
  return (
    <>
      <div className="lrbox">
        <h2>Link confirmed events on this computer</h2>
        {draft.peers.length > 0 && (
          <button className="btn primary" disabled={!!duplicates.size} onClick={match}>
            Match pupils automatically
          </button>
        )}
        <p>
          AutoMark generates permanent IDs when you confirm results. Select earlier events and save to compare
          names, year progression and houses. Use the competition year for sorting. Review flags before saving
          matches. Existing school IDs take precedence. Exclude duplicate copies and linked scan projects.
        </p>
        <label>
          Season for sorting
          <input
            maxLength={120}
            value={draft.year ?? project.preset.season}
            onChange={(e) => set({ ...draft, year: e.target.value })}
          />
        </label>
        <div className="lrgrid">
          {events.map((e) => (
            <label key={e.id}>
              <input
                type="checkbox"
                checked={draft.peers.includes(e.id)}
                onChange={(v) =>
                  set({
                    ...draft,
                    peers: v.target.checked
                      ? [...draft.peers, e.id]
                      : draft.peers.filter((id) => id !== e.id),
                  })
                }
              />
              {e.name} · {e.updated.slice(0, 10)}
            </label>
          ))}
        </div>
        {!events.length && (
          <p>No other confirmed events yet. Copy older projects from Earlier projects on the home page.</p>
        )}
        <div className="lrbar">
          <button className="btn" onClick={() => set({ ...draft, peers: [] })}>
            Clear selection
          </button>
          <Export file="School IDs" rows={data} />
          <button className="btn" onClick={upload}>
            Load edited CSV
          </button>
          <select
            aria-label="Copy IDs"
            value=""
            onChange={(e) => {
              const f = e.target.value
              replace(
                Object.fromEntries(
                  rows.map((x) => [
                    x.result.script.id,
                    (f === ':code' ? x.result.script.studentCode : x.result.script.fields[f]) || '',
                  ])
                )
              )
            }}
          >
            <option value="">Fill ID draft from…</option>
            <option value=":code">Register code (only if permanent)</option>
            {fields.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
        <p>
          {seen.size} IDs · {duplicates.size} duplicates · {changed.size} linked names differ. Check
          reassigned codes before using historical reports.
        </p>
        <div className="lrbar">
          <input
            aria-label="Search roster"
            placeholder="Find name or code"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              move(0)
            }}
          />
          <button className="btn" disabled={!offset} onClick={() => move(offset - 50)}>
            Previous 50
          </button>
          <button className="btn" disabled={offset + 50 >= visible.length} onClick={() => move(offset + 50)}>
            Next 50
          </button>
          <button className="btn primary" disabled={!!duplicates.size} onClick={match}>
            Save links & IDs
          </button>
        </div>
      </div>
      <Table
        columns={['Name', 'Paper', 'Code', 'Permanent school ID', 'Check']}
        rows={visible.slice(offset, offset + 50).map((x) => {
          const id = x.result.script.id,
            v = norm(draft.ids[id] ?? '')
          return [
            x.name,
            x.result.paper.title,
            x.result.script.studentCode,
            <input
              maxLength={80}
              value={draft.ids[id] ?? ''}
              aria-label={'ID for ' + x.name}
              onChange={(e) => replace({ ...draft.ids, [id]: e.target.value })}
            />,
            duplicates.has(v)
              ? 'Duplicate'
              : changed.has(v)
                ? 'Name differs'
                : past.has(v)
                  ? 'Matched'
                  : draft.generated?.[id] === draft.ids[id]
                    ? 'Generated'
                    : '',
          ]
        })}
      />
    </>
  )
}
function Tags({ study, store, change }: Editor) {
  const { project, run } = useDesk(),
    papers = project.preset.papers,
    rounds = project.progression?.rounds ?? []
  const [pid, pick] = useState(papers[0].id),
    [rid, later] = useState(''),
    [i, choose] = useState(0),
    [draft, editDraft] = useState(study.tags)
  function set(v: Learning['tags']) {
    change(true)
    editDraft(v)
  }
  const paper = papers.find((p) => p.id === pid)!,
    r = rounds.find((v) => v.id === rid),
    k = tagKey(paper, r)
  const tags =
      draft[k]?.length === (r?.questions ?? paper.questions).length ? draft[k] : getTags(project, paper, r),
    t = tags[i]
  const fields: Record<keyof Tag, string> = {
    topic: 'Topic',
    sub: 'Subtopic',
    technique: 'Technique',
    difficulty: 'Difficulty',
    practice: 'Feedback or resource',
    misconceptions: 'Response feedback · one per line, e.g. B=Check the units',
    solution: 'Worked solution · optional',
  }
  const keys = Object.keys(fields) as (keyof Tag)[]
  function edit(field: keyof Tag, value: string) {
    set({ ...draft, [k]: tags.map((a, j) => (i === j ? { ...a, [field]: value } : a)) })
  }
  const columns = ['Question', ...keys]
  async function upload() {
    const [file] = await inputFile('.csv')
    if (!file) return
    await run('Reading question tags', async () => {
      const parsed = Papa.parse<string[]>(await file.text(), { skipEmptyLines: 'greedy' })
      if (
        parsed.errors.length ||
        parsed.data[0].join('|') !== columns.join('|') ||
        parsed.data.length !== tags.length + 1
      )
        throw Error('Use the exported template for this paper.')
      const rows = parsed.data.slice(1).map((row, j) => {
        if (Number(row[0]) !== j + 1 || row.length !== columns.length)
          throw Error('Keep all questions in order.')
        return Object.fromEntries(keys.map((key, n) => [key, row[n + 1]])) as Tag
      })
      set({ ...draft, [k]: rows })
    })
  }
  return (
    <>
      <div className="lrbar">
        <label>
          Paper
          <select
            value={pid}
            onChange={(e) => {
              pick(e.target.value)
              choose(0)
            }}
          >
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Stage
          <select
            value={rid}
            onChange={(e) => {
              later(e.target.value)
              choose(0)
            }}
          >
            <option value="">Opening</option>
            {rounds.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>
        </label>
        <Export file="Topics" rows={[columns, ...tags.map((a, i) => [i + 1, ...keys.map((k) => a[k])])]} />
        <button className="btn" onClick={upload}>
          Import topics
        </button>
        <button className="btn primary" onClick={() => store({ tags: draft })}>
          Save all topic edits
        </button>
      </div>
      <p>
        {fixedRound
          ? '2027 tags are editable suggestions for papers matching the supplied key. Review them before use.'
          : 'Later stage tags apply to all entrants in that stage.'}{' '}
        Tags follow question positions. Check them after replacing a paper. Topic scores use raw marks,
        including penalties, and omit void items.
      </p>
      <div className="lrsplit">
        <Table
          columns={['Item', 'Topic', 'Subtopic']}
          rows={tags.map((a, j) => [
            <button className={'btn ' + (i === j ? 'primary' : '')} onClick={() => choose(j)}>
              Q{j + 1}
            </button>,
            a.topic,
            a.sub,
          ])}
        />
        <div className="lrbox">
          <h2>Question {i + 1}</h2>
          {keys.map((key, n) => (
            <label key={key}>
              {fields[key]}
              {n < 4 ? (
                <input maxLength={120} value={t[key]} onChange={(e) => edit(key, e.target.value)} />
              ) : (
                <textarea
                  rows={3}
                  maxLength={2500}
                  value={t[key]}
                  onChange={(e) => edit(key, e.target.value)}
                />
              )}
            </label>
          ))}
          <button className="btn" disabled={i === tags.length - 1} onClick={() => choose(i + 1)}>
            Next question
          </button>
        </div>
      </div>
    </>
  )
}
type ProfilesProps = {
  x: Person
  history: Person[]
  all: Person[]
  index: Map<string, Person[]>
  pick: (x: Person) => void
  subset: Person[]
  reports: () => void
}
function Profiles({ x, history, all, index, pick, subset, reports }: ProfilesProps) {
  const [mode, set] = useState('Most improved')
  const groups = subset.flatMap((y) => {
    const seq = index.get(y.id)
    return seq && seq.length >= 2 ? [{ y, seq, ...progress(seq) }] : []
  })
  const leaders = groups.sort((a, b) =>
    mode === 'Repeat qualifiers'
      ? b.qual - a.qual
      : mode === 'Consistently high'
        ? b.high - a.high
        : b.gain - a.gain
  )
  const track = history.map((y) => [
    y.season,
    y.event,
    y.result.paper.title,
    y.result.score + '/' + y.result.maximum,
    y.result.rank + ' / ' + y.result.size,
    fmt(y.result.percentile),
    y.result.certificate?.label || '—',
    y.invited ? 'Yes' : 'No',
    y.stages
      .slice(1)
      .map((s) => s.title + ' ' + s.mark + '/' + s.max + ' ' + s.award)
      .join(' · '),
  ])
  const cols = [
    'Season',
    'Event',
    'Paper',
    'Score',
    'Rank',
    'Percentile',
    'Award',
    'Invited',
    'Later results',
  ]
  const eligible = [...index.values()]
    .map((a) => a.slice(a.findIndex((x) => x.invited)))
    .filter((a) => a.length > 1 && a[0].invited)
  const matches = history.every((y) => names(y.name) === names(x.name))
  const t = history.map((y) => topics([y.stages[0]])),
    labels = [...new Set(t.flatMap((v) => v.map((a) => a.name)))]
  return (
    <>
      <div className="lrbox">
        <div className="lrbar">
          <h2>{x.name}</h2>
          <button className="btn primary" onClick={reports}>
            Prepare score report
          </button>
          <Export rows={[cols, ...track]} file="Achievement history" />
        </div>
        <p>
          {history.length} events · {progress(history).qual} qualifications ·{' '}
          {history.length > 1
            ? fmt(progress(history).gain) + ' percentile points from first to latest'
            : 'Link school IDs across confirmed events for year-on-year comparisons.'}
        </p>
        {!matches && <NoticeBox>Names differ across this ID. Check the link before sharing.</NoticeBox>}
        <Table columns={cols} rows={track} />
        <p>
          Percentiles compare pupils within each opening paper. Different cohorts and paper difficulty can
          affect movement.
        </p>
        {labels.length > 0 && (
          <Table
            columns={['Topic · opening', ...history.map((v) => v.season)]}
            rows={labels.map((l) => [
              l,
              ...t.map((tt) => {
                const a = tt.find((z) => z.name === l)
                return a ? (
                  <>
                    {grade(a.value)} {a.n} Q{a.n < 3 ? ' · limited' : ''}
                  </>
                ) : (
                  '—'
                )
              }),
            ])}
          />
        )}
        {x.stages.map((s) => (
          <details key={s.round?.id ?? 'opening'}>
            <summary>
              {s.title} · {s.mark}/{s.max} · feedback and next steps
            </summary>
            {advice(s).map((t) => (
              <p key={t}>{t}</p>
            ))}
            {s.summary}
            <Table
              columns={['Question', 'Topic', 'Mark', 'Feedback']}
              rows={s.items.map((a) => [
                'Q' + (a.i + 1),
                a.tag.topic,
                a.m + ' / ' + a.q.right,
                a.comment || feedback(a),
              ])}
            />
          </details>
        ))}
      </div>
      <div className="lrbox">
        <h2>School records</h2>
        <p>
          {eligible.filter((a) => a.slice(1).some((x) => x.invited)).length} of {eligible.length} linked
          first-time qualifiers with another observed event qualified again. First means first in the selected
          history.
        </p>
        <select value={mode} onChange={(e) => set(e.target.value)}>
          {['Most improved', 'Consistently high', 'Repeat qualifiers', 'Highest scores by paper'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        {mode === 'Highest scores by paper' ? (
          <Table columns={['Season', 'Paper', 'High score', 'Record holders']} rows={groupsByPaper(all)} />
        ) : (
          <>
            <p>
              Current search · at least two linked events. High means an opening percentile of 90 or above.
            </p>
            <Table
              columns={['Pupil', 'Events', 'Percentile change', 'High finishes', 'Qualified']}
              rows={leaders.map(({ y, seq, gain, high, qual }) => [
                <button className="link" onClick={() => pick(y)}>
                  {y.name}
                </button>,
                seq.length,
                fmt(gain),
                high,
                qual,
              ])}
            />
          </>
        )}
      </div>
    </>
  )
}
function groupsByPaper(all: Person[]) {
  return groups(all).map((g) => {
    const a = g[0],
      top = Math.max(...g.map((x) => x.result.score))
    return [
      a.season,
      a.result.paper.title,
      top + ' / ' + a.result.maximum,
      g
        .filter((x) => x.result.score === top)
        .map((x) => x.name)
        .join(', '),
    ]
  })
}
function Heat({ all }: { all: Person[] }) {
  const [field, set] = useState('year'),
    [metric, by] = useState<'topic' | 'sub' | 'technique'>('topic'),
    [stage, choose] = useState('')
  const fs = new Map(
    all.flatMap((x) =>
      x.result.paper.fields.filter((f) => f.role === 'other').map((f) => [f.id, f.label] as const)
    )
  )
  const stages = [...new Set(all.flatMap((x) => x.stages.slice(1).map((s) => s.title)))]
  const map = new Map<string, Stage[]>()
  for (const x of all) {
    const s = stage ? x.stages.slice(1).find((s) => s.title === stage) : x.stages[0]
    if (!s) continue
    const v =
      field === 'year'
        ? x.result.paper.year
        : field === 'paper'
          ? x.result.paper.title
          : field === 'season'
            ? x.season
            : x.result.script.fields[field.slice(2)]
    const key = (field === 'season' ? '' : x.season + ' · ') + (v || 'Unassigned')
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(s)
  }
  const data = [...map].map(([label, a]) => ({ label, n: a.length, t: topics(a, metric) }))
  const labels = [...new Set(data.flatMap((d) => d.t.map((t) => t.name)))]
  return (
    <>
      <div className="lrbar">
        <label>
          Group
          <select value={field} onChange={(e) => set(e.target.value)}>
            <option value="year">Year group</option>
            <option value="season">Season</option>
            <option value="paper">Paper</option>
            {[...fs].map(([id, name]) => (
              <option key={id} value={'f_' + id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Measure
          <select value={metric} onChange={(e) => by(e.target.value as typeof metric)}>
            <option value="topic">Topic</option>
            <option value="sub">Subtopic</option>
            <option value="technique">Technique</option>
          </select>
        </label>
        <label>
          Stage
          <select value={stage} onChange={(e) => choose(e.target.value)}>
            <option value="">Opening</option>
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <Export
          file="Topic performance"
          rows={[
            [field, 'Pupils', metric, 'Responses', 'Raw marks', 'Available', 'Full', 'Blank', 'Percent'],
            ...data.flatMap((d) =>
              d.t.map((a) => [d.label, d.n, a.name, a.n, a.points, a.max, a.full, a.missed, fmt(a.value)])
            ),
          ]}
        />
      </div>
      <p>
        Cells show raw marks as a percentage of available marks and the number of responses. Small groups and
        short topics are less reliable. A dash means no data.
      </p>
      <Table
        columns={['Group', 'Pupils', ...labels]}
        rows={data.map((d) => [
          d.label,
          d.n,
          ...labels.map((l) => {
            const t = d.t.find((t) => t.name === l)
            return t ? (
              <>
                {grade(t.value)} {t.n}
              </>
            ) : (
              '—'
            )
          }),
        ])}
      />
      {!labels.length && <p>Add tags in Question topics to see the heatmap.</p>}
    </>
  )
}
const initial: Settings = {
  places: 0,
  near: 3,
  penalty: 1,
  drop: -1,
  topic: '',
  weight: 1,
  minimum: '',
  stage: '',
}
const rText = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '—')
function Models({ all, pick }: { all: Person[]; pick: (x: Person) => void }) {
  const { project } = useDesk(),
    [cfg, set] = useState(initial),
    [active, view] = useState(0),
    [point, focus] = useState<Person>()
  const events = useMemo(() => groups(all).map((g) => simulate(g, cfg)), [all, cfg])
  const g = events[active] ?? events[0]
  if (!g) return <p>Mark the opening paper to model outcomes.</p>
  const matrixData = matrix(g)
  const topics = [...new Set(all.flatMap((x) => x.stages[0].items.map((a) => a.tag.topic)).filter(Boolean))]
  const stages = [...new Set(all.flatMap((x) => x.stages.slice(1).map((s) => s.title)))]
  const columns = [
    'Event · paper',
    'N',
    'Invited',
    'Actual floor',
    'Near misses',
    'Trial floor',
    'Join',
    'Leave',
    'Matched',
    'Pearson r',
    'Approx. 95% CI',
    'Spearman',
  ]
  const data = events.map((e) => [
    e.label,
    e.group.length,
    e.inv.length,
    fmt(e.realCut),
    e.near.length,
    fmt(e.line),
    e.cases.filter((c) => c.selected && !c.x.invited).length,
    e.cases.filter((c) => !c.selected && c.x.invited).length,
    e.matched.length,
    rText(e.relation.r),
    e.relation.range,
    rText(e.rho),
  ])
  function num(key: 'places' | 'near' | 'penalty' | 'weight', label: string) {
    return (
      <label>
        {label}
        <input
          type="number"
          min={0}
          step={key === 'places' ? 1 : 0.1}
          value={cfg[key]}
          onChange={(e) =>
            set({
              ...cfg,
              [key]: Math.max(0, key === 'places' ? Math.floor(+e.target.value) : +e.target.value),
            })
          }
        />
      </label>
    )
  }
  const unit = (v: number) => Math.max(0, Math.min(100, v))
  return (
    <>
      <div className="lrbox">
        <h2>Qualification lab</h2>
        <p>
          Trial changes are local to this view. Actual qualification means any invitation. Trial cutoffs
          include tied scores and use each paper’s scoring adjustments. Zero places uses the original number
          invited, or 20 if there were none. A minimum score overrides places.
        </p>
        <div className="lrbar">
          {num('places', 'Places per paper')}
          <label>
            Minimum score
            <input
              type="number"
              value={cfg.minimum}
              onChange={(e) => set({ ...cfg, minimum: e.target.value })}
            />
          </label>
          {num('near', 'Near miss within')}
          {num('penalty', 'Penalty multiplier')}
          <label>
            Omit question
            <select value={cfg.drop} onChange={(e) => set({ ...cfg, drop: +e.target.value })}>
              <option value={-1}>None</option>
              {Array.from(
                { length: Math.max(...events.map((x) => x.group[0].result.marks.length)) },
                (_, i) => (
                  <option key={i} value={i}>
                    Q{i + 1}
                  </option>
                )
              )}
            </select>
          </label>
          <label>
            Topic
            <select value={cfg.topic} onChange={(e) => set({ ...cfg, topic: e.target.value })}>
              <option value="">All unchanged</option>
              {topics.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {num('weight', 'Topic multiplier')}
          <label>
            Compare with
            <select value={cfg.stage} onChange={(e) => set({ ...cfg, stage: e.target.value })}>
              <option value="">First confirmed result</option>
              {stages.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button className="btn" onClick={() => set(initial)}>
            Reset
          </button>
          <Export file="Historical trials" rows={[columns, ...data]} />
        </div>
        <p>
          Only participants with a confirmed later score contribute to correlations. We cannot infer
          non-participants’ later scores. Small, selected samples and multiple comparisons make estimates
          uncertain. Intervals use Fisher’s approximation when available.
        </p>
        <Table
          columns={columns}
          rows={data.map(([label, ...a], i) => [
            <button
              className="link"
              onClick={() => {
                view(i)
                focus(undefined)
              }}
            >
              {label}
            </button>,
            ...a,
          ])}
        />
      </div>
      <div className="lrbox">
        <h2>{g.label}</h2>
        <p>
          {g.matched.length} matched · Pearson {rText(g.relation.r)} · Spearman {rText(g.rho)}. Select a point
          to inspect a pupil. Axes show percentages of available marks, clipped to 0–100 for display.
        </p>
        <div className="lrsplit">
          <svg viewBox="0 0 420 290" role="group" aria-label="Opening and follow-on scores">
            {[0, 25, 50, 75, 100].map((n) => (
              <g key={n} fill="currentColor" fontSize="10">
                <path
                  stroke="currentColor"
                  opacity=".15"
                  d={'M48 ' + (244 - 2.1 * n) + 'h330 M' + (48 + 3.3 * n) + ' 34v210'}
                />
                <text x="20" y={248 - 2.1 * n}>
                  {n}
                </text>
                <text x={44 + 3.3 * n} y="260">
                  {n}
                </text>
              </g>
            ))}
            <text x="48" y="18" fill="currentColor">
              Later %
            </text>
            <text x="160" y="284" fill="currentColor">
              Opening %
            </text>
            {g.matched.map(({ x, y }, i) => (
              <circle
                key={i}
                cx={48 + 3.3 * unit(g.pairs[i][0])}
                cy={244 - 2.1 * unit(y)}
                fill="var(--teal)"
                opacity=".76"
                r={point === x ? 8 : 5}
                onClick={() => focus(x)}
                tabIndex={0}
                onFocus={() => focus(x)}
              >
                <title>
                  {x.name} · {pct(g.pairs[i][0])} / {pct(y)}
                </title>
              </circle>
            ))}
          </svg>
          <div>
            {point && g.group.includes(point) && (
              <p>
                {point.name} · {point.stages.map((s) => s.title + ' ' + s.mark + '/' + s.max).join(' · ')}{' '}
                {point.project === project.id && (
                  <button className="link" onClick={() => pick(point)}>
                    Profile
                  </button>
                )}
              </p>
            )}
            <h3>Observed award floors</h3>
            {g.awards.map((a) => (
              <p key={a.label}>
                {a.label} · {a.n} pupils · {a.low} marks
              </p>
            ))}
          </div>
        </div>
        <details open>
          <summary>Changed invitations and near misses</summary>
          <Table
            columns={['Pupil', 'Original', 'Trial', 'Outcome', 'Observed later score']}
            rows={g.cases
              .filter((c) => c.selected !== c.x.invited || g.near.includes(c.x))
              .map((c) => [
                c.x.name,
                c.x.result.score,
                c.score,
                c.x.invited ? 'Leaves' : c.selected ? 'Joins' : 'Near miss',
                c.stage?.mark ?? 'Unknown',
              ])}
          />
        </details>
        <details open>
          <summary>Question influence and boundary stability</summary>
          <p>
            Each row independently sets that question to zero. Movement counts all entrants changing
            invitation status under the places rule. Award shifts hold the original last awarded rank fixed.
            Correlations compare original question marks with the later total.
          </p>
          <Table
            columns={[
              'Question',
              'Topic',
              'r',
              '95% interval',
              'Trial floor',
              'Moved',
              ...g.awards.map((a) => a.label + ' Δ'),
            ]}
            rows={g.items.map((t) => [
              'Q' + (t.item.i + 1),
              t.item.tag.topic,
              rText(t.relation.r),
              t.relation.range,
              fmt(t.boundary),
              t.swaps,
              ...t.awards.map((a) => fmt(a.delta)),
            ])}
          />
        </details>
        <details open>
          <summary>Correlation matrix · up to 20 topics</summary>
          <Table columns={['Pearson', ...matrixData.columns]} rows={matrixData.rows} />
        </details>
      </div>
    </>
  )
}
function Reports({
  x,
  rows,
  index,
  subset,
  all,
}: Pick<ProfilesProps, 'index' | 'subset' | 'all'> & { x?: Person; rows: Person[] }) {
  const { project, run, save } = useDesk(),
    [opt, set] = useState(defaults),
    [preview, see] = useState<Uint8Array>(),
    [img, display] = useState(''),
    [page, setPage] = useState(1),
    [ok, agree] = useState(false)
  const rounds = project.progression?.rounds ?? []
  const included = subset.filter(
    (y) =>
      ['All confirmed stages', 'Opening only'].includes(opt.mode) ||
      y.stages.some((s) => s.round?.id === opt.mode)
  )
  useEffect(() => {
    see(undefined)
    display('')
    setPage(1)
    agree(false)
  }, [x, opt, project, subset.map((y) => y.result.script.id).join(',')])
  const enabled = project.confirmed && !!rows.length
  const pdf = (a: Person) => pupilPDF(project, a, rows, index.get(a.id) ?? [a], opt)
  const allowed = enabled && ok && x && included.includes(x)
  async function render(n: number) {
    if (!x) return
    await run('Previewing report', async () => {
      const bytes = preview ?? (await pdf(x))
      const count = (await import('pdf-lib')).PDFDocument
      const size = (await count.load(bytes)).getPageCount()
      n = Math.max(1, Math.min(n, size))
      display(await pdfPreview(bytes, n, 1020))
      see(bytes)
      setPage(n)
    })
  }
  function check(
    k: 'annotated' | 'development' | 'rank' | 'answers' | 'solutions' | 'history' | 'cohort',
    label: string
  ) {
    return (
      <label>
        <input type="checkbox" checked={!!opt[k]} onChange={(e) => set({ ...opt, [k]: e.target.checked })} />
        {label}
      </label>
    )
  }
  return (
    <>
      <div className="lrbox">
        <h2>Competitor score reports</h2>
        <p>
          Only confirmed, current stages appear. Group comparisons use competitors from the same opening
          paper. School IDs, private notes and marker names are excluded. Scans are optional.
        </p>
        <div className="lrbar">
          <label>
            Include
            <select
              value={opt.mode}
              onChange={(e) => set({ ...opt, mode: e.target.value, development: false, annotated: false })}
            >
              <option>All confirmed stages</option>
              <option>Opening only</option>
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} only
                </option>
              ))}
            </select>
          </label>
          {check('rank', 'Ranks')}
          {check('cohort', 'Cohort comparisons')}
          {check('answers', 'Answer key')}
          {check('solutions', 'Worked solutions')}
          {check('history', 'Linked history')}
          {opt.mode === 'All confirmed stages' && <>{check('development', 'Annual development report')}</>}
          {opt.mode !== 'Opening only' && check('annotated', 'Return annotated answer pages')}
        </div>
        <p>
          {opt.annotated && (
            <strong>
              Check every scan for names, handwritten staff notes and page assignments. Only assigned answer
              pages return. Purple annotations stay private.{' '}
            </strong>
          )}
          {opt.development && (
            <strong>Development includes linked history, awards, ranks and percentiles. </strong>
          )}
          {included.length} eligible of {subset.length} selected ·{' '}
          {
            included.filter((a) => a.id && index.get(a.id)?.some((y) => names(y.name) !== names(a.name)))
              .length
          }{' '}
          with different names across linked IDs. Check identities and any feedback revealing solutions before
          distribution.
        </p>
        <label>
          <input type="checkbox" checked={ok} onChange={(e) => agree(e.target.checked)} /> I checked the
          recipients, links and content for this private export.
        </label>
        <div className="lrbar">
          <button
            className="btn"
            disabled={!enabled || !x || !included.includes(x)}
            onClick={() => render(1)}
          >
            Preview selected pupil
          </button>
          <button
            className="btn primary"
            disabled={!allowed}
            onClick={() =>
              x &&
              void run('Writing report', async () =>
                save(filename(x.name + ' score report') + '.pdf', preview ?? (await pdf(x)))
              )
            }
          >
            Save pupil PDF
          </button>
          <button
            className="btn"
            disabled={!enabled || !ok || !included.length}
            onClick={() =>
              void run('Preparing private reports', async (progress) => {
                const files: Record<string, Uint8Array> = {}
                for (const [i, a] of included.entries()) {
                  progress(i + 1 + ' / ' + included.length)
                  files[i + 1 + ' - ' + filename(a.name).slice(0, 85) + '.pdf'] = await pdf(a)
                }
                await save('Score reports.zip', zipSync(files, { level: 0 }))
              })
            }
          >
            Save {included.length} individual PDFs as ZIP
          </button>
        </div>
        {img && (
          <>
            <div className="lrbar">
              <button disabled={page === 1} className="btn" onClick={() => render(page - 1)}>
                Previous
              </button>
              Page {page}
              <button className="btn" onClick={() => render(page + 1)}>
                Next
              </button>
            </div>
            <img style={{ maxWidth: '100%' }} src={img} alt="Preview of selected score report" />
          </>
        )}
      </div>
      <div className="lrbox">
        <h2>Staff only · whole competition</h2>
        <p>
          Includes examiner notes and exceptional methods. Follow-on work in progress is labelled provisional.
          Keep this file separate from pupil copies.
        </p>
        <button
          className="btn"
          disabled={!enabled}
          onClick={() =>
            void run('Writing staff analysis', async () =>
              save('Private examiner report.pdf', await staffPDF(project, rows, all))
            )
          }
        >
          Save examiner PDF
        </button>
        <Export
          file="Staff stage results"
          rows={[
            ['Name', 'Paper', 'Stage', 'Score', 'Maximum', 'Rank', 'Size', 'Award', 'Solved', 'Invited'],
            ...rows.flatMap((a) =>
              a.stages.map((s) => [
                a.name,
                a.result.paper.title,
                s.title,
                s.mark,
                s.max,
                s.rank,
                s.size,
                s.award,
                s.solves ?? '',
                a.invited ? 'Yes' : 'No',
              ])
            ),
          ]}
        />
      </div>
    </>
  )
}
