import { useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { describeRule, numberText } from '../core/scoring'
import type { Rule, Result } from '../core/types'
import { Modal, NoticeBox, SearchBox, useDesk } from '../ui/common'
import { assess, hasRule, reason, type RuleKind } from './policy'
import { tiers, type Preview, type PreviewRow } from './boundaryMath'

export function TierBar({ rules, rows }: { rules: Rule[]; rows: Result[] }) {
  const groups = tiers(rules, rows).filter((x) => x.count)
  if (!rows.length) return null
  return (
    <div className="am-aw-distribution">
      <div className="am-aw-strip" aria-hidden="true">
        {groups.map((t) => (
          <span
            key={t.id}
            style={{ flex: t.count, backgroundColor: t.color }}
            title={t.label + ' · ' + t.count}
          />
        ))}
      </div>
      <div className="am-aw-legend">
        {groups.map((t) => (
          <span key={t.id}>
            <span className="rule-dot" style={{ backgroundColor: t.color }} />
            {t.label} <b>{t.count}</b>
          </span>
        ))}
      </div>
    </div>
  )
}
export function Pager({
  page,
  change,
  size,
  n,
}: {
  page: number
  change: (number: number) => void
  size: number
  n: number
}) {
  if (n <= size) return null
  const pages = Math.ceil(n / size)
  return (
    <div className="am-aw-pager">
      <button
        className="icon-btn"
        disabled={page === 0}
        aria-label="Previous recipients"
        onClick={() => change(page - 1)}
      >
        <ChevronLeft />
      </button>
      <small>
        Page {page + 1} of {pages}
      </small>
      <button
        className="icon-btn"
        disabled={page >= pages - 1}
        aria-label="Next recipients"
        onClick={() => change(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  )
}
type Show = 'changes' | 'recipients' | 'ties' | 'missing' | 'all'
function include(row: PreviewRow, what: Show) {
  switch (what) {
    case 'changes':
      return row.changed
    case 'recipients':
      return row.receives
    case 'ties':
      return row.evaluation.crossing
    case 'missing':
      return 'blocked' in row.evaluation && row.evaluation.missing
    case 'all':
      return true
  }
}
function assignment(r: Result, rule: Rule, kind: RuleKind) {
  return kind === 'awards'
    ? r.certificate
      ? r.certificate.label || 'New award'
      : 'No certificate'
    : hasRule(r, rule, kind)
      ? 'Invited'
      : 'No invitation'
}
export function ImpactList({ kind, rule, preview }: { kind: RuleKind; rule: Rule; preview: Preview }) {
  const [selected, set] = useState<Show>()
  const [index, select] = useState(0)
  const [term, find] = useState('')
  const what =
    selected ??
    (preview.held ? 'ties' : preview.changed ? 'changes' : preview.receives ? 'recipients' : 'all')
  const query = term.trim().toLowerCase()
  const rows = preview.rows.filter(
    (r) =>
      include(r, what) &&
      (!query ||
        (r.before.student + ' ' + r.before.script.studentCode + ' ' + r.before.paper.code)
          .toLowerCase()
          .includes(query))
  )
  const count = 16
  const page = Math.min(index, Math.max(0, Math.ceil(rows.length / count) - 1))
  return (
    <>
      <div className="am-aw-view">
        <select
          className="input"
          aria-label="Preview group"
          value={what}
          onChange={(e) => {
            set(e.target.value as Show)
            select(0)
          }}
        >
          <option value="changes">Changes ({preview.changed})</option>
          <option value="recipients">Recipients ({preview.receives})</option>
          <option value="ties">Boundary ties ({preview.crossing})</option>
          <option value="missing">Missing fields ({preview.missing})</option>
          <option value="all">All scored ({preview.rows.length})</option>
        </select>
        <SearchBox
          placeholder="Name, code or paper"
          value={term}
          onChange={(v) => {
            find(v)
            select(0)
          }}
        />
      </div>
      <div className="am-aw-people" tabIndex={0} aria-label="Preview recipients">
        {!rows.length && <small>{query ? 'No matching pupils.' : 'No pupils in this group.'}</small>}
        {rows
          .slice(page * count, (page + 1) * count)
          .map(({ before, after, evaluation, changed, receives, higher }) => (
            <div key={before.script.id}>
              <div className="split gap8">
                <b>{before.student}</b>
                <small>
                  {before.paper.code} · {numberText(before.score)} pts
                </small>
              </div>
              <div className="row gap8 wrap">
                {changed && (
                  <>
                    <span>{assignment(before, rule, kind)}</span>
                    <ArrowRight size={13} aria-label="becomes" />
                  </>
                )}
                <strong className={receives ? 'accent' : ''}>{assignment(after, rule, kind)}</strong>
                {evaluation.review && !higher && <span className="pill pending">Review</span>}
              </div>
              <small>
                {reason(evaluation, rule)}{' '}
                {higher && evaluation.matches ? 'A higher priority certificate takes precedence.' : ''}
              </small>
            </div>
          ))}
      </div>
      <Pager page={page} change={select} size={count} n={rows.length} />
    </>
  )
}
export function PreviewPanel({ preview, kind, rule }: { preview: Preview; kind: RuleKind; rule: Rule }) {
  const cert = kind === 'awards'
  return (
    <aside className="am-aw-live">
      <div className="split wrap">
        <h3>Live preview</h3>
        <small>All scored papers</small>
      </div>
      {!preview.rows.length ? (
        <p>Recipients and boundary ties will appear here as scripts are marked.</p>
      ) : (
        <>
          <div className="am-aw-counts" aria-live="polite" aria-atomic="true">
            <div>
              <b>{preview.receives}</b>
              <small>{cert ? 'Recipients' : 'Invitations'}</small>
            </div>
            <div>
              <b>+{preview.gained}</b>
              <small>Gaining</small>
            </div>
            <div>
              <b>−{preview.lost}</b>
              <small>Losing</small>
            </div>
          </div>
          {cert && <TierBar rules={preview.list} rows={preview.fresh} />}
          {preview.held > 0 && (
            <NoticeBox type="warn">
              Check {preview.held} pupils in boundary ties. Results stay provisional until you resolve them.
            </NoticeBox>
          )}
          {preview.crossing > 0 && !preview.held && (
            <small>
              {preview.crossing} pupils in ties across these limits. Check Boundary ties below for the effect
              of your policy.
            </small>
          )}
          {preview.missing > 0 && (
            <small>{preview.missing} excluded by missing or invalid group information.</small>
          )}
          {preview.higher > 0 && (
            <small>{preview.higher} qualify but receive a higher priority certificate.</small>
          )}
          <ImpactList preview={preview} kind={kind} rule={rule} />
        </>
      )}
    </aside>
  )
}

export function Explanation({ id, close }: { id: string; close: () => void }) {
  const { project, results } = useDesk()
  const row = results.find((r) => r.script.id === id)
  const details = useMemo(() => {
    if (!row) return []
    const rows = results.filter((r) => r.paper.id === row.paper.id)
    return (['awards', 'rounds'] as const).map((kind) => ({
      kind,
      list: project.preset[kind].map((rule) => {
        const assessment = assess(rule, rows).get(id)!
        const selected = hasRule(row, rule, kind)
        return { rule, assessment, selected }
      }),
    }))
  }, [id, project.preset, row, results])
  return (
    <Modal
      title="How awards were decided"
      onClose={close}
      width={690}
      actions={
        <button className="btn" onClick={close}>
          Done
        </button>
      }
    >
      {!row ? (
        <p>This script is no longer included in the results.</p>
      ) : (
        <div className="stack am-aw-reason">
          <div className="stack tight">
            <h3>
              {row.student}
              {row.script.studentCode ? ' · ' + row.script.studentCode : ''}
            </h3>
            <p>
              {row.paper.code} · {numberText(row.score)} points · rank {row.rank} of {row.size} · percentile{' '}
              {numberText(row.percentile)}
            </p>
            {row.tieNotes?.map((note, i) => (
              <small key={i}>{note}</small>
            ))}
            <div className="row gap8">
              <Info size={14} />
              <small>Each group has its own places. The paper rank stays the same.</small>
            </div>
          </div>
          {details.map(({ kind, list }) => (
            <section key={kind} className="stack tight">
              <h3>
                {kind === 'awards' ? 'Certificates · first match wins' : 'Invitations · every match applies'}
              </h3>
              {!list.length && <small>No rules set.</small>}
              {list.map(({ rule, assessment: a, selected }) => (
                <div className="am-aw-explained" key={rule.id}>
                  <div className="split wrap">
                    <strong>
                      <span className="rule-dot" style={{ backgroundColor: rule.color }} /> {rule.label}
                    </strong>
                    <span className={'pill ' + (selected ? 'reviewed' : 'neutral')}>
                      {selected ? 'Assigned' : a.matches ? 'Higher rule won' : 'Outside rule'}
                    </span>
                  </div>
                  <small>{describeRule(rule)}</small>
                  <p>{reason(a, rule)}</p>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </Modal>
  )
}
