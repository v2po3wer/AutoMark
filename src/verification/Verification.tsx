import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Download,
  FileText,
  Mail,
  ScanLine,
  ShieldCheck,
} from 'lucide-react'
import { filename } from '../core/io'
import { dateText, Header, NoticeBox, Tabs, useDesk } from '../ui/common'
import { ScriptCounts } from '../workspace/ScriptCounts'
import { eventWhen } from '../setup/plan'
import { verificationCsv, verificationSummary, type VerificationSummary } from './summary'
import { signOff } from './checklist'
import { countText } from './model'
import { commit } from './commit'
import Attendance from './AttendancePanel'
import Sampling from './Sampling'
import './verification.css'

const sections = ['checklist', 'attendance', 'sample', 'distribution'] as const
type Tab = (typeof sections)[number]
const issueNames: Record<string, string> = {
  answer: 'Answers',
  field: 'Fields',
  registration: 'Alignment',
  paper: 'Paper',
  duplicate: 'Duplicates',
  identity: 'Identity',
  quality: 'Image quality',
  manual: 'Manual marks',
}

function CountTable({ summary: r }: { summary: VerificationSummary }) {
  const { project: p, run, save } = useDesk()
  return (
    <section className="card">
      <div className="card-top wrap">
        <div className="grow">
          <h2>Paper counts</h2>
          <p>
            Included scans and manual entries count towards your headcounts. Absences do not change targets.
          </p>
        </div>
        <ScriptCounts compact />
        <button
          className="btn small"
          onClick={() =>
            void run('Saving paper counts', () =>
              save(filename(p.name + ' verification.csv'), verificationCsv(r))
            )
          }
        >
          <Download />
          Counts CSV
        </button>
      </div>
      <div className="table-wrap">
        <table className="table vfy-table">
          <thead>
            <tr>
              <th>Paper</th>
              <th>Target</th>
              <th>Scans</th>
              <th>Manual</th>
              <th>To review</th>
              <th>Scored</th>
              <th>Excluded</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>
            {r.papers.map((row) => (
              <tr key={row.id}>
                <td>
                  <b>{row.code}</b>
                  <small>{row.title}</small>
                </td>
                <td>{row.expected ?? '–'}</td>
                <td>{row.scans}</td>
                <td>{row.manual}</td>
                <td>{row.pending}</td>
                <td>{row.scored}</td>
                <td>{row.excluded}</td>
                <td>
                  <span
                    className={
                      'pill ' +
                      (row.expected === undefined
                        ? 'neutral'
                        : row.received === row.expected
                          ? 'ready'
                          : 'pending')
                    }
                  >
                    {row.balance}
                  </span>
                </td>
              </tr>
            ))}
            {(!!r.scanCounts.unknown || !!r.unassigned.excluded) && (
              <tr>
                <td>
                  <b>Unassigned</b>
                </td>
                <td>–</td>
                <td>{r.unassigned.scans}</td>
                <td>{r.unassigned.manual}</td>
                <td>{r.scanCounts.unknown}</td>
                <td>0</td>
                <td>{r.unassigned.excluded}</td>
                <td>{r.scanCounts.unknown ? 'Assign paper' : 'Excluded'}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
function EventChecks({ summary: r, tab }: { summary: VerificationSummary; tab: (t: Tab) => void }) {
  const desk = useDesk()
  const { project: p, go } = desk
  const nextScan = p.scripts.find((s) => s.status === 'pending' && !s.manual)
  const nextManual = p.scripts.find((s) => s.status === 'pending' && s.manual)
  const date = [eventWhen(p.setup), p.setup?.venue].filter(Boolean).join(' · ')
  return (
    <div className="stack">
      <div className="vfy-board">
        <section className="card">
          <div className="card-top">
            <div className="grow">
              <h2>Event checklist</h2>
              <p>{date || 'Tick each check as you complete it. Skip tasks that do not apply.'}</p>
            </div>
            <span className={'pill ' + (r.saveCount === r.tasks.length ? 'ready' : 'neutral')}>
              {r.saveCount} / {r.tasks.length}
            </span>
          </div>
          {r.tasks.map((t, i) => (
            <div key={t.key} className={'vfy-check ' + t.state}>
              <label>
                <input
                  type="checkbox"
                  checked={t.state === 'done'}
                  aria-label={t.title}
                  onChange={() => {
                    commit(
                      desk,
                      (q, at) => signOff(q, t.key, at),
                      'Verification · ' + t.title + (t.state === 'done' ? ' reopened.' : ' checked.')
                    )
                  }}
                />
                <span>
                  <b>{t.title}</b>
                  <small>{t.detail}</small>
                  {t.at && (
                    <small className={t.state === 'changed' ? 'gold' : 'accent'}>
                      {t.state === 'changed' ? 'Changed since ' : 'Checked '}
                      {dateText(t.at, true)}
                    </small>
                  )}
                </span>
              </label>
              <button
                className="link"
                aria-label={t.action + ' for check ' + (i + 1)}
                title={t.action}
                onClick={() => (t.target === 'attendance' ? tab('attendance') : go(t.target))}
              >
                {t.action}
                <ChevronRight />
              </button>
            </div>
          ))}
          <div className="card-bottom">
            <small>
              Checks record staff sign-off. AutoMark flags changes to the underlying data for a fresh check.
            </small>
          </div>
        </section>
        <div className="stack">
          <section className="card">
            <div className="card-top">
              <h2>Items to resolve</h2>
              <ClipboardCheck size={20} className="accent" />
            </div>
            <div className="padded stack">
              {!r.blockers.length && !r.warnings.length && (
                <div className="row gap8 accent">
                  <CircleCheck size={18} /> No outstanding alerts here
                </div>
              )}
              {!!r.blockers.length && (
                <div className="stack tight">
                  {r.blockers.map((v) => (
                    <div key={v} className="vfy-alert">
                      <CircleAlert size={16} />
                      <span>{v}</span>
                    </div>
                  ))}
                </div>
              )}
              {!!r.sample?.open.length && (
                <button className="btn" onClick={() => tab('sample')}>
                  Check differences <ArrowRight />
                </button>
              )}
              {!!r.attendance.conflicts && (
                <button className="btn" onClick={() => tab('attendance')}>
                  Check attendance <ArrowRight />
                </button>
              )}
              {!!r.issues.length && (
                <>
                  <div className="row gap6 wrap">
                    {r.issues.map(([key, count]) => (
                      <span key={key} className="pill neutral">
                        {issueNames[key] ?? key} · {count}
                      </span>
                    ))}
                  </div>
                  <small>A script can have more than one issue. {r.held > 0 && r.held + ' on hold.'}</small>
                </>
              )}
              {nextScan && (
                <button className="btn" onClick={() => go('review', nextScan.id)}>
                  Review scans <ArrowRight />
                </button>
              )}
              {nextManual && (
                <button className="btn" onClick={() => go('marking', nextManual.id, 'verification')}>
                  Finish marking <ArrowRight />
                </button>
              )}
              {(!!p.importWarnings?.length || !r.resultCount || r.scanCounts.duplicates > 0) && (
                <button className="btn" onClick={() => go('scan')}>
                  Scan inbox <ScanLine />
                </button>
              )}
              {!!r.warnings.length && (
                <div>
                  <h3>Advisories</h3>
                  <ul>
                    {r.warnings.map((v) => (
                      <li key={v}>{v}</li>
                    ))}
                  </ul>
                </div>
              )}
              <button className="link" onClick={() => go('awards')}>
                Review confirmation <ArrowRight />
              </button>
            </div>
          </section>
          <section className="card padded stack tight">
            <ShieldCheck size={23} className="accent" />
            <h3>Independent check</h3>
            <p>
              Re-enter a random sample of responses without seeing the recorded answers or candidate names.
            </p>
            <button className="btn" onClick={() => tab('sample')}>
              {r.sample ? 'Continue sample' : 'Second marking'} <ArrowRight />
            </button>
          </section>
        </div>
      </div>
      <CountTable summary={r} />
    </div>
  )
}

function Distribution({ summary: r }: { summary: VerificationSummary }) {
  const { go } = useDesk()
  const d = r.distribution
  return (
    <div className="stack">
      <NoticeBox
        type={r.confirmed && !r.blockers.length ? 'ok' : 'warn'}
        action={
          <button className="link" onClick={() => go('awards')}>
            Awards & rounds <ArrowRight />
          </button>
        }
      >
        {r.confirmed && !r.blockers.length
          ? 'Results confirmed. Check every output and recipient before sharing.'
          : 'Check outstanding issues and confirm results in Awards & rounds before distribution.'}
      </NoticeBox>
      <div className="vfy-board vfy-equal">
        <section className="card">
          <div className="card-top">
            <h2>Handouts</h2>
            <FileText className="accent" size={20} />
          </div>
          <div className="padded stack">
            <dl className="vfy-stats">
              <div>
                <dt>Scored scripts</dt>
                <dd>{r.resultCount}</dd>
              </div>
              <div>
                <dt>Missing or shared names</dt>
                <dd>{d.names}</dd>
              </div>
              <div>
                <dt>Invitation warnings</dt>
                <dd>{d.invitations}</dd>
              </div>
            </dl>
            <p>
              Check names, document previews and award boundaries. People can share a name, so use the
              original paper and code to confirm each identity.
            </p>
            <div className="row gap8 wrap">
              <button className="btn" onClick={() => go('studio')}>
                Design studio
              </button>
              <button className="btn" onClick={() => go('delivery')}>
                Check handouts <ArrowRight />
              </button>
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card-top">
            <h2>Email checks</h2>
            <Mail size={20} className="accent" />
          </div>
          <div className="padded stack">
            <dl className="vfy-stats">
              <div>
                <dt>Addresses passing local checks</dt>
                <dd>{d.usable}</dd>
              </div>
              <div>
                <dt>Missing addresses</dt>
                <dd>{d.missing}</dd>
              </div>
              <div>
                <dt>Other checks required</dt>
                <dd>{d.addresses - d.missing}</dd>
              </div>
              <div>
                <dt>Excluded from email</dt>
                <dd>{d.excluded}</dd>
              </div>
              <div>
                <dt>Prior acceptances on scored scripts</dt>
                <dd>{d.accepted}</dd>
              </div>
            </dl>
            {r.sampleData && <NoticeBox>This is a practice project. Live mail is disabled.</NoticeBox>}
            <p>
              Counts use recorded addresses for all scored scripts. Check the current selection, addresses and
              attachments in Print & email. Opening that page sends nothing.
            </p>
            <button className="btn" onClick={() => go('delivery')}>
              Review recipients <ArrowRight />
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

export default function Verification() {
  const { project, results, nav, save, run } = useDesk()
  const [section, tab] = useState<Tab>(sections.find((value) => value === nav.tab) || 'checklist')
  const summary = useMemo(() => verificationSummary(project, results), [project, results])
  function print() {
    void run('Preparing verification summary', async () => {
      const { verificationPdf } = await import('./report')
      return save(
        filename(project.name + ' verification.pdf'),
        await verificationPdf(project, summary, new Date().toISOString())
      )
    })
  }
  return (
    <div className="vfy">
      <Header sub="Check the event, reconcile attendance and verify a sample before sharing results.">
        <button
          className="btn"
          onClick={print}
          title="Paper totals and check dates only. No individual results or answers."
        >
          <FileText />
          Save staff PDF
        </button>
      </Header>
      <div className="stack">
        <div className="vfy-banner">
          <span className="vfy-badge">
            <ShieldCheck size={24} />
          </span>
          <div className="grow">
            <h2>{summary.confirmed ? 'Confirmed results' : 'Provisional results'}</h2>
            <p>
              {countText(summary.scans, 'included scan')} ·{' '}
              {countText(summary.manual, 'manual entry', 'manual entries')} · {summary.pending} to review
            </p>
          </div>
          <button className="vfy-indicator" onClick={() => tab('checklist')}>
            <Check size={17} />
            {summary.saveCount} of {summary.tasks.length} checks
          </button>
        </div>
        <Tabs<Tab>
          value={section}
          label="Verification sections"
          onChange={tab}
          list={[
            ['checklist', 'Event checklist'],
            ['attendance', 'Attendance'],
            ['sample', 'Second marking'],
            ['distribution', 'Distribution'],
          ]}
        />
        {section === 'checklist' && <EventChecks summary={summary} tab={tab} />}
        {section === 'attendance' && <Attendance report={summary.attendance} />}
        {section === 'sample' && <Sampling progress={summary.sample} />}
        {section === 'distribution' && <Distribution summary={summary} />}
      </div>
    </div>
  )
}
