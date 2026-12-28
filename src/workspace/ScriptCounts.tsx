import { useMemo, useState } from 'react'
import { ClipboardList, Download, Check, CircleAlert } from 'lucide-react'
import { ActionRow, Modal, NoticeBox, useDesk, useDirty } from '../ui/common'
import { countSummary, countsCsv, difference, parseCounts, reconcile } from './counts'
import './counts.css'

export function ScriptCounts({ compact = false }: { compact?: boolean }) {
  const [open, show] = useState(false)
  const { project } = useDesk()
  const counts = useMemo(
    () => reconcile(project),
    [project.scripts, project.roster, project.expectedScripts, project.preset]
  )
  return (
    <>
      {compact ? (
        <button className="link" onClick={() => show(true)} title={countSummary(counts)}>
          <ClipboardList size={16} /> Script counts
          {!!counts.mismatch.length && (
            <span className="pill pending">{counts.mismatch.length} to check</span>
          )}
        </button>
      ) : (
        <ActionRow
          icon={<ClipboardList />}
          title="Script counts"
          sub={countSummary(counts)}
          action={() => show(true)}
        />
      )}
      {open && <CheckCounts close={() => show(false)} />}
    </>
  )
}

function CheckCounts({ close }: { close: () => void }) {
  const { project, update, run, save } = useDesk()
  const initial = useMemo(() => reconcile(project), [project])
  const [values, set] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.papers.map((row) => [row.id, String(row.expected ?? '')]))
  )
  const checked = parseCounts(values)
  const totals = useMemo(() => reconcile(project, checked.counts ?? {}), [project, checked.counts])
  const changed = initial.papers.some((row) => values[row.id] !== String(row.expected ?? ''))
  useDirty(changed)
  const [discard, ask] = useState(false)
  const back = () => (changed ? ask(true) : close())
  function apply() {
    if (!checked.counts || !changed) return
    update(
      { expectedScripts: Object.keys(checked.counts).length ? checked.counts : undefined },
      'Updated expected script counts.',
      false
    )
    close()
  }
  const { excluded, unknown, uncertain, duplicates, tracked, mismatch } = totals
  const caution = !!(unknown || uncertain || duplicates || project.importWarnings?.length)
  return (
    <>
      <Modal
        title="Script counts"
        width={825}
        onClose={back}
        actions={
          <div className="split counts-actions">
            <button
              className="btn"
              disabled={changed}
              title={changed ? 'Save your counts before exporting.' : 'Save counts without pupil names.'}
              onClick={() =>
                void run('Saving script counts', async () => save('Script counts.csv', countsCsv(totals)))
              }
            >
              <Download /> Export CSV
            </button>
            <div className="actions">
              <button className="btn" onClick={back}>
                {changed ? 'Cancel' : 'Close'}
              </button>
              <button className="btn primary" disabled={!changed || !!checked.error} onClick={apply}>
                Save counts
              </button>
            </div>
          </div>
        }
      >
        <div className="stack counts-content">
          <p>
            Enter how many scripts you collected for each paper. Leave a box blank to skip that check. These
            figures are optional and have no effect on marks or awards.
          </p>
          <div className="split wrap">
            <div className="row gap8">
              <b>{project.scripts.length - excluded} included</b>
              <small>· {excluded} excluded</small>
            </div>
            <div className="row gap16">
              {!!project.roster.length && (
                <button
                  className="link"
                  onClick={() =>
                    set(Object.fromEntries(initial.papers.map((r) => [r.id, String(r.registered)])))
                  }
                >
                  Use register counts
                </button>
              )}
              <button
                className="link"
                disabled={!Object.values(values).some(Boolean)}
                onClick={() => set(Object.fromEntries(initial.papers.map((r) => [r.id, ''])))}
              >
                Clear targets
              </button>
            </div>
          </div>
          <div className="table-wrap counts-table">
            <table className="table">
              <thead>
                <tr>
                  <th>Paper</th>
                  <th>Expected</th>
                  <th>Included</th>
                  <th>To review</th>
                  <th>Scored</th>
                  <th>Count check</th>
                </tr>
              </thead>
              <tbody>
                {totals.papers.map((row) => {
                  const gap = row.expected !== undefined && row.received !== row.expected
                  return (
                    <tr key={row.id}>
                      <td>
                        <b>{row.code}</b>
                        <small>{row.title}</small>
                      </td>
                      <td>
                        <input
                          className="input compact"
                          inputMode="numeric"
                          placeholder="–"
                          aria-label={'Expected for ' + row.code}
                          maxLength={5}
                          value={values[row.id]}
                          onChange={(e) => set({ ...values, [row.id]: e.target.value })}
                        />
                      </td>
                      <td>{row.received}</td>
                      <td>{row.pending}</td>
                      <td>{row.scored}</td>
                      <td>
                        {checked.error ? (
                          '—'
                        ) : row.expected === undefined ? (
                          <small>Not set</small>
                        ) : (
                          <span className={'pill ' + (gap ? 'pending' : 'ready')}>{difference(row)}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {checked.error ? (
            <NoticeBox type="warn">{checked.error}</NoticeBox>
          ) : (
            !!tracked && (
              <div
                role="status"
                className={'counts-status row gap8 wrap' + (mismatch.length || caution ? ' caution' : '')}
              >
                {mismatch.length || caution ? <CircleAlert size={17} /> : <Check size={17} />}
                <b>{countSummary(totals)}</b>
                <span>
                  {totals.totals.received} of {totals.totals.expected} expected across {tracked}{' '}
                  {tracked === 1 ? 'paper' : 'papers'}
                </span>
              </div>
            )
          )}
          {caution && (
            <NoticeBox type="warn">
              {!!unknown && <p>{unknown} unassigned. Check the paper in Review before comparing totals.</p>}
              {!!uncertain && <p>{uncertain} included with a paper or alignment issue.</p>}
              {!!duplicates && (
                <p>{duplicates} flagged for possible duplication. Exclude any extra copies in Review.</p>
              )}
              {!!project.importWarnings?.length && <p>Check incomplete files in Scan inbox.</p>}
            </NoticeBox>
          )}
          <small>
            Included scans cover scored and pending scripts. A matching total can still hide a missing script
            and a duplicate. Compare against your originals.
          </small>
        </div>
      </Modal>
      {discard && (
        <Modal
          title="Discard count edits?"
          onClose={() => ask(false)}
          actions={
            <>
              <button className="btn" onClick={() => ask(false)}>
                Keep editing
              </button>
              <button className="btn danger" onClick={close}>
                Discard
              </button>
            </>
          }
        >
          <p>Your saved counts will stay as they were.</p>
        </Modal>
      )}
    </>
  )
}

export function CountNotice({ confirm = false }: { confirm?: boolean }) {
  const { project, go } = useDesk()
  const counts = useMemo(
    () => reconcile(project),
    [project.scripts, project.roster, project.expectedScripts, project.preset]
  )
  if (!counts.mismatch.length || (!confirm && !project.scripts.length)) return null
  return (
    <NoticeBox
      type="warn"
      action={
        confirm ? undefined : (
          <button className="link" onClick={() => go('scan')}>
            Check inbox
          </button>
        )
      }
    >
      <b>Check script counts</b>
      <p>{counts.mismatch.map((row) => row.code + ' · ' + difference(row)).join(', ')}.</p>
      {confirm && (
        <p>
          Check against the original sheets before confirming. You can update expected counts in Scan inbox.
        </p>
      )}
    </NoticeBox>
  )
}
