import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Rule } from '../core/types'
import { checkPreset } from '../core/archive'
import { Labeled, Modal, NoticeBox, Numeric, errorText, useDesk, useDirty } from '../ui/common'
import { BoundaryPolicy, PolicyControls, policyPatch, type DraftProps } from './PolicyControls'
import { linkedNeighbours, linkError, nearestScore, previewRule, type Preview } from './boundaryMath'
import { strictPercentile, type RuleKind } from './policy'
import { PreviewPanel } from './AwardPreview'

function Limit({
  value,
  label,
  lo,
  hi,
  marks,
  integer,
  change,
}: {
  value: number
  label: string
  lo: number
  hi: number
  marks?: number[]
  integer: boolean
  change: (n: number) => void
}) {
  const min = integer ? 1 : marks ? -1e9 : 0
  const max = integer ? 1000000 : marks ? 1e9 : 100
  const prev = marks && nearestScore(marks, value, -1)
  const next = marks && nearestScore(marks, value, 1)
  return (
    <div className="am-aw-limit">
      <label>
        <span>{label}</span>
        <Numeric
          aria-label={label}
          value={value}
          min={min}
          max={max}
          step={integer ? 1 : 'any'}
          onNumber={change}
        />
      </label>
      <div>
        {marks && (
          <button
            className="icon-btn"
            disabled={prev == null || prev < lo}
            aria-label={'Previous distinct score for ' + label}
            onClick={() => prev != null && change(prev)}
          >
            <ChevronLeft />
          </button>
        )}
        <input
          type="range"
          aria-label={label + ' slider'}
          min={lo}
          max={hi}
          disabled={lo === hi}
          step={integer ? 1 : 'any'}
          value={value}
          onChange={(e) =>
            change(integer ? e.target.valueAsNumber : Number(e.target.valueAsNumber.toFixed(4)))
          }
        />
        {marks && (
          <button
            className="icon-btn"
            disabled={next == null || next > hi}
            aria-label={'Next distinct score for ' + label}
            onClick={() => next != null && change(next)}
          >
            <ChevronRight />
          </button>
        )}
      </div>
    </div>
  )
}

function Limits({ rule, patch, preview }: { preview: Preview } & DraftProps) {
  const rank = rule.by === 'rank'
  const top = strictPercentile(rule) && (rule.max == null || rule.max === 100)
  const marks = rule.by === 'score' ? preview.scores : undefined
  const [lo, hi] = marks
    ? [
        Math.min(0, marks[0] ?? 0, rule.min, rule.max ?? rule.min),
        Math.max(1, marks.at(-1) ?? 100, rule.max ?? rule.min, rule.min),
      ]
    : rank
      ? [
          1,
          Math.max(
            10,
            rule.max ?? 1,
            rule.min,
            ...preview.rows.map((r) => ('size' in r.evaluation ? r.evaluation.size : 0))
          ),
        ]
      : [0, 100]
  return (
    <div className="stack tight">
      <Labeled label="Qualify by">
        <select
          className="input"
          value={top ? 'top' : rule.by}
          onChange={(e) => {
            const by = e.target.value as Rule['by'] | 'top'
            patch({
              ...policyPatch(rule, {
                strictPercentile: by === 'top' || undefined,
                ...(by === 'score' ? { boundary: undefined } : {}),
              }),
              by: by === 'top' ? 'percentile' : by,
              min: by === 'rank' ? 1 : by === 'top' ? 90 : by === 'percentile' ? 75 : 0,
              max: by === 'rank' ? 10 : by === 'score' ? null : 100,
            })
          }}
        >
          <option value="rank">Rank within each paper</option>
          <option value="score">Total score</option>
          <option value="top">Top percentage</option>
          <option value="percentile">Percentile within each paper</option>
        </select>
      </Labeled>
      {top ? (
        <Limit
          value={Number((100 - rule.min).toFixed(4))}
          label="Top percentage"
          lo={0}
          hi={100}
          integer={false}
          change={(n) => patch({ min: Number((100 - n).toFixed(4)) })}
        />
      ) : (
        <>
          <Limit
            value={rule.min}
            label={strictPercentile(rule) ? 'Minimum (exclusive)' : 'Minimum (inclusive)'}
            lo={lo}
            hi={Math.max(rule.min, rule.max ?? hi)}
            integer={rank}
            marks={marks}
            change={(min) => patch({ min })}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={rule.max !== null}
              onChange={(e) => patch({ max: e.target.checked ? Math.max(rule.min, rank ? 10 : hi) : null })}
            />
            Set an upper limit
          </label>
          {rule.max !== null && (
            <Limit
              label="Maximum (inclusive)"
              value={rule.max}
              lo={Math.min(rule.min, rule.max)}
              hi={hi}
              integer={rank}
              marks={marks}
              change={(max) => patch({ max })}
            />
          )}
        </>
      )}
      <small>
        {rank
          ? 'First place is rank 1. Use 1 to N for a fixed number of places, or remove the upper limit to include everyone from that rank.'
          : top
            ? 'The number of places rounds up. A tie at the limit can change the final count.'
            : rule.by === 'percentile'
              ? 'Percentile = 100 × (size − rank + 1) ÷ size. Rank 1 has percentile 100.'
              : 'Individual scores include all adjustments. Team rules use the selected team total or mean.'}
      </small>
    </div>
  )
}

export function RuleEditor({
  value,
  type,
  apply,
  close,
}: {
  value: Rule
  type: RuleKind
  apply: (v: Rule[]) => void
  close: () => void
}) {
  const { project, results } = useDesk()
  const preset = project.preset
  const rules = preset[type]
  const [v, set] = useState(value)
  const [link, setLink] = useState(type === 'awards')
  const [first, promote] = useState(false)
  const [error, warn] = useState('')
  const [discard, ask] = useState(false)
  const modified = first || JSON.stringify(v) !== JSON.stringify(value)
  useDirty(modified)
  const cert = type === 'awards'
  const all = !v.paperIds.length
  const patch = (part: Partial<Rule>) => {
    set((r) => ({ ...r, ...part }))
    warn('')
    ask(false)
  }
  const next = useMemo(
    () => previewRule(preset, results, type, v, link, first),
    [v, preset, results, type, link, first]
  )
  const adjacent = linkedNeighbours(rules, v)
  const invalid =
    linkError(rules, v, link) ||
    (v.max != null && v.max < v.min ? 'The maximum must be at least as high as the minimum.' : '') ||
    (strictPercentile(v) && v.min >= (v.max ?? 100) ? 'Choose a positive percentage or a wider band.' : '') ||
    (v.policy?.filters?.some((f) => f.test !== 'present' && !f.value.trim())
      ? 'Enter a value for each field condition.'
      : '')
  function commit() {
    try {
      if (invalid) throw new Error(invalid)
      if (
        next.list.some((x) => x.id !== v.id && x.label.trim().toLowerCase() === v.label.toLowerCase().trim())
      )
        throw new Error('Give this rule a distinct name.')
      const checked = checkPreset({ ...preset, [type]: next.list })
      apply(checked[type])
    } catch (e) {
      warn(errorText(e))
    }
  }
  const cancel = () => (modified ? ask(true) : close())
  return (
    <Modal
      title={cert ? 'Certificate rule' : 'Follow-on round'}
      onClose={cancel}
      width={1000}
      actions={
        discard ? (
          <>
            <span className="grow">Discard these rule changes?</span>
            <button className="btn" onClick={() => ask(false)}>
              Keep editing
            </button>
            <button className="btn danger" onClick={close}>
              Discard changes
            </button>
          </>
        ) : (
          <>
            <small className={'grow ' + (error || invalid ? 'error' : '')} aria-live="polite">
              {error ||
                invalid ||
                (project.confirmed
                  ? 'Saving reopens confirmed results.'
                  : 'Assignments update when you save.')}
            </small>
            <button className="btn" onClick={cancel}>
              Cancel
            </button>
            <button className="btn primary" disabled={!v.label.trim() || !!invalid} onClick={commit}>
              Save rule
            </button>
          </>
        )
      }
    >
      <div className="am-aw-editor">
        <div className="stack">
          <div className="row gap12">
            <Labeled label={cert ? 'Award name' : 'Round name'} extra="grow">
              <input
                className="input"
                value={v.label}
                maxLength={120}
                onChange={(e) => patch({ label: e.target.value })}
              />
            </Labeled>
            <Labeled label="Colour">
              <input
                type="color"
                className="input rule-colour"
                value={v.color}
                onChange={(e) => patch({ color: e.target.value })}
              />
            </Labeled>
          </div>
          {!cert && (
            <Labeled
              label="Round description"
              hint="Use {{details}} in the invitation design to include this text."
            >
              <textarea
                className="input"
                value={v.details || ''}
                maxLength={600}
                onChange={(e) => patch({ details: e.target.value })}
              />
            </Labeled>
          )}
          {cert && rules.length > 0 && !rules.some((r) => r.id === v.id) && (
            <div className="stack tight am-aw-link">
              <label className="check">
                <input type="checkbox" checked={first} onChange={(e) => promote(e.target.checked)} /> Evaluate
                this certificate first
              </label>
              <small>
                {first
                  ? 'Anyone who qualifies receives this certificate in place of their current award.'
                  : 'Only pupils without a matching higher award receive this certificate.'}
              </small>
            </div>
          )}
          <Limits rule={v} patch={patch} preview={next} />
          {(adjacent.prev || adjacent.next) && cert && (
            <div className="stack tight am-aw-link">
              <label className="check">
                <input
                  type="checkbox"
                  checked={link}
                  onChange={(e) => {
                    setLink(e.target.checked)
                    warn('')
                  }}
                />{' '}
                Move adjacent rank bands too
              </label>
              {link &&
                [adjacent.prev, adjacent.next].map((r) => {
                  if (!r) return null
                  const projected = next.list.find((item) => item.id === r.id)!
                  return (
                    <small key={r.id}>
                      {r.label} · {projected.min}
                      {projected.max == null ? '+' : '–' + projected.max}
                    </small>
                  )
                })}
              {!link && <small>Check for uncovered ranks and overlapping certificates below.</small>}
            </div>
          )}
          <BoundaryPolicy rule={v} patch={patch} />
          <div className="stack tight">
            <b>Apply to</b>
            <div className="row gap16 wrap">
              <label className="check">
                <input
                  type="checkbox"
                  checked={all}
                  onChange={() => patch({ paperIds: all ? [preset.papers[0].id] : [] })}
                />{' '}
                All papers
              </label>
              {preset.papers.map((p) => (
                <label key={p.id} className="check">
                  <input
                    type="checkbox"
                    checked={v.paperIds.includes(p.id)}
                    onChange={() =>
                      patch({
                        paperIds: v.paperIds.includes(p.id)
                          ? v.paperIds.filter((id) => id !== p.id)
                          : [...v.paperIds, p.id],
                      })
                    }
                  />
                  {p.code}
                </label>
              ))}
            </div>
          </div>
          <PolicyControls papers={preset.papers} rule={v} patch={patch} />
          {(invalid || error) && <NoticeBox type="warn">{invalid || error}</NoticeBox>}
        </div>
        <PreviewPanel kind={type} rule={v} preview={next} />
      </div>
    </Modal>
  )
}
