import {
  CheckCircle2,
  CircleAlert,
  Download,
  FileCheck2,
  ListChecks,
  Printer,
  ShieldCheck,
} from 'lucide-react'
import { maxScore, numberText } from '../core/scoring'
import { filename } from '../core/io'
import { useDesk } from '../ui/common'
import { checklistStatus } from '../verification/checklist'
import { pendingChanges, type Inspection } from './checks'
import { sitting, stepName, timetable } from './draft'
import type { StepProps } from './Step'
import { Timetable } from './Event'

export function Preflight({
  draft,
  jump,
  paper,
  inspection,
  edited,
}: StepProps & { inspection: Inspection; edited: boolean }) {
  const { go, run, save } = useDesk()
  const { findings, prepared } = inspection
  const { papers } = draft.preset
  const count = Object.values(draft.targets).filter((v) => v?.trim())
  const project = prepared?.project
  const changes = project && edited ? pendingChanges(draft.source, project) : undefined
  const signed = (task: 'key' | 'scanner') => {
    if (!project) return 'Resolve setup errors first'
    const state = checklistStatus(project, task)
    return state === 'done'
      ? 'Checked by staff'
      : state === 'changed'
        ? 'Changed since sign-off'
        : 'Awaiting staff check'
  }
  const errors = findings.filter((f) => f.severity === 'error')
  const notes = findings.filter((f) => f.severity === 'note')
  const list = [...errors, ...notes]
  const canLeave = !!prepared && !edited
  const register = papers.some((p) => sitting(draft, p.id).registration !== 'open')
  return (
    <div className="sa-split">
      <div className="stack">
        <section className="card">
          <div className="card-top">
            <div>
              <h2 className="row gap8">
                {errors.length ? (
                  <CircleAlert size={19} className="error" />
                ) : (
                  <CheckCircle2 size={19} className="accent" />
                )}
                {errors.length
                  ? 'Resolve ' + errors.length + ' setup ' + (errors.length === 1 ? 'issue' : 'issues')
                  : 'Layout and rule checks passed'}
              </h2>
              <p>
                {prepared
                  ? 'The paper codes, question keys and scoring settings are valid. Check their content before printing.'
                  : 'Choose an item below to return to that step.'}
              </p>
              {changes && !!changes.general.length && (
                <p className="sa-pending">{changes.general.join(' · ')}</p>
              )}
              {changes && draft.source.confirmed && (
                <p className={prepared?.invalidate ? 'gold' : 'accent'}>
                  {prepared?.invalidate
                    ? 'Applying these changes will reopen results.'
                    : 'Results will stay confirmed.'}
                </p>
              )}
            </div>
          </div>
          {papers.map((p) => (
            <div key={p.id} className="sa-section">
              <b>{p.code}</b>
              <div className="grow">
                <b>{p.title}</b>
                <small>
                  {p.questions.length} questions · {numberText(maxScore(p))} marks
                </small>
                {changes?.papers.has(p.id) && (
                  <small className="sa-pending">{changes.papers.get(p.id)?.join(' · ')}</small>
                )}
              </div>
              <button className="link" aria-label={'Inspect ' + p.code} onClick={() => jump('papers', p.id)}>
                Inspect
              </button>
            </div>
          ))}
          <div className="card-bottom wrap">
            <span>
              {count.length === papers.length && prepared
                ? count.reduce((n, v) => n + Number(v), 0).toLocaleString('en-GB') + ' expected scripts'
                : count.length + ' of ' + papers.length + ' headcounts entered'}
            </span>
            <button className="link" onClick={() => jump('candidates')}>
              Headcounts
            </button>
          </div>
        </section>
        {list.length > 0 && (
          <section className="card">
            <div className="card-top">
              <div>
                <h2>Points to review</h2>
                <p>Errors must be resolved before applying setup. Suggestions are optional.</p>
              </div>
            </div>
            <div className="sa-findings">
              {list.map((item, i) => {
                const code = papers.find((p) => p.id === item.paper)?.code
                return (
                  <button key={i} className="sa-finding" onClick={() => jump(item.step, item.paper)}>
                    <CircleAlert className={item.severity === 'error' ? 'error' : 'gold'} size={17} />
                    <span className="grow">
                      <b>
                        {item.severity === 'error' ? 'Error' : 'Suggestion'}
                        {code && ' · ' + code}
                      </b>
                      <span>{item.message}</span>
                    </span>
                    <span className="accent">{stepName[item.step]}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}
        <section className="card padded stack">
          <div>
            <h2 className="row gap8">
              <ShieldCheck className="accent" size={19} /> Independent checks
            </h2>
            <p>
              Compare the answers with the original key. Run a scanner check if you plan to scan paper
              scripts.
            </p>
          </div>
          <div className="sa-highlight">
            <span>Key and scoring</span>
            <b>{signed('key')}</b>
          </div>
          <div className="sa-highlight">
            <span>Print and scanner</span>
            <b>{signed('scanner')}</b>
          </div>
          {canLeave && (
            <div className="actions">
              <button className="btn small" onClick={() => go('papers', paper.id, 'key')}>
                <FileCheck2 /> Check keys
              </button>
              <button className="btn small" onClick={() => go('verification', undefined, 'checklist')}>
                <ListChecks /> Verification
              </button>
            </div>
          )}
        </section>
      </div>
      <aside className="stack">
        <Timetable draft={draft} jump={jump} />
        <div className="card padded stack">
          <h2>Next steps</h2>
          {canLeave ? (
            <div className="stack tight">
              <button className="btn" onClick={() => go('sheets', paper.id)}>
                <Printer /> Open sheet designer
              </button>
              {register && (
                <button className="btn" onClick={() => go('register')}>
                  Prepare register
                </button>
              )}
              <button className="btn" onClick={() => go('awards')}>
                Check awards and ties
              </button>
              <button className="btn" onClick={() => go('marking')}>
                Mark entry
              </button>
            </div>
          ) : (
            <p>
              Apply the draft to open the sheet designer, prepare a register, verify the key or enter marks.
            </p>
          )}
          {prepared && (
            <>
              <div className="actions">
                <button
                  className="btn small"
                  onClick={() =>
                    void run('Exporting timetable', () =>
                      save(
                        filename(draft.preset.name + ' timetable' + (edited ? ' draft' : '') + '.csv'),
                        timetable(draft)
                      )
                    )
                  }
                >
                  <Download />
                  {edited ? 'Save draft timetable' : 'Save timetable'}
                </button>
              </div>
              <small>
                CSV with paper timings, headcounts and maximum scores. It omits names and answers.
              </small>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
