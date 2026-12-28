import { useMemo, useState } from 'react'
import { UserPlus, RefreshCw, ArrowRight } from 'lucide-react'
import { Labeled, Modal, NoticeBox, errorText, useDesk, useDirty } from '../ui/common'
import { selectionIds, sourceChanges, sourcePool, type Candidate } from './link'
import { type Round, type Selection, entryState, selectionSchema } from './model'
import { batchSize, Find, Pager, type SaveRound } from './parts'
import { reconcile, amendDefinition } from './actions'
import { fixedRound, invitationId } from '../data/follow'

const numeric = (s: string) =>
  s.trim() !== '' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s.trim()) ? Number(s) : undefined
const groupKey = (label: string, value: string) => JSON.stringify([label, value])

export type Intake = { rule: Selection; picked: Set<string> }
export function startingIntake(pool: Candidate[], invite?: string): Intake {
  const rule: Selection = invite ? { kind: 'invite', inviteId: invite } : { kind: 'all' }
  return { rule, picked: new Set(selectionIds(pool, rule)) }
}

export function Entrants({
  pool,
  value,
  onChange,
  sourceId,
  existing,
}: {
  pool: Candidate[]
  value: Intake
  onChange: (intake: Intake) => void
  sourceId?: string
  existing?: Round
}) {
  const { project } = useDesk()
  const [search, query] = useState('')
  const [scope, show] = useState<'all' | 'picked' | 'eligible' | 'changed' | 'available'>('all')
  const [group, filter] = useState('')
  const [page, setPage] = useState(0)
  const [cut, threshold] = useState(String(value.rule.cut ?? ''))
  const { rule, picked } = value
  const old = useMemo(() => new Map((existing?.entries ?? []).map((e) => [e.scriptId, e])), [existing])
  const inviteRules = fixedRound
    ? project.preset.rounds.filter((r) => r.id === invitationId || existing?.selection.inviteId === r.id)
    : project.preset.rounds
  const eligible = useMemo(() => new Set(selectionIds(pool, rule)), [pool, rule])
  const changes = useMemo(() => existing && sourceChanges(existing, pool), [existing, pool])
  const previous = useMemo(() => new Set(existing?.eligibleIds), [existing])
  const groups = useMemo(() => {
    const result = new Map<string, string>()
    for (const c of pool)
      for (const g of c.groups) result.set(groupKey(g.label, g.value), g.label + ' · ' + g.value)
    return [...result].sort((a, b) => a[1].localeCompare(b[1], 'en-GB', { numeric: true }))
  }, [pool])
  const filtered = useMemo(() => {
    const key = search.trim().toLowerCase()
    return pool.filter((c) => {
      const id = c.scriptId
      if (scope === 'picked' && !picked.has(id)) return false
      if (scope === 'eligible' && !eligible.has(id)) return false
      if (scope === 'available' && old.has(id)) return false
      if (scope === 'changed' && !changes?.changed.has(id) && previous.has(id) === eligible.has(id))
        return false
      if (group && !c.groups.some((g) => groupKey(g.label, g.value) === group)) return false
      return (
        !key ||
        [c.name, c.code, c.paper, c.scriptId, ...c.groups.map((g) => g.value)].some((s) =>
          s.toLowerCase().includes(key)
        )
      )
    })
  }, [pool, search, scope, picked, eligible, group, changes, old, previous])
  const safePage = Math.min(page, Math.max(0, Math.ceil(filtered.length / batchSize) - 1))
  function apply(s: Selection) {
    setPage(0)
    const matches = selectionIds(pool, s).filter((id) => !old.has(id))
    onChange({ rule: s, picked: existing ? new Set() : new Set(matches) })
  }
  function chooseKind(kind: Selection['kind']) {
    const chosen: Selection = { kind, paperId: rule.paperId }
    if (kind === 'rank' || kind === 'minimum') {
      chosen.cut = kind === 'rank' ? 10 : 0
      threshold(String(chosen.cut))
    }
    if (kind === 'invite') chosen.inviteId = inviteRules[0]?.id
    apply(chosen)
  }
  function toggle(items: Candidate[], take: boolean) {
    const next = new Set(picked)
    for (const c of items) {
      if (old.has(c.scriptId)) continue
      if (take) next.add(c.scriptId)
      else next.delete(c.scriptId)
    }
    onChange({ rule, picked: next })
  }
  const hasAvailable = filtered.some((c) => !old.has(c.scriptId))
  const missingRule = rule.kind === 'invite' && !inviteRules.some((r) => r.id === rule.inviteId)
  return (
    <div className="stack tight">
      <div className="follow-controls">
        <Labeled label="Entry rule">
          <select
            className="input"
            value={rule.kind}
            onChange={(e) => chooseKind(e.target.value as Selection['kind'])}
          >
            <option value="all">All ranked candidates</option>
            {!sourceId && (
              <option value="invite" disabled={!inviteRules.length}>
                Awarded an invitation
              </option>
            )}
            {(!fixedRound || existing?.selection.kind === 'rank') && (
              <option value="rank">Top ranks including ties</option>
            )}
            {(!fixedRound || existing?.selection.kind === 'minimum') && (
              <option value="minimum">Minimum score</option>
            )}
            <option value="manual">Pick individually</option>
          </select>
        </Labeled>
        {rule.kind === 'invite' && (
          <Labeled label="Invitation">
            <select
              className="input"
              value={rule.inviteId ?? ''}
              onChange={(e) => apply({ ...rule, inviteId: e.target.value })}
            >
              {missingRule && <option value={rule.inviteId}>Removed invitation</option>}
              {inviteRules.map((rule) => (
                <option value={rule.id} key={rule.id}>
                  {rule.label}
                </option>
              ))}
            </select>
          </Labeled>
        )}
        {(rule.kind === 'rank' || rule.kind === 'minimum') && (
          <Labeled label={rule.kind === 'rank' ? 'Last rank included' : 'Minimum score'}>
            <input
              className="input"
              inputMode="decimal"
              value={cut}
              onChange={(e) => {
                threshold(e.target.value)
                apply({ ...rule, cut: numeric(e.target.value) })
              }}
            />
          </Labeled>
        )}
        {!sourceId && project.preset.papers.length > 1 && (
          <Labeled label="Opening paper">
            <select
              className="input"
              value={rule.paperId ?? ''}
              onChange={(e) => apply({ ...rule, paperId: e.target.value || undefined })}
            >
              <option value="">All papers</option>
              {rule.paperId && !project.preset.papers.some((p) => p.id === rule.paperId) && (
                <option value={rule.paperId}>Removed paper</option>
              )}
              {project.preset.papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.code}
                </option>
              ))}
            </select>
          </Labeled>
        )}
      </div>
      {missingRule && (
        <NoticeBox type="warn">
          The invitation has been removed. Choose a current rule, or pick individually to keep the register
          without a rule.
        </NoticeBox>
      )}
      <small>
        {!sourceId && rule.kind === 'rank' ? 'Opening ranks apply per paper. ' : ''}
        {existing
          ? 'Existing entrants keep their numbers and marks. Withdraw candidates on the marksheet. Choose any additions below.'
          : 'Changing the entry rule resets the selection. Adjust individual candidates below.'}
      </small>
      <div className="row wrap gap8">
        <Find
          value={search}
          onChange={(s) => {
            query(s)
            setPage(0)
          }}
          label="Search names, numbers or groups"
        />
        {!!groups.length && (
          <select
            className="input compact"
            aria-label="Group filter"
            value={group}
            onChange={(e) => {
              filter(e.target.value)
              setPage(0)
            }}
          >
            <option value="">All groups</option>
            {groups.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        )}
        <select
          className="input compact"
          value={scope}
          aria-label="Entrant list"
          onChange={(e) => {
            show(e.target.value as typeof scope)
            setPage(0)
          }}
        >
          <option value="all">All candidates</option>
          <option value="eligible">Meets rule ({eligible.size})</option>
          <option value="picked">
            {existing ? 'Being added' : 'Selected'} ({picked.size})
          </option>
          {existing && <option value="available">Available to add</option>}
          {existing && <option value="changed">Changed</option>}
        </select>
      </div>
      <div className="split wrap">
        <div className="actions">
          <button className="link" disabled={!hasAvailable} onClick={() => toggle(filtered, true)}>
            Select filtered ({filtered.filter((c) => !old.has(c.scriptId)).length})
          </button>
          <button className="bare" disabled={!hasAvailable} onClick={() => toggle(filtered, false)}>
            Clear filtered
          </button>
        </div>
        <strong className="accent">
          {picked.size} {existing ? 'to add' : 'selected'}
          {existing ? ' · ' + old.size + ' on register' : ''}
        </strong>
      </div>
      <div className="follow-scroll follow-small">
        <table className="follow-table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Source</th>
              <th>Score</th>
              <th>Rank</th>
              <th>Entry rule</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(safePage * batchSize, (safePage + 1) * batchSize).map((c) => {
              const id = c.scriptId,
                e = old.get(id)
              const changed = e && changes?.changed.has(id)
              return (
                <tr key={id} className={changed ? 'follow-changed' : ''}>
                  <td>
                    <label className="check">
                      <input
                        type="checkbox"
                        aria-label={'Include ' + c.name + ' · ' + (c.code || c.scriptId)}
                        checked={!!e || picked.has(id)}
                        disabled={!!e}
                        onChange={(ev) => toggle([c], ev.target.checked)}
                      />
                      <span>
                        {changed && e.name !== c.name && (
                          <>
                            <s>{e.name}</s> →{' '}
                          </>
                        )}
                        <strong>{c.name}</strong>
                        <small className="follow-sub">
                          {e
                            ? '№ ' + e.code + ' · ' + entryState(e)
                            : c.groups.map((g) => g.value).join(' · ')}
                        </small>
                      </span>
                    </label>
                  </td>
                  <td>
                    {c.paper}
                    <small className="follow-sub">
                      {changed && e.source.code !== c.code && (
                        <>
                          <s>{e.source.code || 'No code'}</s> →{' '}
                        </>
                      )}
                      {c.code ? 'Code ' + c.code : 'Script ' + id.slice(0, 8)}
                    </small>
                  </td>
                  <td>
                    {changed && (e.source.score !== c.score || e.source.maximum !== c.maximum) && (
                      <>
                        <s>
                          {e.source.score}/{e.source.maximum}
                        </s>{' '}
                        →{' '}
                      </>
                    )}
                    {c.score}/{c.maximum}
                  </td>
                  <td>
                    {changed && (e.source.rank !== c.rank || e.source.size !== c.size) && (
                      <>
                        <s>
                          {e.source.rank}/{e.source.size}
                        </s>{' '}
                        →{' '}
                      </>
                    )}
                    {c.rank}/{c.size}
                  </td>
                  <td>
                    {rule.kind === 'manual'
                      ? 'Manual'
                      : eligible.has(id)
                        ? existing && !previous.has(id)
                          ? 'Newly eligible'
                          : 'Meets rule'
                        : existing && previous.has(id)
                          ? 'No longer eligible'
                          : 'Outside rule'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!filtered.length && <p className="follow-empty">No candidates match this view.</p>}
      </div>
      <Pager page={safePage} set={setPage} count={filtered.length} />
    </div>
  )
}

export function Reconcile({ round, save, close }: { round: Round; save: SaveRound; close: () => void }) {
  const { project, results } = useDesk()
  const rounds = project.progression?.rounds
  const pool = useMemo(
    () => sourcePool(round.sourceId, rounds ?? [], results),
    [round.sourceId, rounds, results]
  )
  const diff = useMemo(() => sourceChanges(round, pool), [round, pool])
  const [draft, edit] = useState<Intake>({ rule: round.selection, picked: new Set() })
  const [acknowledged, ack] = useState(false)
  const [date, setDate] = useState(round.date)
  const [error, report] = useState('')
  const tied =
    draft.rule.kind === 'invite' && !project.preset.rounds.some((r) => r.id === draft.rule.inviteId)
  const changedRule = JSON.stringify(draft.rule) !== JSON.stringify(round.selection)
  const requiresCheck = !!(diff.relabelled.size || diff.removed.length || diff.added.length || changedRule)
  const changeDate = !!fixedRound && date !== round.date
  const changeRegister = !!draft.picked.size || changedRule || diff.stale
  const modified = !!draft.picked.size || changedRule || changeDate
  useDirty(modified)
  const [discard, ask] = useState(false)
  function cancel() {
    if (modified) ask(true)
    else close()
  }
  function commit() {
    try {
      const next = changeRegister ? reconcile(round, pool, draft.picked, draft.rule) : round
      save(changeDate ? amendDefinition(next, { ...next, date }) : next)
      close()
    } catch (err) {
      report(errorText(err))
    }
  }
  return (
    <Modal
      title="Review register"
      onClose={cancel}
      width={880}
      actions={
        <>
          <button className="btn" onClick={cancel}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={commit}
            disabled={
              !!diff.missing.size ||
              (!diff.stale && !modified) ||
              !selectionSchema.safeParse(draft.rule).success ||
              tied ||
              (requiresCheck && !acknowledged)
            }
          >
            {draft.picked.size ? <UserPlus /> : <RefreshCw />}Update register
            {draft.picked.size ? ' (+' + draft.picked.size + ')' : ''}
          </button>
        </>
      }
    >
      <div className="stack">
        {fixedRound && (
          <Labeled label={fixedRound.title + ' date (optional)'}>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Labeled>
        )}
        {diff.stale && (
          <NoticeBox type="warn">
            {diff.changed.size} source rows changed · {diff.added.length} newly eligible ·{' '}
            {diff.removed.length} no longer eligible
            {!!diff.missing.size && (
              <p>
                Missing from source ·{' '}
                {round.entries
                  .filter((e) => diff.missing.has(e.scriptId))
                  .slice(0, 10)
                  .map((e) => '№ ' + e.code + ' ' + e.name)
                  .join(', ')}
                {diff.missing.size > 10 ? '…' : ''}. Restore those original results or mark these entries
                withdrawn before updating.
              </p>
            )}
          </NoticeBox>
        )}
        <Entrants
          pool={pool}
          value={draft}
          onChange={(v) => {
            edit(v)
            ack(false)
          }}
          existing={round}
          sourceId={round.sourceId}
        />
        {requiresCheck && (
          <label className="check">
            <input type="checkbox" checked={acknowledged} onChange={(e) => ack(e.target.checked)} />I have
            checked the identities and eligibility changes. Retain recorded marks against the same original
            scripts.
          </label>
        )}
        {!!error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        {discard && <Discard onKeep={() => ask(false)} onDiscard={close} />}
      </div>
    </Modal>
  )
}

export function Discard({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return (
    <Modal
      title="Discard unsaved changes?"
      width={450}
      onClose={onKeep}
      actions={
        <>
          <button className="btn primary" onClick={onKeep}>
            Keep editing
          </button>
          <button className="btn danger" onClick={onDiscard}>
            Discard changes <ArrowRight />
          </button>
        </>
      }
    >
      <p>Your saved register and marks will stay as they were.</p>
    </Modal>
  )
}
