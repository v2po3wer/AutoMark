import { useMemo, useState } from 'react'
import { ChevronRight, Plus, SlidersHorizontal } from 'lucide-react'
import type { Preset, Rule } from '../core/types'
import { describeRule } from '../core/scoring'
import { fixedRound } from '../data/follow'
import { addLabel, suggestedRule } from './invitation'
import { NoticeBox, useDesk } from '../ui/common'
import type { RuleKind } from './policy'
import { awardFields, gapSummary } from './boundaryMath'
import { TierBar } from './AwardPreview'
import { RuleEditor } from './RuleEditor'

type Editing = { rule: Rule; kind: RuleKind }
export function Boundaries({
  apply,
  initial,
  clear,
}: {
  apply: (patch: Partial<Preset>) => void
  initial?: Editing
  clear: () => void
}) {
  const {
    results,
    project: { preset },
    go,
  } = useDesk()
  const [editing, edit] = useState<Editing | undefined>(initial)
  const rules = useMemo(
    () => (['awards', 'rounds'] as const).map((kind) => gapSummary(results, kind, preset[kind])),
    [results, preset]
  )
  function close() {
    edit(undefined)
    clear()
  }
  const fields = awardFields(preset.papers)
  const form = fields.find((f) => /^(form|class|group)/i.test(f)) ?? fields[0]
  const team = fields.find((f) => /^(house|team)/i.test(f)) ?? fields[0]
  function newRule(kind: RuleKind, preset: Partial<Rule> = {}) {
    edit({
      rule: suggestedRule(kind, preset),
      kind,
    })
  }
  return (
    <>
      <section className="card padded stack tight">
        <div className="split wrap">
          <div>
            <h2>Try a boundary</h2>
            <p>
              Choose a rule to move its limits and preview each change. Results stay as they are until you
              save.
            </p>
          </div>
          <button className="btn small" onClick={() => go('scenarios')}>
            Compare scenarios <ChevronRight />
          </button>
        </div>
        <div className="row gap8 wrap am-aw-shortcuts">
          <button className="btn small" onClick={() => newRule('awards', { label: 'First place', max: 1 })}>
            <Plus />
            First per paper
          </button>
          {form && (
            <button
              className="btn small"
              onClick={() =>
                newRule('awards', {
                  label: form + ' winner',
                  max: 1,
                  policy: { group: { kind: 'individual', field: form } },
                })
              }
            >
              <Plus />
              Best per group
            </button>
          )}
          {team && (
            <button
              className="btn small"
              onClick={() =>
                newRule('awards', {
                  label: 'Winning team',
                  max: 1,
                  policy: { group: { kind: 'team', field: team, minimum: 1, top: 3, method: 'sum' } },
                })
              }
            >
              <Plus />
              Team prize
            </button>
          )}
          <button
            className="btn small"
            onClick={() => newRule('awards', { label: 'Participation', max: null })}
          >
            <Plus />
            Participation
          </button>
          {!fixedRound && (
            <button
              className="btn small"
              onClick={() =>
                newRule('rounds', {
                  label: 'Next round',
                  by: 'percentile',
                  min: 90,
                  max: 100,
                  policy: { strictPercentile: true },
                })
              }
            >
              <Plus />
              Invite top 10%
            </button>
          )}
        </div>
        {results.length > 0 && <TierBar rules={preset.awards} rows={results} />}
        {!fields.length && (
          <small>
            To compare groups or teams, create a pupil field such as Form or House in Papers &amp; keys.
          </small>
        )}
      </section>
      {rules.map(({ kind, items, overlap, unmatched }) => (
        <section className="card" key={kind}>
          <div className="card-top wrap">
            <div>
              <h2>{kind === 'awards' ? 'Certificate boundaries' : 'Invitation boundaries'}</h2>
              <p>
                {kind === 'awards'
                  ? 'First matching certificate wins. Order changes in Rules.'
                  : fixedRound
                    ? 'Set the qualification threshold for ' + fixedRound.title + '.'
                    : 'Pupils may qualify for multiple invitations.'}
              </p>
            </div>
            {addLabel(kind, preset[kind]) && (
              <button className="btn small" onClick={() => newRule(kind)}>
                <Plus /> {addLabel(kind, preset[kind])}
              </button>
            )}
          </div>
          {items.map(({ rule, cross, eligible, count, missing }) => (
            <button key={rule.id} className="am-aw-bound" onClick={() => edit({ rule, kind })}>
              <span className="rule-dot" style={{ backgroundColor: rule.color }} />
              <span className="stack tight">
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
                {(!!cross || !!missing || eligible > count) && (
                  <small className="am-aw-flags">
                    {[
                      cross ? cross + ' in boundary ties' : '',
                      missing ? missing + ' missing fields' : '',
                      eligible > count ? eligible - count + ' higher awards' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </span>
              <strong>{count}</strong>
              <span className="am-aw-tune">
                <SlidersHorizontal size={15} /> Adjust
              </span>
            </button>
          ))}
          {!items.length && <div className="padded muted">No boundaries to adjust yet.</div>}
          {!!items.length && !!results.length && (
            <div className="card-bottom wrap">
              <small>
                {overlap} qualify for multiple rules · {unmatched} in the eligible pool outside every band
              </small>
            </div>
          )}
        </section>
      ))}
      <NoticeBox>
        Results can change when a score, pupil field or rule priority changes. Check the assignment list again
        before confirming.
      </NoticeBox>
      {editing && (
        <RuleEditor
          value={editing.rule}
          type={editing.kind}
          close={close}
          apply={(list) => {
            apply({ [editing.kind]: list })
            close()
          }}
        />
      )}
    </>
  )
}
