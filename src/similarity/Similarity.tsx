import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  LoaderCircle,
  LockKeyhole,
  ScanSearch,
} from 'lucide-react'
import { revision } from '../verification/model'
import { studentName } from '../core/scoring'
import type { Paper, Script } from '../core/types'
import { Empty, Header, Labeled, Modal, NoticeBox, Numeric, PaperTabs, useDesk } from '../ui/common'
import {
  cohorts,
  eligible,
  rarityLevels,
  wrongChoice,
  type CheckInput,
  type CheckMessage,
  type CheckReport,
  type Pair,
} from './check'
import './similarity.css'

const count = (n: number) => n.toLocaleString('en-GB')
function probability(p: number) {
  if (p < 1e-300) return '< 1e−300'
  if (p < 0.0001) return p.toExponential(2).replace('e-', 'e−')
  return Number(p.toPrecision(4)).toString()
}

const expectedText = (n: number) => (n < 0.001 ? '< 0.001' : Number(n.toFixed(3)).toString())

type Group = { paper: Paper; indices: number[] }
type Rarity = CheckInput['rarity']

function Method({ close }: { close: () => void }) {
  return (
    <Modal title="How the check works" width={660} onClose={close}>
      <div className="stack">
        <p>
          <b>1. Compare like with like.</b> Only scored scripts on the selected paper enter the check. It
          omits pending and excluded scripts, repeated scans and repeated pupil codes on the same paper.
        </p>
        <p>
          <b>2. Count matching errors.</b> A match means exactly the same wrong answer on the same question.
          The frequency cap uses all included scripts on that paper. Blanks, correct answers, cancelled and
          partial-credit questions, and multiple marks on a single-choice question do not count. For
          multiple-answer questions the whole set must match. Integer responses must match exactly, including
          the sign and any repeated digits. Written marks are omitted because the same score can reflect
          different answers.
        </p>
        <p>
          <b>3. Estimate chance overlap.</b> Keep the questions each pupil missed fixed. For each question,
          shuffle its wrong choices among those who got it wrong. If 3 of 10 wrong answers were B, the chance
          of both drawing B is 3/10 × 2/9. Sum this chance over every option that meets the cap. This tests
          which errors match. It assumes the locations of errors are fixed, so if only two pupils missed a
          question and chose the same answer, that match is expected.
        </p>
        <p>
          <b>4. Compare the pattern.</b> Using these probabilities, AutoMark calculates the chance of at least
          as many matches across all questions both pupils missed. This is the raw p-value under independent
          shuffles. Adjusted p multiplies it by all possible within-paper pairs in this project and all{' '}
          {rarityLevels.length} frequency caps, up to 1 (Bonferroni correction).
        </p>
        <p>
          <b>Keep the context in view.</b> Shared teaching, linked questions and scanning errors can produce
          similar patterns. Small groups give limited evidence. A p-value cannot tell you the probability of
          copying. Check original sheets and seek independent evidence before drawing conclusions.
        </p>
      </div>
    </Modal>
  )
}

function ComparePair({
  group,
  pair,
  report,
  rarity,
  names: showInitially,
  previous,
  next,
  close,
}: {
  group: Group
  pair: Pair
  report: CheckReport
  rarity: Rarity
  names: boolean
  previous?: () => void
  next?: () => void
  close: () => void
}) {
  const { project } = useDesk()
  const { paper, indices } = group
  const [names, setNames] = useState(showInitially)
  const [all, showAll] = useState(false)
  const [scans, showScans] = useState(false)
  const [a, b] = [indices[pair.a], indices[pair.b]]
  const scripts = [project.scripts[a], project.scripts[b]]
  const visible = names && scans
  const details = paper.questions.map((q, i) => {
    const [left, right] = scripts.map((s) => s.answers[i] || '')
    const first = wrongChoice(q, paper.options, left)
    const second = wrongChoice(q, paper.options, right)
    const same = !!first && first === second
    const frequency = same ? report.frequencies[i][first] : 0
    const matches = same && 100 * frequency <= rarity * indices.length
    const label = matches
      ? 'Counted'
      : !eligible(q)
        ? 'Omitted'
        : same
          ? 'Over cap'
          : first && second
            ? 'Different errors'
            : 'No shared error'
    return {
      left: q.mode === 'written' ? 'Omitted' : left,
      right: q.mode === 'written' ? 'Omitted' : right,
      matches,
      frequency,
      label,
      key: q.mode === 'written' ? 'Written' : q.correct,
      index: i,
    }
  })
  return (
    <Modal
      title={paper.code + ' · Sheets ' + (a + 1) + ' and ' + (b + 1)}
      width={visible ? 1150 : 810}
      onClose={close}
      actions={
        <>
          <button className="btn small" disabled={!previous} onClick={previous}>
            <ChevronLeft /> Previous pair
          </button>
          <button className="btn small" disabled={!next} onClick={next}>
            Next pair <ChevronRight />
          </button>
          <div className="grow" />
          <button className="btn primary" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="split wrap">
          <label className="check">
            <input
              type="checkbox"
              checked={names}
              onChange={(e) => {
                setNames(e.target.checked)
                showScans(false)
              }}
            />
            Show names and sources
          </label>
          {names && scripts.some((s) => s.image) && (
            <button className="btn small" onClick={() => showScans(!scans)}>
              {visible
                ? 'Compare answers'
                : scripts.every((s) => s.image)
                  ? 'View both scans'
                  : 'View available scan'}
            </button>
          )}
        </div>
        {names && (
          <div className="two">
            {scripts.map((s, i) => (
              <div className="sim-reference" key={s.id}>
                <b>
                  #{[a, b][i] + 1} · {studentName(paper, s)}
                </b>
                <small>{s.manual ? 'Manual entry' : s.source + ' · Page ' + s.page}</small>
                {visible && !!s.image && <img src={s.image} alt={'Scan of sheet ' + ([a, b][i] + 1)} />}
              </div>
            ))}
          </div>
        )}
        {!visible && (
          <>
            <div className="sim-metrics">
              <div>
                <small>Counted matches</small>
                <b>{pair.matches}</b>
              </div>
              <div>
                <small>Expected by chance</small>
                <b>{expectedText(pair.expected)}</b>
              </div>
              <div>
                <small>Raw p</small>
                <b>{probability(pair.raw)}</b>
              </div>
              <div>
                <small>Adjusted p</small>
                <b>{probability(pair.adjusted)}</b>
              </div>
            </div>
            <p className="small-text">
              Both sheets had incorrect selections on {pair.bothWrong} eligible{' '}
              {pair.bothWrong === 1 ? 'question' : 'questions'}. Adjusted p uses a factor of{' '}
              {count(report.multiplier)}. A similar pattern alone cannot establish copying.
            </p>
            <div className="split wrap">
              <h3>{all ? 'All questions' : 'Matching wrong answers'}</h3>
              <label className="check">
                <input type="checkbox" checked={all} onChange={(e) => showAll(e.target.checked)} />
                Show all questions
              </label>
            </div>
            <div className="card table-wrap">
              <table className="table sim-detail">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>Sheet {a + 1}</th>
                    <th>Sheet {b + 1}</th>
                    <th>Key</th>
                    <th>Same choice</th>
                    <th>Comparison</th>
                  </tr>
                </thead>
                <tbody>
                  {details
                    .filter((d) => all || d.matches)
                    .map((d) => (
                      <tr key={d.index}>
                        <td>Q{d.index + 1}</td>
                        <td className="mono">{d.left || '–'}</td>
                        <td className="mono">{d.right || '–'}</td>
                        <td className="mono">{d.key}</td>
                        <td>{d.frequency ? d.frequency + ' of ' + indices.length : '–'}</td>
                        <td>
                          {d.matches ? <span className="pill">{d.label}</span> : <small>{d.label}</small>}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <small>
              “Same choice” counts all included sheets with that exact wrong answer, including these two. A
              dash in a sheet column means blank.
            </small>
          </>
        )}
      </div>
    </Modal>
  )
}

function Findings({ group, report, rarity }: { group: Group; report: CheckReport; rarity: Rarity }) {
  const { project } = useDesk()
  const [names, setNames] = useState(false)
  const [cutoff, threshold] = useState(0.05)
  const [selected, select] = useState<number>()
  const [page, setPage] = useState(0)
  const pairs = report.pairs.filter((p) => p.adjusted <= cutoff)
  const found = cutoff === 1 ? report.found : cutoff === 0.05 ? report.atFive : report.atOne
  const limit = 12
  const start = page * limit
  function reference(index: number) {
    const sheet = group.indices[index]
    const script = project.scripts[sheet]
    return (
      <span className="sim-ref">
        <small>#{sheet + 1}</small>
        {names && ' ' + studentName(group.paper, script)}
      </span>
    )
  }
  function filter(level: number) {
    threshold(level)
    setPage(0)
    select(undefined)
  }
  return (
    <section className="card">
      <div className="card-top wrap">
        <div aria-live="polite">
          <h2>
            {count(found)} {found === 1 ? 'pair' : 'pairs'}{' '}
            {cutoff === 1 ? 'meeting the match count' : 'within the threshold'}
          </h2>
          <p>
            {count(report.found)} met the minimum match count.
            {found > 1 ? ' Sorted by raw p, lowest first.' : ''}
          </p>
        </div>
        <div className="row gap16 wrap">
          <label className="check">
            <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />
            Show names
          </label>
          <select
            aria-label="Adjusted p threshold"
            className="input compact"
            value={cutoff}
            onChange={(e) => filter(Number(e.target.value))}
          >
            <option value={0.01}>Adjusted p ≤ 0.01</option>
            <option value={0.05}>Adjusted p ≤ 0.05</option>
            <option value={1}>All matching pairs</option>
          </select>
        </div>
      </div>
      {pairs.length ? (
        <>
          {cutoff === 1 && (
            <div className="sim-description">
              Exploratory view · Some overlaps may be readily explained by chance.
            </div>
          )}
          <div className="table-wrap">
            <table className="table sim-list">
              <thead>
                <tr>
                  <th>Sheets</th>
                  <th>Both wrong</th>
                  <th>Matches</th>
                  <th>Expected</th>
                  <th>Adjusted p</th>
                  <th aria-label="Compare" />
                </tr>
              </thead>
              <tbody>
                {pairs.slice(start, start + limit).map((p, i) => (
                  <tr key={p.a + '-' + p.b}>
                    <td>
                      <div className="row gap8 wrap">
                        {reference(p.a)}
                        <span className="muted">/</span>
                        {reference(p.b)}
                      </div>
                    </td>
                    <td>{p.bothWrong}</td>
                    <td>
                      <b>{p.matches}</b>
                    </td>
                    <td>{expectedText(p.expected)}</td>
                    <td className="mono">{probability(p.adjusted)}</td>
                    <td className="right">
                      <button className="link" onClick={() => select(start + i)}>
                        Compare <ChevronRight />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-bottom wrap">
            <small>
              {pairs.length === 1
                ? '1 pair'
                : start +
                  1 +
                  '–' +
                  Math.min(pairs.length, start + limit) +
                  ' of ' +
                  count(pairs.length) +
                  ' pairs'}
              {found > pairs.length ? ' shown · strongest ' + pairs.length + ' only' : ''}. Sheet numbers
              follow project import order.
            </small>
            {pairs.length > limit && (
              <div className="row gap6">
                <button className="btn small" disabled={!page} onClick={() => setPage(page - 1)}>
                  <ChevronLeft /> Previous
                </button>
                <button
                  className="btn small"
                  disabled={start + limit >= pairs.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next <ChevronRight />
                </button>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="sim-empty">
          <ScanSearch size={25} />
          <h3>{report.found ? 'No pairs within this threshold' : 'No pairs met the match count'}</h3>
          <p>
            {report.found
              ? 'No adjusted p-value for these pairs met the selected threshold.'
              : 'No two scripts shared enough wrong choices under the selected frequency cap.'}
          </p>
          {!!report.found && (
            <button className="btn small" onClick={() => filter(1)}>
              Explore all matching pairs <ArrowRight />
            </button>
          )}
        </div>
      )}
      {selected !== undefined && (
        <ComparePair
          key={selected}
          group={group}
          pair={pairs[selected]}
          report={report}
          rarity={rarity}
          names={names}
          previous={selected > 0 ? () => select(selected - 1) : undefined}
          next={selected + 1 < pairs.length ? () => select(selected + 1) : undefined}
          close={() => select(undefined)}
        />
      )}
    </section>
  )
}

function Panel({ group, comparisons, scripts }: { group: Group; comparisons: number; scripts: Script[] }) {
  const { paper, indices } = group
  const n = indices.length
  const questions = paper.questions.filter(eligible).length
  const [minimum, setMinimum] = useState(Math.min(3, Math.max(1, questions)))
  const [rarity, setRarity] = useState<Rarity>(n >= 10 ? 20 : n >= 7 ? 30 : 100)
  const [report, show] = useState<CheckReport>()
  const [error, fail] = useState('')
  const [progress, update] = useState<number>()
  const task = useRef<Worker | null>(null)
  useEffect(() => () => task.current?.terminate(), [])
  const running = progress !== undefined

  function stop() {
    task.current?.terminate()
    task.current = null
    update(undefined)
  }
  function run() {
    show(undefined)
    fail('')
    update(0)
    try {
      const worker = new Worker(new URL('./check.worker.ts', import.meta.url), { type: 'module' })
      task.current = worker
      worker.onmessage = ({ data }: MessageEvent<CheckMessage>) => {
        if (worker !== task.current) return
        if ('progress' in data) return update(data.progress)
        stop()
        if ('report' in data) show(data.report)
        else fail(data.error)
      }
      worker.onerror = () => {
        if (worker !== task.current) return
        stop()
        fail('The local check could not run. Reopen AutoMark and try again.')
      }
      worker.postMessage({
        questions: paper.questions,
        options: paper.options,
        answers: indices.map((i) => scripts[i].answers),
        minimum,
        rarity,
        comparisons,
      } satisfies CheckInput)
    } catch {
      stop()
      fail('The local checker could not start. Reopen AutoMark and try again.')
    }
  }
  if (n < 2 || !questions)
    return (
      <Empty
        icon={<ScanSearch />}
        heading={n < 2 ? 'At least two scored sheets needed' : 'No eligible questions'}
        text={
          n < 2
            ? 'Select another paper or finish reviewing the scanned scripts.'
            : 'This paper has only written, cancelled or partial-credit questions.'
        }
      />
    )
  const cap = Math.floor((rarity * n) / 100)
  return (
    <>
      <section className="card">
        <div className="card-top wrap">
          <div>
            <h2>
              {paper.code} · {paper.title}
            </h2>
            <p>
              {count(n)} scored sheets · {count((n * (n - 1)) / 2)} possible {n === 2 ? 'pair' : 'pairs'} ·{' '}
              {questions} of {paper.questions.length}{' '}
              {paper.questions.length === 1 ? 'question' : 'questions'} eligible
            </p>
          </div>
          <span className="pill neutral">
            <LockKeyhole size={13} />
            Staff only
          </span>
        </div>
        <div className="padded stack">
          <div className="sim-settings">
            <Labeled label="Minimum matching errors">
              <Numeric
                min={1}
                max={questions}
                step={1}
                disabled={running}
                value={minimum}
                onNumber={(v) => {
                  show(undefined)
                  setMinimum(v)
                }}
              />
            </Labeled>
            <Labeled label="Wrong choice frequency">
              <select
                className="input"
                disabled={running}
                value={rarity}
                onChange={(e) => {
                  show(undefined)
                  setRarity(Number(e.target.value) as Rarity)
                }}
              >
                {rarityLevels.map((v) => (
                  <option key={v} value={v}>
                    {v === 100 ? 'Any frequency' : 'At most ' + v + '% of sheets'}
                  </option>
                ))}
              </select>
            </Labeled>
            {running ? (
              <button className="btn" onClick={stop}>
                <LoaderCircle className="spin" />
                {progress}% · Cancel
              </button>
            ) : (
              <button className="btn primary" disabled={cap < 2} onClick={run}>
                <ScanSearch />
                Run check
              </button>
            )}
          </div>
          {cap < 2 ? (
            <NoticeBox type="warn">
              No pair can fit this cap. Choose a higher frequency for this group of {n}.
            </NoticeBox>
          ) : (
            <p>
              Count identical wrong answers
              {cap < n ? ' chosen by at most ' + cap + ' of these ' + n + ' pupils' : ' at any frequency'}.
              Integer answers must match exactly. Ignore correct answers, blanks, invalid marks, written
              scores, cancelled and partial-credit questions.
              {n < 20 ? ' Interpret small groups with particular care.' : ''}
            </p>
          )}
        </div>
      </section>
      {error && <NoticeBox type="warn">{error}</NoticeBox>}
      {report && <Findings group={group} report={report} rarity={rarity} />}
      <div className="sim-foot">
        <p>
          <b>Reading the results.</b> Adjusted p measures how unusual a match is under random shuffling of
          wrong answers. AutoMark accounts for {count(comparisons)} within-paper{' '}
          {comparisons === 1 ? 'pair' : 'pairs'} across this project and all four frequency settings.
        </p>
        <p>
          Names start hidden. Checks run on this device and clear when you leave this page. Marks, awards and
          pupil documents stay unchanged.
        </p>
      </div>
    </>
  )
}

export function Similarity() {
  const { project, pending, go } = useDesk()
  const { papers, comparisons, duplicates } = useMemo(
    () => cohorts(project),
    [project.preset, project.scripts]
  )
  const [current, choose] = useState(
    (papers.find((g) => g.indices.length >= 2 && g.paper.questions.some(eligible)) || papers[0]).paper.id
  )
  const [help, explain] = useState(false)
  const group = papers.find((g) => g.paper.id === current) || papers[0]
  const cohort = useMemo(
    () =>
      revision(
        group.paper.id,
        group.paper.options,
        group.paper.questions,
        comparisons,
        group.indices.map((i) => [i, project.scripts[i].id, project.scripts[i].answers])
      ),
    [group, comparisons, project.scripts]
  )
  return (
    <>
      <Header title="Answer similarity" sub="Compare unusual combinations of wrong answers within a paper.">
        <button className="btn" onClick={() => explain(true)}>
          <CircleHelp />
          How it works
        </button>
      </Header>
      <div className="stack">
        <NoticeBox>
          <b>For staff review only.</b> Shared teaching, chance and scanning errors can produce matches. A
          similar pattern alone cannot establish copying. Check the original sheets.
        </NoticeBox>
        {(!!pending || !!duplicates || !!project.importWarnings?.length) && (
          <NoticeBox
            type="warn"
            action={
              <button className="link" onClick={() => go(pending ? 'review' : 'scan')}>
                Check scripts <ArrowRight />
              </button>
            }
          >
            Provisional comparison. {pending ? pending + ' pending. ' : ''}
            {duplicates ? duplicates + ' scripts with repeated codes or scan fingerprints omitted. ' : ''}
            {project.importWarnings?.length ? 'Some scan imports need attention.' : ''}
          </NoticeBox>
        )}
        {!project.scripts.length ? (
          <Empty
            icon={<ScanSearch />}
            heading="No scored scripts yet"
            text="Import scans to compare answers within each paper."
          >
            <button className="btn primary" onClick={() => go('scan')}>
              Open scan inbox
            </button>
          </Empty>
        ) : (
          <>
            <div className="row">
              <PaperTabs
                papers={project.preset.papers}
                value={group.paper.id}
                onChange={choose}
                all={false}
                counts={(id) => papers.find((g) => g.paper.id === id)!.indices.length}
              />
            </div>
            {/* A background import can change the cohort mid-comparison. Retire
                the old worker before displaying any pair against a new index. */}
            <Panel key={cohort} group={group} comparisons={comparisons} scripts={project.scripts} />
          </>
        )}
      </div>
      {help && <Method close={() => explain(false)} />}
    </>
  )
}
