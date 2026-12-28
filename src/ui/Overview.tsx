import { ResumeAction } from '../settings/Resume'
import { eventWhen } from '../setup/plan'
import { fixedRound } from '../data/follow'
import { recordIssue } from '../sheets/issue'
import { roundMaximum, roundFormat, unresolved, complete } from '../rounds/model'
import { reconcile } from '../workspace/counts'
import { nextStep, uniformKey } from './nextStep'
import { RapidNames } from '../names/RapidNames'
import { Activity } from '../workspace/Activity'
import { ScriptCounts, CountNotice } from '../workspace/ScriptCounts'
import { useState } from 'react'
import {
  ArrowRight,
  Award,
  ChartColumn,
  Check,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileText,
  PenLine,
  Milestone,
  ShieldCheck,
  CalendarDays,
  FolderOutput,
  History,
  Inbox,
  NotebookPen,
  Pencil,
  Settings2,
  UsersRound,
} from 'lucide-react'
import { ActionRow, Labeled, Modal, NoticeBox, useDesk, type Page } from './common'
import { maxScore, numberText } from '../core/scoring'
import { makeSheets } from '../scan/sheets'

export function Overview() {
  const desk = useDesk()
  const { project: p, pending, results, go, exportPreset, exportProject, update, run, save } = desk
  const [rename, setRename] = useState(false)
  const [name, setName] = useState(p.name)
  const [log, setLog] = useState(false)
  const s = p.scripts,
    count = s.length
  const reviewed = s.filter((it) => it.status === 'reviewed').length
  const excluded = s.filter((it) => it.status === 'excluded').length
  const papers = p.preset.papers
  const counts = reconcile(p)
  const follow = p.progression?.rounds ?? []
  const when = [eventWhen(p.setup), p.setup?.venue].filter(Boolean).join(' · ')
  const absent = s.filter((it) => it.absent).length
  const uniform = uniformKey(p)
  const active = count - excluded
  const empty = !active
  const incomplete = !!p.importWarnings?.length
  const next = nextStep(p, pending, results.length, uniform)
  const actions = [
    {
      label: 'Set up papers',
      sub: papers.length === 1 ? '1 paper' : papers.length + ' papers',
      icon: NotebookPen,
      page: 'papers' as Page,
      done: !uniform || !!count,
    },
    {
      label: 'Collect scripts',
      sub: count === 1 ? '1 script' : count + ' scripts',
      icon: Inbox,
      page: s.length && s.every((v) => v.manual) ? ('marking' as Page) : ('scan' as Page),
      done: !!count && !incomplete,
    },
    {
      label: 'Review',
      sub: pending ? pending + ' pending' : count ? 'Complete' : 'Waiting',
      icon: ClipboardCheck,
      page: 'review' as Page,
      done: !!count && !pending,
    },
    {
      label: 'Check results',
      sub: results.length + ' marked',
      icon: ChartColumn,
      page: 'results' as Page,
      done: p.confirmed,
    },
    {
      label: 'Awards',
      sub: p.confirmed
        ? 'Confirmed'
        : p.preset.awards.length === 1
          ? '1 rule'
          : p.preset.awards.length + ' rules',
      icon: Award,
      page: 'awards' as Page,
      done: p.confirmed,
    },
  ]
  function download() {
    void run('Preparing answer sheets', async () => {
      const saved = await save(
        'Answer sheets.pdf',
        await makeSheets(
          p.preset,
          papers.map((paper) => ({ paper }))
        )
      )
      if (saved) recordIssue(desk, papers)
    })
  }
  return (
    <div className="overview">
      <div className="page-title">
        <div className="project-id">
          {p.preset.logo && <img src={p.preset.logo} alt="" />}
          <div>
            <div className="row gap8">
              <h1>{p.name}</h1>
              <button
                className="icon-btn"
                title="Rename project"
                aria-label="Rename project"
                onClick={() => {
                  setName(p.name)
                  setRename(true)
                }}
              >
                <Pencil size={15} />
              </button>
            </div>
            <p>
              {p.preset.organisation || p.preset.name} &nbsp;·&nbsp; {papers.length}{' '}
              {papers.length === 1 ? 'paper' : 'papers'} &nbsp;·&nbsp;{' '}
              {p.roster.length ? p.roster.length + ' on register' : 'Register optional'}
            </p>
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('marking')}>
            <PenLine />
            Mark entry
          </button>
          <button className="btn" onClick={download}>
            <Download /> Blank sheets
          </button>
          <button className="btn primary" onClick={() => go('scan')}>
            <Inbox /> Import scans
          </button>
        </div>
      </div>
      {p.roundLink && (
        <NoticeBox>
          Mark scans here, confirm results and reopen <b>{p.roundLink.parentName}</b>. In Follow-on rounds,
          open Import &amp; scan and choose Find local projects to transfer scores.
        </NoticeBox>
      )}
      <div className="card flow-card">
        <div className="flow-next">
          <div className="grow">
            <div className="row gap8">
              <span className="kicker">{empty ? 'GET STARTED' : 'MARKING PROGRESS'}</span>
              {p.sample && <span className="pill practice">Practice</span>}
            </div>
            <h2>{next.title}</h2>
            <p>{next.info}</p>
            <div className="overview-actions">
              <button className="btn primary" onClick={() => go(next.page, next.id, next.tab)}>
                {next.label}
                <ArrowRight />
              </button>
              {!incomplete && <RapidNames shortcut />}
              <ResumeAction />
            </div>
          </div>
          <div className="progress-info">
            {empty ? (
              <div className="count-strip">
                <div>
                  <b>{papers.length}</b>
                  <span>Papers</span>
                </div>
                <div>
                  <b>{papers.reduce((v, paper) => v + paper.questions.length, 0)}</b>
                  <span>Questions</span>
                </div>
                <div>
                  <b>{p.preset.awards.length}</b>
                  <span>Awards</span>
                </div>
              </div>
            ) : (
              <>
                <div className="split">
                  <span className="muted">{follow.length ? 'Opening round scored' : 'Scored scripts'}</span>
                  <b>
                    {results.length} / {active}
                  </b>
                </div>
                <div
                  className="progress-bar"
                  role="progressbar"
                  aria-label="Scored scripts"
                  aria-valuenow={results.length}
                  aria-valuemax={active}
                  aria-valuemin={0}
                >
                  <span style={{ width: (reviewed / active) * 100 + '%' }} />
                  <span style={{ width: ((results.length - reviewed) / active) * 100 + '%' }} />
                  <span style={{ width: (pending / active) * 100 + '%' }} />
                </div>
                <div className="legend">
                  <span>
                    <i />
                    {reviewed} reviewed
                  </span>
                  <span>
                    <i />
                    {results.length - reviewed} auto-read
                  </span>
                  <span>
                    <i />
                    {pending} pending
                  </span>
                </div>
                <small className="overview-received">
                  {[
                    absent && absent + ' absent',
                    excluded > absent && excluded - absent + ' excluded',
                    counts.tracked &&
                      counts.totals.received +
                        ' received of ' +
                        counts.totals.expected +
                        ' expected' +
                        (counts.tracked !== papers.length ? ' on tracked papers' : ''),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </>
            )}
          </div>
        </div>
        <div className="flow-steps">
          {actions.map(({ label, sub, icon: Icon, page, done }, i) => (
            <button
              key={page}
              className={done ? 'done' : page === next.page ? 'next' : ''}
              onClick={() => go(page)}
            >
              <span className="step-icon">{done ? <Check size={17} /> : <Icon size={17} />}</span>
              <span>
                <b>{label}</b>
                <small>{sub}</small>
              </span>
              {i < actions.length - 1 && <ChevronRight size={14} />}
            </button>
          ))}
        </div>
      </div>
      <CountNotice />
      <div className="overview-grid">
        <div className="overview-stack">
          <div className="card paper-summary">
            <div className="card-top">
              <div>
                <h2>Papers</h2>
                {when && <small>{when}</small>}
              </div>
              <button className="link" onClick={() => go('papers')}>
                Edit setup <ChevronRight size={15} />
              </button>
            </div>
            <div className="sheet-summary">
              {papers.map((paper, i) => {
                const { scored, received: n } = counts.papers[i]
                const modes = new Set(paper.questions.map((q) => (q.mode === 'all' ? 'one' : q.mode)))
                const formats = [
                  modes.has('one') && paper.options + ' choices',
                  modes.has('integer') && 'Integers',
                  modes.has('written') && 'Written',
                ]
                  .filter(Boolean)
                  .join(' + ')
                const label = paper.code.length > 5 ? 'P' + (i + 1) : paper.code
                const open = n ? 'results' : 'papers'
                return (
                  <button key={paper.id} onClick={() => go(open, paper.id)}>
                    <span className={'paper-badge paper-' + (i % 4)}>{label}</span>
                    <span className="grow">
                      <b>{paper.title}</b>
                      <small>
                        {paper.questions.length} questions · {formats} · {numberText(maxScore(paper))} marks
                      </small>
                    </span>
                    {!!n ? (
                      <span className="paper-count">
                        <b>
                          {scored} / {n}
                        </b>
                        <small>scored</small>
                        <span className="score-progress" aria-hidden="true">
                          <i style={{ width: (100 * scored) / n + '%' }} />
                        </span>
                      </span>
                    ) : (
                      <span className="pill neutral">No entries</span>
                    )}
                    <ChevronRight size={16} />
                  </button>
                )
              })}
            </div>
            <div className="card-bottom">
              <button className="link" onClick={() => go('register')}>
                <UsersRound size={16} /> Manage register
              </button>
              <button className="link" onClick={() => setLog(true)}>
                <History size={16} /> Activity
              </button>
            </div>
          </div>
          {!p.roundLink && (
            <div className="card paper-summary">
              <div className="card-top">
                <h2>{fixedRound ? fixedRound.title + ' · Proof paper' : 'Follow-on rounds'}</h2>
                <button className="link" onClick={() => go('rounds')}>
                  {follow.length ? 'Open marksheet' : 'Choose entrants'} <ChevronRight size={15} />
                </button>
              </div>
              {follow.length ? (
                <div className="sheet-summary">
                  {follow.map((r) => {
                    const waiting = r.entries.filter(unresolved).length
                    const marked = r.entries.filter(complete).length
                    const away = r.entries.length - waiting - marked
                    return (
                      <button
                        key={r.id}
                        onClick={() => go('rounds', r.id, waiting || !r.confirmedAt ? 'marks' : 'analysis')}
                      >
                        <span className="glyph">
                          <Milestone />
                        </span>
                        <span className="grow">
                          <b>{r.title}</b>
                          <small>
                            {roundFormat(r)} · {r.questions.length} questions · {numberText(roundMaximum(r))}{' '}
                            marks{r.date && ' · ' + r.date}
                          </small>
                        </span>
                        <span className="paper-count">
                          <b>{marked} marked</b>
                          <small>
                            {waiting
                              ? waiting + ' awaiting marks'
                              : r.confirmedAt
                                ? 'Confirmed'
                                : 'To confirm'}
                            {away ? ' · ' + away + ' away' : ''}
                          </small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    )
                  })}
                </div>
              ) : (
                <ActionRow
                  icon={<Milestone />}
                  title={fixedRound ? 'Six proofs, 10 marks each' : 'Track the next stage'}
                  sub={
                    fixedRound
                      ? 'Record marks out of 60, then compare both rounds'
                      : 'Select qualifiers, record marks and compare results'
                  }
                  action={() => go('rounds')}
                />
              )}
              {follow.length > 0 && (
                <div className="card-bottom">
                  <button
                    className="link"
                    onClick={() => go('rounds', follow[follow.length - 1].id, 'analysis')}
                  >
                    <ChartColumn size={16} /> Compare rounds
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="card tools-list">
          <div className="card-top">
            <h2>Project tools</h2>
          </div>
          <ActionRow
            icon={<CalendarDays />}
            title="Setup assistant"
            sub={when || 'Plan dates, registration and printing'}
            action={() => go('setup')}
          />
          <ScriptCounts />
          <ActionRow
            icon={<ShieldCheck />}
            title="Verification"
            sub="Attendance, second marking and checklist"
            action={() => go('verification')}
          />
          <ActionRow
            icon={<FileText />}
            title="Design studio"
            sub="Reports, certificates and invites"
            action={() => go('studio')}
          />
          <ActionRow
            icon={<Settings2 />}
            title="Export preset"
            sub="Rules and layouts without pupils"
            action={exportPreset}
          />
          <ActionRow
            icon={<FolderOutput />}
            title="Export project"
            sub="Include scripts and review history"
            action={exportProject}
          />
        </div>
      </div>
      {rename && (
        <Modal
          title="Rename project"
          onClose={() => setRename(false)}
          actions={
            <>
              <button className="btn" onClick={() => setRename(false)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={!name.trim()}
                onClick={() => {
                  update({ name: name.trim() }, 'Project renamed', false)
                  setRename(false)
                }}
              >
                Rename
              </button>
            </>
          }
        >
          <Labeled label="Project name">
            <input className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </Labeled>
        </Modal>
      )}
      {log && <Activity close={() => setLog(false)} />}
    </div>
  )
}
