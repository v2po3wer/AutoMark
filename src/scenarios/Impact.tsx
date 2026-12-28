import { useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { ruleLabels } from './rules'
import { count, marks } from '../analysis/metrics'
import type { Change } from '../analysis/scoreTrial'
import { describeRule } from '../core/scoring'
import { filename } from '../core/io'
import type { Preset, Result } from '../core/types'
import { scoreRule } from '../houses/standings'
import { Modal, SearchBox, Tabs, useDesk, errorText } from '../ui/common'
import {
  groupCSV,
  groupImpact,
  houseImpact,
  houseImpactCSV,
  impactCounts,
  membership,
  membershipCSV,
  pupilCSV,
  recipientRows,
  type Impact,
  type RecipientFilter,
} from './calculations'

type CSVData = { rows: number; label: string; make: () => Uint8Array }
export function DownloadCSV({ name, rows, label, make }: { name: string } & CSVData) {
  const { save, notify } = useDesk()
  const [saving, setSaving] = useState(false)
  async function download() {
    try {
      setSaving(true)
      await save(filename('Preview ' + name.slice(0, 65) + ' ' + label + '.csv'), make())
    } catch (err) {
      notify(errorText(err), 'error')
    } finally {
      setSaving(false)
    }
  }
  return (
    <button
      className="btn small"
      disabled={saving || !rows}
      onClick={download}
      title={'Export the ' + label + ' preview'}
    >
      <Download />
      {saving ? 'Saving…' : 'Save CSV'}
    </button>
  )
}
type MovementValue = string | number | undefined | null
export function Movement({
  before,
  after,
  rank = false,
}: {
  before: MovementValue
  after: MovementValue
  rank?: boolean
}) {
  const show = (v: MovementValue) => (typeof v === 'number' ? marks(v) : v || '—')
  if (before === after) return <>{show(before)}</>
  const lower =
    typeof before === 'number' && typeof after === 'number' && (rank ? after > before : after < before)
  return (
    <span className="sc2-move">
      <span>{show(before)}</span>
      <ArrowRight size={14} aria-label="becomes" />
      <strong className={lower ? 'gold' : 'accent'}>{show(after)}</strong>
    </span>
  )
}
export function Metrics({ rows }: { rows: Change[] }) {
  const totals = useMemo(() => impactCounts(rows), [rows])
  return (
    <dl className="sc2-metrics" aria-live="polite">
      <div>
        <dt>Score changes</dt>
        <dd>{count(totals.higher + totals.lower)}</dd>
        <dd>
          {count(totals.higher)} higher · {count(totals.lower)} lower
        </dd>
      </div>
      <div>
        <dt>Rank changes</dt>
        <dd>{count(totals.up + totals.down)}</dd>
        <dd>
          {count(totals.up)} up · {count(totals.down)} down
        </dd>
      </div>
      <div>
        <dt>Certificates</dt>
        <dd>{count(totals.awards)}</dd>
        <dd>Recipients changing</dd>
      </div>
      <div>
        <dt>Invitations</dt>
        <dd>{count(totals.invitations)}</dd>
        <dd>Recipients changing</dd>
      </div>
    </dl>
  )
}
export function Pager({
  total,
  page,
  pageSize,
  change,
}: {
  total: number
  page: number
  pageSize: number
  change: (page: number) => void
}) {
  const pages = Math.ceil(total / pageSize)
  if (pages < 2) return null
  return (
    <div className="sc2-pager">
      <small>
        {count(page * pageSize + 1)}–{count(Math.min((page + 1) * pageSize, total))} of {count(total)}
      </small>
      <button
        className="icon-btn"
        aria-label="Previous rows"
        onClick={() => change(page - 1)}
        disabled={!page}
      >
        <ChevronLeft />
      </button>
      <button
        className="icon-btn"
        aria-label="Next rows"
        onClick={() => change(page + 1)}
        disabled={page >= pages - 1}
      >
        <ChevronRight />
      </button>
    </div>
  )
}
function DataTable<T>({
  name,
  headers,
  rows,
  render,
  empty,
}: {
  name: string
  headers: string[]
  rows: T[]
  render: (row: T, i: number) => ReactNode
  empty: string
}) {
  const [page, change] = useState(0)
  const size = 30
  const current = Math.max(0, Math.min(page, Math.ceil(rows.length / size) - 1))
  if (!rows.length) return <p className="sc2-empty">{empty}</p>
  const start = current * size
  return (
    <>
      <div key={current} className="sc2-scroll">
        <table aria-label={name}>
          <thead>
            <tr>
              {headers.map((v) => (
                <th key={v} scope="col">
                  {v}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{rows.slice(start, start + size).map((v, i) => render(v, start + i))}</tbody>
        </table>
      </div>
      <Pager total={rows.length} page={current} pageSize={size} change={change} />
    </>
  )
}
function useRuleNames() {
  const {
    project: { preset },
  } = useDesk()
  return useMemo(() => {
    const label = ruleLabels([...preset.awards, ...preset.rounds])
    return { label, inviteLabels: (row: Result) => row.invites.map(label).join(', ') }
  }, [preset])
}

function Details({ row, close }: { row: Change; close: () => void }) {
  const { label, inviteLabels } = useRuleNames()
  const { before, after } = row
  const numbers = before.marks.map((_, i) => i).filter((i) => before.marks[i] !== after.marks[i])
  return (
    <Modal title="Candidate comparison" onClose={close} width={710}>
      <div className="stack">
        <div>
          <h3>{before.student}</h3>
          <small>
            {before.paper.code} ·{' '}
            {before.script.studentCode
              ? 'ID ' + before.script.studentCode
              : 'Script ' + before.script.id.slice(0, 8)}
          </small>
        </div>
        <dl className="sc2-detail">
          <dt>Score</dt>
          <dd>
            <Movement before={before.score} after={after.score} />
          </dd>
          <dt>Maximum</dt>
          <dd>
            <Movement before={before.maximum} after={after.maximum} />
          </dd>
          <dt>Rank</dt>
          <dd>
            <Movement before={before.rank} after={after.rank} rank />
          </dd>
          <dt>Certificate</dt>
          <dd>
            <Movement before={label(before.certificate)} after={label(after.certificate)} />
          </dd>
          <dt>Invitations</dt>
          <dd>
            <Movement before={inviteLabels(before)} after={inviteLabels(after)} />
          </dd>
          <dt>Score adjustments</dt>
          <dd>
            <Movement
              before={before.adjustments?.map((a) => a.label + ' ' + marks(a.points)).join(' · ')}
              after={after.adjustments?.map((a) => a.label + ' ' + marks(a.points)).join(' · ')}
            />
          </dd>
          <dt>Tiebreaks used</dt>
          <dd>
            <Movement before={before.tieNotes?.join(' · ')} after={after.tieNotes?.join(' · ')} />
          </dd>
        </dl>
        <DataTable
          name="Changed question marks"
          headers={['Question', 'Recorded response', 'Current marks', 'Trial marks']}
          rows={numbers}
          render={(i) => (
            <tr key={i}>
              <th scope="row">Q{i + 1}</th>
              <td>
                {before.script.answers[i] || 'Blank'}
                {before.paper.questions[i].mode === 'written' && before.script.answers[i] ? ' awarded' : ''}
              </td>
              <td>{marks(before.marks[i])}</td>
              <td>{marks(after.marks[i])}</td>
            </tr>
          )}
          empty="The individual question marks are unchanged."
        />
      </div>
    </Modal>
  )
}

const filters = [
  ['changed', 'Any change'],
  ['all', 'All scored'],
  ['score', 'Score changed'],
  ['rank', 'Rank changed'],
  ['certificate', 'Certificate changed'],
  ['rounds', 'Invitation changed'],
  ['marks', 'Question marks changed'],
  ['maximum', 'Maximum changed'],
] as const
function Candidates({
  name,
  rows: all,
  focus,
  clear,
}: {
  name: string
  rows: Change[]
  focus?: RecipientFilter
  clear: () => void
}) {
  const { label, inviteLabels } = useRuleNames()
  const rows = useMemo(() => (focus ? recipientRows(all, focus) : all), [focus, all])
  const qualification = focus
    ? (focus.movement === 'gained' ? 'Joining' : 'Leaving') + ' · ' + label(focus.rule)
    : ''
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('changed')
  const [detail, show] = useState<string>()
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter(
      (x) =>
        (filter === 'all' || x[filter]) &&
        (!q ||
          [x.before.student, x.before.script.studentCode, x.before.script.id].some((v) =>
            v.toLowerCase().includes(q)
          ))
    )
  }, [rows, filter, query])
  const row = detail && rows.find((x) => x.before.script.id === detail)
  return (
    <div className="stack tight">
      {focus && (
        <div className="sc2-controls wrap sc2-qualification">
          <b className="grow" role="status">
            {qualification} · {count(rows.length)}
          </b>
          <button type="button" className="link" onClick={clear}>
            Clear qualification filter
          </button>
        </div>
      )}
      <div className="sc2-controls wrap">
        <SearchBox value={query} onChange={setQuery} placeholder="Name or candidate code" />
        <select
          className="input compact"
          aria-label="Filter candidate changes"
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
        >
          {filters.map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
        <small className="grow">
          {count(visible.length)} of {count(rows.length)}
        </small>
        <DownloadCSV
          name={name}
          label="candidates"
          rows={visible.length}
          make={() => pupilCSV(name, visible, qualification)}
        />
      </div>
      <DataTable
        key={query + '-' + filter}
        name="Candidate impact"
        rows={visible}
        headers={['Candidate', 'Score', 'Maximum', 'Rank', 'Certificate', 'Invitations']}
        empty={
          'No matches. ' +
          (filter !== 'all'
            ? 'Choose All scored to inspect unchanged scripts.'
            : 'Try a different name or candidate code.')
        }
        render={(item) => {
          const { before: b, after: a } = item
          return (
            <tr key={b.script.id}>
              <th scope="row">
                <button className="link" onClick={() => show(b.script.id)}>
                  {b.student}
                </button>
                <small>
                  {b.paper.code} ·{' '}
                  {b.script.studentCode ? 'ID ' + b.script.studentCode : 'Script ' + b.script.id.slice(0, 8)}
                </small>
              </th>
              <td>
                <Movement before={b.score} after={a.score} />
              </td>
              <td>
                <Movement before={b.maximum} after={a.maximum} />
              </td>
              <td>
                <Movement rank before={b.rank} after={a.rank} />
              </td>
              <td>
                <Movement before={label(b.certificate)} after={label(a.certificate)} />
              </td>
              <td>
                <Movement before={inviteLabels(b)} after={inviteLabels(a)} />
              </td>
            </tr>
          )
        }}
      />
      <small>
        Select a name to inspect individual marks. This CSV includes names and candidate codes for every
        match. Keep it private.
      </small>
      {row && <Details row={row} close={() => show(undefined)} />}
    </div>
  )
}
function labelFor(preset: Preset, paperId: string) {
  return preset.papers.find((p) => p.id === paperId)?.code ?? 'All papers'
}

function Groups({ name, rows, preset }: { name: string; rows: Change[]; preset: Preset }) {
  const labels = useMemo(() => {
    const names = new Map<string, string>()
    for (const paper of preset.papers)
      for (const field of paper.fields) {
        if (field.role === 'other') names.set(field.label.trim().toLowerCase(), field.label.trim())
      }
    return [...names.values()]
  }, [preset])
  const [label, setLabel] = useState('')
  const groups = useMemo(() => groupImpact(rows, label), [rows, label])
  const missing = rows.length - groups.reduce((sum, g) => sum + g.scripts, 0)
  return (
    <div className="stack tight">
      <div className="sc2-controls wrap">
        <select
          className="input compact"
          value={label}
          aria-label="Group by"
          onChange={(e) => setLabel(e.target.value)}
        >
          <option value="">By paper</option>
          {labels.map((v) => (
            <option key={v} value={v}>
              By {v}
            </option>
          ))}
        </select>
        <small className="grow">
          Each mean uses one paper only.
          {missing > 0 ? ' ' + count(missing) + ' scripts use papers without this field.' : ''}
        </small>
        <DownloadCSV
          name={name}
          label="groups"
          rows={groups.length}
          make={() => groupCSV(name, label, groups)}
        />
      </div>
      <DataTable
        key={label}
        name="Group impact"
        rows={groups}
        headers={[
          'Paper' + (label ? ' · ' + label : ''),
          'Scored',
          'Mean',
          'Maximum',
          'Rank changes',
          'Certificates',
          'Invitations',
        ]}
        empty="No scored candidates on papers with this grouping."
        render={(group, i) => (
          <tr key={i}>
            <th scope="row">
              {group.paper}
              {label && <small>{group.group || 'Unrecorded'}</small>}
            </th>
            <td>{count(group.scripts)}</td>
            <td>
              <Movement before={group.before} after={group.after} />
            </td>
            <td>
              <Movement before={group.maxBefore} after={group.maxAfter} />
            </td>
            <td>
              {count(group.up)} up · {count(group.down)} down
            </td>
            <td>{count(group.awards)} changed</td>
            <td>{count(group.invitations)} changed</td>
          </tr>
        )}
      />
      <small>
        Ranks stay within the full paper. A small group or a free-text field may identify individuals.
      </small>
    </div>
  )
}

function Boundaries({
  name,
  rows,
  paperId,
  preset,
  trial,
  inspect,
}: {
  name: string
  rows: Change[]
  paperId: string
  preset: Preset
  trial: Preset
  inspect: (item: RecipientFilter) => void
}) {
  const { label } = useRuleNames()
  const assignments = useMemo(() => membership(preset, trial, rows, paperId), [preset, trial, rows, paperId])
  return (
    <div className="stack tight">
      <div className="sc2-controls">
        <small className="grow">
          Select a count under Joining or Leaving to inspect the candidates. Assignments include eligibility,
          tie rules and certificate priority.
        </small>
        <DownloadCSV
          name={name}
          label="recipients"
          rows={assignments.length}
          make={() => membershipCSV(name, labelFor(preset, paperId), assignments)}
        />
      </div>
      <DataTable
        name="Changed qualifications"
        rows={assignments}
        headers={['Award or round', 'Rule', 'Recipients', 'Joining', 'Leaving']}
        empty="No certificate or invitation rules apply here."
        render={(item) => (
          <tr key={item.rule.id}>
            <th scope="row">
              {label(item.rule)}
              <small>{item.type}</small>
            </th>
            <td>
              <Movement before={describeRule(item.rule)} after={describeRule(item.trial)} />
            </td>
            <td>
              <Movement before={item.before} after={item.after} />
            </td>
            {(['gained', 'lost'] as const).map((movement) => (
              <td key={movement}>
                {item[movement] ? (
                  <button
                    type="button"
                    className="link"
                    aria-label={
                      'Show ' +
                      count(item[movement]) +
                      (movement === 'gained' ? ' joining ' : ' leaving ') +
                      label(item.rule)
                    }
                    onClick={() => inspect({ rule: item.rule, movement })}
                  >
                    {count(item[movement])}
                  </button>
                ) : (
                  '0'
                )}
              </td>
            ))}
          </tr>
        )}
      />
    </div>
  )
}

function Houses({ name, impact, paperId }: { name: string; impact: Impact; paperId: string }) {
  const { project } = useDesk()
  const summary = useMemo(() => houseImpact(project, impact, paperId), [project, impact, paperId])
  return (
    <div className="stack tight">
      <div className="sc2-controls wrap">
        <small className="grow">
          {scoreRule(summary.settings)} · {count(summary.skipped)} outside the house calculation ·{' '}
          {count(summary.missing)} missing a house
          {paperId && ' · Standings for this paper only'}
        </small>
        <DownloadCSV
          name={name}
          label="houses"
          rows={summary.rows.length}
          make={() => houseImpactCSV(name, labelFor(project.preset, paperId), summary.rows)}
        />
      </div>
      <DataTable
        name="House impact"
        rows={summary.rows}
        headers={['House', 'Entries', 'Rank', 'Marks', 'Certificate points', 'Total points']}
        empty="No scored scripts have an active house field. Check House standings to set up the grouping."
        render={({ before: b, after: a }) => (
          <tr key={b.house}>
            <th scope="row">{b.house}</th>
            <td>{count(b.entries)}</td>
            <td>
              <Movement before={b.rank} after={a.rank} rank />
            </td>
            <td>
              <Movement before={b.marks} after={a.marks} />
            </td>
            <td>
              <Movement before={b.certificates} after={a.certificates} />
            </td>
            <td>
              <Movement before={b.points} after={a.points} />
            </td>
          </tr>
        )}
      />
    </div>
  )
}
const views = [
  ['candidates', 'Candidates'],
  ['awards', 'Qualifications'],
  ['groups', 'Groups'],
  ['houses', 'Houses'],
] as const
export function ImpactView({ name, impact }: { name: string; impact: Impact }) {
  const {
    project: { preset },
  } = useDesk()
  const [paperId, setPaper] = useState('')
  const [tab, choose] = useState<(typeof views)[number][0]>('candidates')
  const [focus, inspect] = useState<RecipientFilter>()
  const rows = useMemo(
    () => (paperId ? impact.rows.filter((r) => r.before.paper.id === paperId) : impact.rows),
    [paperId, impact.rows]
  )
  return (
    <section className="card sc2-impact" aria-label="Scenario impact">
      <div className="sc2-controls wrap">
        <h2 className="grow">
          Current <ArrowRight size={16} /> Preview
        </h2>
        <small>
          {count(rows.length)} scored {rows.length === 1 ? 'script' : 'scripts'}
        </small>
        {preset.papers.length > 1 && (
          <select
            className="input compact"
            aria-label="Filter impact by paper"
            value={paperId}
            onChange={(e) => {
              inspect(undefined)
              setPaper(e.target.value)
            }}
          >
            <option value="">All papers</option>
            {preset.papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.title}
              </option>
            ))}
          </select>
        )}
      </div>
      <Metrics rows={rows} />
      {impact.unscored > 0 && (
        <small>
          Across the project, {count(impact.unscored)} pending or excluded scripts are outside this preview.
        </small>
      )}
      {impact.holds.length > 0 && (
        <p className="gold">
          {count(impact.holds.length)} trial award or invitation rules have unresolved ties. Check them before
          confirming results.
        </p>
      )}
      {impact.rows.length ? (
        <>
          <Tabs
            label="View impact"
            list={views}
            value={tab}
            onChange={(v) => {
              inspect(undefined)
              choose(v)
            }}
          />
          {tab === 'candidates' && (
            <Candidates
              key={paperId}
              name={name}
              rows={rows}
              focus={focus}
              clear={() => inspect(undefined)}
            />
          )}
          {tab === 'awards' && (
            <Boundaries
              key={paperId}
              name={name}
              rows={rows}
              paperId={paperId}
              preset={preset}
              trial={impact.preset}
              inspect={(filter) => {
                inspect(filter)
                choose('candidates')
              }}
            />
          )}
          {tab === 'groups' && <Groups key={paperId} name={name} rows={rows} preset={preset} />}
          {tab === 'houses' && <Houses key={paperId} name={name} impact={impact} paperId={paperId} />}
        </>
      ) : (
        <p className="sc2-empty">Add scored scripts to see how these rules affect candidates.</p>
      )}
    </section>
  )
}
