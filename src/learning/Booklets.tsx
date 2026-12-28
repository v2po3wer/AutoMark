import { useEffect, useState } from 'react'
import { Header, inputFile, useDesk, errorText, NoticeBox } from '../ui/common'
import { openPDF, scanPixels, jpeg, rasterPixels, imagePixels } from '../core/render'
import { fixedRound } from '../data/follow'
import { applyChanges, record, responseOf, lockRound } from '../rounds/actions'
import { standings, type Round, type RoundEntry } from '../rounds/model'
import { roundWarnings } from '../rounds/link'
import { initialProof, emptyBook, type Proof, type Decision, type Book } from './schema'
import { flags, scheme, valueOf, award, solved, proofKey } from './proof'
import './learning.css'
import { Pad, Standards } from './Ink'
import type { Stroke } from './schema'
type Scan = { id: string; pages: string[] }
type Intake = { page: string; to: number[] }
const tabs = ['Scan & assign', 'Mark proofs', 'Review & collate', 'Marking rules', 'Standardisation']
export default function Booklets() {
  const { project, nav, go } = useDesk()
  const list =
    project.progression?.rounds.filter((r) => r.questions.some((q) => q.mode === 'written' && !q.voided)) ??
    []
  const [id, select] = useState(nav.id),
    [editing, setEditing] = useState(false)
  const r = list.find((r) => r.id === id) ?? list[0]
  return (
    <>
      <Header sub="Scan in reading order, check the cover and route extra work before marking.">
        {list.length > 1 && (
          <select disabled={editing} value={r.id} onChange={(e) => select(e.target.value)}>
            {list.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        )}
        <button className="btn" onClick={() => go('rounds', r?.id)}>
          Follow-on rounds
        </button>
      </Header>
      {r ? (
        <Desk key={r.id} r={r} setEditing={setEditing} />
      ) : (
        <NoticeBox>
          Set up {fixedRound?.title ?? 'a written follow-on round'} in Follow-on rounds first.
        </NoticeBox>
      )}
    </>
  )
}
function Desk({ r, setEditing }: { r: Round; setEditing: (b: boolean) => void }) {
  const { project, results, update, current, go, notify, dirty } = useDesk()
  const p = r.proof ?? initialProof()
  const [tab, view] = useState(r.confirmedAt ? 2 : 0),
    [id, select] = useState(''),
    [idx, index] = useState(r.questions.findIndex((q) => q.mode === 'written' && !q.voided)),
    [blind, mask] = useState(true)
  const [role, setRole] = useState('First'),
    [marker, sign] = useState(''),
    [queue, setQueue] = useState<Intake[]>([])
  const [modified, setModified] = useState(false),
    [paper, filter] = useState('')
  const scans = project.bookletScans ?? [],
    locked = !!r.confirmedAt
  const rounds = project.progression!.rounds
  const choices = r.entries.filter((e) => !paper || e.source.paperId === paper)
  const selected = choices.find((e) => e.scriptId === id) ?? choices[0] ?? r.entries[0]
  const key = selected.scriptId,
    b = p.books[key] ?? emptyBook()
  const busy = modified || !!queue.length
  useEffect(() => {
    const token = Symbol()
    setEditing(busy)
    dirty(busy, token)
    return () => dirty(false, token)
  }, [busy, dirty])
  function commit(next: Round, message: string, images?: Scan[]) {
    if (
      locked ||
      current().progression !== project.progression ||
      current().bookletScans !== project.bookletScans
    )
      throw Error('Open the latest editable round first.')
    const saved = next.confirmedAt ? next : record(next, { kind: 'edit', message })
    update(
      {
        progression: { rounds: rounds.map((x) => (x === r ? saved : x)) },
        ...(images ? { bookletScans: images } : {}),
      },
      message,
      false
    )
    if (current().progression?.rounds.find((x) => x.id === r.id) !== saved)
      throw Error('Check the latest marks and save again.')
    setModified(false)
    notify(message)
  }
  const withBook = (book: Book): Proof => ({ ...p, enabled: true, books: { ...p.books, [key]: book } })
  function saveMark(d: Decision, summary: string, advance: boolean) {
    const before = responseOf(selected),
      answers = [...before.answers]
    answers[idx] = String(valueOf(d))
    const next =
      answers[idx] === before.answers[idx]
        ? r
        : applyChanges(
            r,
            [{ scriptId: key, before, after: { ...before, answers, status: 'present' } }],
            'mark'
          )
    const book = { ...b, summary, marks: { ...b.marks, [idx]: d } }
    commit(
      { ...next, proof: withBook(book) },
      role + ' marking · ' + selected.code + ' · Q' + (idx + 1) + ' · ' + marker
    )
    if (advance) {
      const start = choices.indexOf(selected)
      const next = [...choices.slice(start + 1), ...choices.slice(0, start)].find(
        (e) =>
          available(e) &&
          (role === 'First'
            ? e.answers[idx] === null
            : role === 'Second'
              ? e.answers[idx] !== null && p.books[e.scriptId]?.marks[idx]?.second === undefined
              : flags(r, e).some((x) => x.startsWith('Q' + (idx + 1) + ' ')))
      )
      if (next) select(next.scriptId)
      else notify('This question queue is complete.')
    }
  }
  const standingsRows = standings(r),
    scores = new Map(standingsRows.map((x) => [x.entry.scriptId, x]))
  const warnings = roundWarnings(r, rounds, results, project.confirmed)
  const papers = [...new Set(r.entries.map((e) => e.source.paperId))]
  function name(e: RoundEntry) {
    return (
      '#' +
      e.code +
      (!blind || tab === 0 ? ' · ' + e.name : '') +
      ' · ' +
      (project.preset.papers.find((t) => t.id === e.source.paperId)?.code ?? r.title)
    )
  }
  const review = r.entries.map((e) => ({ e, f: flags(r, e) })).sort((a, b) => b.f.length - a.f.length)
  const open = (e: RoundEntry, i: number, mode: string) => {
    select(e.scriptId)
    index(i)
    setRole(mode)
    filter('')
    view(1)
  }
  return (
    <div className="learn">
      <div className="lrbar">
        {tabs.map((t, i) => (
          <button
            className={'btn ' + (i === tab ? 'primary' : '')}
            disabled={busy && i !== tab}
            key={t}
            onClick={() => view(i)}
          >
            {t}
          </button>
        ))}
        <b>
          {standingsRows.length}/{r.entries.length} marked · {review.filter((x) => x.f.length).length} flagged
        </b>
      </div>
      {locked && <NoticeBox>Confirmed. Reopen this round in Follow-on rounds to make changes.</NoticeBox>}
      {tab === 4 && (
        <Standards
          {...{ r, p, idx }}
          pages={scans.find((s) => s.id === b.scan)?.pages ?? []}
          routes={b.routes}
          save={(proof) => commit({ ...r, proof }, 'Updated anonymous standardisation set')}
        />
      )}
      {tab !== 2 && tab !== 4 && (
        <div className="lrbar">
          {papers.length > 1 && (
            <label>
              Paper
              <select disabled={modified} value={paper} onChange={(e) => filter(e.target.value)}>
                <option value="">All papers</option>
                {papers.map((id) => (
                  <option key={id} value={id}>
                    {project.preset.papers.find((x) => x.id === id)?.title ?? r.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {tab === 3 ? 'Example entrant for scheme' : 'Entrant'}
            <select disabled={modified} value={key} onChange={(e) => select(e.target.value)}>
              {choices.map((e) => (
                <option key={e.code} value={e.scriptId}>
                  {name(e)} {p.books[e.scriptId]?.scan ? '· scanned' : ''}{' '}
                  {e.status === 'absent' || e.status === 'withdrawn' ? e.status : ''}
                </option>
              ))}
            </select>
          </label>
          {tab !== 0 && (
            <>
              <label>
                Question
                <select disabled={modified} value={idx} onChange={(e) => index(+e.target.value)}>
                  {r.questions.map(
                    (q, i) =>
                      q.mode === 'written' &&
                      !q.voided && (
                        <option key={i} value={i}>
                          Q{i + 1} / {q.right}
                        </option>
                      )
                  )}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={blind} onChange={() => mask(!blind)} /> Hide names
              </label>
            </>
          )}
        </div>
      )}
      {tab === 0 &&
        (!locked ? (
          <IntakeView
            {...{ r, queue, setQueue, scans, selected, b }}
            save={(pages, routes) => {
              if (
                scans.reduce((n, b) => n + b.pages.length, 0) + pages.length + project.scripts.length >
                60000
              )
                throw Error('Split this event before importing more pages.')
              if (
                Object.values(b.marks).some((m) => m.ink?.length) &&
                !window.confirm('Replacing these pages removes the old ink. Replace anyway?')
              )
                throw Error('Kept the original pages.')
              const scan = { id: crypto.randomUUID(), pages }
              const images = [...scans.filter((s) => s.id !== b.scan), scan]
              if (images.reduce((v, s) => v + s.pages.reduce((n, x) => n + x.length, 0), 0) > 520000000)
                throw Error('Booklet storage limit reached. Use smaller scans.')
              commit(
                {
                  ...r,
                  proof: withBook({
                    ...b,
                    scan: scan.id,
                    routes,
                    marks: Object.fromEntries(
                      Object.entries(b.marks).map(([k, m]) => [k, { ...m, ink: undefined }])
                    ),
                  }),
                },
                'Checked booklet · ' + selected.code,
                images
              )
              const next = choices.find((e) => e !== selected && available(e) && !p.books[e.scriptId]?.scan)
              if (next && queue.length > pages.length) select(next.scriptId)
            }}
          />
        ) : (
          <p>Scans can be viewed in Mark proofs.</p>
        ))}
      {tab === 1 && (
        <>
          <div className="lrbar">
            {['First', 'Second', 'Moderate'].map((m) => (
              <button
                key={m}
                className={'btn ' + (role === m ? 'primary' : '')}
                disabled={modified}
                onClick={() => {
                  setRole(m)
                  sign('')
                }}
              >
                {m}
              </button>
            ))}
            <label>
              Marker initials
              <input value={marker} maxLength={40} onChange={(e) => sign(e.target.value)} />
            </label>
            <span>
              {choices.filter((e) => available(e) && e.answers[idx] !== null).length} marked for Q{idx + 1}
            </span>
          </div>
          {available(selected) ? (
            <Mark
              key={[key, idx, role, r.history.at(-1)?.at].join('/')}
              {...{ r, p, b, idx, role, marker, selected, saveMark, setModified }}
              pages={scans.find((s) => s.id === b.scan)?.pages ?? []}
            />
          ) : (
            <p>Update attendance on the marksheet before marking this entrant.</p>
          )}
        </>
      )}
      {tab === 3 && (
        <Rules
          key={proofKey(r, selected, idx)}
          {...{ r, p, idx, selected, setModified }}
          save={(proof) => commit({ ...r, proof }, 'Updated marking rules')}
        />
      )}
      {tab === 2 && (
        <>
          <div className="lrbar">
            <label>
              <input type="checkbox" checked={blind} onChange={() => mask(!blind)} /> Hide names
            </label>
            {!locked && (
              <button
                className="btn primary"
                disabled={!!warnings.length}
                onClick={() => {
                  try {
                    commit(lockRound(r, rounds, results, project.confirmed), 'Confirmed ' + r.title)
                  } catch (e) {
                    notify(errorText(e), 'error')
                  }
                }}
              >
                Confirm results
              </button>
            )}
            <button
              className="btn"
              disabled={!locked || !!warnings.length}
              onClick={() => go('growth', '', 'Reports')}
            >
              Prepare score reports
            </button>
            <button className="btn" onClick={() => go('rounds', r.id)}>
              Attendance & marksheet
            </button>
          </div>
          {warnings.map((w, i) => (
            <NoticeBox key={i}>{w}</NoticeBox>
          ))}
          <p>
            Only complete, present entrants receive totals. Select a mark to check it. Review flags come
            first.
          </p>
          <div className="lrtable">
            <table>
              <thead>
                <tr>
                  <th>Entrant</th>
                  {r.questions.map((_, i) => (
                    <th key={i}>Q{i + 1}</th>
                  ))}
                  <th>Total</th>
                  <th>Rank</th>
                  {fixedRound && <th>Solved · award</th>}
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {review.map(({ e, f }) => {
                  const row = scores.get(e.scriptId),
                    n = row && solved(row.marks, p)
                  return (
                    <tr key={e.code}>
                      <td>{name(e)}</td>
                      {e.answers.map((v, i) => (
                        <td key={i}>
                          <button
                            className="link"
                            disabled={
                              r.questions[i].mode !== 'written' || !!r.questions[i].voided || !available(e)
                            }
                            onClick={() =>
                              open(
                                e,
                                i,
                                v === null
                                  ? 'First'
                                  : f.some((s) => s === 'Q' + (i + 1) + ' · second mark needed')
                                    ? 'Second'
                                    : 'Moderate'
                              )
                            }
                          >
                            {v ?? '—'}
                          </button>
                        </td>
                      ))}
                      <td>{row?.score ?? e.status}</td>
                      <td>{row?.rank}</td>
                      {fixedRound && <td>{n !== undefined ? n + ' · ' + award(n, p) : ''}</td>}
                      <td className="lrwarn">{f.join(' / ')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
function available(e: RoundEntry) {
  return !['withdrawn', 'absent'].includes(e.status)
}
function Viewer({ images }: { images: string[] }) {
  const [zoom, set] = useState(100)
  return (
    <div>
      <div className="lrbar">
        <b>{images.length} page(s)</b>
        <label>
          Zoom <input type="range" min={70} max={260} value={zoom} onChange={(e) => set(+e.target.value)} />
        </label>
      </div>
      <div className="lrviewer">
        {images.map((img, i) => (
          <img
            key={i}
            alt={'Proof page ' + (i + 1)}
            src={img}
            style={{ width: zoom + '%', maxWidth: 'none' }}
          />
        ))}
      </div>
    </div>
  )
}
type IntakeProps = {
  r: Round
  selected: RoundEntry
  b: Book
  queue: Intake[]
  setQueue: (q: Intake[]) => void
  scans: Scan[]
  save: (pages: string[], routes: number[][]) => void
}
function IntakeView({ r, selected, b, queue, setQueue, scans, save }: IntakeProps) {
  const { notify, run } = useDesk()
  const [size, setSize] = useState(fixedRound ? 12 : r.questions.length + 1),
    [focus, set] = useState(0),
    [ok, check] = useState(false)
  const current = queue.slice(0, size),
    row = current[focus] ?? current[0]
  const attached = scans.find((s) => s.id === b.scan)
  useEffect(() => check(false), [selected, queue, size])
  const patch = (data: Partial<Intake>) => setQueue(queue.map((x) => (x === row ? { ...x, ...data } : x)))
  function seed(page: string, i: number): Intake {
    return { page, to: i === 0 ? [0] : i <= r.questions.length ? [i] : [] }
  }
  async function load() {
    const files = await inputFile('.pdf,.jpg,.jpeg,.png,.webp,.bmp', true)
    if (!files.length) return
    await run('Reading booklets', async (progress) => {
      const list: Intake[] = []
      function push(img: string) {
        if (img.length > 4000000 || list.length >= 1200)
          throw Error('Use smaller images or split this batch.')
        list.push(seed(img, (queue.length + list.length) % size))
      }
      for (const f of files) {
        if (f.size > 350000000) throw Error('Split files larger than 350 MB first.')
        const bytes = new Uint8Array(await f.arrayBuffer())
        if (/\.pdf$/i.test(f.name)) {
          const doc = await openPDF(bytes, true)
          try {
            for (let n = 1; n <= doc.numPages; n++) {
              progress(f.name + ' · ' + n + ' / ' + doc.numPages)
              push(jpeg(await scanPixels(doc, n), 0.86))
            }
          } finally {
            await doc.destroy()
          }
        } else push(jpeg(await rasterPixels(bytes), 0.87))
      }
      setQueue([...queue, ...list])
      set(0)
    })
  }
  const canSave =
    available(selected) &&
    ok &&
    current.length === size &&
    current[0]?.to[0] === 0 &&
    current.slice(1).every((x) => !x.to.includes(0) && x.to.length > 0) &&
    r.questions.every(
      (q, i) => q.mode !== 'written' || !!q.voided || current.some((x) => x.to.includes(i + 1))
    )
  const swap = (d: number) => {
    const copy = [...queue]
    ;[copy[focus], copy[focus + d]] = [copy[focus + d], copy[focus]]
    setQueue(copy)
    set(focus + d)
  }
  return (
    <>
      <div className="lrbox">
        <div className="lrbar">
          <label>
            Pages per booklet{' '}
            <input
              type="number"
              min={2}
              max={200}
              value={size}
              onChange={(e) => {
                setSize(Math.min(200, Math.max(2, Math.floor(+e.target.value))))
                set(0)
              }}
            />
          </label>
          <button className="btn primary" onClick={load}>
            Add PDF or images
          </button>
          {attached && !queue.length && (
            <button
              className="btn"
              onClick={() => setQueue(attached.pages.map((page, i) => ({ page, to: b.routes[i] })))}
            >
              Inspect assigned booklet
            </button>
          )}
          {!!queue.length && (
            <button
              className="btn"
              onClick={() => {
                setQueue([])
                set(0)
              }}
            >
              Clear unsaved queue
            </button>
          )}
        </div>
        <p>
          {fixedRound
            ? 'Year 7–9 · 2027. Scan all 12 pages per pupil, including blanks. Cover first, Q1–6 on pages 2–7. Review pages 8–12 against the continuation ticks.'
            : 'Use a cover followed by numbered answer pages. Adjust the suggested routing for extra work.'}{' '}
          Check names, forms and year groups yourself. Only assigned sets are saved.
        </p>
        {attached && (
          <p>
            This entrant already has a booklet. To avoid switching evidence after marking, reassignment is
            restricted to unmarked rows.
          </p>
        )}
      </div>
      {row && (
        <div className="lrsplit">
          <Viewer images={[row.page]} />
          <div className="lrbox">
            <b>
              {queue.length} pages waiting · page {current.indexOf(row) + 1} of {size}
            </b>
            <div className="lrgrid">
              {current.map((it, i) => (
                <button key={i} className={'btn ' + (row === it ? 'primary' : '')} onClick={() => set(i)}>
                  {i + 1} ·{' '}
                  {it.to.map((n) => (n === 0 ? 'Cover' : n === 101 ? 'Blank' : 'Q' + n)).join('+') || 'Check'}
                </button>
              ))}
            </div>
            <div className="lrbar">
              <button className="btn" disabled={!focus} onClick={() => swap(-1)}>
                Earlier
              </button>
              <button className="btn" disabled={focus >= current.length - 1} onClick={() => swap(1)}>
                Later
              </button>
              <button
                className="btn"
                onClick={() =>
                  void run('Rotating', async () => patch({ page: jpeg(await imagePixels(row.page, 1), 0.9) }))
                }
              >
                Rotate
              </button>
              <button
                className="btn"
                onClick={() => {
                  setQueue(queue.filter((x) => x !== row))
                  set(0)
                }}
              >
                Skip page
              </button>
            </div>
            <p>Assign this page to every problem it continues.</p>
            <div className="lrbar">
              <button className="btn" onClick={() => patch({ to: [0] })}>
                Cover
              </button>
              {r.questions.map((_, i) => (
                <button
                  className={'btn ' + (row.to.includes(i + 1) ? 'primary' : '')}
                  key={i}
                  onClick={() =>
                    patch({
                      to: row.to.includes(i + 1)
                        ? row.to.filter((x) => x !== i + 1)
                        : [...row.to.filter((n) => n > 0 && n < 101), i + 1],
                    })
                  }
                >
                  Q{i + 1}
                </button>
              ))}
              <button
                className="btn"
                onClick={() => {
                  patch({ to: [101] })
                  set(Math.min(current.length - 1, focus + 1))
                }}
              >
                Unused page
              </button>
            </div>
            <label>
              <input type="checkbox" checked={ok} onChange={(e) => check(e.target.checked)} /> I checked the
              cover against {selected.name} and checked every page, including continuations.
            </label>
            <button
              className="btn primary"
              disabled={!canSave || (!!attached && selected.answers.some((x) => x !== null))}
              onClick={() => {
                try {
                  if (
                    scans.some(
                      (s) =>
                        s.id !== b.scan &&
                        s.pages.every((v, i) => v === current[i]?.page) &&
                        s.pages.length === size
                    )
                  )
                    throw Error('This exact booklet is already assigned.')
                  save(
                    current.map((x) => x.page),
                    current.map((x) => x.to)
                  )
                  setQueue(queue.slice(size))
                  set(0)
                } catch (e) {
                  notify(errorText(e), 'error')
                }
              }}
            >
              {attached ? 'Replace booklet' : 'Assign & continue'}
            </button>
            {!canSave && (
              <p>Require a cover, every written question, all pages checked and an active entrant.</p>
            )}
          </div>
        </div>
      )}
    </>
  )
}
function Rules({
  r,
  p,
  idx,
  selected,
  setModified,
  save,
}: {
  r: Round
  p: Proof
  idx: number
  selected: RoundEntry
  setModified: (v: boolean) => void
  save: (p: Proof) => void
}) {
  const { notify } = useDesk(),
    key = proofKey(r, selected, idx)
  const [draft, edit] = useState(p)
  const patch = (v: Partial<Proof>) => {
    edit({ ...draft, ...v })
    setModified(true)
  }
  const max = r.questions[idx].right
  const used = r.entries.some((e) => proofKey(r, e, idx) === key && p.books[e.scriptId]?.marks[idx])
  return (
    <fieldset className="lrbox" disabled={!!r.confirmedAt}>
      <h2>Moderation · {r.title}</h2>
      <div className="lrbar">
        <label>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
            disabled={Object.keys(p.books).length > 0}
          />{' '}
          Check borderline scripts
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.double}
            onChange={(e) => patch({ double: e.target.checked, enabled: true })}
          />{' '}
          Require independent second marks
        </label>
        <label>
          Review margin
          <input
            type="number"
            min={0}
            max={100}
            value={draft.margin}
            onChange={(e) => patch({ margin: +e.target.value, enabled: true })}
          />
        </label>
        <label>
          Additional total cutoffs
          <input
            value={draft.boundaries}
            placeholder="25, 35, 45"
            maxLength={120}
            onChange={(e) => patch({ boundaries: e.target.value, enabled: true })}
          />
        </label>
      </div>
      {fixedRound && (
        <>
          <p>
            2027 · A score of 7 or more solves a problem. Two solves earn Merit, three earn Distinction and
            four or five earn Special Prize. Review marks near 7 when the solve could change the award. A zero
            margin turns off solve checks.
          </p>
          <label>
            Staff decision for six solves (published table stops at five)
            <input maxLength={120} value={draft.six} onChange={(e) => patch({ six: e.target.value })} />
          </label>
        </>
      )}
      <label>
        Q{idx + 1} criteria · {max} marks {fixedRound ? ' · ' + selected.source.paperId : ''}
        <textarea
          disabled={!!used}
          rows={6}
          maxLength={2500}
          placeholder={'3 Establish the initial claim\n5 Prove the general case\n2 Justify the conclusion'}
          value={draft.schemes[key] ?? ''}
          onChange={(e) => patch({ schemes: { ...draft.schemes, [key]: e.target.value } })}
        />
      </label>
      <p>
        {used
          ? 'Criteria frozen after marking begins.'
          : 'Leave blank to enter one mark. Otherwise put a value and description on each line.'}
      </p>
      <label>
        Reusable pupil comments · one per line
        <textarea
          rows={4}
          maxLength={2500}
          value={draft.bank}
          onChange={(e) => patch({ bank: e.target.value })}
        />
      </label>
      <button
        className="btn primary"
        onClick={() => {
          try {
            scheme(draft.schemes[key] ?? '', max)
            if (
              draft.margin < 0 ||
              draft.margin > 100 ||
              draft.boundaries
                .split(/[, ]+/)
                .filter(Boolean)
                .some((x) => !Number.isFinite(+x) || +x < 0)
            )
              throw Error('Check the review margin and cutoffs.')
            save(draft)
          } catch (e) {
            notify(errorText(e), 'error')
          }
        }}
      >
        Save marking rules
      </button>
      <button
        className="btn"
        onClick={() => {
          edit(p)
          setModified(false)
        }}
      >
        Discard edits
      </button>
    </fieldset>
  )
}
type MarkProps = {
  r: Round
  p: Proof
  idx: number
  b: Book
  role: string
  marker: string
  selected: RoundEntry
  saveMark: (d: Decision, s: string, a: boolean) => void
  setModified: (v: boolean) => void
  pages: string[]
}
function Mark({ r, p, idx, b, role, marker, selected, saveMark, setModified, pages }: MarkProps) {
  const { notify } = useDesk(),
    previous = b.marks[idx],
    answer = selected.answers[idx],
    max = r.questions[idx].right
  const second = role === 'Second',
    review = role === 'Moderate',
    blind = second || !previous
  const [mark, set] = useState(second ? '' : (answer ?? '')),
    [comment, write] = useState(blind ? '' : previous.comment),
    [internal, note] = useState(blind ? '' : previous.private),
    [special, tag] = useState(blind ? '' : previous.special),
    [summary, overall] = useState(b.summary)
  const [reason, why] = useState(''),
    [flag, ask] = useState(previous?.review ?? false),
    [parts, rate] = useState<string[]>(second ? [] : (previous?.parts.map(String) ?? []))
  const [ink, draw] = useState<Stroke[]>(previous?.ink ?? [])
  const criteria = scheme(p.schemes[proofKey(r, selected, idx)] ?? '', max)
  const useParts = !!criteria.length && !review
  const total = useParts
    ? criteria.every((c, i) => parts[i]?.trim() && +parts[i] >= 0 && +parts[i] <= c.points)
      ? Number(parts.reduce((v, x) => v + Number(x), 0).toFixed(4))
      : NaN
    : mark.trim()
      ? Number(mark)
      : NaN
  const existing = answer !== null
  const block = r.confirmedAt
    ? 'Locked'
    : !existing && (second || review)
      ? 'Enter the first mark first.'
      : second && previous?.second !== undefined
        ? 'Second mark already recorded.'
        : !review && !second && !!previous
          ? 'Use Moderate to change a saved decision.'
          : review && p.double && previous?.second === undefined
            ? 'Record an independent second mark before moderation.'
            : ''
  function submit(advance: boolean) {
    try {
      if (!marker.trim()) throw Error('Enter marker initials.')
      if (Number(total.toFixed(4)) !== total) throw Error('Use up to four decimal places.')
      if (!Number.isFinite(total) || total < 0 || total > max)
        throw Error('Enter a mark from 0 to ' + max + '.')
      const first: Decision = previous ?? {
        first: Number(answer),
        marker: 'Marksheet',
        comment: '',
        private: '',
        special: '',
        parts: [],
        review: false,
      }
      if (second && marker.trim().toLowerCase() === first.marker.toLowerCase())
        throw Error('Use a different marker for this independent pass.')
      if (review && !reason.trim()) throw Error('Record a moderation reason.')
      const common = {
        ink,
        marker: marker.trim(),
        comment,
        private: internal,
        special,
        parts: parts.map(Number),
        review: flag,
      }
      const d: Decision = second
        ? {
            ...first,
            second: total,
            secondBy: marker.trim(),
            final: undefined,
            reason: undefined,
            resolvedBy: undefined,
          }
        : review
          ? {
              ...first,
              ink,
              comment,
              private: internal,
              special,
              final: total,
              resolvedBy: marker.trim(),
              reason,
              review: false,
            }
          : { ...common, first: total }
      saveMark(d, summary, advance)
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }
  const images = pages.filter((_, i) => b.routes[i]?.includes(idx + 1))
  return (
    <div className="lrsplit">
      {images.length ? (
        second ? (
          <Viewer images={images} />
        ) : (
          <Pad
            pages={pages}
            indices={pages.map((_, i) => i).filter((i) => b.routes[i]?.includes(idx + 1))}
            bank={p.bank}
            ink={ink}
            locked={!!block}
            change={(strokes) => {
              draw(strokes)
              setModified(true)
            }}
          />
        )
      ) : (
        <div className="lrbox">
          <h3>Paper copy</h3>There is no assigned scan for this question. Check the original booklet before
          entering a mark.
        </div>
      )}
      <fieldset className="lrbox" disabled={!!r.confirmedAt} onChange={() => setModified(true)}>
        <h2>
          Q{idx + 1} · {Number.isFinite(total) ? total : '—'} / {max}
        </h2>
        {review && (
          <p>
            First {previous?.first ?? answer} ({previous?.marker ?? 'marksheet'}) · second{' '}
            {previous?.second ?? '—'} {previous?.secondBy} · current {answer}{' '}
            {previous?.reason && ' · ' + previous.reason + ' (' + previous.resolvedBy + ')'}
          </p>
        )}
        {useParts ? (
          criteria.map((c, i) => (
            <label key={i}>
              {c.label} / {c.points}
              <input
                type="number"
                min={0}
                max={c.points}
                step="any"
                value={parts[i] ?? ''}
                onChange={(e) => {
                  const a = [...parts]
                  a[i] = e.target.value
                  rate(a)
                }}
              />
            </label>
          ))
        ) : (
          <label>
            Mark out of {max}
            <input
              type="number"
              min={0}
              max={max}
              step="any"
              value={mark}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        {!second && (
          <>
            <label>
              Feedback for pupil
              <textarea rows={4} maxLength={2500} value={comment} onChange={(e) => write(e.target.value)} />
            </label>
            <select
              aria-label="Reusable feedback"
              value=""
              onChange={(e) => write((comment + ' ' + e.target.value).trim().slice(0, 2500))}
            >
              <option value="">Add a saved comment…</option>
              {p.bank
                .split('\n')
                .filter(Boolean)
                .map((t, i) => (
                  <option key={i}>{t}</option>
                ))}
            </select>
            <label>
              Overall message for pupil
              <textarea maxLength={2500} value={summary} onChange={(e) => overall(e.target.value)} />
            </label>
            <label>
              Examiner notes · private
              <textarea maxLength={2500} value={internal} onChange={(e) => note(e.target.value)} />
            </label>
            <label>
              Exceptional or alternative method · private
              <input maxLength={120} value={special} onChange={(e) => tag(e.target.value)} />
            </label>
            {review ? (
              <label>
                Moderation reason · private
                <textarea maxLength={2500} value={reason} onChange={(e) => why(e.target.value)} />
              </label>
            ) : (
              <label>
                <input type="checkbox" checked={flag} onChange={(e) => ask(e.target.checked)} /> Request
                review
              </label>
            )}
          </>
        )}
        {block ? (
          <p>{block}</p>
        ) : (
          <div className="lrbar">
            <button className="btn primary" onClick={() => submit(true)}>
              Save & next script
            </button>
            <button className="btn" onClick={() => submit(false)}>
              Save mark
            </button>
          </div>
        )}
        <button
          className="btn"
          onClick={() => {
            setModified(false)
            draw(previous?.ink ?? [])
            set(second ? '' : (answer ?? ''))
            rate(second ? [] : (previous?.parts.map(String) ?? []))
            write(blind ? '' : previous.comment)
            overall(b.summary)
            note(blind ? '' : previous.private)
            tag(blind ? '' : previous.special)
            why('')
            ask(previous?.review ?? false)
          }}
        >
          Discard edits
        </button>
      </fieldset>
    </div>
  )
}
