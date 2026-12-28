import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ListChecks, RotateCcw } from 'lucide-react'
import { Header, Modal, NoticeBox, PaperTabs, useDesk, useDirty } from '../ui/common'
import { AwardPlan } from './AwardPlan'
import { Candidates } from './Candidates'
import { inspect } from './checks'
import { draftOf, steps, stepName, stillCurrent, type Draft, type Step } from './draft'
import { Event } from './Event'
import { Preflight } from './Preflight'
import { Questions } from './Questions'
import { ScorePlan } from './Scoring'
import type { StepProps } from './Step'
import './setup.css'

const panels = {
  event: Event,
  papers: Questions,
  candidates: Candidates,
  scoring: ScorePlan,
  awards: AwardPlan,
}

export default function Setup() {
  const { project, current, nav, update, go, notify, saveFailed } = useDesk()
  const [edited, set] = useState<Draft>()
  const initial = useMemo(() => draftOf(project), [project])
  const draft = edited ?? initial
  const [step, select] = useState<Step>(steps.find((name) => name === nav.tab) ?? 'event')
  const [id, choose] = useState(nav.id ?? '')
  const [dialog, ask] = useState<'reset' | 'apply'>()
  const stale = !!edited && !stillCurrent(edited, project)
  const start = useRef<HTMLDivElement>(null)
  const { papers } = draft.preset
  const paper = papers.find((p) => p.id === id) ?? papers[0]
  const index = steps.indexOf(step)
  const summary = useMemo(
    () => (step === 'checks' ? inspect(draft, project) : undefined),
    [draft, project, step]
  )
  useDirty(!!edited)
  function jump(next: Step, paperId?: string) {
    if (paperId) choose(paperId)
    select(next)
    requestAnimationFrame(() => {
      document.getElementById('canvas')?.scrollTo(0, 0)
      start.current?.focus({ preventScroll: true })
    })
  }
  function reset() {
    set(undefined)
    ask(undefined)
    jump('event', project.preset.papers[0].id)
  }
  function apply() {
    ask(undefined)
    const live = current()
    const { prepared } = inspect(draft, live)
    if (!prepared) {
      notify('Check the current settings before applying this draft.', 'error')
      return
    }
    if (prepared.invalidate && live.confirmed && dialog !== 'apply') {
      ask('apply')
      return
    }
    if (Object.keys(prepared.patch).length) {
      update(
        prepared.patch,
        prepared.invalidate ? 'Applied competition setup.' : 'Updated the sitting plan and headcounts.',
        prepared.invalidate
      )
      if (current() === live) return
      notify('Setup applied. See the checks for the next steps.')
    } else notify('The saved setup already matches this draft.', 'info')
    set(undefined)
    jump('checks')
  }
  const props: StepProps = { draft, paper, change: set, jump }
  const Panel = step === 'checks' ? undefined : panels[step]
  return (
    <div className="sa">
      <Header
        sub={
          edited
            ? 'Review and apply your draft in Checks.'
            : 'Start with the existing settings. All six steps are available in any order.'
        }
      >
        {edited && (
          <button className="btn" onClick={() => ask('reset')}>
            <RotateCcw /> Reset draft
          </button>
        )}
        {step !== 'checks' && (
          <button className="btn" onClick={() => jump('checks')}>
            <ListChecks /> Check setup
          </button>
        )}
      </Header>
      <div className="sa-steps" role="group" aria-label="Setup steps">
        {steps.map((name, i) => (
          <button
            type="button"
            key={name}
            onClick={() => jump(name)}
            aria-current={step === name ? 'step' : undefined}
          >
            <span>{i + 1}</span>
            {stepName[name]}
          </button>
        ))}
      </div>
      <div className="sa-content stack">
        <div ref={start} className="sa-location split wrap" tabIndex={-1}>
          <p className="kicker" aria-live="polite">
            Step {index + 1} of {steps.length} · {stepName[step]}
          </p>
          {step !== 'event' && step !== 'checks' && (
            <PaperTabs papers={papers} value={paper.id} all={false} onChange={choose} />
          )}
        </div>
        {stale && (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={() => ask('reset')}>
                Reload
              </button>
            }
          >
            The project changed while you were editing. Reload its current settings before applying a draft.
          </NoticeBox>
        )}
        {saveFailed && (
          <NoticeBox type="warn">
            The project could not be saved. Resolve the save error before applying setup.
          </NoticeBox>
        )}
        {project.roundLink && (
          <NoticeBox>
            Linked paper. Adjust the timetable and headcounts here. Use the original project’s Follow-on
            rounds to change the marking scheme. Both keys must match before transfer.
          </NoticeBox>
        )}
        {Panel && <Panel {...props} key={paper.id} />}
        {summary && <Preflight {...props} inspection={summary} edited={!!edited} />}
      </div>
      <div className="sa-controls">
        {index > 0 ? (
          <button className="btn" onClick={() => jump(steps[index - 1])}>
            <ArrowLeft /> Back
          </button>
        ) : (
          <button className="btn" onClick={() => go('overview')}>
            Overview
          </button>
        )}
        <small className="grow">
          {edited ? 'Unapplied draft' : saveFailed ? 'Save failed' : 'Saved setup'} · {papers.length}{' '}
          {papers.length === 1 ? 'paper' : 'papers'}
        </small>
        {step !== 'checks' ? (
          <button className="btn primary" onClick={() => jump(steps[index + 1])}>
            {stepName[steps[index + 1]]}
            <ArrowRight />
          </button>
        ) : edited ? (
          <button
            className="btn primary"
            onClick={apply}
            disabled={!summary?.prepared || stale || saveFailed}
          >
            <Check /> Apply setup
          </button>
        ) : (
          <button className="btn primary" onClick={() => go('overview')}>
            Back to overview <ArrowRight />
          </button>
        )}
      </div>
      {dialog && (
        <Modal
          title={dialog === 'reset' ? 'Discard setup draft?' : 'Reopen confirmed results?'}
          onClose={() => ask(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => ask(undefined)}>
                Keep editing
              </button>
              <button
                className={dialog === 'reset' ? 'btn danger' : 'btn primary'}
                onClick={dialog === 'reset' ? reset : apply}
              >
                {dialog === 'reset' ? 'Discard draft' : 'Apply and reopen'}
              </button>
            </>
          }
        >
          <p>
            {dialog === 'reset'
              ? 'Unapplied changes from all six steps will be discarded. Your saved project is unaffected.'
              : 'Applying these competition changes will reopen results. Check scores, awards and follow-on entries, then confirm again before issuing new documents. Already distributed copies will not change.'}
          </p>
        </Modal>
      )}
    </div>
  )
}
