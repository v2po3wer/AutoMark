import { useMemo, useState } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  ChartNoAxesCombined,
  Check,
  ClipboardPenLine,
  History,
  LockKeyhole,
  LockKeyholeOpen,
  NotebookPen,
  PenLine,
  Plus,
  RotateCcw,
  ScanLine,
  TableProperties,
  Users,
} from 'lucide-react'
import { Header, Modal, NoticeBox, dateText, errorText, useDesk } from '../ui/common'
import { complete, roundFormat, roundMaximum, unresolved, type Round } from './model'
import { fixedRound, invitationId } from '../data/follow'
import { fixedRoundProblem } from './fixed'
import { ProofSetup, ProofSummary } from './ProofSetup'
import { roundWarnings } from './link'
import { lockRound, reopenRound, undoMarks } from './actions'
import { ChangeTable, type SaveRound } from './parts'
import { Reconcile } from './Entrants'
import { RoundSetup } from './Setup'
import { MarkGrid } from './MarkGrid'
import { Transfer } from './TransferView'
import RoundAnalytics from './analytics/RoundAnalytics'
import './rounds.css'

type Tab = 'marks' | 'analysis' | 'transfer' | 'history'
const tabs = [
  ['marks', 'Marksheet', NotebookPen],
  ['analysis', 'Round analysis', ChartNoAxesCombined],
  ['transfer', fixedRound ? 'Marksheet CSV' : 'Import & scan', fixedRound ? TableProperties : ScanLine],
  ['history', 'Changes', History],
] as const
const none: Round[] = []

function FirstRound({ create }: { create: (invite?: string) => void }) {
  const { project, results, go } = useDesk()
  const counts = new Map<string, number>()
  for (const r of results) for (const rule of r.invites) counts.set(rule.id, 1 + (counts.get(rule.id) ?? 0))
  const rule = project.preset.rounds.find((r) => r.id === invitationId)
  return (
    <div className="follow-on stack">
      <section className="card follow-intro">
        <div className="follow-intro-text">
          <span className="eyebrow">Opening results · {results.length} ranked</span>
          {fixedRound ? (
            <>
              <h2>{fixedRound.title} marksheet</h2>
              <h3>
                <ProofSummary paper={fixedRound} />
              </h3>
              <p>
                Mark the scripts by hand, then enter each question’s mark here. Compare each candidate’s
                performance with their opening results.
              </p>
              {rule ? (
                <p>
                  <strong>{rule.label}</strong> · {counts.get(rule.id) ?? 0} eligible ·{' '}
                  {project.confirmed ? 'Confirmed' : 'Provisional'}
                </p>
              ) : (
                <p>
                  Add a {fixedRound.title} invitation in Awards &amp; rounds, or select entrants individually.
                </p>
              )}
            </>
          ) : (
            <>
              <h2>Track progress beyond the first paper</h2>
              <p>
                Start with a group from the opening results. Add written marks, multiple-choice responses or
                integers, then compare each entrant’s performance across rounds.
              </p>
            </>
          )}
          <div className="actions">
            {results.length ? (
              <button className="btn primary" onClick={() => create(fixedRound ? rule?.id : undefined)}>
                <Plus />
                {fixedRound ? 'Set up ' + fixedRound.title : 'Create first follow-on'}
              </button>
            ) : (
              <>
                <button className="btn primary" onClick={() => go('marking')}>
                  <ClipboardPenLine />
                  Enter opening marks
                </button>
                {!fixedRound && (
                  <button className="btn" onClick={() => go('scan')}>
                    <ScanLine />
                    Import opening scans
                  </button>
                )}
              </>
            )}
            {fixedRound && (
              <button className="link" onClick={() => go('awards')}>
                Manage invitations <ArrowRight />
              </button>
            )}
          </div>
        </div>
        <div className="follow-route">
          <div>
            <span className="glyph">
              <Users />
            </span>
            <div>
              <b>Choose entrants</b>
              <small>
                {fixedRound
                  ? 'Choose invitees or select candidates individually'
                  : 'Invitations, ranks, thresholds or individual picks'}
              </small>
            </div>
          </div>
          <div>
            <span className="glyph">
              <PenLine />
            </span>
            <div>
              <b>Record marks</b>
              <small>
                {fixedRound
                  ? 'Type marks, paste a block or import a CSV'
                  : 'Enter directly, import CSV or use linked scans'}
              </small>
            </div>
          </div>
          <div>
            <span className="glyph">
              <ChartNoAxesCombined />
            </span>
            <div>
              <b>Compare rounds</b>
              <small>Follow attendance, percentages and movement</small>
            </div>
          </div>
        </div>
      </section>
      {!fixedRound && (
        <section className="card">
          <div className="card-top wrap">
            <div>
              <h2>Opening invitations</h2>
              <p>Entries come from the matching rule across all papers.</p>
            </div>
            <button className="link" onClick={() => go('awards')}>
              Manage invitations <ArrowRight />
            </button>
          </div>
          {project.preset.rounds.length ? (
            project.preset.rounds.map((rule) => (
              <div key={rule.id} className="follow-local">
                <div className="grow">
                  <h3>{rule.label}</h3>
                  <small>
                    {counts.get(rule.id) ?? 0} eligible · {project.confirmed ? 'Confirmed' : 'Provisional'}
                  </small>
                </div>
                <button className="btn small" onClick={() => create(rule.id)} disabled={!counts.get(rule.id)}>
                  Use invitation
                </button>
              </div>
            ))
          ) : (
            <p className="follow-empty">
              No invitations configured. You can still select entrants manually from the opening results.
            </p>
          )}
        </section>
      )}
    </div>
  )
}

function Activity({ round, save }: { round: Round; save: SaveRound }) {
  const [show, details] = useState<number>()
  const [undo, ask] = useState(false)
  const { notify } = useDesk()
  const last = round.history.at(-1)
  const allowed = !!last?.changes && !round.confirmedAt && ['mark', 'scan', 'csv'].includes(last.kind)
  const event = show === undefined ? undefined : round.history[show]
  const all = [...round.history].reverse()
  const [shown, more] = useState(20)
  function restore() {
    try {
      save(undoMarks(round))
    } catch (err) {
      notify(errorText(err), 'error')
    }
    ask(false)
  }
  return (
    <section className="card">
      <div className="card-top wrap">
        <div>
          <h2>Round history</h2>
          <p>The most recent 500 actions, with details for recent marks and imports.</p>
        </div>
        {allowed && (
          <button className="btn" onClick={() => ask(true)}>
            <RotateCcw />
            Undo last marks
          </button>
        )}
      </div>
      {all.slice(0, shown).map((e, i) => (
        <div className="follow-local" key={all.length - i}>
          <time dateTime={e.at}>{dateText(e.at, true)}</time>
          <div className="grow">{e.message}</div>
          {e.changes && (
            <button className="link" onClick={() => details(all.length - 1 - i)}>
              View changes
            </button>
          )}
        </div>
      ))}
      {all.length > shown && (
        <div className="follow-footnote">
          <button className="link" onClick={() => more(shown + 40)}>
            Show earlier changes
          </button>
        </div>
      )}
      {event?.changes && (
        <Modal
          width={800}
          title="Saved changes"
          onClose={() => details(undefined)}
          actions={
            <button className="btn" onClick={() => details(undefined)}>
              Close
            </button>
          }
        >
          <div className="stack">
            <p>
              {dateText(event.at, true)} · {event.message}
            </p>
            <ChangeTable round={round} changes={event.changes} />
          </div>
        </Modal>
      )}
      {undo && allowed && last?.changes && (
        <Modal
          width={800}
          title="Undo the last saved marks?"
          onClose={() => ask(false)}
          actions={
            <>
              <button className="btn" onClick={() => ask(false)}>
                Cancel
              </button>
              <button className="btn danger" onClick={restore}>
                Undo marks
              </button>
            </>
          }
        >
          <div className="stack">
            <p>
              The following values will be restored on this marksheet. Other projects and files will stay
              unchanged.
            </p>
            <ChangeTable
              round={round}
              changes={last.changes.map((c) => ({ scriptId: c.scriptId, before: c.after, after: c.before }))}
            />
          </div>
        </Modal>
      )}
    </section>
  )
}

function Lock({ round, save, close }: { round: Round; save: SaveRound; close: () => void }) {
  const { project, results } = useDesk()
  const [reason, type] = useState('')
  const [error, warn] = useState('')
  const locked = !!round.confirmedAt
  const marked = round.entries.filter(complete).length
  function apply() {
    try {
      save(
        locked
          ? reopenRound(round, reason)
          : lockRound(round, project.progression?.rounds ?? none, results, project.confirmed)
      )
      close()
    } catch (err) {
      warn(errorText(err))
    }
  }
  return (
    <Modal
      title={locked ? 'Reopen follow-on results?' : 'Confirm follow-on results?'}
      width={520}
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={apply} disabled={locked && !reason.trim()}>
            {locked ? (
              <>
                <LockKeyholeOpen />
                Reopen for editing
              </>
            ) : (
              <>
                <LockKeyhole />
                Confirm and lock
              </>
            )}
          </button>
        </>
      }
    >
      <div className="stack">
        <h3>{round.title}</h3>
        {locked ? (
          <>
            <p>
              Reopening makes results provisional.{' '}
              {fixedRound
                ? 'Enter any corrections, then confirm the marks again.'
                : 'After correcting marks, check any rounds that used these scores for selection.'}
            </p>
            <label className="field">
              <span>Reason for reopening</span>
              <textarea
                className="input"
                value={reason}
                onChange={(e) => type(e.target.value)}
                maxLength={300}
              />
            </label>
          </>
        ) : (
          <>
            <p>
              {marked} marked · {round.entries.filter((e) => e.status === 'absent').length} absent ·{' '}
              {round.entries.filter((e) => e.status === 'withdrawn').length} withdrawn
            </p>
            {!marked && (
              <NoticeBox type="warn">
                There are no scores for this round. Check attendance before confirming.
              </NoticeBox>
            )}
            <p>
              Lock this round’s marks and attendance. You can reopen it with a reason. The opening scores and
              awards are unchanged.
            </p>
          </>
        )}
        {!!error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function Rounds() {
  const { project, results, current, update, nav, notify, go } = useDesk()
  const rounds = project.progression?.rounds ?? none
  const invite =
    nav.tab === 'invite' &&
    (!fixedRound || nav.id === invitationId) &&
    project.preset.rounds.find((r) => r.id === nav.id)?.id
  const [id, select] = useState(nav.tab === 'invite' ? undefined : nav.id)
  const [tab, view] = useState<Tab>(nav.tab === 'analysis' ? 'analysis' : 'marks')
  const [focus, target] = useState<string>()
  const [creating, create] = useState<{ invite?: string; from?: string } | undefined>(
    invite && results.length && !(fixedRound && rounds.length) ? { invite } : undefined
  )
  const [panel, open] = useState<'register' | 'edit' | 'lock'>()
  const [dirty, edit] = useState(false)
  const active = rounds.find((r) => r.id === id) ?? rounds.at(-1)
  const earlier = rounds.find((r) => r.id === active?.sourceId)
  const warnings = useMemo(
    () => (active ? roundWarnings(active, rounds, results, project.confirmed) : []),
    [active, rounds, results, project.confirmed]
  )
  const locked = !!active?.confirmedAt
  const marked = active?.entries.filter(complete).length ?? 0
  const unfinished = active?.entries.filter(unresolved).length ?? 0
  function navigate(next: Tab, candidate?: string) {
    if (dirty) return
    target(candidate)
    view(next)
  }
  function choose(next: string) {
    if (dirty) return
    select(next)
    target(undefined)
    if (tab === 'history') view('marks')
  }
  function commit(next: Round) {
    const latest = current()
    if (
      latest.progression !== project.progression ||
      latest.scripts !== project.scripts ||
      latest.preset !== project.preset ||
      latest.confirmed !== project.confirmed
    )
      throw new Error('The competition has changed. Review the latest results before saving.')
    const existing = rounds.find((r) => r.id === next.id)
    if (existing && existing !== active) throw new Error('Open this round before changing it.')
    if (!existing && rounds.length >= 1000)
      throw new Error('This project has reached its limit of 1,000 follow-on rounds.')
    const list = existing ? rounds.map((r) => (r.id === next.id ? next : r)) : [...rounds, next]
    const problem = fixedRoundProblem({ progression: { rounds: list }, roundLink: latest.roundLink })
    if (problem) throw new Error(problem)
    const message = next.history.at(-1)?.message || 'Updated the round.'
    update({ progression: { rounds: list } }, 'Follow-on · ' + next.title + ' · ' + message, false)
    if (current().progression?.rounds.find((r) => r.id === next.id) !== next)
      throw new Error('Could not apply the changes. Check the project and try again.')
    if (!existing) {
      select(next.id)
      navigate('marks')
    }
    notify(message)
  }
  const pick = (invite?: string) => create({ invite, from: invite ? undefined : active?.id })
  return (
    <>
      <Header
        sub={
          fixedRound
            ? 'Record ' + fixedRound.title + ' proof marks and compare them with opening results.'
            : 'Track candidates through later stages without changing the opening results.'
        }
      >
        {active?.questions.some((q) => q.mode === 'written') && (
          <button className="btn" disabled={dirty} onClick={() => go('booklets', active.id)}>
            Booklet marking
          </button>
        )}
        <button className="btn" disabled={dirty} onClick={() => go('growth', '', 'Reports')}>
          Score reports
        </button>
        {!fixedRound && !!rounds.length && (
          <button className="btn primary" disabled={dirty} onClick={() => pick()}>
            <Plus />
            New round
          </button>
        )}
      </Header>
      {!fixedRound && project.roundLink && (
        <NoticeBox>
          This is a scanning project for <b>{project.roundLink.parentName}</b>. To compare earlier results,
          reopen that project and import these marks in Follow-on rounds.
        </NoticeBox>
      )}
      {active ? (
        <div className="follow-on stack">
          <section className="card follow-summary">
            <div className="follow-head">
              <div className="follow-active">
                {fixedRound ? (
                  <>
                    <h2>
                      {active.title}
                      {active.date ? ' · ' + dateText(active.date + 'T12:00:00') : ''}
                    </h2>
                    <small className="follow-sub">
                      <ProofSummary paper={active} />
                    </small>
                  </>
                ) : (
                  <>
                    <label className="field">
                      <span>Selected round</span>
                      <select
                        className="input"
                        value={active.id}
                        disabled={dirty}
                        onChange={(e) => choose(e.target.value)}
                      >
                        {rounds.map((r, i) => (
                          <option value={r.id} key={r.id}>
                            {i + 1} · {r.title}
                            {r.date ? ' · ' + dateText(r.date + 'T12:00:00') : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <small className="follow-sub">
                      From {earlier?.title || 'opening results'} · {roundFormat(active)} ·{' '}
                      {roundMaximum(active)} marks
                    </small>
                  </>
                )}
              </div>
              <div className="follow-score">
                <small>Marked</small>
                <b>
                  {marked} / {active.entries.length}
                </b>
                <progress
                  value={active.entries.length - unfinished}
                  max={active.entries.length}
                  aria-label="Entrants with marks or attendance resolved"
                />
              </div>
              <div className="follow-score">
                <small>Unfinished</small>
                <b>{unfinished}</b>
                <small>{active.entries.length - marked - unfinished} absent or withdrawn</small>
              </div>
            </div>
            <div className="follow-actions split wrap">
              <div className="actions">
                <span className={'pill ' + (locked && !warnings.length ? 'reviewed' : 'pending')}>
                  {locked ? <LockKeyhole size={13} /> : <PenLine size={13} />}
                  {locked ? (warnings.length ? 'Locked · check source' : 'Confirmed') : 'Provisional'}
                </span>
                {locked ? (
                  <button className="link" disabled={dirty} onClick={() => open('lock')}>
                    Reopen round
                  </button>
                ) : (
                  <>
                    <button className="btn small" disabled={dirty} onClick={() => open('register')}>
                      <Users />
                      Review register
                    </button>
                    {!fixedRound && (
                      <button className="btn small" disabled={dirty} onClick={() => open('edit')}>
                        <PenLine />
                        Edit round
                      </button>
                    )}
                  </>
                )}
              </div>
              {!locked && (
                <button
                  className="btn small"
                  onClick={() => open('lock')}
                  disabled={dirty || !!warnings.length || !!unfinished}
                  title={
                    unfinished ? 'Resolve unfinished marks first' : (warnings[0] ?? 'Confirm and lock marks')
                  }
                >
                  <Check />
                  Confirm round
                </button>
              )}
              {locked && !warnings.length && (
                <span className="row gap6 accent">
                  <BadgeCheck size={16} />
                  <small>Confirmed {dateText(active.confirmedAt!, true)}</small>
                </span>
              )}
            </div>
          </section>
          {!!warnings.length && (
            <NoticeBox type="warn">
              {warnings.map((message, i) => (
                <p key={i}>{message}</p>
              ))}
            </NoticeBox>
          )}
          <div className="follow-tabs">
            {tabs.map(([key, title, Icon]) => (
              <button
                key={key}
                aria-pressed={tab === key}
                disabled={dirty && tab !== key}
                onClick={() => navigate(key)}
              >
                <Icon size={16} />
                {title}
              </button>
            ))}
          </div>
          {tab === 'marks' && (
            <MarkGrid
              key={active.id}
              round={active}
              save={commit}
              changed={edit}
              analyse={(id) => navigate('analysis', id)}
              activity={() => navigate('history')}
            />
          )}
          {tab === 'analysis' && <RoundAnalytics key={active.id} roundId={active.id} candidateId={focus} />}
          {tab === 'transfer' && (
            <Transfer key={active.id} round={active} saveRound={commit} warnings={warnings} />
          )}
          {tab === 'history' && <Activity key={active.id} round={active} save={commit} />}
          {panel === 'register' && <Reconcile round={active} save={commit} close={() => open(undefined)} />}
          {!fixedRound && panel === 'edit' && (
            <RoundSetup original={active} save={commit} close={() => open(undefined)} />
          )}
          {panel === 'lock' && <Lock round={active} save={commit} close={() => open(undefined)} />}
        </div>
      ) : (
        <FirstRound create={pick} />
      )}
      {creating &&
        (fixedRound ? (
          !rounds.length && (
            <ProofSetup
              paper={fixedRound}
              invite={creating.invite}
              save={commit}
              close={() => create(undefined)}
            />
          )
        ) : (
          <RoundSetup {...creating} save={commit} close={() => create(undefined)} />
        ))}
    </>
  )
}
