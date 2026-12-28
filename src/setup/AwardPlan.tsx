import { fixedRound } from '../data/follow'
import { addLabel, suggestedRule } from '../awards/invitation'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Award, Flag, Plus, X } from 'lucide-react'
import type { Preset, Rule, TieBreak } from '../core/types'
import { describeRule, numberText, tieLabel } from '../core/scoring'
import { Labeled, Modal, errorText, useDirty } from '../ui/common'
import { planRule, tieExample, type RuleForm } from './builder'
import type { StepProps } from './Step'

type Kind = 'awards' | 'rounds'
const titles = { awards: 'certificate', rounds: 'invitation' }

function NewRule({
  paper,
  draft,
  kind,
  apply,
  close,
}: Pick<StepProps, 'paper' | 'draft'> & {
  kind: Kind
  apply: (rule: Rule) => void
  close: () => void
}) {
  const [form, set] = useState<RuleForm>({
    kind: 'top',
    scope: draft.preset.papers.length === 1 ? 'all' : 'paper',
    value: '10',
    label: '',
  })
  const [warning, error] = useState('')
  useDirty(true)
  function add() {
    try {
      apply(planRule(form, paper, draft.preset[kind]))
    } catch (e) {
      error(errorText(e))
    }
  }
  return (
    <Modal
      title={'Add ' + titles[kind]}
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={!form.label.trim()} onClick={add}>
            Add rule
          </button>
        </>
      }
    >
      <div className="sa-dialog stack">
        <Labeled label={kind === 'awards' ? 'Award name' : 'Next round name'}>
          <input
            className="input"
            maxLength={120}
            value={form.label}
            placeholder={kind === 'awards' ? 'Gold' : 'Final'}
            onChange={(e) => set({ ...form, label: e.target.value })}
          />
        </Labeled>
        <Labeled label="Who qualifies?">
          <select
            className="input"
            value={form.kind}
            onChange={(e) => {
              const next = e.target.value as RuleForm['kind']
              set({ ...form, kind: next, value: next === 'percentile' ? '90' : next === 'top' ? '10' : '' })
            }}
          >
            <option value="top">Top places</option>
            <option value="score">Minimum score</option>
            <option value="percentile">Minimum percentile</option>
            <option value="participation">
              {kind === 'awards' ? 'All remaining participants' : 'Every participant'}
            </option>
          </select>
        </Labeled>
        {form.kind !== 'participation' && (
          <Labeled
            label={
              form.kind === 'top'
                ? 'Number of places'
                : form.kind === 'score'
                  ? 'Score at least'
                  : 'Percentile at least'
            }
            hint={
              form.kind === 'top'
                ? 'Ranks are per paper. A tie may qualify more people.'
                : form.kind === 'percentile'
                  ? 'Use 0–100. A small group or a tie can change how many people qualify.'
                  : undefined
            }
          >
            <input
              className="input"
              inputMode="decimal"
              value={form.value}
              maxLength={12}
              onChange={(e) => set({ ...form, value: e.target.value })}
            />
          </Labeled>
        )}
        <Labeled label="Apply to">
          <select
            className="input"
            value={form.scope}
            onChange={(e) => set({ ...form, scope: e.target.value as RuleForm['scope'] })}
          >
            <option value="paper">{paper.code} only</option>
            <option value="all">Every paper, including future additions</option>
          </select>
        </Labeled>
        {warning && (
          <p role="alert" className="error">
            {warning}
          </p>
        )}
      </div>
    </Modal>
  )
}

function RuleList(props: StepProps & { kind: Kind }) {
  const { kind, draft, change } = props
  const { preset, source } = draft
  const rules = preset[kind]
  const [adding, add] = useState(false)
  const cert = kind === 'awards'
  const Icon = cert ? Award : Flag
  const fixedInvitation = !cert && fixedRound
  const addText = fixedInvitation ? addLabel(kind, rules) : 'Add ' + titles[kind]
  const apply = (next: Rule[]) => change({ ...draft, preset: { ...preset, [kind]: next } })
  const move = (index: number, offset: number) => {
    const sorted = rules.slice()
    const [moved] = sorted.splice(index, 1)
    sorted.splice(index + offset, 0, moved)
    apply(sorted)
  }
  return (
    <section className="card">
      <div className="card-top wrap">
        <h2 className="row gap8">
          <Icon size={18} className="accent" />
          {cert ? 'Certificates' : 'Follow-on invitations'}
        </h2>
        {!source.roundLink && addText && (
          <button
            className="btn small"
            onClick={() => (fixedInvitation ? apply([...rules, suggestedRule(kind)]) : add(true))}
            disabled={rules.length >= 200}
          >
            <Plus /> {addText}
          </button>
        )}
      </div>
      <div className="sa-rules">
        {rules.map((rule, i) => {
          const saved = source.preset[kind].some((r) => r.id === rule.id)
          return (
            <div key={rule.id} className="sa-rule">
              <span className="sa-number">{i + 1}</span>
              <div className="grow">
                <b>{rule.label}</b>
                <small>
                  {describeRule(rule)} ·{' '}
                  {rule.paperIds.length
                    ? preset.papers
                        .filter((p) => rule.paperIds.includes(p.id))
                        .map((p) => p.code)
                        .join(', ')
                    : 'All papers'}
                </small>
              </div>
              {!source.roundLink && (
                <>
                  {rules.length > 1 && cert && (
                    <>
                      <button
                        className="icon-btn"
                        aria-label={'Raise priority of ' + rule.label}
                        disabled={!i}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="icon-btn"
                        aria-label={'Lower priority of ' + rule.label}
                        disabled={i === rules.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  )}
                  {!saved && (
                    <button
                      className="icon-btn delete"
                      aria-label={'Remove ' + rule.label}
                      onClick={() => apply(rules.filter((r) => r !== rule))}
                    >
                      <X />
                    </button>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      <div className="card-bottom">
        <small>
          {cert
            ? 'The first matching certificate applies. Keep participation last.'
            : fixedInvitation
              ? fixedInvitation.title +
                ' is the only follow-on round. Adjust the qualifying boundary in Awards & rounds.'
              : 'Every matching rule can invite a candidate. After marking, use Follow-on rounds to record the next results.'}
        </small>
      </div>
      {adding && (
        <NewRule
          {...props}
          close={() => add(false)}
          apply={(r) => {
            apply([...rules, r])
            add(false)
          }}
        />
      )}
    </section>
  )
}

const choices = {
  correct: 'Most correct answers',
  highest: 'Highest numbered question solved',
  countback: 'Marks from last to first',
  errors: 'Fewest wrong answers',
}
type TieKind = keyof typeof choices
function TieEditor({
  preset,
  apply,
  close,
}: {
  preset: Preset
  apply: (patch: Partial<Preset>) => void
  close: () => void
}) {
  const [scope, set] = useState(preset.ties)
  const [rule, select] = useState<TieKind | 'current'>(preset.tieBreaks?.length ? 'current' : 'correct')
  useDirty(true)
  function save() {
    const item: TieBreak = { kind: rule === 'current' ? 'correct' : rule, from: 1, to: 1 }
    apply({ ties: scope, tieBreaks: scope === 'share' || rule === 'current' ? preset.tieBreaks : [item] })
    close()
  }
  return (
    <Modal
      title="Ranking ties across all papers"
      onClose={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Set tie policy
          </button>
        </>
      }
    >
      <div className="stack sa-dialog">
        <Labeled label="When scores are equal">
          <select className="input" value={scope} onChange={(e) => set(e.target.value as Preset['ties'])}>
            <option value="share">Share ranks</option>
            <option value="first">Break ties for first place only</option>
            <option value="all">Break ties at every rank</option>
          </select>
        </Labeled>
        {scope !== 'share' && (
          <Labeled label="Compare">
            <select
              className="input"
              value={rule}
              onChange={(e) => select(e.target.value as TieKind | 'current')}
            >
              {!!preset.tieBreaks?.length && (
                <option value="current">Keep the existing tiebreak sequence</option>
              )}
              {Object.entries(choices).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Labeled>
        )}
        {scope !== 'share' && rule !== 'current' && !!preset.tieBreaks?.length && (
          <p className="gold">This replaces the entire tiebreak sequence, including paper-specific rules.</p>
        )}
        <p>
          Any remaining ties share the same rank. To configure more than one tiebreak, use Awards &amp;
          rounds.
        </p>
      </div>
    </Modal>
  )
}

export function AwardPlan(props: StepProps) {
  const { draft, paper, change } = props
  const { preset, source } = draft
  const { rows, swap } = tieExample(preset, paper)
  const [editing, edit] = useState(false)
  const ranking =
    preset.ties === 'share'
      ? 'Share ranks'
      : preset.ties === 'first'
        ? 'Break ties for first place'
        : 'Break ties at every rank'
  const sequence =
    preset.ties === 'share'
      ? []
      : (preset.tieBreaks?.filter((r) => !r.paperId || r.paperId === paper.id) ?? [])
  return (
    <div className="sa-split">
      <div className="stack">
        <RuleList {...props} kind="awards" />
        <RuleList {...props} kind="rounds" />
        <p className="muted">
          For groups, teams, boundaries and changes to saved rules, use Awards &amp; rounds after applying
          setup.
        </p>
      </div>
      <section className="card sa-worked stack">
        <div className="split wrap">
          <h2>Tied scores</h2>
          {!source.roundLink && (
            <button className="btn small" onClick={() => edit(true)}>
              Set tie policy
            </button>
          )}
        </div>
        <div>
          <b>{ranking}</b>
          {!!sequence.length && (
            <ol className="sa-tie-list">
              {sequence.map((item, i) => (
                <li key={i}>{tieLabel(item)}</li>
              ))}
            </ol>
          )}
          {preset.ties !== 'share' && !sequence.length && (
            <p>No tiebreak applies on {paper.code}. Equal scores share their rank.</p>
          )}
        </div>
        <div>
          <span className="kicker">Example · {paper.code}</span>
          <p>
            {swap
              ? 'Two candidates earn full credit except for one blank each.'
              : 'Two candidates earn full credit on the same questions.'}
          </p>
          {rows.map((row) => (
            <div key={row.script.id} className="sa-tie">
              <b>#{row.rank}</b>
              <span className="grow">
                {row.script.id === 'early' ? 'Alex' : 'Sam'}
                {swap && <small>Blank Q{swap[row.script.id === 'early' ? 0 : 1] + 1}</small>}
              </span>
              <span className="mono">{numberText(row.score)} pts</span>
            </div>
          ))}
          <small>
            {rows[0].rank === rows[1].rank
              ? 'These candidates share first place.'
              : 'The tiebreak separates these scores.'}
          </small>
        </div>
        {editing && (
          <TieEditor
            preset={preset}
            close={() => edit(false)}
            apply={(patch) => change({ ...draft, preset: { ...preset, ...patch } })}
          />
        )}
      </section>
    </div>
  )
}
