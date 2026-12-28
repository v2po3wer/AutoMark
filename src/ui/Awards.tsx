import { ProofreadNames } from '../names/ProofreadNames'
import { CountNotice } from '../workspace/ScriptCounts'
import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Award,
  CheckCheck,
  ChevronRight,
  Download,
  Edit3,
  Flag,
  Plus,
  Trash2,
} from 'lucide-react'
import type { Preset, Result, Rule, TieBreak } from '../core/types'
import { countedDuplicate } from '../core/integrity'
import { checkPreset } from '../core/archive'
import { describeRule, numberText } from '../core/scoring'
import { filename, resultsCSV, rosterCSV } from '../core/io'
import { fixedRound, invitationId } from '../data/follow'
import { addLabel, suggestedRule, followRows } from '../awards/invitation'
import {
  Header,
  Labeled,
  Modal,
  NoticeBox,
  Numeric,
  PaperTabs,
  SearchBox,
  Tabs,
  errorText,
  useDesk,
} from './common'
import { heldRules, type RuleKind } from '../awards/policy'
import { RuleEditor } from '../awards/RuleEditor'
import { Boundaries } from '../awards/Boundaries'
import { removalEffect, unavailableRules } from '../awards/boundaryMath'
import { Explanation, Pager, TierBar } from '../awards/AwardPreview'
import { verificationAdvice } from '../verification/advice'
import './awards.css'

const choices = [
  ['assign', 'Assignments'],
  ['rules', 'Rules'],
  ['limits', 'Boundaries'],
  ['ties', 'Tiebreaks'],
  ['proof', 'Proofread names'],
] as const
const kinds: Record<TieBreak['kind'], string> = {
  last: 'Most correct in the last N questions',
  highest: 'Highest numbered question solved',
  rarest: 'Hardest solved by cohort success rate',
  range: 'Most correct in a question range',
  order: 'Solve specified questions in order',
  rangeMarks: 'Most marks in a question range',
  correct: 'Most correct overall',
  errors: 'Fewest wrong answers',
  countback: 'Compare marks from last to first',
}
function reorder<T>(items: T[], i: number, by: number) {
  const copy = [...items]
  copy.splice(i + by, 0, copy.splice(i, 1)[0])
  return copy
}
function Movers({
  i,
  count,
  move,
  remove,
}: {
  i: number
  count: number
  move: (by: number) => void
  remove: () => void
}) {
  return (
    <div className="row gap4">
      <button
        className="icon-btn"
        title="Move up"
        aria-label="Move up"
        disabled={!i}
        onClick={() => move(-1)}
      >
        <ArrowUp />
      </button>
      <button
        className="icon-btn"
        title="Move down"
        aria-label="Move down"
        disabled={i === count - 1}
        onClick={() => move(1)}
      >
        <ArrowDown />
      </button>
      <button className="icon-btn delete" title="Remove" aria-label="Remove" onClick={remove}>
        <Trash2 />
      </button>
    </div>
  )
}
type Kind = 'awards' | 'rounds'
function RuleCard({ type, apply }: { type: Kind; apply: (patch: Partial<Preset>) => void }) {
  const { project, results } = useDesk()
  const rules = project.preset[type],
    cert = type === 'awards'
  const label = addLabel(type, rules)
  const [editing, edit] = useState<Rule>(),
    [deleting, remove] = useState<Rule>()
  const effect = useMemo(
    () => (deleting ? removalEffect(project.preset, results, type, deleting) : null),
    [deleting, project.preset, results, type]
  )
  const affectedRounds =
    !cert && deleting
      ? project.progression?.rounds.filter(
          (r) => r.selection.kind === 'invite' && r.selection.inviteId === deleting.id
        )
      : undefined
  return (
    <div className="card">
      <div className="card-top wrap">
        <div>
          <h2>{cert ? 'Certificate rules' : 'Follow-on rounds'}</h2>
          <p>
            {cert
              ? 'The first matching rule wins. Use the arrows to change priority.'
              : fixedRound
                ? fixedRound.title + ' is the only follow-on round. You can adjust its qualification rule.'
                : 'Each qualifying pupil receives every matching invitation.'}
          </p>
        </div>
        {label && (
          <button className="btn small" onClick={() => edit(suggestedRule(type))}>
            <Plus /> {label}
          </button>
        )}
      </div>
      {!!rules.length ? (
        rules.map((r, i) => {
          const count = results.filter((s) =>
            cert ? s.certificate?.id === r.id : s.invites.some((t) => t.id === r.id)
          ).length
          return (
            <div className="rule-row" key={r.id}>
              <span className="rule-idx">{i + 1}</span>
              <span className="rule-dot" style={{ background: r.color }} />
              <button className="grow" onClick={() => edit(r)}>
                <b>{r.label}</b>
                <small>
                  {describeRule(r)} ·{' '}
                  {r.paperIds.length
                    ? project.preset.papers
                        .filter((p) => r.paperIds.includes(p.id))
                        .map((p) => p.code)
                        .join(', ')
                    : 'All papers'}
                </small>
              </button>
              <span className="pill neutral">
                {count} {count === 1 ? 'pupil' : 'pupils'}
              </span>
              <button className="btn small" onClick={() => edit(r)}>
                <Edit3 /> Edit
              </button>
              {(!fixedRound || cert || r.id !== invitationId) && (
                <Movers
                  count={rules.length}
                  i={i}
                  move={(by) => apply({ [type]: reorder(rules, i, by) })}
                  remove={() => remove(r)}
                />
              )}
            </div>
          )
        })
      ) : (
        <div className="padded muted">
          No rules yet. Add one to assign {cert ? 'certificates' : 'invitations'} automatically.
        </div>
      )}
      {editing && (
        <RuleEditor
          value={editing}
          type={type}
          close={() => edit(undefined)}
          apply={(list) => {
            apply({ [type]: list })
            edit(undefined)
          }}
        />
      )}
      {deleting && (
        <Modal
          title={'Remove ' + deleting.label + '?'}
          onClose={() => remove(undefined)}
          actions={
            <>
              <button className="btn" onClick={() => remove(undefined)}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  apply({ [type]: rules.filter((r) => r.id !== deleting.id) })
                  remove(undefined)
                }}
              >
                Remove rule
              </button>
            </>
          }
        >
          <div className="stack tight">
            {effect && (
              <p>
                {effect.count} {effect.count === 1 ? 'recipient' : 'recipients'} currently{' '}
                {effect.count === 1 ? 'has' : 'have'} this {cert ? 'certificate' : 'invitation'}.
                {cert && effect.count > 0
                  ? ' After removal, ' +
                    effect.replaced +
                    ' would receive another certificate and ' +
                    effect.unawarded +
                    ' would have none.'
                  : ''}
              </p>
            )}
            {!!affectedRounds?.length && (
              <NoticeBox type="warn">
                {affectedRounds.map((r) => r.title).join(', ')} will keep existing entrants and marks. Choose
                a new invitation before refreshing entrants.
              </NoticeBox>
            )}
            <small>Assignments are recalculated immediately. Previously exported copies are unchanged.</small>
          </div>
        </Modal>
      )}
    </div>
  )
}
function TieRules({ apply }: { apply: (patch: Partial<Preset>) => void }) {
  const { project: p, results } = useDesk()
  const rules = p.preset.tieBreaks || []
  const shared = p.preset.ties === 'share'
  const [filter, select] = useState('')
  const [ordering, setOrdering] = useState<{ index: number; input: string }>()
  const priority = (ordering?.input || '')
    .trim()
    .split(/[,;\s]+/)
    .filter(Boolean)
    .map(Number)
  const orderValid =
    priority.length > 0 &&
    priority.every((q) => Number.isInteger(q) && q >= 1 && q <= 100) &&
    new Set(priority).size === priority.length
  function enterOrder(i: number) {
    const rule = rules[i]
    const len = Math.max(
      ...p.preset.papers
        .filter((paper) => !rule.paperId || paper.id === rule.paperId)
        .map((paper) => paper.questions.length)
    )
    const initial = rule.order || Array.from({ length: Math.min(len, 5) }, (_, n) => len - n)
    setOrdering({ index: i, input: initial.join(', ') })
  }
  const lastFive: TieBreak = { kind: 'last', from: 1, to: 5 }
  const tied = useMemo(() => {
    const groups = new Map<string, Result[]>()
    for (const row of results) {
      if (filter && row.paper.id !== filter) continue
      const k = row.paper.id + '|' + row.score
      const arr = groups.get(k) || []
      arr.push(row)
      groups.set(k, arr)
    }
    return [...groups.values()].filter((a) => a.length > 1)
  }, [filter, results])
  const change = (next: TieBreak[]) =>
    apply({ tieBreaks: next, ties: !next.length ? 'share' : shared ? 'all' : p.preset.ties })
  const edit = (i: number, patch: Partial<TieBreak>) =>
    change(rules.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  return (
    <div className="stack">
      <div className="card padded stack">
        <div className="split wrap">
          <div>
            <h2>Equal scores</h2>
            <p>Set the comparison order within each paper. Remaining ties share their rank.</p>
          </div>
          <select
            className="input compact"
            aria-label="Tiebreak scope"
            value={p.preset.ties}
            onChange={(e) => {
              const ties = e.target.value as Preset['ties']
              apply({ ties, tieBreaks: ties !== 'share' && !rules.length ? [lastFive] : rules })
            }}
          >
            <option value="share">Share all ranks</option>
            <option value="first">Break first-place ties only</option>
            <option value="all">Break all ties</option>
          </select>
        </div>
        <div className="row gap8 wrap">
          <button className="btn small" onClick={() => apply({ ties: 'all', tieBreaks: [lastFive] })}>
            Final five correct
          </button>
          <button
            className="btn small"
            onClick={() => apply({ ties: 'all', tieBreaks: [{ kind: 'highest', from: 1, to: 5 }] })}
          >
            Highest question solved
          </button>
        </div>
        {shared ? (
          <NoticeBox>
            Equal totals share a rank, for example 1, 2, 2, 4. A tie can increase the number qualifying at a
            boundary.
          </NoticeBox>
        ) : (
          <>
            <div className="tie-rules">
              {rules.map((r, i) => (
                <div className="tie-row" key={i}>
                  <span className="rule-idx">{i + 1}</span>
                  <select
                    className="input grow"
                    aria-label={'Tiebreak ' + (i + 1)}
                    value={r.kind}
                    onChange={(e) =>
                      e.target.value === 'order'
                        ? enterOrder(i)
                        : edit(i, { kind: e.target.value as TieBreak['kind'] })
                    }
                  >
                    {Object.entries(kinds).map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {r.kind === 'order' && (
                    <button
                      className="btn small order-edit"
                      title={r.order?.join(', ')}
                      onClick={() => enterOrder(i)}
                    >
                      <span className="truncate">{r.order?.map((n) => 'Q' + n).join(' → ')}</span>
                      <Edit3 />
                    </button>
                  )}
                  {(r.kind === 'range' || r.kind === 'rangeMarks') && (
                    <>
                      <Numeric
                        aria-label="First question"
                        value={r.from}
                        min={1}
                        max={r.to}
                        step={1}
                        onNumber={(from) => edit(i, { from })}
                      />
                      <span>to</span>
                    </>
                  )}
                  {(r.kind === 'range' || r.kind === 'rangeMarks' || r.kind === 'last') && (
                    <Numeric
                      aria-label={r.kind !== 'last' ? 'Last question' : 'Number of questions'}
                      value={r.to}
                      min={r.kind === 'last' ? 1 : r.from}
                      max={100}
                      step={1}
                      onNumber={(to) => edit(i, { to })}
                    />
                  )}
                  {p.preset.papers.length > 1 && (
                    <select
                      aria-label={'Papers for tiebreak ' + (i + 1)}
                      className="input compact tie-paper"
                      value={r.paperId || ''}
                      onChange={(e) => edit(i, { paperId: e.target.value || undefined })}
                    >
                      <option value="">All papers</option>
                      {p.preset.papers.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.code}
                        </option>
                      ))}
                    </select>
                  )}
                  <Movers
                    count={rules.length}
                    i={i}
                    move={(by) => change(reorder(rules, i, by))}
                    remove={() => change(rules.filter((_, k) => k !== i))}
                  />
                </div>
              ))}
            </div>
            <div className="split wrap">
              <small>
                Rules run from top to bottom. A range outside a shorter paper counts only existing questions.
              </small>
              <button
                className="btn small"
                disabled={rules.length >= 20}
                onClick={() => change([...rules, { kind: 'correct', from: 1, to: 5 }])}
              >
                <Plus /> Add tiebreak
              </button>
            </div>
            {ordering && (
              <Modal
                title="Question priority"
                onClose={() => setOrdering(undefined)}
                actions={
                  <>
                    <button className="btn" onClick={() => setOrdering(undefined)}>
                      Cancel
                    </button>
                    <button
                      className="btn primary"
                      disabled={!orderValid}
                      onClick={() => {
                        edit(ordering.index, { kind: 'order', order: priority })
                        setOrdering(undefined)
                      }}
                    >
                      Use order
                    </button>
                  </>
                }
              >
                <div className="stack">
                  <p>
                    Enter the hardest question first. The first question on which one tied pupil is correct
                    and another is not decides their order. Dropped, credited and out-of-range questions are
                    skipped.
                  </p>
                  <Labeled
                    label="Question numbers in priority order"
                    hint="Separate numbers with spaces or commas. Use each number only once."
                  >
                    <textarea
                      autoFocus
                      className="input"
                      rows={3}
                      value={ordering.input}
                      maxLength={520}
                      onChange={(e) => setOrdering({ ...ordering, input: e.target.value })}
                    />
                  </Labeled>
                  {!orderValid && (
                    <small className="error">Enter distinct whole numbers from 1 to 100.</small>
                  )}
                </div>
              </Modal>
            )}
            {rules.some((r) => r.kind === 'rarest') && (
              <small>
                Hardest by success rate compares the fewest pupils who solved any question a tied pupil got
                right. Solving none comes last. The calculation includes all currently scored scripts for the
                paper.
              </small>
            )}
          </>
        )}
      </div>
      <div className="card">
        <div className="card-top wrap">
          <h2>Tied scores</h2>
          <PaperTabs papers={p.preset.papers} value={filter} onChange={select} />
        </div>
        {!tied.length ? (
          <div className="padded muted">No tied scores here.</div>
        ) : (
          <div className="table-wrap">
            <table className="table tie-preview">
              <thead>
                <tr>
                  <th>Paper</th>
                  <th>Pupil</th>
                  <th>Score</th>
                  <th>Rank</th>
                  <th>Comparison in order</th>
                </tr>
              </thead>
              {tied.map((group) => (
                <tbody key={group[0].script.id}>
                  {group.map((row, i) => {
                    const other = group[i - 1] || group[i + 1]
                    const first = row.tieNotes?.findIndex((note, j) => note !== other?.tieNotes?.[j]) ?? -1
                    return (
                      <tr key={row.script.id}>
                        <td>{row.paper.code}</td>
                        <td>{row.student}</td>
                        <td>{row.score}</td>
                        <td>
                          <b>#{row.rank}</b>
                        </td>
                        <td>
                          {row.tieNotes?.length
                            ? row.tieNotes.map((n, j) => (
                                <div key={j} className={j === first ? 'decisive' : ''}>
                                  {n}
                                  {j === first ? ' · Deciding rule' : ''}
                                </div>
                              ))
                            : 'Shared rank'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
function Assignments({ editRules }: { editRules: () => void }) {
  const { project: p, results, go, run, save } = useDesk()
  const [paper, only] = useState(''),
    [rule, match] = useState(''),
    [search, query] = useState('')
  const [explain, why] = useState('')
  const [index, setPage] = useState(0)
  const preset = p.preset
  const tracked = !!fixedRound && !!p.progression?.rounds.length
  const rows = results.filter((r) => !paper || r.paper.id === paper)
  const subset = (r: Result) =>
    !rule ||
    (rule === '$none' ? !r.certificate : r.certificate?.id === rule || r.invites.some((x) => x.id === rule))
  const visible = rows.filter(
    (r) =>
      subset(r) &&
      (r.student + ' ' + r.script.studentCode).toLowerCase().includes(search.toLowerCase().trim())
  )
  const size = 100
  const page = Math.min(index, Math.max(0, Math.ceil(visible.length / size) - 1))
  function summary(list: Rule[], cert: boolean) {
    return (
      <div className="card assignment-card">
        <div className="card-top">
          <h2>
            {cert ? <Award size={17} /> : <Flag size={17} />}
            {cert ? 'Certificates' : 'Follow-on rounds'}
          </h2>
          <button className="link" onClick={editRules}>
            Edit rules <ChevronRight />
          </button>
        </div>
        {!list.length && <div className="padded muted">No rules configured.</div>}
        {list.map((r) => {
          const recipients = rows.filter((s) =>
            cert ? s.certificate?.id === r.id : s.invites.some((t) => t.id === r.id)
          )
          return (
            <div className="assignment-item" key={r.id}>
              <button
                className={rule === r.id ? 'active' : ''}
                onClick={() => {
                  match(rule === r.id ? '' : r.id)
                  setPage(0)
                }}
              >
                <span className="rule-dot" style={{ background: r.color }} />
                <span className="grow">
                  <b>{r.label}</b>
                  <small>
                    {describeRule(r)}
                    {paper && recipients.length
                      ? ' · Lowest ' + numberText(Math.min(...recipients.map((k) => k.score)))
                      : ''}
                  </small>
                </span>
                <b>{recipients.length}</b>
              </button>
              {!cert && (!fixedRound || (r.id === invitationId && !tracked)) && (
                <button
                  className="btn small"
                  disabled={!results.some((s) => s.invites.some((i) => i.id === r.id))}
                  aria-label={'Create ' + (fixedRound?.title ?? 'follow-on') + ' from ' + r.label}
                  title="Create a follow-on for all recipients across papers"
                  onClick={() => go('rounds', r.id, 'invite')}
                >
                  Create{fixedRound ? ' ' + fixedRound.title : ''}
                </button>
              )}
              {!cert && (
                <button
                  className="icon-btn"
                  title={'Export ' + r.label + ' register'}
                  aria-label={'Export ' + r.label + ' register'}
                  disabled={!recipients.length}
                  onClick={() =>
                    void run('Exporting qualified register', async () =>
                      save(
                        filename(r.label).slice(0, 83) + ' register.csv',
                        rosterCSV(preset, followRows(recipients))
                      )
                    )
                  }
                >
                  <Download />
                </button>
              )}
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <div className="stack assign">
      {explain && <Explanation id={explain} close={() => why('')} />}
      <div className="split wrap">
        <PaperTabs
          papers={preset.papers}
          value={paper}
          onChange={(id) => {
            only(id)
            setPage(0)
          }}
          counts={(id) => results.filter((r) => !id || id === r.paper.id).length}
        />
        <small>Select a rule to see its recipients.</small>
      </div>
      <div className="assign-summary">
        {summary(preset.awards, true)}
        <div className="stack">
          {summary(preset.rounds, false)}
          <div className="card padded">
            <h3>Coverage</h3>
            <div className="cover-data">
              <span>
                <b>{rows.filter((s) => s.certificate).length}</b>
                <small>With certificate</small>
              </span>
              <span>
                <b>{rows.filter((s) => s.invites.length).length}</b>
                <small>Invited pupils</small>
              </span>
              <span>
                <b>{rows.filter((s) => !s.certificate).length}</b>
                <small>No certificate</small>
              </span>
            </div>
            <TierBar rules={preset.awards} rows={rows} />
            <p>
              {(!fixedRound || (preset.rounds.some((r) => r.id === invitationId) && !tracked)) &&
                'Create uses invitees from all papers. '}
              Download saves a register for the selected papers.
            </p>
            <button className="link" onClick={() => go('rounds')}>
              {tracked
                ? 'Open ' + fixedRound?.title + ' marksheet'
                : 'Track ' + (fixedRound?.title ?? 'follow-on') + ' results'}{' '}
              <ArrowRight />
            </button>
          </div>
        </div>
      </div>
      {results.length > 0 && (
        <div className="card">
          <div className="card-top wrap">
            <h2>
              Recipients <small>({visible.length})</small>
            </h2>
            <div className="actions">
              <SearchBox
                value={search}
                onChange={(s) => {
                  query(s)
                  setPage(0)
                }}
              />
              <select
                className="input compact"
                value={rule}
                aria-label="Recipient group"
                onChange={(e) => {
                  match(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">All pupils</option>
                {[...preset.awards, ...preset.rounds].map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
                <option value="$none">Without certificate</option>
              </select>
              <button
                className="btn small"
                disabled={!visible.length}
                onClick={() =>
                  void run('Exporting recipients', async () => save('Recipients.csv', resultsCSV(visible)))
                }
              >
                <Download /> CSV
              </button>
            </div>
          </div>
          <div className="table-wrap recipients">
            <table className="table">
              <thead>
                <tr>
                  <th>Paper</th>
                  <th>Rank</th>
                  <th>Name</th>
                  <th>Score</th>
                  <th>Certificate</th>
                  <th>Invitation</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(page * size, (page + 1) * size).map((s) => (
                  <tr key={s.script.id}>
                    <td>{s.paper.code}</td>
                    <td>{s.rank}</td>
                    <td>
                      <button
                        className="link"
                        onClick={() =>
                          s.script.manual
                            ? go('marking', s.script.id, 'awards')
                            : go('review', s.script.id, 'results')
                        }
                      >
                        {s.student}
                      </button>
                    </td>
                    <td>{s.score}</td>
                    <td>
                      {s.certificate ? (
                        <span className="row gap8">
                          <span className="rule-dot" style={{ background: s.certificate.color }} />
                          {s.certificate.label}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{s.invites.map((r) => r.label).join(', ') || '—'}</td>
                    <td>
                      <button
                        className="link"
                        aria-label={'Explain awards for ' + s.student}
                        onClick={() => why(s.script.id)}
                      >
                        Why?
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} n={visible.length} size={size} change={setPage} />
        </div>
      )}
    </div>
  )
}
export default function Awards() {
  const { project: p, results, pending, go, update, notify, nav } = useDesk()
  const [tab, setTab] = useState<(typeof choices)[number][0]>(
    choices.find(([key]) => key === nav.tab)?.[0] || (!results.length ? 'rules' : 'assign')
  )
  const [confirm, show] = useState(false)
  const [reviewRule, check] = useState<{ rule: Rule; kind: RuleKind }>()
  const preset = p.preset
  function apply(patch: Partial<Preset>) {
    try {
      const next = checkPreset({ ...preset, ...patch })
      update({ preset: next }, patch.ties ? 'Changed tiebreak rules.' : 'Updated award and round rules.')
    } catch (error) {
      notify(errorText(error), 'error')
    }
  }
  const invites = results.reduce((n, r) => n + r.invites.length, 0)
  const awards = results.filter((r) => r.certificate).length
  const warnings = p.importWarnings?.length || 0
  const duplicate = countedDuplicate(p.scripts)
  const advice = useMemo(() => verificationAdvice(p), [p])
  const held = useMemo(() => heldRules(preset, results), [preset, results])
  const unavailable = useMemo(() => unavailableRules(preset), [preset])
  const unmarked = p.scripts.find(
    (s) => s.manual && s.status !== 'excluded' && (s.status === 'pending' || s.unmarked?.length)
  )
  const blocked =
    !!pending || !results.length || !!warnings || !!duplicate || !!held.length || !!unmarked || !!advice.block
  return (
    <>
      <Header sub="Check qualifications for each paper and confirm the project together.">
        {p.confirmed ? (
          <>
            <button className="btn" onClick={() => update({ confirmed: false }, 'Results reopened.', false)}>
              Reopen
            </button>
            <button className="btn primary" onClick={() => go('delivery')}>
              Print &amp; email <ArrowRight />
            </button>
          </>
        ) : (
          <button className="btn primary" disabled={blocked} onClick={() => show(true)}>
            <CheckCheck /> Confirm results
          </button>
        )}
      </Header>
      {unavailable.length > 0 && (
        <NoticeBox
          type="warn"
          action={
            <button
              className="link"
              onClick={() => {
                check(unavailable[0])
                setTab('limits')
              }}
            >
              Review fields
            </button>
          }
        >
          No selected paper has all the required fields for {unavailable[0].rule.label}. Check for renamed or
          missing fields.
          {unavailable.length > 1 && ' ' + (unavailable.length - 1) + ' more rules have the same issue.'}
        </NoticeBox>
      )}
      {held.length > 0 && (
        <NoticeBox
          type="warn"
          action={
            <button
              className="link"
              onClick={() => {
                check(held[0])
                setTab('limits')
              }}
            >
              Check boundary
            </button>
          }
        >
          {held[0].rule.label} has {held[0].count} {held[0].count === 1 ? 'pupil' : 'pupils'} in a boundary
          tie. Choose a policy or adjust the limit before confirmation.
          {held.length > 1 ? ' ' + (held.length - 1) + ' more rules also need checking.' : ''}
        </NoticeBox>
      )}
      {!!unmarked && (
        <NoticeBox
          type="warn"
          action={
            <button className="link" onClick={() => go('marking', unmarked.id, 'awards')}>
              Continue marking
            </button>
          }
        >
          Complete or exclude unfinished manual entries before confirming.
        </NoticeBox>
      )}
      {(advice.block || advice.warn) && (
        <NoticeBox
          type={advice.block ? 'warn' : 'info'}
          action={
            <button className="link" onClick={() => go('verification', undefined, advice.tab)}>
              Verification
            </button>
          }
        >
          {advice.block || advice.warn}
        </NoticeBox>
      )}
      {!!pending && !unmarked && (
        <NoticeBox
          type="warn"
          action={
            <button className="link" onClick={() => go('review')}>
              Review now
            </button>
          }
        >
          Provisional assignments. {pending} pending {pending === 1 ? 'script needs' : 'scripts need'} review
          before confirmation.
        </NoticeBox>
      )}
      {!!warnings && (
        <NoticeBox
          type="warn"
          action={
            <button className="link" onClick={() => go('scan')}>
              Check files
            </button>
          }
        >
          Check the {warnings} incomplete {warnings === 1 ? 'import' : 'imports'} in Scan inbox before
          confirming.
        </NoticeBox>
      )}
      {duplicate && (
        <NoticeBox
          type="warn"
          action={
            <button
              className="link"
              onClick={() =>
                duplicate.manual ? go('marking', duplicate.id, 'awards') : go('review', duplicate.id, 'scan')
              }
            >
              Inspect copy
            </button>
          }
        >
          A repeated scan or candidate is counted twice. Exclude one copy or correct its details.
        </NoticeBox>
      )}
      {p.confirmed && (
        <NoticeBox type="ok">Results confirmed. Editing a rule or mark reopens them for checking.</NoticeBox>
      )}
      <div className="stack award-page">
        <div>
          <Tabs value={tab} onChange={setTab} list={choices} />
        </div>
        {tab === 'assign' && <Assignments editRules={() => setTab('rules')} />}
        {tab === 'rules' && (
          <>
            <RuleCard type="awards" apply={apply} />
            <RuleCard type="rounds" apply={apply} />
          </>
        )}
        {tab === 'limits' && (
          <Boundaries
            key={reviewRule?.rule.id || 'all'}
            apply={apply}
            initial={reviewRule}
            clear={() => check(undefined)}
          />
        )}
        {tab === 'ties' && <TieRules apply={apply} />}
        {tab === 'proof' && <ProofreadNames />}
      </div>
      {confirm && (
        <Modal
          title="Confirm results and recipients"
          onClose={() => show(false)}
          actions={
            <>
              <button className="btn" onClick={() => show(false)}>
                Back
              </button>
              <button
                className="btn primary"
                disabled={blocked}
                onClick={() => {
                  if (blocked) return
                  update(
                    { confirmed: true },
                    'Confirmed ' +
                      results.length +
                      ' results, ' +
                      awards +
                      ' certificates and ' +
                      invites +
                      ' invitations.',
                    false
                  )
                  show(false)
                  notify('Results confirmed. No emails have been sent.')
                }}
              >
                Confirm results
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Paper</th>
                    <th>Pupils</th>
                    <th>Awards</th>
                    <th>Invites</th>
                  </tr>
                </thead>
                <tbody>
                  {preset.papers.map((paper) => {
                    const r = results.filter((row) => row.paper.id === paper.id)
                    return (
                      <tr key={paper.id}>
                        <td>{paper.code}</td>
                        <td>{r.length}</td>
                        <td>{r.filter((v) => v.certificate).length}</td>
                        <td>{r.reduce((n, v) => n + v.invites.length, 0)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <CountNotice confirm />
            {blocked && (
              <NoticeBox type="warn">
                The project changed. Return to the assignment list to check the outstanding items.
              </NoticeBox>
            )}
            {advice.warn && <NoticeBox>{advice.warn}</NoticeBox>}
            <button
              type="button"
              className="link"
              onClick={() => {
                show(false)
                setTab('proof')
              }}
            >
              Compare names with scans
            </button>
            <p>
              Confirm {results.length} included scripts, {awards} certificates and {invites} invitations.{' '}
              {p.scripts.length - results.length} excluded scripts remain in the inbox.
            </p>
            <small>
              You can still change rules and re-mark scripts. Doing so reopens confirmation. Nothing will be
              emailed by this step.
            </small>
          </div>
        </Modal>
      )}
    </>
  )
}
