import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { Paper, Rule } from '../core/types'
import { Labeled, NoticeBox, Numeric } from '../ui/common'
import { awardFields, missingColumns } from './boundaryMath'
import { applies, boundaryHelp, fieldKey, policies, type AwardPolicy, type Boundary } from './policy'

export type DraftProps = { rule: Rule; patch: (part: Partial<Rule>) => void }
export function policyPatch(rule: Rule, change: Partial<AwardPolicy>): Partial<Rule> {
  const values = Object.entries({ ...rule.policy, ...change }).filter(
    ([, v]) => v != null && v !== false && (!Array.isArray(v) || v.length > 0)
  )
  return { policy: values.length ? (Object.fromEntries(values) as AwardPolicy) : undefined }
}

export function BoundaryPolicy({ rule, patch }: DraftProps) {
  const p = rule.policy
  if (rule.by === 'score')
    return (
      <small>
        Scores on a limit qualify together. Use the arrows beside the limit to step between distinct scores.
      </small>
    )
  const boundary = p?.boundary ?? 'paper'
  const team = p?.group?.kind === 'team'
  return (
    <Labeled
      label="Equal scores at the boundary"
      hint={
        team && boundary === 'paper'
          ? 'Teams with equal totals share their first occupied place. Individual tiebreaks only compare pupils.'
          : boundaryHelp[boundary]
      }
    >
      <select
        className="input"
        value={boundary}
        onChange={(e) =>
          patch(
            policyPatch(rule, {
              boundary: e.target.value === 'paper' ? undefined : (e.target.value as Boundary),
            })
          )
        }
      >
        {Object.entries(policies).map(([id, label]) => (
          <option key={id} value={id}>
            {team && id === 'paper' ? 'Share team ranks' : label}
          </option>
        ))}
      </select>
    </Labeled>
  )
}

function fieldOptions(fields: string[], label: string) {
  const matched = fields.find((f) => fieldKey(f) === fieldKey(label))
  return (
    <>
      {!matched && <option value={label}>{label} · unavailable</option>}
      {fields.map((f) => (
        <option key={f} value={matched === f ? label : f}>
          {f}
        </option>
      ))}{' '}
    </>
  )
}
export function PolicyControls({ rule, patch, papers }: DraftProps & { papers: Paper[] }) {
  const columns = awardFields(papers.filter((p) => applies(rule, p)))
  const unavailable = missingColumns(rule, papers)
  const p = rule.policy ?? {}
  const group = p.group
  const filters = p.filters || []
  const [show, setShow] = useState(
    !!(filters.length || p.minScore != null || p.maxBlank != null || p.minCorrect != null)
  )
  const amend = (change: Partial<AwardPolicy>) => patch(policyPatch(rule, change))
  function changeFilter(i: number, change: Partial<(typeof filters)[number]>) {
    amend({ filters: filters.map((f, j) => (i === j ? { ...f, ...change } : f)) })
  }
  return (
    <div className="stack tight am-aw-policy">
      <Labeled label="Compare within each paper">
        <select
          className="input"
          value={group?.kind ?? 'paper'}
          onChange={(e) => {
            const field = group?.field ?? columns[0]
            amend({
              group:
                e.target.value === 'paper'
                  ? undefined
                  : e.target.value === 'individual'
                    ? { kind: 'individual', field }
                    : { kind: 'team', field, method: 'sum', top: 3, minimum: 1 },
            })
          }}
        >
          <option value="paper">All eligible pupils</option>
          <option value="individual" disabled={!columns.length && !group}>
            Within each group
          </option>
          <option value="team" disabled={!columns.length && !group}>
            Compare teams
          </option>
        </select>
      </Labeled>
      {group && (
        <Labeled
          label={group.kind === 'individual' ? 'Rank pupils separately for each' : 'Team field'}
          hint="Matched by field label. Entries with no valid value are left out."
        >
          <select
            className="input"
            value={group.field}
            onChange={(e) => amend({ group: { ...group, field: e.target.value } })}
          >
            {fieldOptions(columns, group.field)}
          </select>
        </Labeled>
      )}
      {!columns.length && (
        <small>Add a choice or text field such as Form or House in Papers &amp; keys for group awards.</small>
      )}
      {group?.kind === 'team' && (
        <>
          <Labeled label="Team score">
            <select
              className="input"
              value={group.method}
              onChange={(e) => amend({ group: { ...group, method: e.target.value as typeof group.method } })}
            >
              <option value="sum">Total of all eligible scores</option>
              <option value="best">Total of the best N scores</option>
              <option value="mean">Mean of all eligible scores</option>
            </select>
          </Labeled>
          <div className="two">
            {group.method === 'best' && (
              <Labeled label="Scores counted">
                <Numeric
                  min={1}
                  max={20000}
                  step={1}
                  value={group.top}
                  onNumber={(top) => amend({ group: { ...group, top } })}
                />
              </Labeled>
            )}
            <Labeled label="Minimum team size">
              <Numeric
                min={1}
                max={20000}
                step={1}
                value={group.minimum}
                onNumber={(minimum) => amend({ group: { ...group, minimum } })}
              />
            </Labeled>
          </div>
          <small>
            Every eligible member qualifies when the team wins.{' '}
            {group.method === 'best' ? 'Smaller teams contribute all their scores. ' : ''}Team rankings use
            this paper alone. House standings combine papers separately.
          </small>
        </>
      )}
      <details className="am-aw-conditions" open={show} onToggle={(e) => setShow(e.currentTarget.open)}>
        <summary>
          Eligibility conditions{' '}
          {filters.length +
            Number(p.minScore != null) +
            Number(p.minCorrect != null) +
            Number(p.maxBlank != null) || ''}
        </summary>
        <div className="stack tight">
          <small>
            All conditions must hold before places are calculated. Shared ranks keep the paper’s tiebreak
            order unless you choose a different boundary policy.
          </small>
          {(['minScore', 'minCorrect', 'maxBlank'] as const).map((key) => {
            const label =
              key === 'minScore'
                ? 'Minimum individual score'
                : key === 'minCorrect'
                  ? 'Minimum fully correct'
                  : 'Maximum blanks'
            const number = p[key]
            return (
              <div className="am-aw-condition" key={key}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={number != null}
                    onChange={(e) =>
                      amend({ [key]: e.target.checked ? (key === 'minCorrect' ? 1 : 0) : undefined })
                    }
                  />
                  {label}
                </label>
                {number != null && (
                  <Numeric
                    aria-label={label}
                    value={number}
                    min={key === 'minScore' ? -1e9 : 0}
                    max={key === 'minScore' ? 1e9 : 100}
                    step={key === 'minScore' ? 'any' : 1}
                    onNumber={(n) => amend({ [key]: n })}
                  />
                )}
              </div>
            )
          })}
          {filters.map((f, i) => {
            const options = [
              ...new Set(
                papers
                  .filter((p) => applies(rule, p))
                  .flatMap((p) =>
                    p.fields
                      .filter((col) => col.role === 'other' && fieldKey(col.label) === fieldKey(f.field))
                      .flatMap((c) => c.options)
                  )
              ),
            ]
            return (
              <div key={i} className="am-aw-filter">
                <select
                  className="input"
                  aria-label={'Field condition ' + (i + 1)}
                  value={f.field}
                  onChange={(e) => changeFilter(i, { field: e.target.value, value: '' })}
                >
                  {fieldOptions(columns, f.field)}
                </select>
                <select
                  className="input"
                  aria-label={'Match condition ' + (i + 1)}
                  value={f.test}
                  onChange={(e) =>
                    changeFilter(i, {
                      test: e.target.value as typeof f.test,
                      ...(e.target.value === 'present' ? { value: '' } : {}),
                    })
                  }
                >
                  <option value="is">is</option>
                  <option value="except">is not</option>
                  <option value="present">is filled</option>
                </select>
                {f.test !== 'present' ? (
                  <input
                    className="input"
                    value={f.value}
                    maxLength={120}
                    placeholder="Value"
                    aria-label={'Field value ' + (i + 1)}
                    list={'aw-field-options-' + i}
                    onChange={(e) => changeFilter(i, { value: e.target.value })}
                  />
                ) : (
                  <span />
                )}
                <datalist id={'aw-field-options-' + i}>
                  {options.map((option) => (
                    <option key={option} value={option} />
                  ))}
                </datalist>
                <button
                  className="icon-btn"
                  aria-label={'Remove condition ' + (i + 1)}
                  onClick={() => amend({ filters: filters.filter((_, j) => j !== i) })}
                >
                  <X />
                </button>
              </div>
            )
          })}
          {columns.length > 0 && filters.length < 6 && (
            <button
              className="link"
              onClick={() =>
                amend({ filters: [...filters, { field: columns[0], test: 'present', value: '' }] })
              }
            >
              <Plus /> Add field condition
            </button>
          )}
          {filters.length > 0 && (
            <small>
              Matches ignore case and extra spaces. A missing value fails every condition. Only enter group
              values that can be shared in an exported preset.
            </small>
          )}
        </div>
      </details>
      {!!unavailable.length && (
        <NoticeBox type="warn">
          Missing field on {unavailable.map((p) => p.code).join(', ')}. No one on these papers will qualify.
        </NoticeBox>
      )}
    </div>
  )
}
