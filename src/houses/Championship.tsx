import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, FileBadge, Users } from 'lucide-react'
import { Labeled, Modal, NoticeBox, Numeric, useDesk, useDirty } from '../ui/common'
import { filename } from '../core/io'
import { numberText } from '../core/scoring'
import { contributionCSV, contributions } from './contributions'
import { standings, honoursSchema, scoreRule, type HouseSettings, type Standing } from './standings'

const batchSize = 20

export function Contributions({ row, settings }: { row: Standing; settings: HouseSettings }) {
  const { project, results, save, run } = useDesk()
  const [visible, setVisible] = useState(false)
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const data = useMemo(
    () => (visible ? contributions(results, settings, row) : []),
    [row, results, settings, visible]
  )
  const q = query.toLowerCase().trim()
  const matches = q
    ? data.filter(({ row: r }) =>
        [r.student, r.script.studentCode, r.paper.code, r.certificate?.label].some((x) =>
          x?.toLowerCase().includes(q)
        )
      )
    : data
  const first = Math.min(page, Math.max(0, Math.ceil(matches.length / batchSize) - 1)) * batchSize
  function download() {
    void run('Preparing named contributions', async () =>
      save(
        filename(
          [
            project.name.slice(0, 34),
            row.house.slice(0, 30),
            project.confirmed ? '' : 'provisional',
            'named contributions',
          ]
            .filter(Boolean)
            .join(' ')
        ) + '.csv',
        contributionCSV(row, data, project.confirmed)
      )
    )
  }
  return (
    <section className="card">
      <div className="card-top wrap">
        <div>
          <h3>Individual contributions</h3>
          <small>Includes names, candidate codes and marks.</small>
        </div>
        <button className="btn" aria-expanded={visible} onClick={() => setVisible(!visible)}>
          <Users />
          {visible ? 'Hide names' : 'Show names'}
        </button>
      </div>
      {visible && (
        <>
          <div className="house-private stack tight">
            <div className="split gap8 wrap">
              <input
                className="input grow"
                type="search"
                aria-label="Filter contributions"
                placeholder="Name, code, paper or award"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  move(0)
                }}
              />
              <button className="btn" onClick={download}>
                <Download />
                Named CSV · all {data.length}
              </button>
            </div>
            <small>
              Values below are before paper weights. Each entry earns {numberText(settings.perEntry)}{' '}
              {Math.abs(settings.perEntry) === 1 ? 'point' : 'points'} for participation.
              {settings.method === 'best' && !settings.includeTies
                ? ' Tied marks at the cut-off count only up to the cap. No individual is chosen to break a tie.'
                : ''}
            </small>
          </div>
          {matches.length > 0 && (
            <div className="table-wrap">
              <table className="table house-contributors">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Paper</th>
                    <th className="right">Score</th>
                    <th>Mark contribution</th>
                    <th>Certificate</th>
                    <th className="right">Award pts</th>
                  </tr>
                </thead>
                <tbody>
                  {matches.slice(first, first + batchSize).map(({ row: r, weight, markShare, award }) => (
                    <tr key={r.script.id}>
                      <td>
                        {r.student}
                        <small>{r.script.studentCode}</small>
                      </td>
                      <td>
                        {r.paper.code}
                        <small>× {numberText(weight)}</small>
                      </td>
                      <td className="right">{numberText(r.score)}</td>
                      <td>{markShare}</td>
                      <td>{r.certificate?.label ?? '—'}</td>
                      <td className="right">{settings.certificates ? numberText(award) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="card-bottom">
            <small aria-live="polite">
              {matches.length
                ? first + 1 + '–' + Math.min(first + batchSize, matches.length) + ' of ' + matches.length
                : 'No candidates match this search.'}
            </small>
            {matches.length > batchSize && (
              <div className="row gap8">
                <button
                  className="btn"
                  disabled={first === 0}
                  aria-label="Previous contributions"
                  onClick={() => move(first / batchSize - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="btn"
                  disabled={first + batchSize >= matches.length}
                  aria-label="Next contributions"
                  onClick={() => move(first / batchSize + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}

export function TeamHonours({
  rows,
  scope,
  settings,
  missing,
  skipped,
  close,
}: {
  rows: Standing[]
  scope: string
  settings: HouseSettings
  missing: number
  skipped: number
  close: () => void
}) {
  const { project, run, save, update } = useDesk()
  const start = settings.honours ?? { title: 'Team championship', places: 1 }
  const [title, edit] = useState(start.title)
  const [places, set] = useState(start.places)
  useDirty(title !== start.title || places !== start.places)
  const recipients = rows.filter((r) => r.rank <= places)
  const placesSeen = new Set(recipients.map((r) => r.rank))
  const tied = recipients.length > placesSeen.size
  const selection = honoursSchema.safeParse({ title, places })
  const warning = !selection.success
    ? 'Enter a certificate title and between 1 and 100 places.'
    : recipients.length > 200
      ? 'More than 200 teams qualify. Check the selected field and number of places.'
      : recipients.some((r) => r.house.length > 100)
        ? 'A team label exceeds 100 characters. Check the selected field.'
        : !recipients.length
          ? 'No groups qualify.'
          : ''
  const { confirmed, preset } = project
  function download() {
    if (warning || !selection.success) return
    const honours = selection.data
    void run('Preparing team certificates', async () => {
      const { teamCertificates } = await import('./teamCertificates')
      const file =
        filename(
          [project.name.slice(0, 42), scope.slice(0, 25), confirmed ? '' : 'provisional', 'team certificates']
            .filter(Boolean)
            .join(' ')
        ) + '.pdf'
      const done = await save(file, await teamCertificates(preset, rows, honours, scope, confirmed))
      if (done) {
        if (title !== start.title || places !== start.places)
          update(
            { houseSettings: { ...(project.houseSettings ?? settings), honours } },
            'Team certificate settings saved.',
            false
          )
        close()
      }
    })
  }
  return (
    <Modal
      title="Team certificates"
      width={660}
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={download} disabled={!!warning}>
            <FileBadge />
            Save PDF
          </button>
        </>
      }
    >
      <div className="stack house-honours">
        <div className="split wrap">
          <b>
            {scope} · {scoreRule(settings)}
          </b>
          <span className={'pill ' + (confirmed ? 'reviewed' : 'pending')}>
            {confirmed ? 'Results confirmed' : 'Provisional watermark'}
          </span>
        </div>
        <div className="row gap12">
          <Labeled label="Certificate title" extra="grow">
            <input className="input" maxLength={80} value={title} onChange={(e) => edit(e.target.value)} />
          </Labeled>
          <Labeled label="Top places">
            <Numeric value={places} min={1} max={100} step={1} onNumber={set} />
          </Labeled>
        </div>
        <small>
          One landscape A4 page per qualifying team, using the group field as printed. Check that the labels
          below identify teams. Saving remembers these settings. Individual awards are unchanged.
        </small>
        {missing + skipped > 0 && (
          <NoticeBox type="warn">
            {missing + skipped} {missing + skipped === 1 ? 'entry is' : 'entries are'} excluded due to missing
            groups or paper settings.
          </NoticeBox>
        )}
        {warning && <NoticeBox type="warn">{warning}</NoticeBox>}
        <section className="card">
          <div className="card-top wrap">
            <h3 aria-live="polite">
              {recipients.length} {recipients.length === 1 ? 'recipient' : 'recipients'}
            </h3>
            <span className="pill neutral">
              {tied ? 'Joint places included' : 'Equal totals share a place'}
            </span>
          </div>
          <div className="table-wrap house-recipients">
            <table className="table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Team label</th>
                  <th className="right">Points</th>
                </tr>
              </thead>
              <tbody>
                {recipients.slice(0, 200).map((r) => (
                  <tr key={r.house}>
                    <td>
                      <span className={'house-place' + (r.rank === 1 ? ' first' : '')}>{r.rank}</span>
                    </td>
                    <td>{r.house}</td>
                    <td className="right">{numberText(r.points)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {recipients.length > 200 && (
            <div className="card-bottom">
              <small>Showing the first 200 groups.</small>
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}

export function ScorePreview({
  settings,
  previous,
  scopeId,
}: {
  settings: HouseSettings
  previous: Standing[]
  scopeId: string
}) {
  const { results, project } = useDesk()
  const { rows, missing, skipped } = useMemo(
    () => standings(results, settings, scopeId),
    [results, settings, scopeId]
  )
  const key = (r: Standing) => r.house.normalize('NFC').toLowerCase()
  const past = new Map(previous.map((r) => [key(r), r]))
  const newKeys = new Set(rows.map(key))
  const removed = previous.filter((r) => !newKeys.has(key(r))).length
  const scope = project.preset.papers.find((p) => p.id === scopeId)?.code ?? 'All papers'
  return (
    <section className="stack tight">
      <div className="split wrap">
        <h3>Preview standings · {scope}</h3>
        <small aria-live="polite">
          {rows.length} {rows.length === 1 ? 'group' : 'groups'} · {missing.length + skipped} excluded entries
        </small>
      </div>
      {rows.length > 0 ? (
        <div className="table-wrap house-forecast">
          <table className="table">
            <thead>
              <tr>
                <th>Group</th>
                <th className="right">Current rank</th>
                <th className="right">New rank</th>
                <th className="right">Current pts</th>
                <th className="right">New pts</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map((r) => {
                const before = past.get(key(r))
                return (
                  <tr key={r.house}>
                    <td>{r.house}</td>
                    <td className="right">{before?.rank ?? '—'}</td>
                    <td className="right">
                      <b>{r.rank}</b>
                    </td>
                    <td className="right">{before ? numberText(before.points) : '—'}</td>
                    <td className="right">
                      <b>{numberText(r.points)}</b>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <small>No scored entries in this view.</small>
      )}
      <small>
        {rows.length > 50 ? 'Showing the first 50 groups. ' : ''}
        {removed > 0
          ? removed + (removed === 1 ? ' previous group is' : ' previous groups are') + ' now excluded. '
          : ''}
        Comparisons match groups by name. Applying the rules updates all papers.
      </small>
    </section>
  )
}
