import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Dices,
  Download,
  History,
  ScanEye,
} from 'lucide-react'
import { csv, filename } from '../core/io'
import { dateText, Labeled, Modal, NoticeBox, useDesk } from '../ui/common'
import {
  autoPool,
  closeSample,
  drawSample,
  resolveBlind,
  submitBlind,
  type Progress,
  type SampleRow,
  type SampleStatus,
} from './sample'
import { commit } from './commit'
import { countText } from './model'
import Blind from './Blind'

const label: Record<SampleStatus, string> = {
  waiting: 'Waiting',
  agreed: 'Agreed',
  refer: 'Check scan',
  confirm: 'Record decision',
  removed: 'Removed',
  outdated: 'Changed',
  resolved: 'Resolved',
}
const values = (value: string | null | undefined) =>
  value === null ? 'Unclear' : value === undefined ? 'Unavailable' : value || 'Blank'

function NewSample() {
  const desk = useDesk()
  const { project } = desk
  const [paperId, paper] = useState('')
  const [percent, change] = useState('5')
  const eligible = useMemo(() => autoPool(project, paperId).scripts.length, [project, paperId])
  const valid = /^[1-9][0-9]?$|^100$/.test(percent)
  const size = valid ? Math.ceil((eligible * Number(percent)) / 100) : 0
  return (
    <section className="card">
      <div className="card-top">
        <div>
          <h2>Draw a random sample</h2>
          <p>
            Check the optical reader independently. Only automatically marked scans without unresolved issues
            or duplicate links are eligible.
          </p>
        </div>
        <Dices className="accent" size={24} />
      </div>
      <div className="padded stack">
        <div className="vfy-draw">
          <Labeled label="Paper">
            <select className="input" value={paperId} onChange={(e) => paper(e.target.value)}>
              <option value="">All papers</option>
              {project.preset.papers.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.code} · {p.title}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Sample (%)">
            <input
              className="input"
              type="number"
              min="1"
              max="100"
              step="1"
              value={percent}
              onChange={(e) => change(e.target.value)}
            />
          </Labeled>
          <button
            className="btn primary"
            disabled={!eligible || !valid}
            onClick={() => {
              commit(
                desk,
                (p, at) => drawSample(p, Number(percent), paperId, at),
                (v) =>
                  'Second marking · Drew ' +
                  countText(v.active!.draws.length, 'script') +
                  ' (' +
                  percent +
                  '%).'
              )
            }}
          >
            <Dices />
            Draw sample
          </button>
        </div>
        {!valid ? (
          <NoticeBox type="warn">Choose a whole percentage from 1 to 100.</NoticeBox>
        ) : eligible ? (
          <NoticeBox>
            <b>
              {size} of {countText(eligible, 'eligible script')}.
            </b>{' '}
            The count rounds up. AutoMark draws without replacement and saves the list, so the same scripts
            remain after reopening. Add a fresh check after later batches.
          </NoticeBox>
        ) : (
          <NoticeBox>
            No automatically marked scans are available for this selection. Finish importing and resolve any
            duplicates. Manual records and scripts already reviewed by a person are outside this check.
          </NoticeBox>
        )}
        <p>
          Enter each response from its scan before seeing the reader’s answer. Include blanks and choose
          Unclear when unsure. Investigate every difference in Review. Neither agreement nor disagreement
          proves which reading is correct.
        </p>
      </div>
    </section>
  )
}

function HistoryPanel() {
  const { project } = useDesk()
  const history = project.verification?.history
  if (!history?.length) return null
  return (
    <section className="card">
      <div className="card-top wrap">
        <div>
          <h2>Previous samples</h2>
          <p>
            Most recent 100 closed samples. Each row describes the original check. A fresh draw may include
            scripts sampled earlier.
          </p>
        </div>
        <History className="muted" size={20} />
      </div>
      <div className="table-wrap">
        <table className="table vfy-table">
          <thead>
            <tr>
              <th>Closed</th>
              <th>Paper</th>
              <th>Checked / drawn</th>
              <th>Scripts flagged</th>
              <th>Answers different</th>
              <th>Unclear</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>
                  {dateText(h.closed, true)}
                  <small>Started {dateText(h.started, true)}</small>
                </td>
                <td>
                  {h.paperCode || 'All'}
                  <small>
                    {h.percent}% of {h.eligible}
                  </small>
                </td>
                <td>
                  {h.checked} / {Math.ceil((h.eligible * h.percent) / 100)}
                  {(h.changed || h.retired > 0) && <small>Cohort changed</small>}
                </td>
                <td>{h.differences}</td>
                <td>
                  {h.mismatchCount} of {h.responses}
                </td>
                <td>{h.unclearCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SampleDetails({ row }: { row: SampleRow }) {
  const desk = useDesk()
  const { go, project: p } = desk
  const active = p.verification?.active
  if (!active) return null
  const { draw, n, script, status } = row
  const issue = draw.receipt?.differences ?? []
  const next = issue.find((d) => script?.answers[d.index] === d.read) ?? issue[0]
  return (
    <section className="card vfy-decision">
      <div className="card-top wrap">
        <div>
          <h2>
            Script {n + 1} · {label[status]}
          </h2>
          <p>
            Blind check saved {dateText(draw.receipt!.at, true)} ·{' '}
            {countText(issue.length, 'response needs', 'responses need')} a decision.
          </p>
        </div>
        {script && next && (
          <button className="btn" onClick={() => go('review', script.id, 'verify:' + next.index)}>
            Open in Review <ArrowRight />
          </button>
        )}
      </div>
      <div className="table-wrap">
        <table className="table vfy-table">
          <thead>
            <tr>
              <th>Question</th>
              <th>Reader</th>
              <th>Second reading</th>
              <th>Current answer</th>
            </tr>
          </thead>
          <tbody>
            {issue.map((d) => (
              <tr key={d.index}>
                <td>Q{d.index + 1}</td>
                <td>{values(d.read)}</td>
                <td>
                  <b>{values(d.blind)}</b>
                </td>
                <td>{values(script?.answers[d.index])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-bottom wrap">
        {status === 'confirm' ? (
          <>
            <small>
              Check the saved answers against the scan. Recording the decision retains the answers in Review.
            </small>
            <button
              className="btn primary"
              onClick={() => {
                commit(
                  desk,
                  (q, at) => resolveBlind(q, active.id, draw.scriptId, row.stamp, at),
                  'Recorded the saved review for sample script ' + (n + 1) + '.'
                )
              }}
            >
              <Check />
              Record decision
            </button>
          </>
        ) : (
          <small>
            Check all listed questions against the scan, then save the script in Review. No automatic changes
            have been made to its answers.
          </small>
        )}
      </div>
    </section>
  )
}

export function sampleCsv(progress: Progress) {
  const { sample, rows } = progress
  return csv([
    [
      'Sample started (UTC)',
      'Paper',
      'Script in sample',
      'Checked (UTC)',
      'Status',
      'Responses checked',
      'Differing responses',
      'Unclear responses',
      'Decision (UTC)',
    ],
    ...rows.map(({ n, draw, status, item }) => [
      sample.started,
      item?.paper.code ?? sample.paperCode ?? '',
      n + 1,
      draw.receipt?.at ?? '',
      label[status],
      draw.receipt?.count ?? '',
      draw.receipt?.differences.filter((d) => d.blind !== null).length ?? '',
      draw.receipt?.differences.filter((d) => d.blind === null).length ?? '',
      status === 'resolved' ? (draw.resolved?.at ?? '') : '',
    ]),
  ])
}

const pageSize = 12
function ActiveSample({ progress: g }: { progress: Progress }) {
  const desk = useDesk()
  const { project, nav, run, save } = desk
  const [close, show] = useState(false)
  const [selected, select] = useState(nav.id)
  const [at, jump] = useState(0)
  const [blind, setBlind] = useState<SampleRow>()
  const {
    sample,
    rows,
    waiting,
    open,
    checked,
    discrepancyScripts,
    mismatchCount,
    unclearCount,
    responses,
    retired,
  } = g
  const next = open.find((r) => r.draw.scriptId === selected) ?? open[0]
  const start = Math.max(0, Math.min(at, Math.ceil(rows.length / pageSize) - 1)) * pageSize
  const size = rows.length
  const first = waiting[0]
  const readingChanged =
    blind && (!rows[blind.n] || rows[blind.n].status !== 'waiting' || rows[blind.n].stamp !== blind.stamp)
  return (
    <>
      <section className="card">
        <div className="card-top wrap">
          <div className="grow">
            <h2>
              {sample.paperCode || 'All papers'} · {sample.percent}% sample
            </h2>
            <p>
              {dateText(sample.started, true)} · {rows.length} drawn from{' '}
              {countText(sample.eligible, 'eligible script')}
            </p>
          </div>
          <button className="btn small" disabled={!!open.length} onClick={() => show(true)}>
            Close sample
          </button>
          {!!first && (
            <button className="btn primary" onClick={() => setBlind(first)}>
              <ScanEye />
              {checked ? 'Continue blind check' : 'Start blind check'}
            </button>
          )}
        </div>
        <div className="padded stack">
          <div className="vfy-progress">
            <div className="split wrap">
              <b>
                {checked} of {size} checked
              </b>
              <span>{countText(open.length, 'decision')} outstanding</span>
            </div>
            <progress value={checked} max={size} aria-label="Scripts checked" />
            <p>
              Each script is saved when you compare it. Names, previous answers and results stay hidden while
              you enter responses.
            </p>
          </div>
          <div className="vfy-metrics">
            <div>
              <small>Responses checked</small>
              <b>{responses.toLocaleString('en-GB')}</b>
            </div>
            <div>
              <small>Scripts flagged</small>
              <b>{discrepancyScripts}</b>
            </div>
            <div>
              <small>Different answers</small>
              <b>{mismatchCount}</b>
            </div>
            <div>
              <small>Unclear responses</small>
              <b>{unclearCount}</b>
            </div>
          </div>
          {!!discrepancyScripts ? (
            <NoticeBox type="warn">
              <b>{countText(discrepancyScripts, 'checked script')} had differences or unclear answers.</b>{' '}
              Inspect the originals and consider a larger sample if problems recur. A difference can come from
              either reading.
            </NoticeBox>
          ) : (
            checked > 0 && (
              <NoticeBox type="ok">
                <b>{countText(checked, 'check agrees', 'checks agree')} so far.</b> Agreement on this sample
                cannot rule out errors elsewhere.
              </NoticeBox>
            )
          )}
          {(!!retired || g.changed) && (
            <NoticeBox type="warn">
              {retired
                ? countText(retired, 'drawn script has', 'drawn scripts have') +
                  ' since changed or left the cohort. '
                : ''}
              {g.changed ? 'The eligible group changed. ' : ''}The original draw is fixed. Close it and draw a
              fresh sample to check the current cohort.
            </NoticeBox>
          )}
        </div>
      </section>
      {next && <SampleDetails row={next} />}
      <section className="card">
        <div className="card-top wrap">
          <div className="grow">
            <h2>Check record</h2>
            <p>
              Script numbers refer to draw order. The CSV omits names, identifiers and individual responses.
            </p>
          </div>
          <button
            className="btn small"
            onClick={() =>
              void run('Saving check record', () =>
                save(filename(project.name + ' sample.csv'), sampleCsv(g))
              )
            }
          >
            <Download />
            Save sample CSV
          </button>
        </div>
        <div className="table-wrap">
          <table className="table vfy-table">
            <thead>
              <tr>
                <th>Script</th>
                <th>Paper</th>
                <th>Check</th>
                <th>Questions</th>
                <th>Recorded</th>
                <th aria-label="Action" />
              </tr>
            </thead>
            <tbody>
              {rows.slice(start, start + pageSize).map((r) => (
                <tr key={r.draw.scriptId}>
                  <td>#{r.n + 1}</td>
                  <td>{r.item?.paper.code ?? '–'}</td>
                  <td>
                    <span
                      className={
                        'pill ' +
                        (r.status === 'agreed' || r.status === 'resolved'
                          ? 'ready'
                          : r.status === 'refer' || r.status === 'confirm'
                            ? 'pending'
                            : 'neutral')
                      }
                    >
                      {label[r.status]}
                    </span>
                  </td>
                  <td>{r.draw.receipt?.count ?? '–'}</td>
                  <td>
                    {r.draw.receipt ? dateText(r.draw.receipt.at, true) : '–'}
                    {r.status === 'resolved' && r.draw.resolved && (
                      <small>Decision {dateText(r.draw.resolved.at, true)}</small>
                    )}
                  </td>
                  <td className="right">
                    {r.status === 'waiting' ? (
                      <button className="link" onClick={() => setBlind(r)}>
                        Check <ArrowRight />
                      </button>
                    ) : r.status === 'refer' || r.status === 'confirm' ? (
                      <button
                        className="link"
                        onClick={() => {
                          select(r.draw.scriptId)
                          document.querySelector('.vfy-decision')?.scrollIntoView({ block: 'start' })
                        }}
                      >
                        See differences
                      </button>
                    ) : r.status === 'agreed' || r.status === 'resolved' ? (
                      <CircleCheck size={16} className="accent" />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {size > pageSize && (
          <div className="card-bottom">
            <small>
              {start + 1}–{Math.min(start + pageSize, size)} of {size}
            </small>
            <div className="row gap8">
              <button className="btn small" disabled={!start} onClick={() => jump(at - 1)}>
                <ChevronLeft />
                Previous
              </button>
              <button className="btn small" disabled={start + pageSize >= size} onClick={() => jump(at + 1)}>
                Next
                <ChevronRight />
              </button>
            </div>
          </div>
        )}
      </section>
      {blind?.script &&
        blind.item &&
        (readingChanged ? (
          <Modal
            title="The sampled script changed"
            onClose={() => setBlind(undefined)}
            actions={
              <button className="btn" onClick={() => setBlind(undefined)}>
                Return to sample
              </button>
            }
          >
            <p>
              The latest scans or assignments changed this script. Its draft cannot be compared with a
              different reading.
            </p>
          </Modal>
        ) : (
          <Blind
            row={blind}
            paper={blind.item.paper}
            image={blind.script.image}
            questions={blind.item.questions}
            submit={(entries) => {
              if (
                commit(
                  desk,
                  (p, when) => submitBlind(p, sample.id, blind.draw.scriptId, entries, when),
                  (v) => {
                    const issues = v.active!.draws[blind.n].receipt!.differences
                    return (
                      'Second marking · Sample script ' +
                      (blind.n + 1) +
                      (issues.length
                        ? ' flagged at ' + issues.map((d) => 'Q' + (d.index + 1)).join(', ')
                        : ' agreed.')
                    )
                  }
                )
              )
                setBlind(undefined)
            }}
            cancel={() => setBlind(undefined)}
          />
        ))}
      {close && (
        <Modal
          title="Close this sample?"
          onClose={() => show(false)}
          actions={
            <>
              <button className="btn" onClick={() => show(false)}>
                Keep open
              </button>
              <button
                className="btn primary"
                disabled={!!open.length}
                onClick={() => {
                  if (
                    commit(
                      desk,
                      (p, when) => closeSample(p, sample.id, when),
                      'Closed second-marking sample. ' +
                        checked +
                        ' of ' +
                        size +
                        ' checked, ' +
                        discrepancyScripts +
                        ' flagged.'
                    )
                  )
                    show(false)
                }}
              >
                Close sample
              </button>
            </>
          }
        >
          <div className="stack tight">
            {!!waiting.length && (
              <NoticeBox type="warn">
                {countText(waiting.length, 'script')} will remain unchecked. You cannot resume a closed
                sample.
              </NoticeBox>
            )}
            <p>
              AutoMark keeps the dated totals for the most recent 100 samples. Save the sample CSV first if
              you need a record for each script. Marks and reviews are unchanged.
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}

export default function Sampling({ progress }: { progress: Progress | undefined }) {
  return (
    <div className="stack">
      {progress ? <ActiveSample key={progress.sample.id} progress={progress} /> : <NewSample />}
      <HistoryPanel />
    </div>
  )
}
