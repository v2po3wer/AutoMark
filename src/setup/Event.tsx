import { CalendarDays, Clock3, FileText, UsersRound } from 'lucide-react'
import { Labeled } from '../ui/common'
import type { SetupPlan } from './plan'
import { eventWhen, registrationLabel } from './plan'
import { runningOrder, type Draft } from './draft'
import type { StepProps } from './Step'

export function Timetable({ draft, jump }: { draft: Draft; jump: StepProps['jump'] }) {
  return (
    <div className="card sa-schedule">
      <div className="card-top wrap">
        <div>
          <h2>Running order</h2>
          <p>{eventWhen(draft.plan) || 'Set a date and start time to plan the day.'}</p>
        </div>
        <CalendarDays size={20} className="accent" />
      </div>
      <ol>
        {runningOrder(draft).map(({ paper, start, end, duration, registration }) => {
          return (
            <li key={paper.id}>
              <button type="button" onClick={() => jump('papers', paper.id)}>
                <strong>
                  {start || '—'}
                  {end && <small>to {end}</small>}
                </strong>
                <span className="grow">
                  <b>{paper.title || paper.code || 'Untitled paper'}</b>
                  <small>
                    {paper.code}
                    {duration ? ' · ' + duration + ' min' : ''} · {registrationLabel[registration]}
                  </small>
                </span>
                <span aria-label="Expected candidates" className="row gap4">
                  <UsersRound size={15} />
                  {draft.targets[paper.id] || '—'}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

export function Event({ draft, change, jump }: StepProps) {
  const { source, preset, plan } = draft
  const locked = !!source.roundLink
  const details = (values: Partial<SetupPlan>) => change({ ...draft, plan: { ...plan, ...values } })
  return (
    <div className="sa-split">
      <div className="stack">
        <section className="card padded stack">
          <h2 className="row gap8">
            <FileText size={18} className="accent" /> Competition details
          </h2>
          <Labeled label="Competition name" hint="Printed on answer sheets and used in documents.">
            <input
              className="input"
              disabled={locked}
              maxLength={120}
              required
              value={preset.name}
              onChange={(e) => change({ ...draft, preset: { ...preset, name: e.target.value } })}
            />
          </Labeled>
          <div className="sa-wide-narrow">
            <Labeled label="Organiser or school">
              <input
                className="input"
                disabled={locked}
                maxLength={120}
                value={preset.organisation}
                placeholder="Optional"
                onChange={(e) => change({ ...draft, preset: { ...preset, organisation: e.target.value } })}
              />
            </Labeled>
            <Labeled label="Season">
              <input
                className="input"
                maxLength={32}
                disabled={locked}
                value={preset.season}
                placeholder="Optional"
                onChange={(e) => change({ ...draft, preset: { ...preset, season: e.target.value } })}
              />
            </Labeled>
          </div>
        </section>
        <section className="card padded stack">
          <div>
            <h2 className="row gap8">
              <Clock3 size={18} className="accent" /> Main sitting
            </h2>
            <p>
              Optional local times for the organiser. Set a different start time or allowance for each paper
              in Papers.
            </p>
          </div>
          <div className="sa-pair">
            <Labeled label="Competition date">
              <input
                className="input"
                type="date"
                min="1000-01-01"
                max="9999-12-31"
                value={plan.date ?? ''}
                onChange={(e) => details({ date: e.target.value || undefined })}
              />
            </Labeled>
            <Labeled label="Start time">
              <input
                className="input"
                type="time"
                step="60"
                value={plan.time ?? ''}
                onChange={(e) => details({ time: e.target.value || undefined })}
              />
            </Labeled>
          </div>
          <Labeled label="Venue">
            <input
              className="input"
              maxLength={120}
              placeholder="Optional"
              value={plan.venue ?? ''}
              onChange={(e) => details({ venue: e.target.value || undefined })}
            />
          </Labeled>
          <small>
            Follow-on invitations have their own event details. These times stay with this project when you
            reuse its setup.
          </small>
        </section>
      </div>
      <aside className="stack">
        <Timetable draft={draft} jump={jump} />
        <div className="sa-tip">
          <b>One project, several papers</b>
          <p>
            Use a paper for each group that needs its own rankings. For a later stage with returning
            candidates, keep the opening results here and use Follow-on rounds.
          </p>
        </div>
      </aside>
    </div>
  )
}
