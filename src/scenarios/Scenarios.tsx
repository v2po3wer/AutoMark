import { useMemo, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  Award,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  FileCheck2,
  ListOrdered,
  MinusCircle,
  Pencil,
  Plus,
  Save,
  Scale,
  Trash2,
  X,
} from 'lucide-react'
import { checkPreset } from '../core/archive'
import { markMilestone } from '../core/library'
import type { Preset } from '../core/types'
import { count } from '../analysis/metrics'
import { Header, Labeled, Modal, NoticeBox, errorText, useDesk, useDirty } from '../ui/common'
import { Editor, type EditTarget } from './Editor'
import { DownloadCSV, ImpactView, Metrics, Pager } from './Impact'
import { CompareSaved } from './CompareSaved'
import { compareScenario, rulesCSV } from './calculations'
import { editKey, scenarioLimit, type Edit, type Scenario } from './model'
import { editSummary, saveProposal, scenarioState, targetState, trialPreset, upsertEdits } from './rules'
import { prepareApply, applyReviewed, type ReviewPlan } from './apply'
import './scenarios.css'

type Dialog =
  | { type: 'edit'; target: EditTarget; initial?: Edit }
  | { type: 'save'; copy: boolean }
  | { type: 'discard'; destination?: string }
  | { type: 'compare' }
  | { type: 'delete'; item: Scenario }
  | { type: 'confirm'; plan: ReviewPlan }

const buttons = [
  ['question', 'Question', FileCheck2],
  ['scoring', 'Scoring', Calculator],
  ['threshold', 'Boundary', Award],
  ['ties', 'Tiebreaks', ListOrdered],
  ['penalties', 'Remove penalties', MinusCircle],
] as const

function Changes({
  preset,
  edits,
  onEdit,
  onRemove,
}: {
  preset: Preset
  edits: Edit[]
  onEdit?: (edit: Edit) => void
  onRemove?: (key: string) => void
}) {
  const [page, setPage] = useState(0)
  const size = 8
  const current = Math.max(0, Math.min(page, Math.ceil(edits.length / size) - 1))
  const start = current * size
  return (
    <>
      <ol className="sc2-changes" aria-label="Proposed rule changes" start={start + 1}>
        {edits.slice(start, start + size).map((edit) => {
          const summary = editSummary(preset, edit)
          const state = targetState(preset, edit)
          return (
            <li key={editKey(edit)}>
              <div>
                <b>{summary.title}</b>
                {state === 'outdated' && <small className="error">Outdated · remove to continue</small>}
                {state === 'inEffect' && <small>Already in effect</small>}
              </div>
              <div className="sc2-diff">
                <span>{summary.before}</span>
                <ArrowRight size={15} aria-label="becomes" />
                <strong>{summary.after}</strong>
              </div>
              {(onEdit || onRemove) && (
                <div className="row">
                  {onEdit && (
                    <button
                      className="icon-btn"
                      disabled={state === 'outdated'}
                      aria-label={'Edit ' + summary.title}
                      onClick={() => onEdit(edit)}
                    >
                      <Pencil />
                    </button>
                  )}
                  {onRemove && (
                    <button
                      className="icon-btn delete"
                      aria-label={'Remove ' + summary.title}
                      onClick={() => onRemove(editKey(edit))}
                    >
                      <X />
                    </button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <Pager total={edits.length} pageSize={size} page={current} change={setPage} />
    </>
  )
}

function SaveDialog({
  name,
  copy,
  save,
  close,
}: {
  name: string
  copy: boolean
  save: (name: string) => void
  close: () => void
}) {
  const [warning, warn] = useState('')
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    try {
      save(String(new FormData(e.currentTarget).get('name') ?? '').trim())
    } catch (err) {
      warn(errorText(err))
    }
  }
  return (
    <Modal
      title={copy ? 'Save a copy' : 'Save scenario'}
      onClose={close}
      actions={
        <>
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button form="scenario-save" type="submit" className="btn primary">
            <Save /> Save scenario
          </button>
        </>
      }
    >
      <form id="scenario-save" className="stack tight" onSubmit={submit}>
        <Labeled label="Scenario name">
          <input
            className="input"
            aria-label="Scenario name"
            name="name"
            defaultValue={name}
            autoFocus
            onFocus={(e) => e.target.select()}
            required
            maxLength={80}
            onChange={() => warn('')}
          />
        </Labeled>
        <small>
          Only the proposed rules are saved. The preview recalculates with the current scripts each time you
          open it. Saving a scenario leaves live results unchanged.
        </small>
        {warning && (
          <div role="alert" className="error">
            {warning}
          </div>
        )}
      </form>
    </Modal>
  )
}

function Approval({ plan, close, apply }: { plan: ReviewPlan; close: () => void; apply: () => void }) {
  const { project: live } = useDesk()
  const { project, scenario, comparison } = plan
  const [accepted, agree] = useState(false)
  const current = project === live
  return (
    <Modal
      title={'Apply “' + scenario.name + '” to this competition?'}
      width={780}
      onClose={close}
      actions={
        <>
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!accepted || !current} onClick={apply}>
            <Check /> Apply to live results
          </button>
        </>
      }
    >
      <div className="stack sc2-approval">
        {!current && (
          <NoticeBox type="warn">
            The project has changed. Close this dialog and check the new preview.
          </NoticeBox>
        )}
        <p>
          These changes cover all papers they affect, including any hidden by filters.{' '}
          {comparison.rows.length
            ? count(comparison.changed) +
              ' of ' +
              count(comparison.rows.length) +
              ' scored scripts have changes.'
            : 'There are no scored scripts yet.'}
        </p>
        <Metrics rows={comparison.rows} />
        <Changes preset={project.preset} edits={scenario.edits} />
        <NoticeBox type="warn">
          A local recovery point will be saved first.{' '}
          {project.confirmed ? 'Confirmed results will reopen. ' : ''}
          Check the results again and regenerate affected documents. Previous exports, sent messages and
          delivery records remain unchanged.
          {!!project.progression?.rounds.length &&
            ' Check Follow-on rounds afterwards to reconcile invitations and scores. Existing entries are kept.'}
          {comparison.holds.length > 0 && ' Resolve the flagged award boundaries before confirming.'}
        </NoticeBox>
        <label className="check">
          <input type="checkbox" checked={accepted} onChange={(e) => agree(e.target.checked)} />I have checked
          the proposed rules and their impact.
        </label>
      </div>
    </Modal>
  )
}

const noEdits: Edit[] = []
export default function Scenarios() {
  const desk = useDesk()
  const { project, results, nav, saveFailed, run, notify, update } = desk
  const { preset, scenarios = [] } = project
  const [id, pick] = useState(() =>
    scenarios.length < scenarioLimit && preset.papers.some((paper) => paper.id === nav.id)
      ? ''
      : (scenarios[0]?.id ?? '')
  )
  const [draft, editDraft] = useState<Edit[]>()
  const [collapsed, fold] = useState(false)
  const [dialog, show] = useState<Dialog>()
  const item = scenarios.find((s) => s.id === id)
  const edits = draft ?? item?.edits ?? noEdits
  const dirty = !!draft
  useDirty(dirty || dialog?.type === 'edit' || dialog?.type === 'save')
  const name = item?.name ?? 'New scenario'
  const status = useMemo(() => scenarioState(preset, edits), [preset, edits])
  const outdated = useMemo(
    () => (status === 'outdated' ? edits.filter((e) => targetState(preset, e) === 'outdated') : []),
    [preset, status, edits]
  )
  const preview = useMemo(() => {
    if (!edits.length) return {}
    try {
      return { impact: compareScenario(project, edits, results) }
    } catch (err) {
      return { error: errorText(err) }
    }
  }, [project, edits, results])
  const canApply = !!item && !dirty && !saveFailed && !!preview.impact && status === 'pending'
  const maySave = scenarios.length < scenarioLimit
  const canSave = !!edits.length && !!preview.impact && (maySave || !!item)
  const close = () => show(undefined)

  function activate(next: string) {
    pick(next)
    fold(false)
    editDraft(undefined)
    close()
  }
  function select(next: string) {
    if (dirty) show({ type: 'discard', destination: next })
    else activate(next)
  }
  function setChanges(next: Edit[]) {
    editDraft(!item && !next.length ? undefined : next)
    if (!next.length) fold(false)
    close()
  }
  function submit(newEdits: Edit[]) {
    const next = upsertEdits(edits, newEdits)
    if (!next.length && !edits.length) throw new Error('Choose a different rule to preview a change.')
    trialPreset(project, next)
    setChanges(next)
  }
  function save(title: string, copy: boolean) {
    if (desk.current() !== project) throw new Error('The project changed. Check the preview again.')
    if (!canSave) throw new Error('Review the proposed changes before saving.')
    const scenario = {
      id: (!copy && item?.id) || crypto.randomUUID(),
      name: title,
      updated: new Date().toISOString(),
      edits,
    }
    const next = saveProposal(scenarios, scenario)
    update({ scenarios: next }, 'Saved scenario “' + title + '”.', false)
    activate(scenario.id)
  }
  function remove(target: Scenario) {
    if (desk.current() !== project || !scenarios.includes(target)) {
      close()
      notify('The scenarios changed. Check the list and try again.', 'error')
      return
    }
    const next = scenarios.filter((s) => s.id !== target.id)
    update({ scenarios: next }, 'Deleted scenario “' + target.name + '”.', false)
    activate(next[0]?.id ?? '')
  }
  function confirm() {
    if (!item || !canApply) return
    try {
      if (desk.current() !== project) throw new Error('The project changed. Check the preview again.')
      show({ type: 'confirm', plan: prepareApply(project, item.id) })
    } catch (err) {
      notify(errorText(err), 'error')
    }
  }
  function apply(plan: ReviewPlan) {
    close()
    void run('Saving a recovery point and applying the scenario', async () => {
      await applyReviewed(plan, {
        current: desk.current,
        flush: desk.flush,
        checkpoint: markMilestone,
        check: checkPreset,
        update,
      })
      notify('Scenario applied. Review the results and regenerate affected documents.')
    })
  }

  return (
    <>
      <Header sub="Preview changes to marking, rankings and qualification before applying them.">
        <button
          type="button"
          className="btn"
          onClick={() => show({ type: 'compare' })}
          disabled={!scenarios.length}
        >
          <Scale /> Compare saved
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => select('')}
          disabled={(!item && !dirty) || !maySave}
        >
          <Plus /> New scenario
        </button>
      </Header>
      <div className="sc2-workspace stack">
        <section className="card sc2-draft" aria-label="Scenario rules">
          <div className="sc2-controls wrap">
            <select
              value={item?.id ?? ''}
              className="input sc2-select"
              aria-label="Saved scenario"
              onChange={(e) => select(e.target.value)}
            >
              <option value="" disabled={!maySave}>
                New scenario
              </option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <small className="grow">
              {dirty
                ? 'Unsaved changes'
                : !item
                  ? 'Preview only'
                  : status === 'inEffect'
                    ? 'Rules in effect'
                    : 'Saved preview'}
            </small>
            {item && (
              <button
                className="icon-btn"
                disabled={!maySave || !canSave}
                title="Save a copy"
                aria-label="Save a copy"
                onClick={() => show({ type: 'save', copy: true })}
              >
                <Copy />
              </button>
            )}
            {item && !dirty && (
              <button
                className="icon-btn delete"
                title="Delete scenario"
                aria-label="Delete scenario"
                onClick={() => show({ type: 'delete', item })}
              >
                <Trash2 />
              </button>
            )}
            {dirty && (
              <button className="link" onClick={() => show({ type: 'discard' })}>
                Discard edits
              </button>
            )}
            <button
              className={'btn ' + (dirty ? 'primary' : '')}
              onClick={() => show({ type: 'save', copy: false })}
              disabled={!canSave}
            >
              <Save />
              {item && !dirty ? 'Rename' : 'Save scenario'}
            </button>
            {!!item && (
              <button className={'btn ' + (canApply ? 'primary' : '')} onClick={confirm} disabled={!canApply}>
                Review &amp; apply
              </button>
            )}
          </div>
          {!maySave && (
            <small>
              Delete an unused preview to add another. This project holds up to {scenarioLimit} scenarios.
            </small>
          )}
          <div className="sc2-tools">
            <b>{edits.length ? 'Add another change' : 'Add a change'}</b>
            {buttons.map(([target, label, Icon]) => (
              <button
                key={target}
                className="btn small"
                disabled={!!preview.error}
                onClick={() => show({ type: 'edit', target })}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
          {edits.length > 0 ? (
            <>
              <div className="sc2-controls wrap">
                <div className="grow">
                  <button
                    className="link sc2-fold"
                    type="button"
                    aria-expanded={!!preview.error || !collapsed}
                    disabled={!!preview.error}
                    onClick={() => fold(!collapsed)}
                  >
                    <ChevronDown />
                    {count(edits.length)} proposed {edits.length === 1 ? 'change' : 'changes'}
                  </button>
                </div>
                {!!outdated.length && (
                  <button
                    className="btn small"
                    type="button"
                    onClick={() => setChanges(edits.filter((e) => targetState(preset, e) !== 'outdated'))}
                  >
                    Remove {count(outdated.length)} outdated {outdated.length === 1 ? 'change' : 'changes'}
                  </button>
                )}
                <DownloadCSV
                  rows={edits.length}
                  name={name}
                  label="rules"
                  make={() => rulesCSV(name, preset, edits)}
                />
              </div>
              {preview.error && <NoticeBox type="warn">{preview.error}</NoticeBox>}
              {(!collapsed || preview.error) && (
                <Changes
                  key={item?.id ?? ''}
                  edits={edits}
                  preset={preset}
                  onEdit={
                    preview.impact
                      ? (initial) => show({ type: 'edit', target: initial.kind, initial })
                      : undefined
                  }
                  onRemove={(key) => setChanges(edits.filter((e) => editKey(e) !== key))}
                />
              )}
              {status === 'inEffect' && !preview.error ? (
                <small>
                  These rules already match the live competition. Add another change to compare a different
                  outcome.
                </small>
              ) : (
                <small>
                  {dirty ? 'Save this preview before you apply it. ' : ''}All other rules and scripts use
                  their current values. The preview never changes follow-on entries.
                </small>
              )}
            </>
          ) : (
            <p>
              Combine changes across papers, then save and compare different approaches. For example, drop a
              disputed question and adjust a qualification threshold.
            </p>
          )}
          {saveFailed && <p className="error">Resolve the local save problem before applying any changes.</p>}
        </section>
        {preview.impact && <ImpactView name={name} impact={preview.impact} />}
        {!edits.length && (
          <aside className="sc2-intro">
            <h2>How the preview works</h2>
            <p>
              AutoMark recalculates all {count(results.length)} scored scripts. Each paper keeps its own ranks
              and tiebreaks. Select a candidate to see exactly which marks change.
            </p>
            <p>
              Reviewing and applying a saved scenario requires confirmation and creates a recovery point.
              Deleting a preview never reverses live changes.
            </p>
            {!!scenarios.length && (
              <button className="link" onClick={() => show({ type: 'compare' })}>
                Compare {count(scenarios.length)} saved scenarios <ChevronDown />
              </button>
            )}
          </aside>
        )}
      </div>
      {dialog?.type === 'edit' && (
        <Editor
          target={dialog.target}
          initial={dialog.initial}
          preset={preset}
          preferred={nav.id}
          proposed={preview.impact?.preset ?? preset}
          close={close}
          onSubmit={submit}
        />
      )}
      {dialog?.type === 'save' && (
        <SaveDialog
          close={close}
          name={
            dialog.copy ? name.slice(0, 72) + ' copy' : (item?.name ?? 'Scenario ' + (scenarios.length + 1))
          }
          copy={dialog.copy}
          save={(title) => save(title, dialog.copy)}
        />
      )}
      {dialog?.type === 'discard' && (
        <Modal
          title="Discard the unsaved changes?"
          onClose={close}
          actions={
            <>
              <button className="btn" onClick={close}>
                Keep editing
              </button>
              <button className="btn danger" onClick={() => activate(dialog.destination ?? id)}>
                Discard changes
              </button>
            </>
          }
        >
          The saved scenarios and live results will stay as they are.
        </Modal>
      )}
      {dialog?.type === 'delete' && (
        <Modal
          title="Delete this scenario?"
          onClose={close}
          actions={
            <>
              <button className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn danger" onClick={() => remove(dialog.item)}>
                Delete preview
              </button>
            </>
          }
        >
          This removes the saved preview “{dialog.item.name}”. Any changes already applied to the competition
          will remain in effect.
        </Modal>
      )}
      {dialog?.type === 'compare' && <CompareSaved close={close} />}
      {dialog?.type === 'confirm' && (
        <Approval plan={dialog.plan} close={close} apply={() => apply(dialog.plan)} />
      )}
    </>
  )
}
