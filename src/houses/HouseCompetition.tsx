import { useMemo, useState } from 'react'
import { Award, ChevronRight, Download, FileBadge, Flag, Settings2, Trophy } from 'lucide-react'
import { Empty, Header, Labeled, Modal, NoticeBox, Numeric, PaperTabs, useDesk, useDirty } from '../ui/common'
import { filename } from '../core/io'
import { describeRule, numberText } from '../core/scoring'
import {
  groupNoun,
  houseCSV,
  houseSettings,
  rounded,
  scoreRule,
  standings,
  type HouseSettings,
  type Standing,
} from './standings'
import { Contributions, TeamHonours, ScorePreview } from './Championship'
import './houses.css'

function ScoringEditor({
  settings,
  previous,
  scopeId,
  close,
}: {
  settings: HouseSettings
  previous: Standing[]
  scopeId: string
  close: () => void
}) {
  const {
    project: { preset },
    update,
  } = useDesk()
  const [s, set] = useState(settings)
  useDirty(s !== settings)
  const patch = (change: Partial<HouseSettings>) => set((prev) => ({ ...prev, ...change }))
  function paperChange(id: string, change: Partial<HouseSettings['papers'][number]>) {
    patch({ papers: s.papers.map((p) => (p.id === id ? { ...p, ...change } : p)) })
  }
  const enabled = s.papers.some((p) => p.fieldId && p.weight)
  const anyPoints = s.method !== 'none' || !!s.perEntry || (s.certificates && s.awards.some((a) => a.points))
  function apply() {
    update({ houseSettings: s }, 'House scoring rules updated', false)
    close()
  }
  return (
    <Modal
      title="House scoring rules"
      width={690}
      onClose={close}
      actions={
        <>
          <button
            className="btn quiet"
            onClick={() => set({ ...houseSettings(preset), honours: settings.honours })}
          >
            Reset defaults
          </button>
          <span className="grow" />
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={apply} disabled={!anyPoints}>
            Apply rules
          </button>
        </>
      }
    >
      <div className="stack house-editor">
        <section className="stack tight">
          <h3>Scores and participation</h3>
          <div className="row gap12">
            <Labeled label="Pupil scores" extra="grow">
              <select
                className="input"
                value={s.method}
                onChange={(e) => patch({ method: e.target.value as HouseSettings['method'] })}
              >
                <option value="sum">Sum all scores</option>
                <option value="best">Sum the top N scores per paper</option>
                <option value="mean">Mean score per paper</option>
                <option value="none">Ignore scores</option>
              </select>
            </Labeled>
            {s.method === 'best' && (
              <Labeled label="Top N">
                <Numeric value={s.topN} min={1} max={20000} step={1} onNumber={(topN) => patch({ topN })} />
              </Labeled>
            )}
            <Labeled label="Points per entry">
              <Numeric value={s.perEntry} onNumber={(v) => patch({ perEntry: rounded(v) })} />
            </Labeled>
          </div>
          {s.method === 'best' && (
            <label className="check">
              <input
                type="checkbox"
                checked={s.includeTies}
                onChange={(e) => patch({ includeTies: e.target.checked })}
              />
              Include all scores tied for the final place in each group
            </label>
          )}
          <small>
            Calculate scores separately for each group on each paper. Every scored entry earns its
            participation and certificate points, even outside the top N.
          </small>
        </section>

        <section className="stack tight">
          <div className="split">
            <h3>Certificates</h3>
            {!!s.awards.length && (
              <button
                className="link"
                onClick={() => patch({ method: 'none', perEntry: 0, certificates: true })}
              >
                Use certificates only
              </button>
            )}
          </div>
          {s.awards.length ? (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={s.certificates}
                  onChange={(e) => patch({ certificates: e.target.checked })}
                />
                Award house points for certificates
              </label>
              {s.certificates && (
                <>
                  <div className="house-awards">
                    {preset.awards.map((a, i) => (
                      <label key={a.id} className="row gap8" title={describeRule(a)}>
                        <span className="house-dot" style={{ background: a.color }} />
                        <span className="grow">{a.label}</span>
                        <Numeric
                          aria-label={a.label + ' points'}
                          value={s.awards[i].points}
                          onNumber={(v) =>
                            patch({
                              awards: s.awards.map((entry) =>
                                entry.id === a.id ? { ...entry, points: rounded(v) } : entry
                              ),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <small>
                    Each pupil earns points for the single certificate assigned in Awards &amp; rounds. Set
                    any value to zero to leave it out.
                  </small>
                </>
              )}
            </>
          ) : (
            <small>Add a certificate rule in Awards &amp; rounds to link it to house points.</small>
          )}
        </section>

        <section className="stack tight">
          <h3>Group fields and paper weights</h3>
          <div className="house-paper-grid">
            <span>Paper</span>
            <span>House, team or school</span>
            <span>Weight</span>
          </div>
          {preset.papers.map((p, i) => {
            const current = s.papers[i]
            const fields = p.fields.filter((f) => f.role === 'other')
            return (
              <div key={p.id} className="house-paper-grid">
                <span className="truncate" title={p.title}>
                  <b>{p.code}</b>
                  {p.year && <small> · {p.year}</small>}
                </span>
                <select
                  className="input"
                  aria-label={p.code + ' house field'}
                  value={current.fieldId}
                  onChange={(e) => paperChange(p.id, { fieldId: e.target.value })}
                >
                  <option value="">{fields.length ? 'Exclude paper' : 'No pupil fields'}</option>
                  {fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <Numeric
                  aria-label={p.code + ' weight'}
                  value={current.weight}
                  min={0}
                  max={100}
                  disabled={!current.fieldId}
                  onNumber={(v) => paperChange(p.id, { weight: rounded(v) })}
                />
              </div>
            )
          })}
          <small>
            Apply the weight to marks, certificates and entry points before adding the papers. Enter 1 for
            full weight, 0.5 for half or 0 to exclude a paper. Group names match regardless of case or extra
            spaces.
          </small>
        </section>
        {s !== settings && anyPoints && <ScorePreview settings={s} previous={previous} scopeId={scopeId} />}
        {!anyPoints && (
          <NoticeBox type="warn">Include scores or assign at least one non-zero point value.</NoticeBox>
        )}
        {!enabled && (
          <NoticeBox>
            All papers are excluded. Select a grouping field and a positive weight to count a paper.
          </NoticeBox>
        )}
      </div>
    </Modal>
  )
}

function Details({ row, settings, close }: { row: Standing; settings: HouseSettings; close: () => void }) {
  const {
    project: { preset },
  } = useDesk()
  return (
    <Modal title={row.house + ' · ' + numberText(row.points) + ' points'} width={820} onClose={close}>
      <div className="stack">
        <p className="muted">
          {scoreRule(settings)}. Each paper's weight applies to all three components, rounded separately to
          four decimal places.
        </p>
        {row.papers.map((p) => {
          const paper = preset.papers.find((item) => item.id === p.paperId)!
          const awards = preset.awards.flatMap((rule, i) => {
            const count = p.counts.get(rule.id)
            return count ? [{ ...rule, count, points: settings.awards[i].points }] : []
          })
          return (
            <section className="card house-detail" key={p.paperId}>
              <div className="card-top">
                <div className="row gap8">
                  <h2>{paper.code}</h2>
                  <span className="pill neutral">× {numberText(p.weight)}</span>
                </div>
                <b>{numberText(p.points)} points</b>
              </div>
              <div className="stack tight">
                <div className="split">
                  <span>
                    Marks{' '}
                    <small>
                      · {p.counted} of {p.entries} scores · {numberText(p.scores)}
                      {settings.method === 'mean' ? ' ÷ ' + p.counted : ''} × {numberText(p.weight)}
                    </small>
                  </span>
                  <b>{numberText(p.marks)}</b>
                </div>
                <div className="split">
                  <span>
                    Participation{' '}
                    <small>
                      · {p.entries} × {numberText(settings.perEntry)} × {numberText(p.weight)}
                    </small>
                  </span>
                  <b>{numberText(p.participation)}</b>
                </div>
                <div className="split">
                  <span>
                    Certificates{' '}
                    <small>
                      · {settings.certificates ? 'weighted × ' + numberText(p.weight) : 'points off'}
                    </small>
                  </span>
                  <b>{numberText(p.certificates)}</b>
                </div>
                <div className="row wrap gap8">
                  {awards.map((a) => (
                    <span className="house-badge" key={a.id}>
                      <span className="house-dot" style={{ background: a.color }} />
                      {a.label} · {a.count}
                      {settings.certificates ? ' × ' + numberText(a.points) : ''}
                    </span>
                  ))}
                  {!awards.length && <small>No certificates earned</small>}
                </div>
              </div>
            </section>
          )
        })}
        <Contributions row={row} settings={settings} />
      </div>
    </Modal>
  )
}

export function HouseCompetition() {
  const { project, results, pending, go, run, save } = useDesk()
  const { preset, confirmed } = project
  const [paperId, select] = useState('')
  const [editor, edit] = useState(false)
  const [detailName, show] = useState<string>()
  const [honours, printTeams] = useState(false)
  const settings = useMemo(
    () => houseSettings(preset, project.houseSettings),
    [preset, project.houseSettings]
  )
  const { rows, skipped, missing } = useMemo(
    () => standings(results, settings, paperId),
    [results, settings, paperId]
  )
  const [needle, search] = useState('')
  const [limit, more] = useState(50)
  const noun = groupNoun(preset, settings, paperId)
  const query = needle.toLowerCase().trim()
  const filtered =
    rows.length > 50 && query ? rows.filter((r) => r.house.toLowerCase().includes(query)) : rows
  const detail = rows.find((r) => r.house === detailName)
  const counted = rows.reduce((n, r) => n + r.entries, 0)
  const lower = Math.min(0, rows.at(-1)?.points ?? 0)
  const upper = Math.max(0, rows[0]?.points ?? 0)
  const extent = upper - lower || 1
  const available = settings.papers.filter((p) => p.fieldId && p.weight && (!paperId || p.id === paperId))
  const canChoose = preset.papers.some(
    (p) => p.fields.some((f) => f.role === 'other') && (!paperId || p.id === paperId)
  )
  const active = preset.papers.find((p) => p.id === paperId)
  const scope = active?.code ?? 'All papers'
  const enterRules = (
    <button className="btn primary" onClick={() => edit(true)}>
      <Settings2 />
      Scoring rules
    </button>
  )
  const needsReview =
    settings.certificates &&
    preset.awards.some((a) => !project.houseSettings?.awards.some((x) => x.id === a.id))
  function reviewPending() {
    const row = project.scripts.find((r) => r.status === 'pending')
    if (row?.manual) go('marking', row.id)
    else go('review')
  }
  function download(breakdown: boolean) {
    void run('Preparing house standings', async () =>
      save(
        filename(project.name).slice(0, 55) +
          ' ' +
          filename(scope) +
          ' ' +
          (confirmed ? '' : 'provisional ') +
          noun.toLowerCase() +
          (breakdown ? ' breakdown' : ' standings') +
          '.csv',
        houseCSV(rows, preset, settings, confirmed, breakdown, paperId)
      )
    )
  }
  return (
    <>
      <Header
        title={noun + ' competition'}
        sub="Compare houses, teams or schools without changing individual marks."
      >
        <button className="btn" disabled={!rows.length} onClick={() => download(false)}>
          <Download />
          Export CSV
        </button>
        {enterRules}
      </Header>
      <div className="stack house-page">
        {pending > 0 && (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={reviewPending}>
                Review now
              </button>
            }
          >
            {pending} pending {pending === 1 ? 'script is' : 'scripts are'} excluded across the project.
            Awards and group totals can still change.
          </NoticeBox>
        )}
        {needsReview && (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={() => edit(true)}>
                Review points
              </button>
            }
          >
            New certificates earn zero points until you set their values.
          </NoticeBox>
        )}
        <div className="split wrap">
          <PaperTabs
            papers={preset.papers}
            value={paperId}
            onChange={(id) => {
              select(id)
              search('')
              more(50)
            }}
          />
          <span className={'pill ' + (confirmed ? 'reviewed' : 'pending')}>
            {confirmed ? 'Results confirmed' : 'Provisional results'}
          </span>
        </div>
        {(!!missing.length || !!skipped) && (
          <NoticeBox
            type={missing.length ? 'warn' : 'info'}
            action={
              missing.length ? (
                <button
                  className="link"
                  onClick={() => go(missing[0].script.manual ? 'marking' : 'review', missing[0].script.id)}
                >
                  Check script
                </button>
              ) : undefined
            }
          >
            {!!missing.length && (
              <>
                {missing.length} {missing.length === 1 ? 'entry has' : 'entries have'} a missing or invalid
                {noun.toLowerCase()}.{' '}
              </>
            )}
            {!!skipped && (
              <>
                {skipped} {skipped === 1 ? 'entry is' : 'entries are'} on papers with no selected field or
                zero weight.{' '}
              </>
            )}
            These entries are left out.
          </NoticeBox>
        )}
        {rows.length ? (
          <>
            <section className="card">
              <div className="card-top wrap">
                <div className="row gap12">
                  <span className="glyph">
                    <Trophy />
                  </span>
                  <div>
                    <h2>Standings</h2>
                    <small>
                      {rows.length} {noun.toLowerCase()}
                      {rows.length === 1 ? '' : 's'} · {counted} scored {counted === 1 ? 'entry' : 'entries'}
                    </small>
                  </div>
                </div>
                <div className="row gap8 wrap">
                  <span className="pill neutral">{scoreRule(settings)}</span>
                  {!!settings.perEntry && (
                    <span className="pill neutral">{numberText(settings.perEntry)} per entry</span>
                  )}
                  {settings.certificates && (
                    <span className="pill">
                      <Award size={14} />
                      Certificate points
                    </span>
                  )}
                </div>
              </div>
              {rows.length > 50 && (
                <div className="house-private split wrap">
                  <input
                    className="input"
                    type="search"
                    aria-label="Search groups"
                    placeholder="Find a group"
                    value={needle}
                    onChange={(e) => {
                      search(e.target.value)
                      more(50)
                    }}
                  />
                  <small aria-live="polite">
                    {Math.min(limit, filtered.length)} of {filtered.length} shown · exports use the full
                    standings
                  </small>
                </div>
              )}
              <div className="table-wrap">
                <table className="table house-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>{noun}</th>
                      <th className="right">Entries</th>
                      <th className="right">Marks</th>
                      <th className="right">Certificate pts</th>
                      <th className="right">Entry pts</th>
                      <th className="right">Total pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, limit).map((r) => (
                      <tr key={r.house} className="clickable" onClick={() => show(r.house)}>
                        <td>
                          <span className={'house-place' + (r.rank === 1 ? ' first' : '')}>{r.rank}</span>
                        </td>
                        <td>
                          <button
                            className="link"
                            aria-label={'Point breakdown for ' + r.house}
                            onClick={(e) => {
                              e.stopPropagation()
                              show(r.house)
                            }}
                          >
                            {r.house}
                            <ChevronRight />
                          </button>
                          <div className="house-bar" aria-hidden="true">
                            {lower < 0 && upper > 0 && (
                              <span style={{ left: (-lower / extent) * 100 + '%' }} />
                            )}
                            <div
                              className={r.points < 0 ? 'negative' : ''}
                              style={{
                                width: (Math.abs(r.points) / extent) * 100 + '%',
                                marginLeft: ((Math.min(0, r.points) - lower) / extent) * 100 + '%',
                              }}
                            />
                          </div>
                        </td>
                        <td className="right">{r.entries}</td>
                        <td className="right">{settings.method !== 'none' ? numberText(r.marks) : '—'}</td>
                        <td className="right">{settings.certificates ? numberText(r.certificates) : '—'}</td>
                        <td className="right">{settings.perEntry ? numberText(r.participation) : '—'}</td>
                        <td className="right">
                          <strong>{numberText(r.points)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtered.length > limit && (
                <div className="house-private">
                  <button className="btn small" onClick={() => more((n) => n + 50)}>
                    Show {Math.min(50, filtered.length - limit)} more groups
                  </button>
                </div>
              )}
              <div className="card-bottom wrap">
                <small>
                  Choose a {noun.toLowerCase()} to see the calculation. Equal totals share a rank.
                </small>
                <div className="row gap12 wrap">
                  <button className="btn" onClick={() => printTeams(true)}>
                    <FileBadge />
                    Team certificates
                  </button>
                  <button className="link" onClick={() => download(true)}>
                    <Download />
                    Breakdown CSV
                  </button>
                </div>
              </div>
            </section>
            <section className="card">
              <div className="card-top">
                <h2>{rows.length <= 20 ? 'Points by paper' : 'Paper weights'}</h2>
                <button className="link" onClick={() => go('awards')}>
                  Check awards <ChevronRight />
                </button>
              </div>
              <div className="table-wrap">
                <table className="table house-matrix">
                  <thead>
                    <tr>
                      <th>Paper</th>
                      <th>Field</th>
                      <th>Weight</th>
                      {rows.length <= 20 &&
                        rows.map((r) => (
                          <th className="right" key={r.house} title={r.house}>
                            <span className="truncate">{r.house}</span>
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {available.map((p) => {
                      const paper = preset.papers.find((item) => item.id === p.id)!
                      const field = paper.fields.find((f) => f.id === p.fieldId)!
                      return (
                        <tr key={p.id}>
                          <td>
                            <b>{paper.code}</b>
                          </td>
                          <td>{field.label}</td>
                          <td>× {numberText(p.weight)}</td>
                          {rows.length <= 20 &&
                            rows.map((r) => {
                              const item = r.papers.find((v) => v.paperId === p.id)
                              return (
                                <td className="right" key={r.house}>
                                  {item ? numberText(item.points) : '—'}
                                </td>
                              )
                            })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <div className="card-bottom">
                <small>
                  Weights apply to marks, participation and certificate points. Each scored entry can earn
                  bonuses, even outside the top N.
                </small>
              </div>
            </section>
          </>
        ) : !available.length ? (
          <Empty
            icon={<Flag />}
            heading="Choose a group field"
            text={
              canChoose
                ? 'Select a pupil field for each paper and set a positive weight to include it.'
                : 'Add a House, Team or School field under Pupil fields in Papers & keys.'
            }
          >
            {canChoose ? (
              <button className="link" onClick={() => edit(true)}>
                Select fields
              </button>
            ) : (
              <button className="btn" onClick={() => go('papers')}>
                Open Papers &amp; keys
              </button>
            )}
          </Empty>
        ) : (
          <Empty
            icon={<Trophy />}
            heading={'Waiting for ' + noun.toLowerCase() + ' entries'}
            text={
              'Scored scripts with a ' +
              noun.toLowerCase() +
              ' will appear here. You can set your rules in advance.'
            }
          >
            <button className="btn" onClick={() => (pending ? reviewPending() : go('scan'))}>
              {pending ? 'Review scripts' : 'Import scans'}
            </button>
          </Empty>
        )}
      </div>
      {honours && (
        <TeamHonours
          rows={rows}
          scope={scope}
          settings={settings}
          missing={missing.length}
          skipped={skipped}
          close={() => printTeams(false)}
        />
      )}
      {editor && (
        <ScoringEditor previous={rows} scopeId={paperId} settings={settings} close={() => edit(false)} />
      )}
      {detail && <Details row={detail} settings={settings} close={() => show(undefined)} />}
    </>
  )
}
